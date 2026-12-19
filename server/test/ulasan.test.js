// Tes ulasan dan rating donat (/api/menu/:id/reviews, /api/menu/:id/my-review, /api/admin/reviews).
// Jalankan fitur ini saja: scripts/cek.sh ulasan
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let stranger
let productId

// Membuat pesanan COD berisi donat tes, lalu menandainya selesai (atau status lain) langsung di database.
async function orderAndFinish(user, fulfillment = 'selesai') {
  const order = await request('POST', '/api/orders', {
    user: user,
    body: { customerName: 'Pembeli Ulasan', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: productId, quantity: 1 }] },
  })
  assert.equal(order.status, 201, JSON.stringify(order.body))
  await pool.query('UPDATE orders SET fulfillment_status = $1 WHERE order_code = $2', [fulfillment, order.body.order.order_code])
}

before(async () => {
  await startServer()
  admin = await createUser('Admin Ulasan', 'admin')
  buyer = await createUser('Sari Pembeli Setia')
  stranger = await createUser('Orang Lewat')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Ulasan', description: '', price: 12000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  rememberMenuItem(created.body.id)
  productId = created.body.id
})
after(cleanup)

describe('ulasan donat', () => {
  test('belum ada ulasan: rata-rata 0', async () => {
    const response = await request('GET', `/api/menu/${productId}/reviews`)
    assert.equal(response.status, 200)
    assert.deepEqual(response.body, { average: 0, count: 0, reviews: [] })
  })

  test('harus masuk untuk menulis ulasan', async () => {
    assert.equal((await request('PUT', `/api/menu/${productId}/my-review`, { body: { rating: 5 } })).status, 401)
  })

  test('pembeli yang pesanannya belum selesai tidak boleh mengulas', async () => {
    await orderAndFinish(stranger, 'dikirim')
    const mine = await request('GET', `/api/menu/${productId}/my-review`, { user: stranger })
    assert.equal(mine.body.canReview, false)
    const response = await request('PUT', `/api/menu/${productId}/my-review`, { user: stranger, body: { rating: 1 } })
    assert.equal(response.status, 403)
  })

  test('pembeli dengan pesanan selesai bisa menulis lalu mengubah ulasan, nama yang tampil hanya nama depan', async () => {
    await orderAndFinish(buyer)
    assert.equal((await request('GET', `/api/menu/${productId}/my-review`, { user: buyer })).body.canReview, true)
    const first = await request('PUT', `/api/menu/${productId}/my-review`, { user: buyer, body: { rating: 4, comment: '  Enak banget  ' } })
    assert.equal(first.status, 200, JSON.stringify(first.body))
    await request('PUT', `/api/menu/${productId}/my-review`, { user: buyer, body: { rating: 5, comment: 'Makin enak' } })

    const list = await request('GET', `/api/menu/${productId}/reviews`)
    assert.equal(list.body.count, 1)
    assert.equal(list.body.average, 5)
    assert.equal(list.body.reviews[0].name, 'Sari')
    assert.equal(list.body.reviews[0].comment, 'Makin enak')
    assert.equal(JSON.stringify(list.body).includes(buyer.email), false)

    const menu = await request('GET', '/api/menu')
    const item = menu.body.items.find((i) => i.id === productId)
    assert.equal(item.ratingAverage, 5)
    assert.equal(item.ratingCount, 1)
  })

  test('isi ulasan yang tidak valid ditolak', async () => {
    for (const body of [{ rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: '5' }, { rating: 5, comment: 'a'.repeat(501) }, { rating: 5, comment: 12 }]) {
      const response = await request('PUT', `/api/menu/${productId}/my-review`, { user: buyer, body: body })
      assert.equal(response.status, 400, JSON.stringify(body))
    }
    assert.equal((await request('GET', '/api/menu/abc/reviews')).status, 404)
  })

  test('admin menyembunyikan ulasan: hilang dari toko dan rating, tetap terlihat penulisnya', async () => {
    const adminList = await request('GET', '/api/admin/reviews', { user: admin })
    const review = adminList.body.reviews.find((r) => r.menuItemId === productId)
    assert.equal(review.email, buyer.email)
    assert.equal((await request('GET', '/api/admin/reviews', { user: buyer })).status, 403)

    assert.equal((await request('POST', `/api/admin/reviews/${review.id}/hide`, { user: admin })).status, 200)
    assert.equal((await request('GET', `/api/menu/${productId}/reviews`)).body.count, 0)
    const mine = await request('GET', `/api/menu/${productId}/my-review`, { user: buyer })
    assert.equal(mine.body.review.hidden, true)

    // Diedit setelah disembunyikan: tetap tersembunyi.
    await request('PUT', `/api/menu/${productId}/my-review`, { user: buyer, body: { rating: 5, comment: 'diedit' } })
    assert.equal((await request('GET', `/api/menu/${productId}/reviews`)).body.count, 0)

    assert.equal((await request('POST', `/api/admin/reviews/${review.id}/show`, { user: admin })).status, 200)
    assert.equal((await request('GET', `/api/menu/${productId}/reviews`)).body.count, 1)
    assert.equal((await request('POST', '/api/admin/reviews/999999999/hide', { user: admin })).status, 404)
  })

  test('penulis bisa menghapus ulasannya', async () => {
    assert.equal((await request('DELETE', `/api/menu/${productId}/my-review`, { user: buyer })).status, 200)
    assert.equal((await request('GET', `/api/menu/${productId}/reviews`)).body.count, 0)
    assert.equal((await request('GET', `/api/menu/${productId}/my-review`, { user: buyer })).body.review, null)
  })
})
