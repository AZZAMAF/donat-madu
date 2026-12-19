import crypto from 'node:crypto'
import { CLIENT_URL, PAYMENT_DEADLINE_HOURS } from './config.js'
import pool from './db.js'

// SIMULASI PAYMENT GATEWAY. Tidak ada uang sungguhan. Dipakai kalau PAYMENT_GATEWAY di .env kosong.
// Gateway asli ada di payment-midtrans.js. Keduanya punya fungsi dengan nama dan bentuk hasil yang sama,
// dan payment-gateway.js memilih salah satunya.
//
// Pembayaran disimpan di tabel fake_payments, terpisah dari orders. Pada gateway asli,
// data itu ada di server milik gateway dan kita hanya bisa menanyakannya.

const PORT = process.env.PORT || 3001

// Tanpa token, siapa pun bisa mengirim callback palsu. Jadi server lebih baik berhenti daripada jalan tanpa ini.
if (!process.env.PAYMENT_CALLBACK_TOKEN) {
  throw new Error('PAYMENT_CALLBACK_TOKEN belum diisi. Lihat contohnya di .env.example.')
}

// Membuat pembayaran baru untuk satu pesanan. order harus berasal dari database,
// supaya jumlah yang ditagih tidak bisa diubah dari browser.
// Halaman bayar /bayar dan tombol simulasinya hanya ada di gateway ini.
export const IS_SIMULATION = true

export async function createPayment(order) {
  // Id acak, supaya alamat halaman bayar orang lain tidak bisa ditebak.
  const paymentId = crypto.randomUUID()

  // Batas bayar dihitung dari waktu pesanan dibuat, bukan dari waktu link bayar dibuka.
  // Jadi pembeli yang baru membuka link di jam ke-23 tetap hanya punya sisa 1 jam.
  // Gateway asli juga menerima batas waktu seperti ini (biasanya bernama expiry atau expired_at).
  // status dan created_at memakai nilai default dari tabel.
  await pool.query(
    `INSERT INTO fake_payments (id, order_code, amount, expires_at)
     VALUES ($1, $2, $3, $4::timestamptz + make_interval(hours => $5))`,
    [paymentId, order.order_code, order.total, order.created_at, PAYMENT_DEADLINE_HOURS]
  )

  return { paymentId: paymentId, paymentUrl: CLIENT_URL + '/bayar/' + paymentId }
}

// Menanyakan keadaan satu pembayaran.
// Status yang mungkin: pending, paid, failed, expired, cancelled (sama dengan status di tabel orders).
// Gateway asli punya nama status sendiri, misalnya 'settlement'. Ubah namanya di fungsi ini.
export async function getPaymentStatus(paymentId) {
  // Batas waktu bayar baru dicek saat statusnya ditanyakan, karena gateway palsu ini tidak punya program yang memantau jam.
  await pool.query(
    "UPDATE fake_payments SET status = 'expired' WHERE id = $1 AND status = 'pending' AND expires_at <= now()",
    [paymentId]
  )

  const result = await pool.query('SELECT order_code, amount, status FROM fake_payments WHERE id = $1', [paymentId])
  const payment = result.rows[0]
  if (!payment) {
    throw new Error('Pembayaran tidak ditemukan di gateway: ' + paymentId)
  }

  return { orderCode: payment.order_code, amount: payment.amount, status: payment.status }
}

// Membatalkan pembayaran, supaya halaman bayarnya tidak bisa dipakai lagi.
// Hasilnya false kalau sudah terlanjur dibayar, gagal, atau kedaluwarsa.
export async function cancelPayment(paymentId) {
  const result = await pool.query(
    "UPDATE fake_payments SET status = 'cancelled' WHERE id = $1 AND status = 'pending'",
    [paymentId]
  )
  return result.rowCount === 1
}

// Mengecek apakah callback benar-benar dikirim oleh gateway, lewat token rahasia yang hanya diketahui server.
// Hasilnya id pembayaran kalau asli, atau null kalau palsu.
// Nama header dan isi body berbeda di tiap gateway, jadi dibaca di sini, bukan di server.js.
export function verifyCallback(req) {
  if (req.headers['x-callback-token'] !== process.env.PAYMENT_CALLBACK_TOKEN) {
    return null
  }
  const body = req.body || {}
  return String(body.paymentId || '')
}

// KHUSUS SIMULASI: dijalankan saat pembeli menekan tombol di halaman /bayar.
// newStatus berisi 'paid' atau 'failed'. Gateway asli tidak butuh fungsi ini.
export async function simulatePayment(paymentId, newStatus) {
  // 1. Ubah data gateway palsu. Syarat di WHERE menolak pembayaran yang sudah selesai atau lewat batas waktu.
  const result = await pool.query(
    "UPDATE fake_payments SET status = $1 WHERE id = $2 AND status = 'pending' AND expires_at > now()",
    [newStatus, paymentId]
  )
  if (result.rowCount === 0) {
    return false
  }

  // 2. Kirim callback ke server toko, sama seperti gateway asli memberi kabar setelah pembeli membayar.
  try {
    const response = await fetch('http://localhost:' + PORT + '/api/payments/callback', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-callback-token': process.env.PAYMENT_CALLBACK_TOKEN,
      },
      body: JSON.stringify({ paymentId: paymentId }),
    })
    if (!response.ok) {
      console.error('Callback pembayaran ditolak dengan status', response.status)
    }
  } catch (error) {
    // Pembayaran tetap sah walaupun callback gagal. Halaman sukses akan mengecek statusnya lagi.
    console.error('Callback pembayaran gagal dikirim:', error)
  }
  return true
}
