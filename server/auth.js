import { betterAuth } from 'better-auth'
import pool from './db.js'

// Tanpa secret sendiri, cookie login bisa dipalsukan. Jadi server lebih baik berhenti daripada jalan tanpa ini.
if (!process.env.BETTER_AUTH_SECRET) {
  throw new Error('BETTER_AUTH_SECRET belum diisi. Lihat contohnya di .env.example.')
}

// Semua pengaturan login ada di file ini.
// Better Auth mengurus daftar, login, logout, hash password, dan session, jadi kita tidak menulisnya sendiri.
export const auth = betterAuth({
  // Memakai koneksi database yang sama dengan menu dan pesanan, supaya tidak ada dua pool.
  database: pool,

  // Kunci rahasia untuk menandatangani cookie, supaya isi cookie tidak bisa diubah orang.
  secret: process.env.BETTER_AUTH_SECRET,

  // Alamat server ini sendiri.
  baseURL: process.env.BETTER_AUTH_URL,

  // Alamat website yang boleh memakai login ini. Request dari website lain ditolak,
  // supaya situs jahat tidak bisa login atau logout atas nama pengunjung.
  trustedOrigins: ['http://localhost:5173'],

  emailAndPassword: {
    // Login memakai email dan password. Cara lain (Google dan lainnya) tidak diaktifkan.
    enabled: true,
    // Password pendek mudah ditebak. Angka ini harus sama dengan pengecekan di LoginPage.jsx.
    minPasswordLength: 8,
  },

  session: {
    // Lama login dalam detik: 7 hari. Setelah itu pengguna harus masuk lagi.
    expiresIn: 60 * 60 * 24 * 7,
  },

  user: {
    // Kolom tambahan di tabel user. Nama dan email sudah disediakan Better Auth.
    additionalFields: {
      // Nomor HP dari form daftar, dipakai untuk mengisi form checkout.
      phone: { type: 'string', required: false, defaultValue: '' },
      // Peran akun: 'customer' atau 'admin'.
      // input: false artinya role tidak bisa dikirim lewat form atau request.
      // Tanpa ini, orang bisa mendaftar sambil mengirim role 'admin'.
      role: { type: 'string', required: false, defaultValue: 'customer', input: false },
    },
  },

  advanced: {
    database: {
      // Id user berupa angka berurutan (1, 2, 3), bukan teks acak,
      // supaya cocok dengan kolom orders.user_id yang bertipe INTEGER.
      generateId: 'serial',
    },
  },
})
