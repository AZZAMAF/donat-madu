import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { CLIENT_URL } from './config.js'
import { sendEmailInBackground } from './mailer.js'
import pool from './db.js'

// Tanpa secret sendiri, cookie login bisa dipalsukan. Jadi server lebih baik berhenti daripada jalan tanpa ini.
if (!process.env.BETTER_AUTH_SECRET) {
  throw new Error('BETTER_AUTH_SECRET belum diisi. Lihat contohnya di .env.example.')
}

// Semua pengaturan login ada di file ini.
// Better Auth mengurus daftar, login, logout, hash password, dan session, jadi kita tidak menulisnya sendiri.
// Better Auth tidak mengecek panjang nama dan nomor HP, jadi dicek di sini, saat daftar dan saat data diri diubah.
// Hanya kolom yang ikut dikirim yang ada di data, jadi kolom lain tidak dicek.
// Hasilnya data yang sama, dengan nama dan nomor HP yang spasi di awal dan akhirnya sudah dibuang.
function checkProfileFields(data) {
  const checked = { ...data }
  if (data.name !== undefined) {
    checked.name = String(data.name).trim()
    if (checked.name.length < 2 || checked.name.length > 80) {
      throw new APIError('BAD_REQUEST', { message: 'Nama harus 2 sampai 80 karakter.' })
    }
  }
  if (data.phone !== undefined && data.phone !== null) {
    checked.phone = String(data.phone).trim()
    if (!/^[0-9+\- ]{0,20}$/.test(checked.phone)) {
      throw new APIError('BAD_REQUEST', { message: 'Nomor HP hanya boleh berisi angka, maksimal 20 karakter.' })
    }
  }
  return checked
}

// Login Google aktif kalau GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET diisi di .env (lihat README).
export const GOOGLE_LOGIN_ENABLED = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET)

// Status pesanan yang masih berjalan. Akun dengan pesanan seperti ini belum boleh dihapus,
// karena toko masih perlu menghubungi pembelinya.
const ACTIVE_FULFILLMENT = ['menunggu', 'diproses', 'dikirim']

