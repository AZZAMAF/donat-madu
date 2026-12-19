// Tes fitur yang mengirim email: lupa password, verifikasi email, dan kabar pesanan ke pembeli.
// Server tes berjalan dalam mode dev (SMTP_HOST kosong), jadi email hanya dicetak dan dibaca lewat waitForEmail.
// Jalankan fitur ini saja: scripts/cek.sh email
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { BASE_URL, cleanup, countEmails, createUser, pool, rememberMenuItem, request, startServer, waitForEmail } from './helpers.js'

let admin
let buyer
let productId

before(async () => {
  await startServer()
  admin = await createUser('Admin Email', 'admin')
  buyer = await createUser('Pembeli Email')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Email', description: '', price: 15000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  productId = created.body.id
  rememberMenuItem(productId)
})
after(cleanup)

// Link pertama di dalam teks email.
function findLink(text) {
  const match = text.match(/https?:\/\/\S+/)
  assert.ok(match, 'Email tidak berisi link: ' + text)
  return match[0]
}

describe('lupa password', () => {
  test('link reset dikirim ke email, lalu password baru bisa dipakai masuk', async () => {
    // Akun sendiri, karena reset password mengeluarkan semua session akun itu.
    const buyer = await createUser('Pembeli Lupa Password')
    const oldSession = await request('GET', '/api/auth/get-session', { user: buyer })
    assert.ok(oldSession.body, 'session awal harus ada')
    const asked = await request('POST', '/api/auth/request-password-reset', { body: { email: buyer.email, redirectTo: 'http://localhost:5173/reset-password' } })
    assert.equal(asked.status, 200, JSON.stringify(asked.body))

    const email = await waitForEmail(buyer.email, 'Reset password')
    // Link dari Better Auth: .../api/auth/reset-password/TOKEN?callbackURL=...
    const token = new URL(findLink(email.text)).pathname.split('/').pop()

    const reset = await request('POST', '/api/auth/reset-password', { body: { token: token, newPassword: 'password-baru-456' } })
    assert.equal(reset.status, 200, JSON.stringify(reset.body))

    const login = await request('POST', '/api/auth/sign-in/email', { body: { email: buyer.email, password: 'password-baru-456' } })
    assert.equal(login.status, 200)
    // Session lama ikut dihapus.
    const afterReset = await request('GET', '/api/auth/get-session', { user: buyer })
    assert.equal(afterReset.body, null)
    // Token hanya bisa dipakai sekali.
    const again = await request('POST', '/api/auth/reset-password', { body: { token: token, newPassword: 'password-lain-789' } })
    assert.equal(again.status, 400)
  })

  test('email yang tidak terdaftar tetap dijawab 200, tapi tidak ada email yang dikirim', async () => {
    const email = `tidak-terdaftar-${Date.now()}@example.test`
    const asked = await request('POST', '/api/auth/request-password-reset', { body: { email: email, redirectTo: 'http://localhost:5173/reset-password' } })
    assert.equal(asked.status, 200)
    await new Promise((resolve) => setTimeout(resolve, 500))
    assert.equal(countEmails(email), 0)
  })
})

describe('verifikasi email', () => {
  test('akun baru mendapat link verifikasi, dan link itu menandai email terverifikasi', async () => {
    const email = `verifikasi-${Date.now()}@example.test`
    const signUp = await request('POST', '/api/auth/sign-up/email', { body: { name: 'Pembeli Verifikasi', email: email, password: 'rahasia-tes-123' } })
    assert.equal(signUp.status, 200, JSON.stringify(signUp.body))

    const message = await waitForEmail(email, 'Verifikasi email')
    const link = new URL(findLink(message.text))
    const verify = await fetch(BASE_URL + link.pathname + link.search, { redirect: 'manual' })
    assert.ok(verify.status === 302 || verify.status === 200, 'status ' + verify.status)

    const after = await pool.query('SELECT "emailVerified" FROM "user" WHERE email = $1', [email])
    assert.equal(after.rows[0].emailVerified, true)
    await pool.query('DELETE FROM "user" WHERE email = $1', [email])
  })
})

describe('kabar pesanan', () => {
  // Membuat pesanan COD 1 donat untuk buyer.
  async function placeOrder() {
    const result = await request('POST', '/api/orders', {
      user: buyer,
      body: { customerName: 'Pembeli Email', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: productId, quantity: 1 }] },
    })
    assert.equal(result.status, 201, JSON.stringify(result.body))
    return result.body.order.order_code
  }

  test('pembeli mendapat email saat admin mengubah status pesanan', async () => {
    const orderCode = await placeOrder()
    await request('PATCH', `/api/admin/orders/${orderCode}/status`, { user: admin, body: { status: 'dikirim' } })
    const email = await waitForEmail(buyer.email, orderCode)
    assert.match(email.subject, /Dikirim/)
  })

  test('pembeli mendapat email saat pesanannya dibatalkan admin, termasuk kabar refund', async () => {
    const orderCode = await placeOrder()
    await request('PATCH', `/api/admin/orders/${orderCode}/status`, { user: admin, body: { status: 'selesai' } })
    await request('PATCH', `/api/admin/orders/${orderCode}/status`, { user: admin, body: { status: 'dibatalkan' } })
    const cancelled = await waitForEmail(buyer.email, orderCode + ' dibatalkan')
    assert.match(cancelled.text, /dikembalikan/)

    await request('POST', `/api/admin/orders/${orderCode}/refund`, { user: admin })
    await waitForEmail(buyer.email, orderCode + ': dana dikembalikan')
  })

  test('pesanan online yang kedaluwarsa dikabari lewat email', async () => {
    const result = await request('POST', '/api/orders', {
      user: buyer,
      body: { customerName: 'Pembeli Email', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'transfer', items: [{ id: productId, quantity: 1 }] },
    })
    const orderCode = result.body.order.order_code
    // Dibuat seolah-olah sudah lewat batas bayar, lalu admin membuka daftar pesanan (yang menjalankan pembersihan).
    await pool.query("UPDATE orders SET created_at = now() - interval '25 hours' WHERE order_code = $1", [orderCode])
    await request('GET', '/api/admin/orders?q=' + orderCode, { user: admin })
    const email = await waitForEmail(buyer.email, orderCode)
    assert.match(email.subject, /kedaluwarsa/i)
  })
})

test('di production tanpa SMTP, isi email (link reset password) tidak dicetak ke log', async () => {
  const { execFileSync } = await import('node:child_process')
  const output = execFileSync(process.execPath, ['--input-type=module', '-e',
    "const { sendEmail } = await import('./mailer.js'); await sendEmail({ to: 'a@example.test', subject: 'Reset', text: 'RAHASIA-LINK-123' })"],
  { cwd: new URL('..', import.meta.url), env: { ...process.env, NODE_ENV: 'production', SMTP_HOST: '' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  assert.equal(output.includes('RAHASIA-LINK-123'), false)
})
