import 'dotenv/config' // Membaca file .env, supaya XENDIT_SECRET_KEY bisa dipakai di sini.

// SEMUA urusan dengan payment gateway (Xendit) ada di file ini. server.js hanya memakai dua fungsi:
// - createPayment(order, items) : membuat halaman pembayaran, hasilnya { paymentId, paymentUrl }
// - getPayment(paymentId)       : menanyakan status, hasilnya { orderCode, amount, status, paymentType, paidAt }
// Kalau nanti ganti gateway atau memakai simulasi, cukup buat file lain dengan dua fungsi yang sama,
// lalu ganti nama file di baris import server.js.
//
// PENTING: kode ini ditulis dari dokumentasi Xendit dan belum pernah dites ke Xendit, karena key-nya belum ada.
// Dokumentasi: https://archive.developers.xendit.co/api-reference/#invoices

const XENDIT_URL = 'https://api.xendit.co/v2/invoices'
// Alamat website, tujuan pembeli setelah selesai di halaman Xendit.
const CLIENT_URL = 'http://localhost:5173'
// Batas waktu membayar dalam detik: 24 jam.
const PAYMENT_DURATION = 60 * 60 * 24

// Status dari Xendit (kiri) diubah menjadi status di tabel orders (kanan).
// Status 'failed' tidak ada di sini, karena Invoice Xendit tidak punya status gagal.
const STATUS_MAP = {
  PENDING: 'pending', // Invoice sudah dibuat, tapi belum dibayar.
  PAID: 'paid', // Pembeli sudah membayar.
  SETTLED: 'paid', // Sudah dibayar, dan uangnya sudah masuk ke saldo toko.
  EXPIRED: 'expired', // Batas waktu habis sebelum dibayar.
}

// Pilihan bayar yang muncul di halaman Xendit, sesuai pilihan pembeli di checkout.
// Semuanya harus aktif di akun Xendit. Kalau tidak, Xendit menolak membuat invoice.
const PAYMENT_CHANNELS = {
  transfer: ['BCA', 'BNI', 'BRI', 'MANDIRI', 'PERMATA'],
  qris: ['QRIS', 'OVO', 'DANA', 'SHOPEEPAY', 'LINKAJA'],
}

// Membuat header login untuk Xendit.
function createHeaders() {
  const secretKey = process.env.XENDIT_SECRET_KEY || ''

  // Alamat Xendit untuk tes dan untuk uang asli sama persis, yang membedakan hanya key-nya.
  // Jadi key selain key tes ditolak, supaya tidak ada uang asli yang terpakai.
  if (!secretKey.startsWith('xnd_development_')) {
    throw new Error('XENDIT_SECRET_KEY belum diisi di server/.env, atau bukan key mode tes.')
  }

  // Basic Auth: secret key sebagai username, password dikosongkan (makanya ada ':' di belakang).
  return {
    Authorization: 'Basic ' + Buffer.from(secretKey + ':').toString('base64'),
    'Content-Type': 'application/json',
  }
}

// Membuat halaman pembayaran untuk satu pesanan. order dan items harus berasal dari database.
export async function createPayment(order, items) {
  const invoiceItems = []
  for (const item of items) {
    invoiceItems.push({ name: item.item_name, quantity: item.quantity, price: item.price })
  }

  // Ongkir dan diskon bukan barang, jadi dikirim sebagai fees. Diskon ditulis minus karena mengurangi total.
  const fees = []
  if (order.shipping_fee > 0) {
    fees.push({ type: 'Ongkir', value: order.shipping_fee })
  }
  if (order.discount > 0) {
    fees.push({ type: 'Diskon', value: -order.discount })
  }

  const successPage = CLIENT_URL + '/pesanan-berhasil/' + order.order_code

  const response = await fetch(XENDIT_URL, {
    method: 'POST',
    headers: createHeaders(),
    body: JSON.stringify({
      external_id: order.order_code,
      amount: order.total,
      currency: 'IDR',
      description: 'Pesanan Madu Donut ' + order.order_code,
      invoice_duration: PAYMENT_DURATION,
      customer: { given_names: order.customer_name },
      items: invoiceItems,
      fees: fees,
      payment_methods: PAYMENT_CHANNELS[order.payment_method],
      success_redirect_url: successPage,
      failure_redirect_url: successPage,
    }),
    // Berhenti menunggu setelah 10 detik, supaya pembeli tidak menunggu tanpa akhir.
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()

  if (!response.ok) {
    throw new Error('Xendit menolak membuat invoice: ' + data.error_code + ' - ' + data.message)
  }

  return { paymentId: data.id, paymentUrl: data.invoice_url }
}

// Menanyakan keadaan pembayaran langsung ke Xendit.
export async function getPayment(paymentId) {
  const response = await fetch(XENDIT_URL + '/' + paymentId, {
    headers: createHeaders(),
    signal: AbortSignal.timeout(10000),
  })
  const data = await response.json()

  if (!response.ok) {
    throw new Error('Xendit menolak cek status: ' + data.error_code + ' - ' + data.message)
  }

  const status = STATUS_MAP[data.status]
  if (!status) {
    // Lebih aman berhenti daripada menebak arti status yang belum dikenal.
    throw new Error('Status Xendit tidak dikenal: ' + data.status)
  }

  return {
    orderCode: data.external_id,
    amount: data.amount,
    status: status,
    // Contoh: 'BCA' atau 'QRIS'. Baru ada setelah dibayar, jadi sebelumnya diisi null.
    paymentType: data.payment_channel || data.payment_method || null,
    paidAt: data.paid_at || null,
  }
}
