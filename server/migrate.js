// Menyiapkan database: membuat semua tabel di database kosong, atau menambah yang belum ada di database lama.
// Aman dijalankan setiap kali server di-deploy. Jalankan dari folder server:
//   node migrate.js
// Dipakai juga oleh tes (test/helpers.js) dan oleh Docker sebelum server menyala.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url))

// File yang aman dijalankan berkali-kali, dijalankan setiap kali, berurutan.
const REPEATABLE_FILES = [
  'add-rate-limit.sql',
  'add-reviews.sql',
  'add-admin-logs.sql',
  'add-saved-items.sql',
  // Mengisi voucher bawaan, tanpa menimpa voucher yang sudah ada.
  'add-vouchers.sql',
  // Trigger pengembali stok juga dibuat di file ini.
  'add-stock.sql',
  'add-indexes.sql',
]

async function runFile(db, file) {
  await db.query(fs.readFileSync(path.join(SERVER_DIR, file), 'utf8'))
}

// Mengembalikan daftar file yang dijalankan, supaya bisa dicetak.
export async function runMigrations(db) {
  const done = []
  const run = async (file) => {
    await runFile(db, file)
    done.push(file)
  }

  // Database kosong: buat tabel login, tabel toko, dan isi menu awal.
  // Urutannya tidak boleh ditukar, karena orders terhubung ke tabel "user" dari auth-schema.sql.
  const menuTable = await db.query("SELECT to_regclass('menu_items') AS name")
  if (!menuTable.rows[0].name) {
    await run('auth-schema.sql')
    await run('schema.sql')
    await run('seed.sql')
  }

  // Database lama yang dibuat sebelum kolom atau tabel ini ada. File-file ini hanya boleh jalan sekali.
  const hasColumn = async (table, column) =>
    (await db.query('SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2', [table, column])).rowCount > 0
  if (!(await hasColumn('orders', 'fulfillment_status'))) await run('add-admin.sql')
  if (!(await db.query("SELECT to_regclass('addresses') AS name")).rows[0].name) await run('add-addresses.sql')
  if (!(await hasColumn('orders', 'refund_status'))) await run('add-refund.sql')

  for (const file of REPEATABLE_FILES) await run(file)
  return done
}

// Dijalankan langsung (node migrate.js), bukan di-import.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { default: pool } = await import('./db.js')
  try {
    const done = await runMigrations(pool)
    console.log('Database siap. File yang dijalankan:', done.join(', '))
  } catch (error) {
    console.error('Migrasi database gagal:', error)
    process.exitCode = 1
  } finally {
    await pool.end()
  }
}
