import 'dotenv/config' // Membaca file .env, supaya CLIENT_URL sudah ada saat dibaca di bawah.

// Alamat website (frontend). Dipakai untuk CORS, daftar alamat yang boleh login (auth.js),
// dan alamat halaman bayar (payment-gateway.js). Cukup diubah di .env kalau website pindah alamat.
// Tanpa garis miring di akhir, contoh: https://madudonut.example.com
export const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173'

// Batas waktu membayar pesanan online, dalam jam, dihitung sejak pesanan dibuat.
// Lewat dari ini, pesanan otomatis kedaluwarsa dan dibatalkan (lihat expireOldOrders di server.js).
export const PAYMENT_DEADLINE_HOURS = 24
