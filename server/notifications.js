// Email kabar pesanan ke pembeli: status diubah admin, dibatalkan, refund selesai, pembayaran diterima,
// gagal, atau kedaluwarsa. Dikirim di latar belakang (lihat sendEmailInBackground), jadi email yang gagal
// tidak membatalkan perubahan pesanan. Pesanan tanpa akun (pesanan lama) tidak dikabari.
import { CLIENT_URL } from './config.js'
import { sendEmailInBackground } from './mailer.js'

// Tulisan status pesanan, sama dengan FULFILLMENT_TEXT di client/src/utils/order.js.
const FULFILLMENT_TEXT = {
  menunggu: 'Menunggu Konfirmasi',
  diproses: 'Diproses',
  dikirim: 'Dikirim',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
}

// Rp 105.200
function rupiah(amount) {
  return 'Rp ' + amount.toLocaleString('id-ID')
}

// Judul dan isi email untuk satu kejadian. kind: 'status', 'refunded', 'paid', 'failed', atau 'expired'.
// Hasilnya null kalau kejadian itu tidak perlu dikabari.
export function buildOrderEmail(order, kind) {
  const link = `${CLIENT_URL}/pesanan-berhasil/${order.order_code}`
  const greeting = `Halo ${order.customer_name},\n\n`
  const footer = `\n\nLihat pesananmu: ${link}\n\nSalam manis,\nMadu Donut`

  if (kind === 'status') {
    if (order.fulfillment_status === 'dibatalkan') {
      const refund = order.refund_status === 'perlu'
        ? ` Uang ${rupiah(order.total)} yang sudah kamu bayar akan dikembalikan, admin akan menghubungimu lewat WhatsApp.`
        : ''
      return {
        subject: `Pesanan ${order.order_code} dibatalkan`,
        text: greeting + `Pesanan ${order.order_code} dibatalkan oleh toko.` + refund + footer,
      }
    }
    const text = FULFILLMENT_TEXT[order.fulfillment_status]
    if (!text || order.fulfillment_status === 'menunggu') return null
    return {
      subject: `Pesanan ${order.order_code}: ${text}`,
      text: greeting + `Status pesanan ${order.order_code} sekarang: ${text}.` + footer,
    }
  }
  if (kind === 'refunded') {
    return {
      subject: `Pesanan ${order.order_code}: dana dikembalikan`,
      text: greeting + `Uang ${rupiah(order.total)} untuk pesanan ${order.order_code} sudah dikembalikan.` + footer,
    }
  }
  if (kind === 'paid') {
    return {
      subject: `Pembayaran pesanan ${order.order_code} diterima`,
      text: greeting + `Pembayaran ${rupiah(order.total)} sudah kami terima. Pesananmu segera diproses.` + footer,
    }
  }
  if (kind === 'failed') {
    return {
      subject: `Pembayaran pesanan ${order.order_code} gagal`,
      text: greeting + `Pembayaran pesanan ${order.order_code} gagal, jadi pesanannya dibatalkan. Kamu bisa pesan lagi kapan saja.` + footer,
    }
  }
  if (kind === 'expired') {
    return {
      subject: `Pesanan ${order.order_code} kedaluwarsa`,
      text: greeting + `Batas waktu pembayaran pesanan ${order.order_code} sudah habis, jadi pesanannya dibatalkan. Kamu bisa pesan lagi kapan saja.` + footer,
    }
  }
  return null
}

// Mengirim kabar untuk satu pesanan (berdasarkan id di tabel orders). Data pesanan dibaca lagi dari database,
// supaya isi email memakai status yang benar-benar tersimpan.
export async function notifyBuyer(db, orderId, kind) {
  try {
    const result = await db.query(
      `SELECT orders.*, "user".email AS user_email
       FROM orders JOIN "user" ON "user".id = orders.user_id
       WHERE orders.id = $1`,
      [orderId]
    )
    const order = result.rows[0]
    if (!order) return
    const message = buildOrderEmail(order, kind)
    if (message) sendEmailInBackground({ to: order.user_email, ...message })
  } catch (error) {
    // Kabar pesanan bukan bagian penting dari request. Gagal di sini cukup dicatat.
    console.error('Gagal menyiapkan email pesanan:', error)
  }
}
