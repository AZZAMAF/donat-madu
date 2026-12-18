import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { CLIENT_URL } from './config.js'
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
  trustedOrigins: [CLIENT_URL],

  emailAndPassword: {
    // Login memakai email dan password. Cara lain (Google dan lainnya) tidak diaktifkan.
    enabled: true,
    // Password pendek mudah ditebak. Angka ini harus sama dengan pengecekan di LoginPage.jsx.
    minPasswordLength: 8,
  },

  // Pembatas percobaan login dan daftar. Bawaan Better Auth hanya aktif saat NODE_ENV=production,
  // jadi dinyalakan selalu, supaya password tidak bisa ditebak berkali-kali dengan cepat.
  // Aturan bawaannya: masuk dan daftar paling banyak 3 kali per 10 detik per IP.
  rateLimit: {
    enabled: true,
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

  databaseHooks: {
    user: {
      update: {
        // Dijalankan sebelum data akun diubah, termasuk dari halaman Data Diri (POST /api/auth/update-user).
        // Better Auth tidak mengecek panjang nama dan nomor HP, jadi dicek di sini.
        // Hanya kolom yang ikut diubah yang ada di data, jadi kolom lain tidak dicek.
        before: async (data, ctx) => {
          if (data.name !== undefined) {
            const name = String(data.name).trim()
            if (name.length < 2 || name.length > 80) {
              throw new APIError('BAD_REQUEST', { message: 'Nama harus 2 sampai 80 karakter.' })
            }
          }
          if (data.phone !== undefined && !/^[0-9+\- ]{0,20}$/.test(String(data.phone))) {
            throw new APIError('BAD_REQUEST', { message: 'Nomor HP hanya boleh berisi angka, maksimal 20 karakter.' })
          }
          // Foto profil belum dipakai. Ditolak dari form, supaya orang tidak memasang alamat gambar sembarangan.
          if (ctx?.path === '/update-user' && data.image !== undefined) {
            throw new APIError('BAD_REQUEST', { message: 'Foto profil belum bisa diubah.' })
          }
        },
      },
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
