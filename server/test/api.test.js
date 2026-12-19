// Tes aturan server lewat HTTP: admin, produk, status pesanan, pembayaran, alamat, dan data diri.
// Jalankan dari folder server: npm test
// Butuh database donat_madu_test yang sudah berisi tabel dan menu (lihat README, "Database untuk tes").
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { BASE_URL, cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let otherBuyer
let productId

before(async () => {
  await startServer()
  admin = await createUser('Admin Tes', 'admin')
  buyer = await createUser('Pembeli Tes')
  otherBuyer = await createUser('Pembeli Lain')

  // Semua tes pesanan memakai satu produk buatan tes, supaya menu asli tidak berubah.
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Tes', description: 'Dibuat oleh tes', price: 15000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  assert.equal(created.status, 201)
  productId = created.body.id
  rememberMenuItem(productId)
})

after(cleanup)

// Membuat pesanan 1 donat tes. paymentMethod: 'cod', 'transfer', atau 'qris'.
async function placeOrder(user, paymentMethod) {
  const result = await request('POST', '/api/orders', {
    user: user,
    body: {
      customerName: 'Pembeli Tes', customerPhone: '0811', deliveryMethod: 'ambil',
      paymentMethod: paymentMethod, items: [{ id: productId, quantity: 1 }],
    },
  })
  assert.equal(result.status, 201, JSON.stringify(result.body))
  return result.body.order.order_code
}

// Admin mengganti status. status memakai kode database, contoh 'diproses'.
function setStatus(orderCode, status) {
  return request('PATCH', `/api/admin/orders/${orderCode}/status`, { user: admin, body: { status: status } })
}

// Membuka link bayar, lalu membayar lewat halaman simulasi.
async function payOrder(user, orderCode) {
  const pay = await request('POST', `/api/orders/${orderCode}/pay`, { user: user })
  assert.equal(pay.status, 200, JSON.stringify(pay.body))
  const paymentId = pay.body.paymentUrl.split('/').pop()
  const simulate = await request('POST', `/api/payments/${paymentId}/simulate`, { user: user, body: { result: 'paid' } })
  return { paymentId, simulate }
}

describe('penjaga admin', () => {
  test('tanpa login ditolak 401', async () => {
    const result = await request('GET', '/api/admin/orders')
    assert.equal(result.status, 401)
  })

  test('akun pembeli ditolak 403', async () => {
    const result = await request('GET', '/api/admin/orders', { user: buyer })
    assert.equal(result.status, 403)
    const create = await request('POST', '/api/admin/menu', { user: buyer, body: {} })
    assert.equal(create.status, 403)
  })
})

describe('produk', () => {
  test('isi produk yang salah ditolak', async () => {
    const menu = await request('GET', '/api/menu')
    const valid = { name: 'Donat Tes', description: '', price: 15000, category: menu.body.categories[1], image: '/images/menu-1.jpg' }
    const wrongInputs = [
      { ...valid, price: 12.5 },
      { ...valid, price: 500 },
      { ...valid, image: 'javascript:alert(1)' },
      { ...valid, category: 'All' },
      { ...valid, name: 'ab' },
    ]
    for (const body of wrongInputs) {
      const result = await request('PUT', `/api/admin/menu/${productId}`, { user: admin, body: body })
      assert.equal(result.status, 400, JSON.stringify(body))
    }
  })

  test('id produk bukan angka dijawab 404, bukan 500', async () => {
    const result = await request('DELETE', '/api/admin/menu/abc', { user: admin })
    assert.equal(result.status, 404)
    // Angka yang lebih besar dari batas kolom INTEGER juga dianggap tidak ada.
    const tooBig = await request('DELETE', '/api/admin/menu/99999999999', { user: admin })
    assert.equal(tooBig.status, 404)
  })

  test('produk yang dihapus hilang dari menu dan tidak bisa dipesan', async () => {
    const menu = await request('GET', '/api/menu')
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: 'Donat Dihapus', description: '', price: 9000, category: menu.body.categories[1], image: '/images/menu-2.jpg' },
    })
    rememberMenuItem(created.body.id)

    const removed = await request('DELETE', `/api/admin/menu/${created.body.id}`, { user: admin })
    assert.equal(removed.status, 200)

    const menuAfter = await request('GET', '/api/menu')
    assert.ok(!menuAfter.body.items.some((item) => item.id === created.body.id))

    const order = await request('POST', '/api/orders', {
      user: buyer,
      body: { customerName: 'Pembeli Tes', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: created.body.id, quantity: 1 }] },
    })
    assert.equal(order.status, 400)
  })

  test('produk yang dihapus bisa dikembalikan admin', async () => {
    const menu = await request('GET', '/api/menu')
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: 'Donat Kembali', description: '', price: 9000, category: menu.body.categories[1], image: '/images/menu-2.jpg' },
    })
    rememberMenuItem(created.body.id)
    const id = created.body.id

    // Produk yang masih tampil tidak bisa "dikembalikan".
    const notDeleted = await request('POST', `/api/admin/menu/${id}/restore`, { user: admin })
    assert.equal(notDeleted.status, 404)

    await request('DELETE', `/api/admin/menu/${id}`, { user: admin })
    const deletedList = await request('GET', '/api/admin/deleted-menu', { user: admin })
    assert.equal(deletedList.status, 200)
    assert.ok(deletedList.body.items.some((item) => item.id === id && item.name === 'Donat Kembali'))

    const buyerTry = await request('POST', `/api/admin/menu/${id}/restore`, { user: buyer })
    assert.equal(buyerTry.status, 403)

    const restored = await request('POST', `/api/admin/menu/${id}/restore`, { user: admin })
    assert.equal(restored.status, 200)
    const menuAfter = await request('GET', '/api/menu')
    assert.ok(menuAfter.body.items.some((item) => item.id === id))
    const deletedAfter = await request('GET', '/api/admin/deleted-menu', { user: admin })
    assert.ok(!deletedAfter.body.items.some((item) => item.id === id))
  })
})

