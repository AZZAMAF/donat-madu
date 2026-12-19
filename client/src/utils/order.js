import { SHIPPING_FEE } from '../data/vouchers.js'

// vouchers: daftar voucher dari GET /api/vouchers (lihat ShopContext.jsx).
export function findVoucher(vouchers, code) {
  if (!code) return null
  return vouchers.find((v) => v.code === code.trim().toUpperCase()) ?? null
}

// true kalau voucher masih berlaku hari ini, dihitung dengan jam Jakarta (WIB).
// Harus sama dengan isVoucherActive di server/vouchers.js.
export function isVoucherActive(voucher, now = new Date()) {
  // Format sv-SE menghasilkan YYYY-MM-DD, jadi bisa dibandingkan langsung sebagai teks.
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
  return today <= voucher.validUntil
}

// Slide promo yang vouchernya masih ada dan masih berlaku. Slide dengan kode yang tidak ada di daftar
// voucher ikut disembunyikan, supaya pembeli tidak menyalin kode yang pasti ditolak server.
export function getActivePromoSlides(slides, vouchers, now = new Date()) {
  return slides.filter((slide) => {
    const voucher = vouchers.find((v) => v.code === slide.code)
    return voucher !== undefined && isVoucherActive(voucher, now)
  })
}

// Cek apakah voucher boleh dipakai untuk subtotal tertentu.
// unknownStatus: hasil GET /api/vouchers/:code/status untuk kode yang tidak ada di daftar toko.
// Daftar toko hanya berisi voucher yang masih berlaku, jadi tanpa ini voucher yang sudah berakhir
// terlihat sama dengan salah ketik.
export const UNKNOWN_VOUCHER_MESSAGES = {
  berakhir: (code) => `Voucher ${code} sudah berakhir.`,
  nonaktif: (code) => `Voucher ${code} sudah tidak berlaku.`,
}

export function checkVoucher(vouchers, code, subtotal, unknownStatus = null) {
  const voucher = findVoucher(vouchers, code)
  if (!voucher) {
    const describe = UNKNOWN_VOUCHER_MESSAGES[unknownStatus]
    const upperCode = String(code).trim().toUpperCase()
    return { ok: false, message: describe ? describe(upperCode) : 'Kode voucher tidak ditemukan.' }
  }
  if (!isVoucherActive(voucher)) return { ok: false, message: `Voucher ${voucher.code} sudah berakhir.` }
  if (subtotal < voucher.minSpend) {
    return {
      ok: false,
      voucher,
      message: `Minimal belanja Rp ${voucher.minSpend.toLocaleString('id-ID')} untuk ${voucher.code}.`,
    }
  }
  return { ok: true, voucher, message: `Voucher ${voucher.code} terpasang.` }
}

// Semua hitungan harga ada di sini supaya Keranjang, Checkout, dan Admin selalu sama.
export function calculateTotals(cart, voucherCode, deliveryMethod = 'antar', vouchers = []) {
  const subtotal = cart.reduce((total, item) => total + item.price * item.qty, 0)
  const shipping = deliveryMethod === 'ambil' || subtotal === 0 ? 0 : SHIPPING_FEE
  const result = checkVoucher(vouchers, voucherCode, subtotal)

  let discount = 0
  if (result.ok) {
    const v = result.voucher
    if (v.type === 'percent') discount = Math.min((subtotal * v.value) / 100, v.maxDiscount ?? Infinity)
    if (v.type === 'fixed') discount = Math.min(v.value, subtotal)
    if (v.type === 'shipping') discount = shipping
  }
  discount = Math.round(discount)

  return {
    subtotal,
    shipping,
    discount,
    total: Math.max(0, subtotal + shipping - discount),
    voucher: result.ok ? result.voucher : null,
    voucherMessage: voucherCode ? result.message : '',
  }
}

// Status pesanan yang diatur admin: kode di database (kiri) dan tulisannya di layar (kanan).
// Kodenya harus sama dengan FULFILLMENT_STATUSES di server/server.js.
export const FULFILLMENT_TEXT = {
  menunggu: 'Menunggu Konfirmasi',
  diproses: 'Diproses',
  dikirim: 'Dikirim',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
}

export const ORDER_STATUSES = Object.values(FULFILLMENT_TEXT)

// Kebalikan FULFILLMENT_TEXT: dari tulisan di layar ke kode database, contoh 'Diproses' menjadi 'diproses'.
export function getFulfillmentCode(text) {
  return Object.keys(FULFILLMENT_TEXT).find((code) => FULFILLMENT_TEXT[code] === text)
}

