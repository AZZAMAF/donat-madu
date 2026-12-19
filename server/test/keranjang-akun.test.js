// Tes keranjang dan wishlist yang tersimpan di akun (GET /api/saved-items, PUT /api/cart, PUT /api/wishlist).
// Jalankan fitur ini saja: scripts/cek.sh keranjang-akun
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let other
let productA
let productB

before(async () => {
  await startServer()
  admin = await createUser('Admin Keranjang', 'admin')
  buyer = await createUser('Pembeli Keranjang')
  other = await createUser('Pembeli Lain')
  const menu = await request('GET', '/api/menu')
  const category = menu.body.categories[1]
  const ids = []
  for (const name of ['Donat Keranjang A', 'Donat Keranjang B']) {
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: name, description: '', price: 12000, category: category, image: '/images/menu-1.jpg' },
    })
    rememberMenuItem(created.body.id)
    ids.push(created.body.id)
  }
  ;[productA, productB] = ids
})
after(cleanup)

describe('keranjang dan wishlist di akun', () => {
  test('harus masuk dulu', async () => {
    assert.equal((await request('GET', '/api/saved-items')).status, 401)
    assert.equal((await request('PUT', '/api/cart', { body: { items: [] } })).status, 401)
  })

  test('keranjang dan wishlist tersimpan, lalu terbaca lagi', async () => {
    const cart = await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: productA, qty: 3 }, { id: productB, qty: 1 }] } })
    assert.equal(cart.status, 200, JSON.stringify(cart.body))
    const wishlist = await request('PUT', '/api/wishlist', { user: buyer, body: { ids: [productB] } })
    assert.equal(wishlist.status, 200, JSON.stringify(wishlist.body))

    const saved = await request('GET', '/api/saved-items', { user: buyer })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.body.cart.sort((a, b) => a.id - b.id), [{ id: productA, qty: 3 }, { id: productB, qty: 1 }].sort((a, b) => a.id - b.id))
    assert.deepEqual(saved.body.wishlist, [productB])
  })

  test('PUT mengganti seluruh isi, jadi donat yang dihapus dari keranjang ikut hilang', async () => {
    await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: productA, qty: 2 }, { id: productB, qty: 2 }] } })
    await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: productB, qty: 5 }] } })
    const saved = await request('GET', '/api/saved-items', { user: buyer })
    assert.deepEqual(saved.body.cart, [{ id: productB, qty: 5 }])
  })

  test('keranjang akun lain tidak ikut terbaca', async () => {
    await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: productA, qty: 4 }] } })
    const saved = await request('GET', '/api/saved-items', { user: other })
    assert.deepEqual(saved.body.cart, [])
    assert.deepEqual(saved.body.wishlist, [])
  })

  test('donat yang sudah dihapus admin tidak ikut terbaca', async () => {
    const menu = await request('GET', '/api/menu')
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: 'Donat Akan Dihapus', description: '', price: 12000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
    })
    rememberMenuItem(created.body.id)
    await request('PUT', '/api/cart', { user: buyer, body: { items: [{ id: created.body.id, qty: 1 }, { id: productA, qty: 1 }] } })
    await request('PUT', '/api/wishlist', { user: buyer, body: { ids: [created.body.id] } })
    await request('DELETE', `/api/admin/menu/${created.body.id}`, { user: admin })
    const saved = await request('GET', '/api/saved-items', { user: buyer })
    assert.deepEqual(saved.body.cart, [{ id: productA, qty: 1 }])
    assert.deepEqual(saved.body.wishlist, [])
  })

  test('isi yang tidak valid ditolak', async () => {
    const bad = [
      { items: 'bukan daftar' },
      { items: [{ id: productA, qty: 0 }] },
      { items: [{ id: productA, qty: 100 }] },
      { items: [{ id: productA, qty: 1.5 }] },
      { items: [{ id: 'satu', qty: 1 }] },
      { items: [{ id: productA, qty: 1 }, { id: productA, qty: 2 }] },
      { items: [{ id: 999999999, qty: 1 }] },
    ]
    for (const body of bad) {
      const response = await request('PUT', '/api/cart', { user: buyer, body: body })
      assert.equal(response.status, 400, JSON.stringify(body))
    }
    assert.equal((await request('PUT', '/api/wishlist', { user: buyer, body: { ids: [productA, productA] } })).status, 400)
  })

  test('keranjang kosong boleh disimpan', async () => {
    const response = await request('PUT', '/api/cart', { user: buyer, body: { items: [] } })
    assert.equal(response.status, 200)
    assert.deepEqual((await request('GET', '/api/saved-items', { user: buyer })).body.cart, [])
  })
})
