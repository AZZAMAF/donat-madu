// Tes tampilan dashboard admin di browser sungguhan: Ringkasan, kartu "Perlu diproses", pencarian,
// filter, dan ganti status. Server tes (port 3099) dan Vite (port 5199) dinyalakan sendiri oleh tes ini.
// Butuh Google Chrome atau Chromium. Kalau tidak ada, tes dilewati (skip), bukan gagal.
// Lokasi browser bisa diatur lewat CHROME_PATH. Jalankan fitur ini saja: scripts/cek.sh ui-admin
//
// Tes hanya mengubah pesanan yang dibuatnya sendiri, supaya data lain di database tes tidak berubah.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const VITE_PORT = 5199
const APP_URL = `http://localhost:${VITE_PORT}`
// Server tes harus menerima request dari alamat Vite ini (CORS dan Better Auth). Diisi sebelum helpers dimuat,
// karena startServer menyalin process.env ke server.
process.env.CLIENT_URL = APP_URL
const { BASE_URL, cleanup, createUser, pool, request, startServer } = await import('./helpers.js')

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client')
const CHROME_PATH = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium']
  .find((file) => file && fs.existsSync(file))

let vite
let browser
let page
let admin
let orderCode
const NAME = 'UiAdmin' + Date.now()
// Error dari console browser. Harus kosong di akhir tes.
const browserErrors = []

// Menunggu sampai alamat url bisa dibuka, paling lama 20 detik.
async function waitForUrl(url) {
  for (let i = 0; i < 100; i++) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Belum menyala, coba lagi.
    }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('Tidak bisa membuka ' + url)
}

before(async () => {
  if (!CHROME_PATH) return
  await startServer()
  // Vite dijalankan langsung lewat node (bukan npx), supaya proses yang dihentikan di akhir memang Vite-nya.
  vite = spawn(process.execPath, [path.join(CLIENT_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(VITE_PORT), '--strictPort'], {
    cwd: CLIENT_DIR,
    env: { ...process.env, VITE_API_URL: BASE_URL },
    stdio: 'ignore',
  })
  await waitForUrl(APP_URL)

  admin = await createUser('UI Admin', 'admin')
  const buyer = await createUser('UI Pembeli')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: NAME, customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: menu.body.items[0].id, quantity: 1 }] },
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  orderCode = created.body.order.order_code

  browser = await chromium.launch({ executablePath: CHROME_PATH })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  // Cookie login admin dari createUser dipasang langsung, jadi tidak perlu mengisi form masuk.
  await context.addCookies(admin.cookie.split('; ').map((pair) => {
    const index = pair.indexOf('=')
    return { name: pair.slice(0, index), value: pair.slice(index + 1), domain: 'localhost', path: '/' }
  }))
  page = await context.newPage()
  page.on('console', (message) => { if (message.type() === 'error') browserErrors.push(message.text()) })
  page.on('pageerror', (error) => browserErrors.push(error.message))
})

after(async () => {
  await browser?.close()
  vite?.kill()
  await cleanup()
})

const skip = CHROME_PATH ? false : 'Chrome atau Chromium tidak ditemukan (atur CHROME_PATH)'

test('ringkasan tampil dan rentang hari ini menghitung pesanan baru', { skip }, async () => {
  await page.goto(APP_URL + '/admin')
  await page.getByRole('button', { name: 'Hari ini' }).click()
  const card = page.getByText('Total pesanan').locator('..')
  // Paling tidak ada satu pesanan hari ini: pesanan yang dibuat tes ini.
  await page.waitForFunction((element) => Number(element.innerText.replace(/\D/g, '')) >= 1, await card.elementHandle())
})

