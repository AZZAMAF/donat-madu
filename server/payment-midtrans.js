// PAYMENT GATEWAY MIDTRANS (Snap). Dipakai kalau PAYMENT_GATEWAY=midtrans di .env.
// Fungsinya sama dengan payment-simulasi.js, jadi server.js tidak perlu tahu gateway mana yang dipakai.
//
// Alurnya:
// 1. createPayment membuat transaksi Snap. Pembeli diarahkan ke halaman bayar Midtrans (redirect_url).
// 2. Setelah pembeli membayar, Midtrans mengirim notifikasi ke POST /api/payments/callback.
//    Alamat itu diisi di dashboard Midtrans: Settings > Payment > Notification URL.
// 3. verifyCallback mengecek signature_key notifikasi, lalu server menanyakan status asli lewat getPaymentStatus.
//    Isi notifikasi tidak dipercaya, supaya notifikasi palsu (atau lama yang dikirim ulang) tidak melunasi pesanan.
//
// Id pembayaran di sini sama dengan nomor pesanan (order_id di Midtrans).
// Dokumentasi: https://docs.midtrans.com/reference/snap-api-overview
import crypto from 'node:crypto'
import { CLIENT_URL, PAYMENT_DEADLINE_HOURS } from './config.js'
import pool from './db.js'

const SERVER_KEY = process.env.MIDTRANS_SERVER_KEY
if (!SERVER_KEY) {
  throw new Error('MIDTRANS_SERVER_KEY belum diisi. Ambil dari dashboard Midtrans: Settings > Access Keys.')
}

// Sandbox untuk mencoba (uang tidak sungguhan), production untuk toko yang sudah jalan.
const IS_PRODUCTION = process.env.MIDTRANS_IS_PRODUCTION === 'true'
// Alamat API bisa diganti lewat .env. Tes otomatis memakainya untuk mengarahkan ke server Midtrans palsu.
const API_URL = process.env.MIDTRANS_API_URL || (IS_PRODUCTION ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com')
const SNAP_URL = process.env.MIDTRANS_SNAP_URL
  || (IS_PRODUCTION ? 'https://app.midtrans.com/snap/v1/transactions' : 'https://app.sandbox.midtrans.com/snap/v1/transactions')

// Midtrans memakai Basic auth: server key sebagai username, password kosong.
const AUTH_HEADER = 'Basic ' + Buffer.from(SERVER_KEY + ':').toString('base64')

// Cara bayar yang ditampilkan Snap untuk tiap pilihan di checkout.
const ENABLED_PAYMENTS = {
  transfer: ['bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel', 'other_va'],
  qris: ['other_qris', 'gopay', 'shopeepay'],
}

// Halaman bayar Snap tidak ada di website ini.
export const IS_SIMULATION = false

// Request ke API Midtrans. Hasilnya { code, body }, dengan code berisi status_code dari Midtrans (contoh '200', '404').
// Midtrans kadang menjawab HTTP 200 dengan status_code '404' di isinya, jadi status_code di isi yang dipakai.
async function callMidtrans(method, url, body) {
  const response = await fetch(url, {
    method: method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: AUTH_HEADER },
    body: body === undefined ? undefined : JSON.stringify(body),
    // Jangan menunggu selamanya kalau Midtrans lambat.
    signal: AbortSignal.timeout(15000),
  })
  const text = await response.text()
  const data = text ? JSON.parse(text) : {}
  return { code: String(data.status_code || response.status), body: data }
}

// Waktu dalam format yang diminta Midtrans, jam Jakarta: '2026-12-19 09:45:11 +0700'.
function formatJakartaTime(date) {
  // Locale sv-SE menulis tanggal sebagai 2026-12-19 09:45:11.
  return new Date(date).toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }) + ' +0700'
}

// Membuat transaksi Snap untuk satu pesanan dari database. Jumlahnya dari database, bukan dari browser.
export async function createPayment(order) {
  const result = await callMidtrans('POST', SNAP_URL, {
    transaction_details: { order_id: order.order_code, gross_amount: order.total },
    customer_details: { first_name: order.customer_name, phone: order.customer_phone },
    enabled_payments: ENABLED_PAYMENTS[order.payment_method],
    // Batas bayar dihitung dari waktu pesanan dibuat, sama dengan aturan kedaluwarsa di server.js.
    expiry: { start_time: formatJakartaTime(order.created_at), unit: 'hour', duration: PAYMENT_DEADLINE_HOURS },
    // Setelah selesai di halaman Midtrans, pembeli kembali ke halaman pesanan, yang mengecek status pembayarannya.
    callbacks: { finish: `${CLIENT_URL}/pesanan-berhasil/${order.order_code}` },
  })
  if (!result.body.redirect_url) {
    throw new Error('Midtrans menolak membuat transaksi: ' + JSON.stringify(result.body))
  }
  return { paymentId: order.order_code, paymentUrl: result.body.redirect_url }
}

