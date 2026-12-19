// Tes alur pembeli di browser sungguhan: checkout, bayar online, pesan COD, batalkan, dan ubah data diri.
// Server tes (port 3099) dan Vite (port 5198) dinyalakan sendiri oleh tes ini.
// Butuh Google Chrome atau Chromium. Kalau tidak ada, tes dilewati (skip), bukan gagal.
// Lokasi browser bisa diatur lewat CHROME_PATH. Jalankan fitur ini saja: scripts/cek.sh ui-pembeli
//
// Tes hanya memakai akun pembeli buatannya sendiri. Pesanan akun itu dihapus lagi di cleanup().
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

// Port lain dari ui-admin.test.js (5199), supaya dua tes browser tidak berebut port.
const VITE_PORT = 5198
const APP_URL = `http://localhost:${VITE_PORT}`
// Server tes harus menerima request dari alamat Vite ini (CORS, Better Auth, dan alamat halaman bayar).
// Diisi sebelum helpers dimuat, karena startServer menyalin process.env ke server.
process.env.CLIENT_URL = APP_URL
const { BASE_URL, cleanup, createUser, pool, request, startServer, waitForEmail } = await import('./helpers.js')

const CLIENT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'client')
const CHROME_PATH = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium-browser', '/usr/bin/chromium']
  .find((file) => file && fs.existsSync(file))

