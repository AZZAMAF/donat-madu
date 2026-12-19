// Tes hapus akun (POST /api/account/delete).
// Jalankan fitur ini saja: scripts/cek.sh hapus-akun
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let productId
// Pesanan yang dibuat tes ini. Setelah akunnya dihapus, pesanan tidak lagi terhubung ke akun,
// jadi cleanup() di helpers.js tidak ikut menghapusnya.
const orderCodes = []

async function placeOrder(user) {
  const response = await request('POST', '/api/orders', {
    user: user,
    body: { customerName: 'Sari Lengkap', customerPhone: '081234567890', deliveryMethod: 'ambil', paymentMethod: 'cod', note: 'tanpa gula', items: [{ id: productId, quantity: 1 }] },
  })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  orderCodes.push(response.body.order.order_code)
  return response.body.order.order_code
}

before(async () => {
  await startServer()
  admin = await createUser('Admin Hapus', 'admin')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Hapus Akun', description: '', price: 12000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  rememberMenuItem(created.body.id)
  productId = created.body.id
})
after(async () => {
  await pool.query('DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE order_code = ANY($1))', [orderCodes])
  await pool.query('DELETE FROM orders WHERE order_code = ANY($1)', [orderCodes])
  await cleanup()
})

describe('hapus akun', () => {
  test('alamat bawaan Better Auth ditutup, dan harus masuk dulu', async () => {
    const buyer = await createUser('Pembeli Jalur Lain')
    assert.equal((await request('POST', '/api/auth/delete-user', { user: buyer, body: {} })).status, 404)
    assert.equal((await request('POST', '/api/account/delete', { body: { password: 'x' } })).status, 401)
  })

  test('password wajib dan harus benar', async () => {
    const buyer = await createUser('Pembeli Password')
    assert.equal((await request('POST', '/api/account/delete', { user: buyer, body: {} })).status, 400)
    const wrong = await request('POST', '/api/account/delete', { user: buyer, body: { password: 'salah-sekali-123' } })
    assert.equal(wrong.status, 400)
    assert.equal(wrong.body.message, 'Password salah.')
    assert.equal((await pool.query('SELECT 1 FROM "user" WHERE id = $1', [buyer.id])).rowCount, 1)
  })

  test('akun admin tidak bisa dihapus', async () => {
    const response = await request('POST', '/api/account/delete', { user: admin, body: { password: 'rahasia-tes-123' } })
    assert.equal(response.status, 400)
    assert.match(response.body.message, /admin/)
  })

  test('pesanan yang masih berjalan menahan penghapusan', async () => {
    const buyer = await createUser('Pembeli Berjalan')
    await placeOrder(buyer)
    const response = await request('POST', '/api/account/delete', { user: buyer, body: { password: 'rahasia-tes-123' } })
    assert.equal(response.status, 400)
    assert.match(response.body.message, /pesanan yang berjalan/)
    assert.equal((await pool.query('SELECT 1 FROM "user" WHERE id = $1', [buyer.id])).rowCount, 1)
  })

  test('akun terhapus: data pribadi pesanan lama dikosongkan, total tetap, dan session tidak berlaku lagi', async () => {
    const buyer = await createUser('Pembeli Pergi')
    const code = await placeOrder(buyer)
    await pool.query("UPDATE orders SET fulfillment_status = 'selesai' WHERE order_code = $1", [code])
    await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: productId, qty: 2 }] } })
    await request('PUT', `/api/menu/${productId}/my-review`, { user: buyer, body: { rating: 5, comment: 'enak' } })

    const response = await request('POST', '/api/account/delete', { user: buyer, body: { password: 'rahasia-tes-123' } })
    assert.equal(response.status, 200, JSON.stringify(response.body))

    assert.equal((await pool.query('SELECT 1 FROM "user" WHERE id = $1', [buyer.id])).rowCount, 0)
    const order = (await pool.query('SELECT * FROM orders WHERE order_code = $1', [code])).rows[0]
    assert.equal(order.user_id, null)
    assert.equal(order.customer_name, 'Akun dihapus')
    assert.equal(order.customer_phone, '')
    assert.equal(order.note, '')
    assert.equal(order.total, 12000)
    assert.equal((await pool.query('SELECT 1 FROM cart_items WHERE user_id = $1', [buyer.id])).rowCount, 0)
    assert.equal((await pool.query('SELECT 1 FROM reviews WHERE user_id = $1', [buyer.id])).rowCount, 0)
    assert.equal((await request('GET', '/api/my-orders', { user: buyer })).status, 401)
  })

  test('akun tanpa password (Google) harus baru masuk', async () => {
    const buyer = await createUser('Pembeli Google')
    await pool.query('DELETE FROM account WHERE "userId" = $1', [buyer.id])
    await pool.query('INSERT INTO account ("accountId", "providerId", "userId", "createdAt", "updatedAt") VALUES ($1, \'google\', $2, now(), now())', ['g-' + buyer.id, buyer.id])
    await pool.query('UPDATE session SET "createdAt" = now() - interval \'1 hour\' WHERE "userId" = $1', [buyer.id])
    const old = await request('POST', '/api/account/delete', { user: buyer, body: {} })
    assert.equal(old.status, 403)
    assert.match(old.body.message, /masuk lagi dengan Google/)

    await pool.query('UPDATE session SET "createdAt" = now() WHERE "userId" = $1', [buyer.id])
    const fresh = await request('POST', '/api/account/delete', { user: buyer, body: {} })
    assert.equal(fresh.status, 200, JSON.stringify(fresh.body))
  })
})
