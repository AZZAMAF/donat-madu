// Alat bantu untuk test/api.test.js.
// Tes memakai database donat_madu_test, BUKAN database dev, dan menjalankan server sungguhan di port 3099.
// Data yang dibuat tes (akun, pesanan, alamat, produk) dihapus lagi di cleanup(), jadi data lain di database tes aman.
import 'dotenv/config'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SERVER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = 3099
export const BASE_URL = 'http://localhost:' + PORT
// Better Auth hanya menerima request dari alamat website yang terdaftar (CLIENT_URL).
export const ORIGIN = process.env.CLIENT_URL || 'http://localhost:5173'

if (!process.env.TEST_DATABASE_URL && !process.env.DATABASE_URL) {
  throw new Error('Isi DATABASE_URL di .env, atau TEST_DATABASE_URL, sebelum menjalankan tes.')
}
// Alamat database tes. Kalau TEST_DATABASE_URL tidak diisi, nama database di DATABASE_URL diganti menjadi donat_madu_test.
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL.replace(/\/[^/?]+(\?|$)/, '/donat_madu_test$1')
// Pengaman: tes menghapus data, jadi tidak boleh jalan di database yang namanya tidak berakhiran _test.
if (!/\/[^/?]+_test(\?|$)/.test(TEST_DATABASE_URL)) {
  throw new Error('Tes hanya boleh memakai database yang namanya berakhiran _test.')
}
// Harus diisi SEBELUM db.js dan auth.js dimuat, supaya keduanya memakai database tes.
process.env.DATABASE_URL = TEST_DATABASE_URL

const { default: pool } = await import('../db.js')
const { auth } = await import('../auth.js')
export { pool }

// Menambah kolom, tabel, dan index baru kalau database tes dibuat sebelum file-file add-*.sql ada.
async function migrate() {
  const columnResult = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'fulfillment_status'")
  if (columnResult.rowCount === 0) {
    await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-admin.sql'), 'utf8'))
  }
  const tableResult = await pool.query("SELECT to_regclass('addresses') AS name")
  if (!tableResult.rows[0].name) {
    await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-addresses.sql'), 'utf8'))
  }
  const refundResult = await pool.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'orders' AND column_name = 'refund_status'")
  if (refundResult.rowCount === 0) {
    await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-refund.sql'), 'utf8'))
  }
  // add-rate-limit.sql aman dijalankan berkali-kali. Hitungan lama dihapus, supaya tes sebelumnya tidak ikut terhitung.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-rate-limit.sql'), 'utf8'))
  await pool.query('DELETE FROM rate_limits')
  await pool.query('DELETE FROM "rateLimit"')
  // add-reviews.sql aman dijalankan berkali-kali.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-reviews.sql'), 'utf8'))
  // add-saved-items.sql aman dijalankan berkali-kali.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-saved-items.sql'), 'utf8'))
  // add-vouchers.sql aman dijalankan berkali-kali, dan mengisi voucher bawaan.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-vouchers.sql'), 'utf8'))
  // add-stock.sql aman dijalankan berkali-kali. Trigger pengembali stok juga dibuat di file ini.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-stock.sql'), 'utf8'))
  // add-indexes.sql aman dijalankan berkali-kali, jadi selalu dijalankan.
  await pool.query(fs.readFileSync(path.join(SERVER_DIR, 'add-indexes.sql'), 'utf8'))
}

let serverProcess = null

// Email yang "dikirim" server tes. Satu isi: { to, subject, text }.
const sentEmails = []

// Menunggu email untuk alamat to yang subjeknya mengandung subjectPart, paling lama 5 detik.
// Hasilnya email itu, atau error kalau tidak datang.
export async function waitForEmail(to, subjectPart) {
  for (let i = 0; i < 50; i++) {
    const found = sentEmails.find((email) => email.to === to && email.subject.includes(subjectPart))
    if (found) return found
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`Email "${subjectPart}" untuk ${to} tidak datang.`)
}

// Jumlah email untuk alamat to sejauh ini.
export function countEmails(to) {
  return sentEmails.filter((email) => email.to === to).length
}