describe('status pesanan', () => {
  test('kode status yang tidak dikenal ditolak', async () => {
    const orderCode = await placeOrder(buyer, 'cod')
    const result = await setStatus(orderCode, 'Diproses')
    assert.equal(result.status, 400)
  })

  test('COD boleh langsung diproses, lalu pembeli tidak bisa membatalkan', async () => {
    const orderCode = await placeOrder(buyer, 'cod')
    const result = await setStatus(orderCode, 'diproses')
    assert.equal(result.status, 200)
    assert.equal(result.body.order.fulfillment_status, 'diproses')

    const cancel = await request('POST', `/api/orders/${orderCode}/cancel`, { user: buyer })
    assert.equal(cancel.status, 400)
  })

  test('pesanan online yang belum lunas tidak bisa diproses', async () => {
    const orderCode = await placeOrder(buyer, 'transfer')
    for (const status of ['diproses', 'dikirim', 'selesai']) {
      const result = await setStatus(orderCode, status)
      assert.equal(result.status, 400, status)
    }
  })

  test('pesanan online yang sudah lunas bisa diproses', async () => {
    const orderCode = await placeOrder(buyer, 'qris')
    const { simulate } = await payOrder(buyer, orderCode)
    assert.equal(simulate.status, 200)

    const result = await setStatus(orderCode, 'diproses')
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.order.status, 'paid')
  })

  test('pembatalan oleh admin mematikan link bayar dan tidak bisa dihidupkan lagi', async () => {
    const orderCode = await placeOrder(buyer, 'transfer')
    const pay = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
    const paymentId = pay.body.paymentUrl.split('/').pop()

    const cancel = await setStatus(orderCode, 'dibatalkan')
    assert.equal(cancel.status, 200)
    assert.equal(cancel.body.order.status, 'cancelled')

    const payAgain = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
    assert.equal(payAgain.status, 400)
    const simulate = await request('POST', `/api/payments/${paymentId}/simulate`, { user: buyer, body: { result: 'paid' } })
    assert.equal(simulate.status, 400)

    const revive = await setStatus(orderCode, 'menunggu')
    assert.equal(revive.status, 400)
  })

  test('pembeli bisa membatalkan pesanan yang masih menunggu', async () => {
    const orderCode = await placeOrder(buyer, 'cod')
    const cancel = await request('POST', `/api/orders/${orderCode}/cancel`, { user: buyer })
    assert.equal(cancel.status, 200)
    const saved = await pool.query('SELECT status, fulfillment_status FROM orders WHERE order_code = $1', [orderCode])
    assert.deepEqual(saved.rows[0], { status: 'cancelled', fulfillment_status: 'dibatalkan' })
  })
})