// Mengubah satu pesanan dari server (nama kolom database) ke bentuk yang dipakai semua halaman.
export function toClientOrder(row) {
  const items = row.items.map((item) => ({
    id: item.id,
    name: item.name,
    price: item.price,
    image: item.image,
    qty: item.quantity,
  }))
  return {
    id: row.order_code,
    items: items,
    customer: { name: row.customer_name, phone: row.customer_phone, address: row.customer_address, note: row.note },
    delivery: row.delivery_method,
    payment: row.payment_method,
    subtotal: row.subtotal,
    shipping: row.shipping_fee,
    discount: row.discount,
    total: row.total,
    voucherCode: row.voucher_code,
    userEmail: row.user_email ?? null,
    // Status dari admin, ditulis dalam bahasa Indonesia.
    status: FULFILLMENT_TEXT[row.fulfillment_status] ?? FULFILLMENT_TEXT.menunggu,
    // Status pembayaran asli dari database: pending, paid, expired, failed, atau cancelled.
    paymentStatus: row.status,
    // Catatan refund untuk pesanan batal yang uangnya sudah diterima: null, 'perlu', atau 'selesai'.
    refundStatus: row.refund_status ?? null,
    refundedAt: row.refunded_at ?? null,
    createdAt: row.created_at,
  }
}

// Status pembayaran dari server (kiri) dan tulisannya di layar (kanan).
export const PAYMENT_STATUS_TEXT = {
  pending: 'Menunggu Pembayaran',
  paid: 'Lunas',
  expired: 'Kedaluwarsa',
  failed: 'Gagal',
  cancelled: 'Dibatalkan',
}

// Tulisan status yang dilihat pelanggan di halaman sukses dan riwayat pesanan.
// Tulisan untuk catatan refund. Kodenya harus sama dengan refund_status di server/schema.sql.
export const REFUND_TEXT = {
  perlu: 'Menunggu Refund',
  selesai: 'Dana Dikembalikan',
}

export function getOrderStatusText(order) {
  // Pesanan batal yang uangnya sudah diterima toko: pembeli perlu tahu uangnya sudah kembali atau belum.
  if (order.status === 'Dibatalkan' && REFUND_TEXT[order.refundStatus]) return REFUND_TEXT[order.refundStatus]
  // COD dibayar di tempat, jadi tidak punya status pembayaran.
  if (order.payment === 'cod') return order.status
  // Pesanan yang dibatalkan otomatis karena tidak dibayar tepat waktu atau pembayarannya gagal
  // ditulis sesuai penyebabnya, supaya pembeli tahu kenapa pesanannya batal.
  if (order.status === 'Dibatalkan' && (order.paymentStatus === 'expired' || order.paymentStatus === 'failed')) {
    return PAYMENT_STATUS_TEXT[order.paymentStatus]
  }
  // Kalau admin sudah memproses atau pesanan dibatalkan, status itu yang lebih penting.
  if (order.status !== 'Menunggu Konfirmasi') return order.status
  return PAYMENT_STATUS_TEXT[order.paymentStatus] ?? order.status
}

// Pelanggan boleh membatalkan selama admin belum memproses pesanan dan pesanan belum dibayar.
// Pesanan lunas tidak bisa dibatalkan sendiri, karena uangnya harus dikembalikan dulu oleh toko.
export function canCancelOrder(order) {
  if (order?.status !== 'Menunggu Konfirmasi') return false
  return order.paymentStatus === 'pending'
}

// Tombol "Bayar sekarang" hanya untuk pesanan online yang masih menunggu pembayaran.
export const canPayOrder = (order) => getOrderStatusText(order) === 'Menunggu Pembayaran'

export const PAYMENT_METHODS = [
  { value: 'cod', label: 'Bayar di tempat (COD)' },
  { value: 'transfer', label: 'Transfer bank' },
  { value: 'qris', label: 'QRIS / e-wallet' },
]

export const DELIVERY_METHODS = [
  { value: 'antar', label: 'Diantar kurir', note: 'Ongkir Rp 10.000, sampai ± 45 menit' },
  { value: 'ambil', label: 'Ambil di toko', note: 'Gratis, Jl. Senopati No. 45' },
]

// Teks pesanan yang dikirim ke WhatsApp toko.
export function buildWhatsAppText(order) {
  const rp = (n) => `Rp ${Math.round(n).toLocaleString('id-ID')}`
  const lines = [
    `Halo Madu Donut, saya mau pesan (No. ${order.id}):`,
    '',
    ...order.items.map((item) => `• ${item.qty}x ${item.name} = ${rp(item.price * item.qty)}`),
    '',
    `Subtotal: ${rp(order.subtotal)}`,
    `Ongkir: ${order.shipping === 0 ? 'Gratis' : rp(order.shipping)}`,
  ]
  if (order.discount > 0) lines.push(`Diskon (${order.voucherCode}): -${rp(order.discount)}`)
  lines.push(
    `*Total: ${rp(order.total)}*`,
    '',
    `Nama: ${order.customer.name}`,
    `No. HP: ${order.customer.phone}`,
    `Pengiriman: ${DELIVERY_METHODS.find((d) => d.value === order.delivery)?.label}`,
  )
  if (order.delivery === 'antar') lines.push(`Alamat: ${order.customer.address}`)
  lines.push(`Pembayaran: ${PAYMENT_METHODS.find((p) => p.value === order.payment)?.label}`)
  if (order.customer.note) lines.push(`Catatan: ${order.customer.note}`)
  return lines.join('\n')
}

export function whatsAppLink(number, text) {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`
}