// Mengubah status Midtrans menjadi status di tabel orders: pending, paid, failed, expired, atau cancelled.
function toOrderStatus(transaction) {
  const status = transaction.transaction_status
  // Pembayaran kartu yang ditandai 'challenge' oleh sistem antipenipuan Midtrans belum dianggap lunas.
  if (status === 'capture') return transaction.fraud_status === 'accept' ? 'paid' : 'pending'
  if (status === 'settlement') return 'paid'
  if (status === 'pending' || status === 'authorize') return 'pending'
  if (status === 'deny' || status === 'failure') return 'failed'
  if (status === 'expire') return 'expired'
  if (status === 'cancel') return 'cancelled'
  // Refund dan chargeback hanya terjadi pada pesanan yang sudah lunas.
  if (status === 'refund' || status === 'partial_refund' || status === 'chargeback' || status === 'partial_chargeback') return 'paid'
  throw new Error('Status Midtrans tidak dikenal: ' + status)
}

// Menanyakan keadaan satu pembayaran ke Midtrans.
export async function getPaymentStatus(paymentId) {
  const result = await callMidtrans('GET', `${API_URL}/v2/${encodeURIComponent(paymentId)}/status`)

  // 404: pembeli sudah membuka halaman Snap tapi belum memilih cara bayar, jadi Midtrans belum punya transaksinya.
  // Halaman Snap ikut tertutup di batas waktu yang sama (lihat expiry di createPayment),
  // jadi lewat dari batas itu pesanan pasti tidak bisa dibayar lagi.
  if (result.code === '404') {
    const orderResult = await pool.query(
      `SELECT total, created_at <= now() - make_interval(hours => $2) AS is_past_deadline
       FROM orders WHERE order_code = $1`,
      [paymentId, PAYMENT_DEADLINE_HOURS]
    )
    const order = orderResult.rows[0]
    if (!order) {
      throw new Error('Pesanan untuk pembayaran ini tidak ditemukan: ' + paymentId)
    }
    return { orderCode: paymentId, amount: order.total, status: order.is_past_deadline ? 'expired' : 'pending' }
  }
  if (result.code !== '200' && result.code !== '201') {
    throw new Error('Midtrans gagal menjawab status ' + paymentId + ': ' + JSON.stringify(result.body))
  }

  return {
    orderCode: result.body.order_id,
    // gross_amount dari Midtrans berupa teks, contoh '105200.00'.
    amount: Math.round(Number(result.body.gross_amount)),
    status: toOrderStatus(result.body),
  }
}

// Membatalkan pembayaran yang belum dibayar. Hasilnya false kalau sudah terlanjur dibayar.
export async function cancelPayment(paymentId) {
  const result = await callMidtrans('POST', `${API_URL}/v2/${encodeURIComponent(paymentId)}/cancel`)
  if (result.code === '200' && result.body.transaction_status === 'cancel') return true
  // Belum ada transaksi di Midtrans, jadi tidak ada yang perlu dibatalkan. Halaman Snap-nya tidak bisa
  // ditutup lewat API, tapi kalau pembeli tetap membayar, callback mencatat pesanan itu 'perlu' refund.
  if (result.code === '404') return true
  // 412: status transaksinya tidak bisa diubah lagi, biasanya karena sudah dibayar.
  if (result.code === '412') return false
  throw new Error('Midtrans gagal membatalkan ' + paymentId + ': ' + JSON.stringify(result.body))
}

// Mengecek notifikasi dari Midtrans lewat signature_key: SHA-512 dari order_id + status_code + gross_amount + server key.
// Hasilnya id pembayaran (nomor pesanan) kalau asli, atau null kalau palsu.
export function verifyCallback(req) {
  const body = req.body || {}
  const orderId = String(body.order_id || '')
  const expected = crypto
    .createHash('sha512')
    .update(orderId + String(body.status_code || '') + String(body.gross_amount || '') + SERVER_KEY)
    .digest('hex')
  const received = String(body.signature_key || '')
  // timingSafeEqual: lama pengecekan tidak bergantung pada isi, jadi signature tidak bisa ditebak sedikit demi sedikit.
  if (!orderId || received.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected))) {
    return null
  }
  return orderId
}

// Midtrans tidak punya tombol simulasi. Pembayaran sandbox dicoba lewat https://simulator.sandbox.midtrans.com.
export async function simulatePayment() {
  return false
}