test('kartu "Perlu diproses" membuka tab Pesanan dengan filter itu', { skip }, async () => {
  await page.getByRole('button', { name: /Perlu diproses/ }).first().click()
  const filter = page.getByRole('button', { name: /^Perlu diproses \(/ })
  await filter.waitFor()
  assert.equal(await filter.getAttribute('aria-pressed'), 'true')
})

test('pencarian menemukan pesanan, lalu statusnya bisa diubah', { skip }, async () => {
  // Kembali ke filter Semua lewat tombol tab, lalu cari pesanan tes.
  await page.getByRole('tab', { name: 'Pesanan' }).click()
  await page.getByLabel('Cari pesanan').fill(NAME.toLowerCase())
  await page.getByRole('button', { name: 'Semua (1)' }).waitFor()
  assert.equal(await page.locator('ul > li').count(), 1)

  await page.getByLabel('Status ' + orderCode).selectOption('Diproses')
  await page.getByText(orderCode + ': Diproses').waitFor()
  // Daftar diambil ulang, jadi angka filter ikut berubah dan pencarian tidak hilang.
  await page.getByRole('button', { name: 'Diproses (1)' }).waitFor()
  assert.equal(await page.getByLabel('Cari pesanan').inputValue(), NAME.toLowerCase())
})

test('pencarian tanpa hasil menampilkan pesan', { skip }, async () => {
  await page.getByLabel('Cari pesanan').fill('tidak-ada-' + Date.now())
  await page.getByText(/Tidak ada pesanan yang cocok/).waitFor()
})

test('admin menambah voucher, lalu memperpanjangnya, dan voucher tampil di halaman Promo', { skip }, async () => {
  const code = 'UITES' + Date.now().toString().slice(-6)
  try {
    await page.goto(APP_URL + '/admin')
    await page.getByRole('tab', { name: 'Voucher' }).click()
    await page.getByRole('button', { name: 'Tambah Voucher' }).click()
    await page.getByLabel('Kode').fill(code)
    await page.getByLabel('Judul').fill('Voucher Tes Browser')
    await page.getByLabel('Diskon (%)').fill('10')
    await page.getByLabel('Potongan maksimal (Rp)').fill('5000')
    await page.getByLabel('Minimal belanja (Rp)').fill('20000')
    // Tanggal yang sudah lewat: voucher tersimpan, tapi tertulis Berakhir.
    await page.getByLabel('Berlaku sampai').fill('2020-01-01')
    await page.getByRole('button', { name: 'Simpan' }).click()
    const row = page.getByRole('row').filter({ hasText: code })
    await row.getByText('Berakhir').waitFor()

    // Diperpanjang lewat form edit.
    await row.getByRole('button', { name: `Edit voucher ${code}` }).click()
    await page.getByLabel('Berlaku sampai').fill('2099-12-31')
    await page.getByRole('button', { name: 'Simpan' }).click()
    await row.getByText('31 Desember 2099').waitFor()
    assert.equal(await row.getByText('Berakhir').count(), 0)

    await page.goto(APP_URL + '/promo')
    await page.getByText(code).first().waitFor()
  } finally {
    await pool.query('DELETE FROM vouchers WHERE code = $1', [code])
  }
})

test('tab Laporan menampilkan angka penjualan dan bisa mengunduh CSV', { skip }, async () => {
  await page.goto(APP_URL + '/admin')
  await page.getByRole('tab', { name: 'Laporan' }).click()
  await page.getByRole('button', { name: '30 hari' }).click()
  await page.getByText('Pendapatan per hari').waitFor()
  await page.getByText('Donat terjual').waitFor()
  if (process.env.SCREENSHOT_DIR) await page.screenshot({ path: process.env.SCREENSHOT_DIR + '/laporan.png', fullPage: true })
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Unduh CSV' }).click(),
  ])
  assert.match(download.suggestedFilename(), /^laporan-\d{4}-\d{2}-\d{2}-sampai-\d{4}-\d{2}-\d{2}\.csv$/)
})

test('tab Aktivitas menampilkan perubahan status yang tadi dilakukan admin', { skip }, async () => {
  await page.goto(APP_URL + '/admin')
  await page.getByRole('tab', { name: 'Aktivitas' }).click()
  await page.getByRole('cell', { name: /Ubah status pesanan/ }).first().waitFor()
  await page.getByLabel('Jenis').selectOption('voucher')
  // Daftar lama masih tampil sampai jawaban server datang, jadi tunggu baris pesanan hilang dulu.
  await page.getByRole('cell', { name: /Ubah status pesanan/ }).first().waitFor({ state: 'detached' })
  await page.getByRole('cell', { name: /Tambah voucher|Ubah voucher/ }).first().waitFor()
})

test('tidak ada error di console browser', { skip }, () => {
  assert.deepEqual(browserErrors, [])
})