describe('refund', () => {
  // Admin menandai uang pesanan yang batal sudah dikembalikan.
  function markRefunded(orderCode, user = admin) {
    return request('POST', `/api/admin/orders/${orderCode}/refund`, { user: user })
  }

  test('pesanan lunas yang dibatalkan admin tercatat perlu refund', async () => {
    const orderCode = await placeOrder(buyer, 'qris')
    await payOrder(buyer, orderCode)
    const cancel = await setStatus(orderCode, 'dibatalkan')
    assert.equal(cancel.status, 200)
    assert.equal(cancel.body.order.status, 'paid')
    assert.equal(cancel.body.order.refund_status, 'perlu')

    // Muncul di filter "perlu-refund" dan dihitung di angka tombolnya.
    const list = await request('GET', '/api/admin/orders?status=perlu-refund&q=' + orderCode, { user: admin })
    assert.equal(list.status, 200)
    assert.deepEqual(list.body.orders.map((order) => order.order_code), [orderCode])
    assert.equal(list.body.counts['perlu-refund'], 1)
  })

  test('COD yang sudah selesai lalu dibatalkan juga perlu refund', async () => {
    const orderCode = await placeOrder(buyer, 'cod')
    await setStatus(orderCode, 'selesai')
    const cancel = await setStatus(orderCode, 'dibatalkan')
    assert.equal(cancel.body.order.refund_status, 'perlu')
  })

  test('pesanan yang belum dibayar tidak perlu refund', async () => {
    for (const method of ['cod', 'transfer']) {
      const orderCode = await placeOrder(buyer, method)
      const cancel = await setStatus(orderCode, 'dibatalkan')
      assert.equal(cancel.body.order.refund_status, null, method)
      const refund = await markRefunded(orderCode)
      assert.equal(refund.status, 400, method)
    }
  })

  test('admin menandai refund selesai, dan hanya sekali', async () => {
    const orderCode = await placeOrder(buyer, 'transfer')
    await payOrder(buyer, orderCode)
    await setStatus(orderCode, 'dibatalkan')

    const buyerTry = await markRefunded(orderCode, buyer)
    assert.equal(buyerTry.status, 403)

    const refund = await markRefunded(orderCode)
    assert.equal(refund.status, 200, JSON.stringify(refund.body))
    assert.equal(refund.body.order.refund_status, 'selesai')
    assert.ok(refund.body.order.refunded_at)

    const again = await markRefunded(orderCode)
    assert.equal(again.status, 400)
    const missing = await markRefunded('MD-TIDAKADA')
    assert.equal(missing.status, 404)
  })
})

describe('riwayat pesanan', () => {
  test('hanya berisi pesanan milik akun itu sendiri', async () => {
    const orderCode = await placeOrder(otherBuyer, 'cod')
    const mine = await request('GET', '/api/my-orders', { user: buyer })
    assert.equal(mine.status, 200)
    assert.ok(!mine.body.orders.some((order) => order.order_code === orderCode))

    const theirs = await request('GET', '/api/my-orders', { user: otherBuyer })
    assert.ok(theirs.body.orders.some((order) => order.order_code === orderCode))
  })
})

describe('alamat', () => {
  const address = { label: 'Rumah', recipient: 'Pembeli Tes', phone: '0811', address: 'Jl. Contoh No. 1, Jakarta' }

  // Jumlah alamat utama di sebuah daftar alamat.
  const countDefault = (list) => list.filter((item) => item.isDefault).length

  test('alamat pertama otomatis menjadi utama, dan hanya ada satu alamat utama', async () => {
    const first = await request('POST', '/api/addresses', { user: buyer, body: address })
    assert.equal(first.status, 201)
    assert.equal(first.body.addresses[0].isDefault, true)

    const second = await request('POST', '/api/addresses', { user: buyer, body: { ...address, label: 'Kantor', isDefault: true } })
    assert.equal(countDefault(second.body.addresses), 1)
    assert.equal(second.body.addresses[0].label, 'Kantor')

    // Lima permintaan "jadikan utama" sekaligus tetap menyisakan satu alamat utama.
    const ids = second.body.addresses.map((item) => item.id)
    await Promise.all([...ids, ...ids].map((id) => request('POST', `/api/addresses/${id}/default`, { user: buyer })))
    const list = await request('GET', '/api/addresses', { user: buyer })
    assert.equal(countDefault(list.body.addresses), 1)
  })

  test('alamat milik orang lain dianggap tidak ada', async () => {
    const list = await request('GET', '/api/addresses', { user: buyer })
    const id = list.body.addresses[0].id
    const edit = await request('PUT', `/api/addresses/${id}`, { user: otherBuyer, body: address })
    assert.equal(edit.status, 404)
    const remove = await request('DELETE', `/api/addresses/${id}`, { user: otherBuyer })
    assert.equal(remove.status, 404)
  })

  test('menghapus alamat utama membuat alamat lain menjadi utama', async () => {
    const list = await request('GET', '/api/addresses', { user: buyer })
    const main = list.body.addresses.find((item) => item.isDefault)
    const result = await request('DELETE', `/api/addresses/${main.id}`, { user: buyer })
    assert.equal(result.status, 200)
    assert.equal(countDefault(result.body.addresses), 1)
  })

  test('id alamat bukan angka atau terlalu besar dijawab 404, bukan 500', async () => {
    for (const id of ['abc', '99999999999']) {
      const result = await request('DELETE', `/api/addresses/${id}`, { user: buyer })
      assert.equal(result.status, 404, id)
    }
  })

  test('isi alamat yang salah ditolak', async () => {
    for (const body of [{ ...address, label: 'Villa' }, { ...address, address: 'pendek' }, { ...address, phone: '<b>1</b>' }]) {
      const result = await request('POST', '/api/addresses', { user: otherBuyer, body: body })
      assert.equal(result.status, 400, JSON.stringify(body))
    }
  })

  test('maksimal 10 alamat per akun', async () => {
    let last
    for (let i = 0; i < 11; i++) {
      last = await request('POST', '/api/addresses', { user: otherBuyer, body: { ...address, address: `Jl. Contoh No. ${i + 10}, Bandung` } })
    }
    assert.equal(last.status, 400)
  })
})

