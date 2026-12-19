// Tes stok produk: stok berkurang saat pesanan dibuat, pesanan ditolak kalau stok kurang,
// dan stok kembali saat pesanan dibatalkan sebelum donatnya jadi.
// Jalankan fitur ini saja: scripts/cek.sh stok
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let category

before(async () => {
  await startServer()
  admin = await createUser('Admin Stok', 'admin')
  buyer = await createUser('Pembeli Stok')
  const menu = await request('GET', '/api/menu')
  category = menu.body.categories[1]
})
after(cleanup)

// Membuat produk dengan stok tertentu (null artinya tidak dibatasi). Hasilnya id produk.
async function createProduct(stock) {
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Stok ' + Date.now(), description: '', price: 10000, category: category, image: '/images/menu-1.jpg', stock: stock },
  })
  assert.equal(created.status, 201, JSON.stringify(created.body))
  rememberMenuItem(created.body.id)
  return created.body.id
}

async function stockOf(productId) {
  const result = await pool.query('SELECT stock FROM menu_items WHERE id = $1', [productId])
  return result.rows[0].stock
}

function placeOrder(items, paymentMethod = 'cod') {
  return request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'Pembeli Stok', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: paymentMethod, items: items },
  })
}

describe('stok produk', () => {
  test('menu menampilkan stok, dan stok berkurang saat pesanan dibuat', async () => {
    const productId = await createProduct(5)
    const menu = await request('GET', '/api/menu')
    assert.equal(menu.body.items.find((item) => item.id === productId).stock, 5)

    const order = await placeOrder([{ id: productId, quantity: 3 }])
    assert.equal(order.status, 201, JSON.stringify(order.body))
    assert.equal(await stockOf(productId), 2)
  })

  test('pesanan ditolak kalau stok kurang, dan tidak ada stok produk lain yang ikut berkurang', async () => {
    const plenty = await createProduct(10)
    const few = await createProduct(2)
    const order = await placeOrder([{ id: plenty, quantity: 4 }, { id: few, quantity: 3 }])
    assert.equal(order.status, 400)
    assert.match(order.body.message, /tinggal 2/)
    assert.equal(await stockOf(plenty), 10)
    assert.equal(await stockOf(few), 2)
  })

  test('produk dengan stok 0 tidak bisa dipesan', async () => {
    const productId = await createProduct(0)
    const order = await placeOrder([{ id: productId, quantity: 1 }])
    assert.equal(order.status, 400)
    assert.match(order.body.message, /habis/)
  })

  test('produk tanpa stok (null) tidak dibatasi', async () => {
    const productId = await createProduct(null)
    const order = await placeOrder([{ id: productId, quantity: 99 }])
    assert.equal(order.status, 201)
    assert.equal(await stockOf(productId), null)
  })

  test('dua jenis donat yang sama di keranjang dihitung bersama', async () => {
    const productId = await createProduct(5)
    const order = await placeOrder([{ id: productId, quantity: 3 }, { id: productId, quantity: 3 }])
    assert.equal(order.status, 400)
    assert.equal(await stockOf(productId), 5)
  })

  test('pembeli membatalkan pesanan: stok kembali', async () => {
    const productId = await createProduct(5)
    const order = await placeOrder([{ id: productId, quantity: 2 }])
    const cancel = await request('POST', `/api/orders/${order.body.order.order_code}/cancel`, { user: buyer })
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body))
    assert.equal(await stockOf(productId), 5)
  })

  test('pesanan online yang kedaluwarsa: stok kembali', async () => {
    const productId = await createProduct(5)
    const order = await placeOrder([{ id: productId, quantity: 2 }], 'transfer')
    await pool.query("UPDATE orders SET created_at = now() - interval '25 hours' WHERE id = $1", [order.body.order.id])
    await request('GET', '/api/admin/orders', { user: admin })
    assert.equal(await stockOf(productId), 5)
  })

  test('pesanan selesai yang dibatalkan admin tidak mengembalikan stok, karena donatnya sudah diberikan', async () => {
    const productId = await createProduct(5)
    const order = await placeOrder([{ id: productId, quantity: 2 }])
    const code = order.body.order.order_code
    await request('PATCH', `/api/admin/orders/${code}/status`, { user: admin, body: { status: 'selesai' } })
    await request('PATCH', `/api/admin/orders/${code}/status`, { user: admin, body: { status: 'dibatalkan' } })
    assert.equal(await stockOf(productId), 3)
  })

  test('admin bisa mengubah stok, dan stok yang tidak valid ditolak', async () => {
    const productId = await createProduct(5)
    const base = { name: 'Donat Stok Ubah', description: '', price: 10000, category: category, image: '/images/menu-1.jpg' }
    const updated = await request('PUT', `/api/admin/menu/${productId}`, { user: admin, body: { ...base, stock: 20 } })
    assert.equal(updated.status, 200)
    assert.equal(await stockOf(productId), 20)
    const unlimited = await request('PUT', `/api/admin/menu/${productId}`, { user: admin, body: { ...base, stock: null } })
    assert.equal(unlimited.status, 200)
    assert.equal(await stockOf(productId), null)
    for (const bad of [-1, 1.5, '5', 100000]) {
      const rejected = await request('PUT', `/api/admin/menu/${productId}`, { user: admin, body: { ...base, stock: bad } })
      assert.equal(rejected.status, 400, 'stok ' + bad)
    }
  })
})
