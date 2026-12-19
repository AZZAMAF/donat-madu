// Tes fitur: pesanan online yang tidak dibayar dalam 24 jam, atau yang pembayarannya gagal, otomatis dibatalkan.
// Jalankan fitur ini saja dari folder project: scripts/cek.sh kedaluwarsa
//
// Waktu tidak bisa ditunggu 24 jam, jadi created_at pesanan dimundurkan langsung lewat database.
// Pembersihan dipicu dengan membuka daftar pesanan admin (GET /api/admin/orders).
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let productId

before(async () => {
  await startServer()
  admin = await createUser('Admin Kedaluwarsa', 'admin')
  buyer = await createUser('Pembeli Kedaluwarsa')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Kedaluwarsa', description: '', price: 10000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  productId = created.body.id
  rememberMenuItem(productId)
})

after(cleanup)

async function placeOrder(paymentMethod) {
  const result = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: paymentMethod, items: [{ id: productId, quantity: 1 }] },
  })
  assert.equal(result.status, 201, JSON.stringify(result.body))
  return result.body.order.order_code
}

// Memundurkan waktu pesanan (dan batas bayarnya, kalau link bayar sudah dibuka) sebanyak hours jam.
async function makeOlder(orderCode, hours) {
  await pool.query('UPDATE orders SET created_at = created_at - make_interval(hours => $2) WHERE order_code = $1', [orderCode, hours])
  await pool.query('UPDATE fake_payments SET expires_at = expires_at - make_interval(hours => $2) WHERE order_code = $1', [orderCode, hours])
}

async function openPayment(orderCode) {
  const pay = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
  assert.equal(pay.status, 200, JSON.stringify(pay.body))
  return pay.body.paymentUrl.split('/').pop()
}

// Memicu pembersihan, lalu membaca status pesanan dari database.
async function statusAfterSweep(orderCode) {
  const list = await request('GET', '/api/admin/orders', { user: admin })
  assert.equal(list.status, 200)
  const result = await pool.query('SELECT status, fulfillment_status FROM orders WHERE order_code = $1', [orderCode])
  return result.rows[0]
}

const CANCELLED_EXPIRED = { status: 'expired', fulfillment_status: 'dibatalkan' }

describe('pesanan kedaluwarsa', () => {
  test('pesanan online tanpa link bayar, lewat 24 jam, dibatalkan', async () => {
    const orderCode = await placeOrder('transfer')
    await makeOlder(orderCode, 25)
    assert.deepEqual(await statusAfterSweep(orderCode), CANCELLED_EXPIRED)
    // Link bayar tidak bisa dibuka lagi.
    const pay = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
    assert.equal(pay.status, 400)
  })

  test('pesanan online dengan link bayar, lewat 24 jam, dibatalkan dan tidak bisa dibayar', async () => {
    const orderCode = await placeOrder('qris')
    const paymentId = await openPayment(orderCode)
    await makeOlder(orderCode, 25)
    assert.deepEqual(await statusAfterSweep(orderCode), CANCELLED_EXPIRED)
    const simulate = await request('POST', `/api/payments/${paymentId}/simulate`, { user: buyer, body: { result: 'paid' } })
    assert.equal(simulate.status, 400)
  })

  test('batas bayar dihitung dari waktu pesanan dibuat, bukan dari waktu link dibuka', async () => {
    const orderCode = await placeOrder('transfer')
    // Pesanan berumur 23 jam, lalu link bayar baru dibuka: sisa waktunya harus sekitar 1 jam, bukan 24 jam.
    await makeOlder(orderCode, 23)
    await openPayment(orderCode)
    const result = await pool.query(
      'SELECT EXTRACT(EPOCH FROM (expires_at - now())) / 3600 AS hours_left FROM fake_payments WHERE order_code = $1',
      [orderCode]
    )
    const hoursLeft = Number(result.rows[0].hours_left)
    assert.ok(hoursLeft > 0.9 && hoursLeft < 1.1, 'sisa jam: ' + hoursLeft)
  })

  test('pesanan online yang belum 24 jam tidak disentuh', async () => {
    const orderCode = await placeOrder('transfer')
    await makeOlder(orderCode, 23)
    assert.deepEqual(await statusAfterSweep(orderCode), { status: 'pending', fulfillment_status: 'menunggu' })
  })

  test('pesanan COD lama tidak disentuh', async () => {
    const orderCode = await placeOrder('cod')
    await makeOlder(orderCode, 48)
    assert.deepEqual(await statusAfterSweep(orderCode), { status: 'pending', fulfillment_status: 'menunggu' })
  })

  test('pesanan lunas yang lama tidak disentuh', async () => {
    const orderCode = await placeOrder('qris')
    const paymentId = await openPayment(orderCode)
    await request('POST', `/api/payments/${paymentId}/simulate`, { user: buyer, body: { result: 'paid' } })
    await makeOlder(orderCode, 48)
    assert.deepEqual(await statusAfterSweep(orderCode), { status: 'paid', fulfillment_status: 'menunggu' })
  })

  test('pembayaran gagal langsung membatalkan pesanan', async () => {
    const orderCode = await placeOrder('transfer')
    const paymentId = await openPayment(orderCode)
    const simulate = await request('POST', `/api/payments/${paymentId}/simulate`, { user: buyer, body: { result: 'failed' } })
    assert.equal(simulate.status, 200)
    const result = await pool.query('SELECT status, fulfillment_status FROM orders WHERE order_code = $1', [orderCode])
    assert.deepEqual(result.rows[0], { status: 'failed', fulfillment_status: 'dibatalkan' })
  })

  test('pesanan lama yang sudah kedaluwarsa sebelum aturan ini ada ikut dibereskan', async () => {
    const orderCode = await placeOrder('transfer')
    // Meniru data lama: status bayar sudah expired, tapi status pesanan masih menunggu.
    await pool.query("UPDATE orders SET status = 'expired' WHERE order_code = $1", [orderCode])
    assert.deepEqual(await statusAfterSweep(orderCode), CANCELLED_EXPIRED)
  })

  test('cek pembayaran di halaman sukses memberi tahu pesanan tanpa link bayar sudah kedaluwarsa', async () => {
    const orderCode = await placeOrder('transfer')
    await makeOlder(orderCode, 25)
    const check = await request('POST', `/api/orders/${orderCode}/check-payment`, { user: buyer })
    assert.equal(check.status, 200)
    assert.equal(check.body.status, 'expired')
  })

  test('riwayat pembeli juga memicu pembersihan', async () => {
    const orderCode = await placeOrder('transfer')
    await makeOlder(orderCode, 25)
    const mine = await request('GET', '/api/my-orders', { user: buyer })
    const order = mine.body.orders.find((item) => item.order_code === orderCode)
    assert.equal(order.status, 'expired')
    assert.equal(order.fulfillment_status, 'dibatalkan')
  })
})