let vite
let browser
let page
let buyer
let product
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

  buyer = await createUser('UI Pembeli')
  const menu = await request('GET', '/api/menu')
  product = menu.body.items[0]

  browser = await chromium.launch({ executablePath: CHROME_PATH })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  // Cookie login pembeli dari createUser dipasang langsung, jadi tidak perlu mengisi form masuk.
  await context.addCookies(buyer.cookie.split('; ').map((pair) => {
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

// Memasukkan satu donat ke keranjang, lalu mengisi form checkout dan menekan "Pesan Sekarang".
// paymentLabel: tulisan pilihan pembayaran di layar, contoh 'Transfer bank'.
async function checkout(paymentLabel) {
  await page.goto(`${APP_URL}/menu/${product.id}`)
  await page.getByRole('button', { name: 'Tambah ke Keranjang' }).click()
  await page.goto(APP_URL + '/checkout')
  await page.getByLabel('Nama lengkap').fill('UI Pembeli')
  await page.getByLabel('Nomor WhatsApp').fill('081234567890')
  await page.getByLabel('Ambil di toko').check()
  await page.getByLabel(paymentLabel).check()
  await page.getByRole('button', { name: 'Pesan Sekarang' }).click()
}

// Nomor pesanan dari alamat halaman sukses, contoh /pesanan-berhasil/MD-123 menjadi MD-123.
async function waitForOrderPage() {
  await page.waitForURL(/\/pesanan-berhasil\//)
  return decodeURIComponent(page.url().split('/pesanan-berhasil/')[1])
}

test('checkout transfer membuka halaman bayar, lalu pesanan menjadi lunas', { skip }, async () => {
  await checkout('Transfer bank')
  await page.waitForURL(/\/bayar\//)
  await page.getByRole('button', { name: 'Bayar (simulasi berhasil)' }).click()

  const orderCode = await waitForOrderPage()
  await page.getByText('Pembayaranmu sudah kami terima').waitFor()
  const saved = await pool.query('SELECT status, user_id FROM orders WHERE order_code = $1', [orderCode])
  assert.deepEqual(saved.rows[0], { status: 'paid', user_id: buyer.id })
})

test('checkout COD langsung ke halaman sukses, lalu bisa dibatalkan dari profil', { skip }, async () => {
  await checkout('Bayar di tempat (COD)')
  const orderCode = await waitForOrderPage()
  await page.getByRole('heading', { name: 'Pesanan Berhasil!' }).waitFor()

  await page.goto(APP_URL + '/profil')
  await page.getByRole('button', { name: new RegExp(orderCode) }).click()
  await page.getByRole('button', { name: 'Batalkan pesanan' }).click()
  await page.getByRole('button', { name: 'Ya, batalkan' }).click()
  await page.getByText(`Pesanan ${orderCode} dibatalkan`).waitFor()

  const saved = await pool.query('SELECT status, fulfillment_status FROM orders WHERE order_code = $1', [orderCode])
  assert.deepEqual(saved.rows[0], { status: 'cancelled', fulfillment_status: 'dibatalkan' })
})

test('pesanan lunas tidak punya tombol batal di profil', { skip }, async () => {
  const paid = await pool.query("SELECT order_code FROM orders WHERE user_id = $1 AND status = 'paid'", [buyer.id])
  const orderCode = paid.rows[0].order_code
  await page.goto(APP_URL + '/profil')
  await page.getByRole('button', { name: new RegExp(orderCode) }).click()
  await page.getByRole('link', { name: 'Detail pesanan' }).waitFor()
  assert.equal(await page.getByRole('button', { name: 'Batalkan pesanan' }).count(), 0)
})

test('data diri bisa diubah dan tersimpan di database', { skip }, async () => {
  await page.goto(APP_URL + '/profil#akun')
  await page.getByLabel('Nama lengkap').fill('UI Pembeli Baru')
  await page.getByRole('button', { name: 'Simpan Perubahan' }).click()
  await page.getByText('Data diri disimpan').waitFor()

  const saved = await pool.query('SELECT name FROM "user" WHERE id = $1', [buyer.id])
  assert.equal(saved.rows[0].name, 'UI Pembeli Baru')
})

test('lupa password: link dari email membuka halaman reset, lalu password baru bisa dipakai masuk', { skip }, async () => {
  // Akun dan browser terpisah, karena reset password mengeluarkan semua session akun itu.
  const forgetful = await createUser('UI Lupa Password')
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const guest = await context.newPage()
  guest.on('pageerror', (error) => browserErrors.push(error.message))

  await guest.goto(APP_URL + '/login')
  await guest.getByRole('link', { name: 'Lupa password?' }).click()
  await guest.getByLabel('Email').fill(forgetful.email)
  await guest.getByRole('button', { name: 'Kirim link reset' }).click()
  await guest.getByRole('status').filter({ hasText: 'link untuk membuat password baru' }).waitFor()

  // Link di email mengarah ke server, lalu server mengarahkan ke /reset-password?token=... di website.
  const email = await waitForEmail(forgetful.email, 'Reset password')
  await guest.goto(email.text.match(/https?:\/\/\S+/)[0])
  await guest.waitForURL(/\/reset-password\?token=/)
  await guest.getByLabel('Password baru', { exact: true }).fill('password-baru-ui-123')
  await guest.getByLabel('Ulangi password baru').fill('password-baru-ui-123')
  await guest.getByRole('button', { name: 'Simpan password baru' }).click()
  await guest.waitForURL(/\/login$/)

  await guest.getByLabel('Email').fill(forgetful.email)
  await guest.getByLabel('Password', { exact: true }).fill('password-baru-ui-123')
  await guest.getByRole('button', { name: 'Masuk', exact: true }).click()
  await guest.waitForURL(/\/profil/)
  // Akun buatan createUser belum diverifikasi, jadi pemberitahuannya muncul.
  await guest.getByText('belum diverifikasi').waitFor()
  await context.close()
})

test('keranjang tamu digabung ke akun saat masuk, terbaca di browser lain, dan kosong setelah keluar', { skip }, async () => {
  const shopper = await createUser('UI Keranjang Akun')
  const second = browser ? await browser.newContext({ viewport: { width: 1280, height: 900 } }) : null
  const guestContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  try {
    // 1. Belum masuk: donat masuk keranjang browser.
    const guest = await guestContext.newPage()
    guest.on('pageerror', (error) => browserErrors.push(error.message))
    await guest.goto(`${APP_URL}/menu/${product.id}`)
    await guest.getByRole('button', { name: `Tambah ${product.name}` }).click()
    await guest.getByRole('button', { name: `Tambah ${product.name}` }).click()
    await guest.getByRole('button', { name: 'Tambah ke Keranjang' }).click()

    // 2. Masuk lewat form: isi keranjang browser tersimpan ke akun.
    await guest.goto(APP_URL + '/login')
    await guest.getByLabel('Email').fill(shopper.email)
    await guest.getByLabel('Password', { exact: true }).fill('rahasia-tes-123')
    await guest.getByRole('button', { name: 'Masuk', exact: true }).click()
    await guest.waitForURL(/\/profil/)
    let saved = null
    for (let i = 0; i < 30 && !saved; i++) {
      const result = await pool.query('SELECT quantity FROM cart_items WHERE user_id = $1 AND menu_item_id = $2', [shopper.id, product.id])
      saved = result.rows[0]
      if (!saved) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    assert.equal(saved?.quantity, 3)

    // 3. Browser lain dengan akun yang sama melihat keranjang yang sama.
    await second.addCookies(shopper.cookie.split('; ').map((pair) => {
      const index = pair.indexOf('=')
      return { name: pair.slice(0, index), value: pair.slice(index + 1), domain: 'localhost', path: '/' }
    }))
    const otherPage = await second.newPage()
    await otherPage.goto(APP_URL + '/keranjang')
    await otherPage.getByText(product.name).first().waitFor()

    // 4. Refresh tidak menggandakan jumlahnya.
    await guest.reload()
    await guest.waitForTimeout(1000)
    const afterReload = await pool.query('SELECT quantity FROM cart_items WHERE user_id = $1 AND menu_item_id = $2', [shopper.id, product.id])
    assert.equal(afterReload.rows[0].quantity, 3)

    // 5. Keluar: keranjang di browser kosong, tapi keranjang akun tetap ada.
    await guest.getByRole('button', { name: 'Keluar' }).first().click()
    await guest.waitForFunction(() => localStorage.getItem('madu_donat_cart') === '[]')
    const kept = await pool.query('SELECT quantity FROM cart_items WHERE user_id = $1', [shopper.id])
    assert.equal(kept.rowCount, 1)
  } finally {
    await guestContext.close()
    await second?.close()
  }
})

test('pembeli dengan pesanan selesai menulis ulasan, lalu ulasannya tampil di halaman produk', { skip }, async () => {
  const order = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'UI Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: product.id, quantity: 1 }] },
  })
  await pool.query("UPDATE orders SET fulfillment_status = 'selesai' WHERE order_code = $1", [order.body.order.order_code])

  await page.goto(`${APP_URL}/menu/${product.id}`)
  await page.getByLabel('4 bintang').check({ force: true })
  await page.getByLabel('Ceritakan rasanya (boleh kosong)').fill('Madunya terasa, empuk.')
  await page.getByRole('button', { name: 'Kirim Ulasan' }).click()
  await page.getByText('Ulasan kamu').waitFor()
  const list = page.getByRole('listitem').filter({ hasText: 'Madunya terasa, empuk.' })
  await list.getByText('4 dari 5 bintang').waitFor()
  await list.getByText('UI', { exact: true }).waitFor()

  const saved = await pool.query('SELECT rating FROM reviews WHERE user_id = $1 AND menu_item_id = $2', [buyer.id, product.id])
  assert.equal(saved.rows[0].rating, 4)
})

test('pembeli menghapus akunnya dari tab Data Diri, lalu kembali ke beranda tanpa akun', { skip }, async () => {
  const leaving = await createUser('UI Hapus Akun')
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  try {
    await context.addCookies(leaving.cookie.split('; ').map((pair) => {
      const index = pair.indexOf('=')
      return { name: pair.slice(0, index), value: pair.slice(index + 1), domain: 'localhost', path: '/' }
    }))
    const tab = await context.newPage()
    tab.on('pageerror', (error) => browserErrors.push(error.message))
    await tab.goto(APP_URL + '/profil#akun')
    await tab.getByRole('button', { name: 'Hapus akun saya' }).click()
    await tab.getByLabel('Password', { exact: true }).fill('salah-sekali-123')
    await tab.getByRole('button', { name: 'Ya, hapus permanen' }).click()
    await tab.getByText('Password salah.').waitFor()
    await tab.getByLabel('Password', { exact: true }).fill('rahasia-tes-123')
    await tab.getByRole('button', { name: 'Ya, hapus permanen' }).click()
    await tab.waitForURL(APP_URL + '/')
    assert.equal((await pool.query('SELECT 1 FROM "user" WHERE id = $1', [leaving.id])).rowCount, 0)
  } finally {
    await context.close()
  }
})

test('tidak ada error di console browser', { skip }, () => {
  assert.deepEqual(browserErrors, [])
})