// Aturan sebelum akun dihapus:
// - Akun admin tidak bisa dihapus dari halaman Profil, supaya toko tidak kehilangan admin.
// - Pesanan yang masih berjalan harus selesai atau dibatalkan dulu.
// - Pesanan lama tidak dihapus (dibutuhkan laporan penjualan dan pembukuan), tapi dilepas dari akun
//   dan data pribadinya dikosongkan: nama, nomor HP, alamat, dan catatan.
// Alamat, keranjang, wishlist, ulasan, dan session ikut terhapus bersama akun (ON DELETE CASCADE).
export async function prepareAccountDeletion(user) {
  if (user.role === 'admin') {
    throw new APIError('BAD_REQUEST', { message: 'Akun admin tidak bisa dihapus dari halaman Profil.' })
  }
  const active = await pool.query(
    'SELECT count(*)::int AS total FROM orders WHERE user_id = $1 AND fulfillment_status = ANY($2) AND status NOT IN (\'expired\', \'failed\', \'cancelled\')',
    [user.id, ACTIVE_FULFILLMENT]
  )
  if (active.rows[0].total > 0) {
    throw new APIError('BAD_REQUEST', {
      message: 'Masih ada pesanan yang berjalan. Tunggu sampai selesai, atau batalkan dulu, lalu hapus akun.',
    })
  }
  await pool.query(
    `UPDATE orders SET user_id = NULL, customer_name = 'Akun dihapus', customer_phone = '', customer_address = '', note = ''
     WHERE user_id = $1`,
    [user.id]
  )
}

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
    // Login memakai email dan password. Login Google diatur di socialProviders di bawah.
    enabled: true,
    // Password pendek mudah ditebak. Angka ini harus sama dengan pengecekan di LoginPage.jsx.
    minPasswordLength: 8,
    // Email dikirim tanpa ditunggu: kalau ditunggu, jawaban untuk email terdaftar lebih lambat,
    // jadi orang bisa menebak email mana yang punya akun. Email yang gagal hanya dicatat di terminal.
    // Lupa password: link reset dikirim ke email (lihat mailer.js). Link berlaku 1 jam dan hanya bisa dipakai sekali.
    // url mengarah ke server, lalu server mengarahkan pembeli ke halaman /reset-password di website.
    sendResetPassword: ({ user, url }) => {
      sendEmailInBackground({
        to: user.email,
        subject: 'Reset password Madu Donut',
        text: `Halo ${user.name},\n\nBuka link ini untuk membuat password baru (berlaku 1 jam):\n${url}\n\n`
          + 'Kalau kamu tidak meminta reset password, abaikan email ini. Password lamamu tetap berlaku.',
      })
    },
    // Semua session lama ikut dihapus setelah password diganti, supaya orang yang sempat masuk ikut keluar.
    revokeSessionsOnPasswordReset: true,
  },

  // Verifikasi email: link dikirim saat daftar. Akun tetap bisa dipakai sebelum diverifikasi,
  // karena akun lama dibuat sebelum ada verifikasi. Status verifikasi tampil di halaman profil.
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: ({ user, url }) => {
      sendEmailInBackground({
        to: user.email,
        subject: 'Verifikasi email Madu Donut',
        text: `Halo ${user.name},\n\nBuka link ini untuk memverifikasi email kamu (berlaku 1 jam):\n${url}`,
      })
    },
  },

  // Login Google. Alamat kembalinya https://ALAMAT_SERVER/api/auth/callback/google,
  // dan harus didaftarkan di Google Cloud Console. Email dari Google sudah terverifikasi.
  // Kalau email Google sama dengan akun email yang sudah ada, keduanya digabung menjadi satu akun,
  // hanya kalau email akun lama sudah diverifikasi (requireLocalEmailVerified, bawaan Better Auth: true).
  socialProviders: GOOGLE_LOGIN_ENABLED
    ? { google: { clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET } }
    : {},

  // Pembatas percobaan login dan daftar. Bawaan Better Auth hanya aktif saat NODE_ENV=production,
  // jadi dinyalakan selalu, supaya password tidak bisa ditebak berkali-kali dengan cepat.
  // Aturan bawaannya: masuk dan daftar paling banyak 3 kali per 10 detik per IP.
  // Hitungannya disimpan di tabel "rateLimit" (lihat add-rate-limit.sql), jadi tidak hilang saat server di-restart.
  rateLimit: {
    enabled: true,
    storage: 'database',
  },

  session: {
    // Lama login dalam detik: 7 hari. Setelah itu pengguna harus masuk lagi.
    expiresIn: 60 * 60 * 24 * 7,
  },

  user: {
    // Hapus akun. Dipanggil dari POST /api/account/delete (server.js), yang lebih dulu meminta password
    // atau login ulang. Alamat bawaan /api/auth/delete-user ditutup, supaya langkah itu tidak bisa dilewati.
    deleteUser: {
      enabled: true,
      // Dijalankan sebelum akun dihapus. Error di sini membatalkan penghapusan.
      beforeDelete: async (user) => {
        await prepareAccountDeletion(user)
      },
    },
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
      create: {
        // Dijalankan sebelum akun baru disimpan (POST /api/auth/sign-up/email).
        // Aturannya sama dengan saat data diri diubah, supaya nama dan nomor HP tidak bisa
        // diisi sembarangan lewat form daftar.
        before: async (data, ctx) => {
          if (ctx?.path === '/sign-up/email' && data.image) {
            throw new APIError('BAD_REQUEST', { message: 'Foto profil belum bisa dipasang.' })
          }
          return { data: checkProfileFields(data) }
        },
      },
      update: {
        // Dijalankan sebelum data akun diubah, termasuk dari halaman Data Diri (POST /api/auth/update-user).
        before: async (data, ctx) => {
          // Foto profil belum dipakai. Ditolak dari form, supaya orang tidak memasang alamat gambar sembarangan.
          if (ctx?.path === '/update-user' && data.image !== undefined) {
            throw new APIError('BAD_REQUEST', { message: 'Foto profil belum bisa diubah.' })
          }
          return { data: checkProfileFields(data) }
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
