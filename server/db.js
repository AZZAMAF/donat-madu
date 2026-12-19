import 'dotenv/config' // Membaca file .env. Harus paling atas supaya DATABASE_URL sudah ada saat dipakai.
import pg from 'pg'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diisi. Salin .env.example menjadi .env dulu.')
}

// Pool = kumpulan koneksi yang dipakai bergantian.
// Membuka koneksi baru di setiap request itu lambat, jadi koneksinya dipakai ulang.
// Kolom DATE (contoh: vouchers.valid_until) dibaca sebagai teks '2026-12-31', bukan Date.
// Kalau dibaca sebagai Date, tanggalnya bisa bergeser sehari karena zona waktu server.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value)

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

// Dipanggil kalau koneksi yang sedang menganggur terputus, misalnya PostgreSQL di-restart.
// Tanpa ini, error-nya membuat seluruh server mati.
pool.on('error', (error) => {
  console.error('Koneksi database terputus:', error.message)
})

export default pool
