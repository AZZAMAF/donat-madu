import 'dotenv/config' // Membaca file .env, supaya CLIENT_URL sudah ada saat dibaca di bawah.

// Alamat website (frontend). Dipakai untuk CORS, daftar alamat yang boleh login (auth.js),
// dan alamat halaman bayar (payment-simulasi.js, payment-midtrans.js). Cukup diubah di .env kalau website pindah alamat.
// Tanpa garis miring di akhir, contoh: https://madudonut.example.com
export const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173'

// Batas waktu membayar pesanan online, dalam jam, dihitung sejak pesanan dibuat.
// Lewat dari ini, pesanan otomatis kedaluwarsa dan dibatalkan (lihat expireOldOrders di server.js).
export const PAYMENT_DEADLINE_HOURS = 24

// Batas request per IP setiap 15 menit. Bisa diubah lewat .env, contohnya dinaikkan untuk tes otomatis
// yang membuat banyak pesanan sekaligus. Kalau tidak diisi atau bukan angka, dipakai angka bawaan.
function readLimit(name, fallback) {
  const value = Number(process.env[name])
  return Number.isInteger(value) && value > 0 ? value : fallback
}
// Jumlah proxy (Nginx, load balancer hosting) di depan server ini. 0 artinya server diakses langsung.
// Dipakai untuk membaca IP asli pengunjung dari header X-Forwarded-For yang ditulis proxy.
// Jangan diisi lebih dari 0 kalau server bisa diakses langsung dari internet, karena header itu bisa dipalsukan.
export const TRUST_PROXY = Number.isInteger(Number(process.env.TRUST_PROXY)) && Number(process.env.TRUST_PROXY) > 0
  ? Number(process.env.TRUST_PROXY)
  : false

export const ORDER_RATE_LIMIT = readLimit('ORDER_RATE_LIMIT', 20)
export const WRITE_RATE_LIMIT = readLimit('WRITE_RATE_LIMIT', 200)