// Menjalankan server.js dengan database tes, lalu menunggu sampai siap menerima request.
// extraEnv: isi .env tambahan untuk satu file tes, contohnya PAYMENT_GATEWAY=midtrans.
export async function startServer(extraEnv = {}) {
  await migrate()
  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: SERVER_DIR,
    env: {
      ...process.env, PORT: String(PORT), DATABASE_URL: TEST_DATABASE_URL, BETTER_AUTH_URL: BASE_URL,
      // Tes membuat puluhan pesanan dari satu IP dalam beberapa detik, jadi batas request dinaikkan.
      ORDER_RATE_LIMIT: '100000', WRITE_RATE_LIMIT: '100000',
      // Email tes tidak boleh terkirim sungguhan, walaupun SMTP diisi di .env.
      SMTP_HOST: '',
      // Login Google mati, kecuali file tes menyalakannya lewat extraEnv.
      GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  // Error server ikut dicetak, supaya penyebab tes yang gagal kelihatan.
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk))
  // Email mode dev dicetak server ke stdout. Disimpan di sini supaya tes bisa membacanya (lihat waitForEmail).
  // Satu chunk bisa berhenti di tengah baris, jadi sisa baris terakhir disimpan dulu sampai baris itu lengkap.
  let unfinishedLine = ''
  serverProcess.stdout.on('data', (chunk) => {
    const lines = (unfinishedLine + String(chunk)).split('\n')
    unfinishedLine = lines.pop()
    for (const line of lines) {
      if (line.startsWith('[EMAIL] ')) sentEmails.push(JSON.parse(line.slice('[EMAIL] '.length)))
    }
  })
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server tidak menyala dalam 10 detik.')), 10000)
    serverProcess.stdout.on('data', (chunk) => {
      if (String(chunk).includes('Server jalan')) {
        clearTimeout(timer)
        resolve()
      }
    })
    serverProcess.on('exit', (code) => reject(new Error('Server berhenti dengan kode ' + code)))
  })
}

// Id semua data yang dibuat tes, supaya bisa dihapus di cleanup().
const createdUserIds = []
const createdMenuIds = []

export function rememberMenuItem(id) {
  createdMenuIds.push(id)
}

// Membuat akun dan langsung login. Dipanggil di dalam proses tes (bukan lewat HTTP),
// supaya tidak terkena batas 3 kali daftar atau masuk per 10 detik.
// Hasilnya { id, email, cookie }. cookie dipakai sebagai header Cookie di request().
export async function createUser(name, role = 'customer') {
  const email = `tes-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`
  const password = 'rahasia-tes-123'
  await auth.api.signUpEmail({ body: { name: name, email: email, password: password } })
  const userResult = await pool.query('SELECT id FROM "user" WHERE email = $1', [email])
  const id = userResult.rows[0].id
  createdUserIds.push(id)
  if (role === 'admin') {
    await pool.query('UPDATE "user" SET role = $1 WHERE id = $2', ['admin', id])
  }
  const { headers } = await auth.api.signInEmail({ body: { email: email, password: password }, returnHeaders: true })
  // Hanya bagian "nama=nilai" dari setiap cookie yang dikirim balik ke server.
  const cookie = headers.getSetCookie().map((line) => line.split(';')[0]).join('; ')
  return { id, email, cookie }
}

// Mengirim request ke server tes. Hasilnya { status, body }.
export async function request(method, urlPath, { user, body } = {}) {
  const headers = { Origin: ORIGIN }
  if (user) headers.Cookie = user.cookie
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const response = await fetch(BASE_URL + urlPath, {
    method: method,
    headers: headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : null }
}

// Menghapus semua data buatan tes, mematikan server, dan menutup koneksi database.
export async function cleanup() {
  try {
    if (createdUserIds.length > 0) {
      const orderResult = await pool.query('SELECT id, order_code FROM orders WHERE user_id = ANY($1)', [createdUserIds])
      const orderIds = orderResult.rows.map((row) => row.id)
      const orderCodes = orderResult.rows.map((row) => row.order_code)
      await pool.query('DELETE FROM order_items WHERE order_id = ANY($1)', [orderIds])
      await pool.query('DELETE FROM fake_payments WHERE order_code = ANY($1)', [orderCodes])
      await pool.query('DELETE FROM orders WHERE id = ANY($1)', [orderIds])
      // Alamat ikut terhapus bersama akunnya (ON DELETE CASCADE).
      await pool.query('DELETE FROM session WHERE "userId" = ANY($1)', [createdUserIds])
      await pool.query('DELETE FROM account WHERE "userId" = ANY($1)', [createdUserIds])
      await pool.query('DELETE FROM "user" WHERE id = ANY($1)', [createdUserIds])
    }
    if (createdMenuIds.length > 0) {
      await pool.query('DELETE FROM menu_items WHERE id = ANY($1)', [createdMenuIds])
    }
  } finally {
    if (serverProcess) serverProcess.kill()
    await pool.end()
  }
}
