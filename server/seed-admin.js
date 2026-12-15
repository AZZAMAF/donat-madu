// Membuat satu akun admin. Jalankan sekali dari folder server:
//   node seed-admin.js
// Email dan password dibaca dari .env supaya tidak tertulis di kode.
import { auth } from './auth.js'
import pool from './db.js'

const email = process.env.ADMIN_EMAIL
const password = process.env.ADMIN_PASSWORD

async function seedAdmin() {
  if (!email || !password) {
    throw new Error('ADMIN_EMAIL dan ADMIN_PASSWORD belum diisi di .env.')
  }

  // Cek dulu apakah emailnya sudah dipakai. Better Auth menyimpan email dalam huruf kecil.
  // "user" harus memakai tanda kutip karena user adalah kata khusus di PostgreSQL.
  const userResult = await pool.query('SELECT role FROM "user" WHERE email = $1', [email.toLowerCase()])
  const existingUser = userResult.rows[0]

  if (existingUser && existingUser.role === 'admin') {
    console.log('Akun admin sudah ada:', email)
    return
  }
  // Akun customer tidak dinaikkan menjadi admin, karena bisa saja dibuat orang lain
  // yang lebih dulu mendaftar memakai email ini.
  if (existingUser) {
    throw new Error('Email ini sudah dipakai akun customer. Pakai ADMIN_EMAIL yang lain.')
  }

  // Didaftarkan lewat Better Auth, bukan INSERT langsung, supaya password-nya ikut di-hash.
  await auth.api.signUpEmail({
    body: { name: 'Admin Madu Donut', email: email, password: password },
  })

  // Akun baru selalu menjadi 'customer' karena role dikunci di auth.js (input: false).
  // Jadi role admin hanya bisa diberikan langsung lewat database, seperti di sini.
  await pool.query('UPDATE "user" SET role = $1 WHERE email = $2', ['admin', email.toLowerCase()])
  console.log('Akun admin berhasil dibuat:', email)
}

try {
  await seedAdmin()
} catch (error) {
  console.error('Gagal membuat admin:', error.message)
  process.exitCode = 1
} finally {
  // Koneksi ditutup supaya script selesai dan tidak menggantung.
  await pool.end()
}