describe('data diri', () => {
  test('nama dan nomor HP bisa diubah', async () => {
    const result = await request('POST', '/api/auth/update-user', { user: buyer, body: { name: 'Pembeli Baru', phone: '0812 3456' } })
    assert.equal(result.status, 200)
    const saved = await pool.query('SELECT name, phone FROM "user" WHERE id = $1', [buyer.id])
    assert.deepEqual(saved.rows[0], { name: 'Pembeli Baru', phone: '0812 3456' })
  })

  test('role, email, foto, dan isi yang salah ditolak', async () => {
    for (const body of [{ role: 'admin' }, { email: 'lain@example.test' }, { image: 'http://contoh.test/a.png' }, { name: 'A' }, { phone: '<b>1</b>' }]) {
      const result = await request('POST', '/api/auth/update-user', { user: buyer, body: body })
      assert.equal(result.status, 400, JSON.stringify(body))
    }
    const saved = await pool.query('SELECT role, email FROM "user" WHERE id = $1', [buyer.id])
    assert.equal(saved.rows[0].role, 'customer')
    assert.equal(saved.rows[0].email, buyer.email)
  })
})

describe('daftar akun', () => {
  test('nama dan nomor HP yang salah ditolak saat daftar', async () => {
    const base = { email: `tes-daftar-${Date.now()}@example.test`, password: 'rahasia-tes-123' }
    for (const body of [{ ...base, name: 'x'.repeat(200) }, { ...base, name: 'Pembeli Tes', phone: '<b>1</b>' }]) {
      const result = await request('POST', '/api/auth/sign-up/email', { body: body })
      assert.equal(result.status, 400, JSON.stringify(body))
    }
    const saved = await pool.query('SELECT id FROM "user" WHERE email = $1', [base.email])
    assert.equal(saved.rowCount, 0)
  })

  test('nama dan nomor HP disimpan tanpa spasi di awal dan akhir', async () => {
    const result = await request('POST', '/api/auth/update-user', { user: otherBuyer, body: { name: '  Pembeli Rapi  ', phone: ' 0812 ' } })
    assert.equal(result.status, 200)
    const saved = await pool.query('SELECT name, phone FROM "user" WHERE id = $1', [otherBuyer.id])
    assert.deepEqual(saved.rows[0], { name: 'Pembeli Rapi', phone: '0812' })
  })
})

describe('batas percobaan masuk', () => {
  test('percobaan keempat dalam 10 detik ditolak 429', async () => {
    const statuses = []
    for (let i = 0; i < 4; i++) {
      const result = await request('POST', '/api/auth/sign-in/email', { body: { email: buyer.email, password: 'password-salah-123' } })
      statuses.push(result.status)
    }
    assert.deepEqual(statuses, [401, 401, 401, 429])
  })
})

test('GET /api/config: login Google mati kalau GOOGLE_CLIENT_ID kosong', async () => {
  const response = await request('GET', '/api/config')
  assert.equal(response.status, 200)
  assert.equal(response.body.googleLogin, false)
})

test('jawaban server membawa header keamanan, dan /api yang tidak ada menjawab 404 JSON', async () => {
  const response = await fetch(BASE_URL + '/api/health')
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(response.headers.get('x-frame-options'), 'DENY')
  const missing = await request('GET', '/api/tidak-ada-sama-sekali')
  assert.equal(missing.status, 404)
  assert.equal(missing.body.message, 'Alamat API tidak ditemukan.')
})
