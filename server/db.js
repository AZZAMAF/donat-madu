import 'dotenv/config' // Membaca file .env. Harus paling atas supaya DATABASE_URL sudah ada saat dipakai.
import pg from 'pg'

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL belum diisi. Salin .env.example menjadi .env dulu.')
}

// Pool = kumpulan koneksi yang dipakai bergantian.
// Membuka koneksi baru di setiap request itu lambat, jadi koneksinya dipakai ulang.
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

export default pool
