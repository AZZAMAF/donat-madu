// Tes fitur: dashboard admin per halaman. Daftar pesanan diambil 20 per halaman dan disaring di server,
// dan angka Ringkasan dihitung di database (GET /api/admin/summary).
// Jalankan fitur ini saja dari folder project: scripts/cek.sh admin-halaman
//
// Database tes sudah berisi pesanan lain, jadi angka ringkasan dicek lewat selisih sebelum dan sesudah tes membuat pesanan.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let productId
const PRODUCT_NAME = 'Donat Ringkasan ' + Date.now()

before(async () => {
  await startServer()
  admin = await createUser('Admin Halaman', 'admin')
  buyer = await createUser('Pembeli Halaman')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: PRODUCT_NAME, description: '', price: 10000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  productId = created.body.id
  rememberMenuItem(productId)
})

after(cleanup)

async function placeOrder(paymentMethod, quantity = 1) {
  const result = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: paymentMethod, items: [{ id: productId, quantity: quantity }] },
  })
  assert.equal(result.status, 201, JSON.stringify(result.body))
  return result.body.order
}

async function pay(orderCode) {
  const payResult = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
  const paymentId = payResult.body.paymentUrl.split('/').pop()
  await request('POST', `/api/payments/${paymentId}/simulate`, { user: buyer, body: { result: 'paid' } })
}

const setStatus = (orderCode, status) =>
  request('PATCH', `/api/admin/orders/${orderCode}/status`, { user: admin, body: { status: status } })

const getPage = (query) => request('GET', '/api/admin/orders?' + query, { user: admin })
const getSummary = async () => (await request('GET', '/api/admin/summary', { user: admin })).body

describe('daftar pesanan per halaman', () => {
  test('satu halaman berisi paling banyak 20 pesanan, terbaru di atas', async () => {
    // Pastikan ada lebih dari satu halaman.
    for (let i = 0; i < 21; i++) await placeOrder('cod')
    const first = await getPage('page=1')
    assert.equal(first.status, 200)
    assert.equal(first.body.pageSize, 20)
    assert.equal(first.body.orders.length, 20)
    assert.ok(first.body.totalPages >= 2)

    const times = first.body.orders.map((order) => new Date(order.created_at).getTime())
    assert.deepEqual(times, [...times].sort((a, b) => b - a))

    // Halaman 2 tidak mengulang pesanan dari halaman 1.
    const second = await getPage('page=2')
    const firstCodes = new Set(first.body.orders.map((order) => order.order_code))
    assert.ok(second.body.orders.every((order) => !firstCodes.has(order.order_code)))
  })

  test('jumlah halaman sesuai jumlah pesanan', async () => {
    const result = await getPage('page=1')
    assert.equal(result.body.totalPages, Math.ceil(result.body.counts.semua / 20))
  })

  test('filter status hanya mengembalikan status itu, dan jumlah per status cocok dengan semua', async () => {
    const order = await placeOrder('cod')
    await setStatus(order.order_code, 'dikirim')
    const result = await getPage('status=dikirim&page=1')
    assert.equal(result.status, 200)
    assert.ok(result.body.orders.length > 0)
    assert.ok(result.body.orders.every((item) => item.fulfillment_status === 'dikirim'))

    const counts = result.body.counts
    const sum = counts.menunggu + counts.diproses + counts.dikirim + counts.selesai + counts.dibatalkan
    assert.equal(sum, counts.semua)
    assert.equal(result.body.totalPages, Math.max(1, Math.ceil(counts.dikirim / 20)))
  })

  test('status yang tidak dikenal ditolak, halaman yang aneh menjadi halaman 1', async () => {
    assert.equal((await getPage('status=Dikirim')).status, 400)
    for (const page of ['0', '-1', 'abc', '1.5', '']) {
      const result = await getPage('page=' + page)
      assert.equal(result.status, 200, page)
      assert.equal(result.body.page, 1, page)
    }
  })

  test('halaman di luar jumlah halaman mengembalikan daftar kosong, bukan error', async () => {
    const result = await getPage('page=99999')
    assert.equal(result.status, 200)
    assert.deepEqual(result.body.orders, [])
  })
})

describe('ringkasan', () => {
  test('pendapatan hanya bertambah dari pesanan lunas dan COD yang selesai', async () => {
    const before = await getSummary()

    // Masuk pendapatan: online lunas (10.000) dan COD selesai (20.000).
    const paid = await placeOrder('qris')
    await pay(paid.order_code)
    const codDone = await placeOrder('cod', 2)
    await setStatus(codDone.order_code, 'selesai')

    // Tidak masuk: online belum dibayar, COD belum selesai, dan pesanan lunas yang dibatalkan admin.
    await placeOrder('transfer')
    await placeOrder('cod')
    const refunded = await placeOrder('qris')
    await pay(refunded.order_code)
    await setStatus(refunded.order_code, 'dibatalkan')

    const after = await getSummary()
    assert.equal(after.revenue - before.revenue, 30000)
    assert.equal(after.totalOrders - before.totalOrders, 5)
  })

  test('"perlu diproses" hanya menghitung COD baru dan pesanan online yang sudah lunas', async () => {
    const before = await getSummary()
    await placeOrder('cod')
    const paid = await placeOrder('qris')
    await pay(paid.order_code)
    await placeOrder('transfer') // belum dibayar, admin belum boleh memprosesnya
    const after = await getSummary()
    assert.equal(after.needsAction - before.needsAction, 2)
  })

  test('donat terlaris dihitung dari pesanan yang masuk pendapatan', async () => {
    // 3 pesanan COD selesai berisi 99 donat, jadi donat tes pasti ada di urutan teratas.
    for (let i = 0; i < 3; i++) {
      const order = await placeOrder('cod', 99)
      await setStatus(order.order_code, 'selesai')
    }
    const summary = await getSummary()
    assert.equal(summary.bestSellers[0].name, PRODUCT_NAME)
    assert.ok(summary.bestSellers[0].quantity >= 297)
    assert.ok(summary.bestSellers.length <= 5)
  })

  test('pesanan terbaru berisi 5 pesanan, yang paling baru di atas', async () => {
    const newest = await placeOrder('cod')
    const summary = await getSummary()
    assert.equal(summary.latestOrders.length, 5)
    assert.equal(summary.latestOrders[0].order_code, newest.order_code)
  })

  test('pendapatan besar tidak terpotong (lebih dari Rp 2,1 miliar)', async () => {
    const order = await placeOrder('cod')
    const before = await getSummary()
    // Meniru pesanan sangat besar langsung lewat database, karena checkout membatasi 99 donat.
    await pool.query("UPDATE orders SET total = 2000000000, fulfillment_status = 'selesai' WHERE order_code = $1", [order.order_code])
    const other = await placeOrder('cod')
    await pool.query("UPDATE orders SET total = 2000000000, fulfillment_status = 'selesai' WHERE order_code = $1", [other.order_code])
    const after = await getSummary()
    assert.equal(after.revenue - before.revenue, 4000000000)
  })

  test('pembeli tidak bisa membuka ringkasan', async () => {
    const result = await request('GET', '/api/admin/summary', { user: buyer })
    assert.equal(result.status, 403)
  })
})

// Pesanan dengan nama pembeli sendiri, supaya mudah dicari.
async function placeNamedOrder(customerName, paymentMethod = 'cod', quantity = 1) {
  const result = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: customerName, customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: paymentMethod, items: [{ id: productId, quantity: quantity }] },
  })
  assert.equal(result.status, 201, JSON.stringify(result.body))
  return result.body.order
}

// Menggeser waktu pesanan ke belakang, untuk tes rentang waktu.
const makeOlder = (orderCode, days) =>
  pool.query("UPDATE orders SET created_at = now() - make_interval(days => $2) WHERE order_code = $1", [orderCode, days])

describe('pencarian pesanan', () => {
  const NAME = 'Cari' + Date.now()

  test('mencari nama pembeli, nomor pesanan, dan email akun', async () => {
    const first = await placeNamedOrder(NAME + ' Satu')
    await placeNamedOrder(NAME + ' Dua')

    const byName = await getPage('q=' + NAME.toLowerCase())
    assert.equal(byName.status, 200)
    assert.equal(byName.body.orders.length, 2)
    assert.equal(byName.body.counts.semua, 2)
    assert.equal(byName.body.totalPages, 1)

    const byCode = await getPage('q=' + first.order_code.slice(3))
    assert.deepEqual(byCode.body.orders.map((order) => order.order_code), [first.order_code])

    const byEmail = await getPage('q=' + encodeURIComponent(buyer.email))
    assert.ok(byEmail.body.orders.every((order) => order.user_email === buyer.email))
    assert.ok(byEmail.body.orders.length >= 2)
  })

  test('pencarian digabung dengan filter status', async () => {
    const order = await placeNamedOrder(NAME + ' Kirim')
    await setStatus(order.order_code, 'dikirim')
    const result = await getPage('q=' + NAME + '&status=dikirim')
    assert.deepEqual(result.body.orders.map((item) => item.order_code), [order.order_code])
    assert.equal(result.body.counts.dikirim, 1)
    assert.equal(result.body.counts.menunggu, 2)
  })

  test('% dan _ dicari sebagai huruf biasa, bukan wildcard', async () => {
    const percent = await getPage('q=' + encodeURIComponent(NAME + '%'))
    assert.equal(percent.body.counts.semua, 0)
    const underscore = await getPage('q=' + encodeURIComponent('Cari_'))
    assert.ok(underscore.body.orders.every((order) => order.customer_name.includes('Cari_')))
  })

  test('pencarian yang tidak cocok mengembalikan daftar kosong', async () => {
    const result = await getPage('q=tidak-ada-yang-cocok-' + Date.now())
    assert.equal(result.status, 200)
    assert.deepEqual(result.body.orders, [])
    assert.equal(result.body.totalPages, 1)
  })
})

describe('filter perlu diproses', () => {
  test('hanya berisi COD baru dan pesanan online yang sudah lunas', async () => {
    const NAME = 'Proses' + Date.now()
    const cod = await placeNamedOrder(NAME)
    const paid = await placeNamedOrder(NAME, 'qris')
    await pay(paid.order_code)
    await placeNamedOrder(NAME, 'transfer') // belum dibayar

    const result = await getPage('q=' + NAME + '&status=perlu-diproses')
    assert.equal(result.status, 200)
    assert.deepEqual(result.body.orders.map((order) => order.order_code).sort(), [cod.order_code, paid.order_code].sort())
    assert.equal(result.body.counts['perlu-diproses'], 2)
    assert.equal(result.body.counts.menunggu, 3)
  })
})

describe('ringkasan per rentang waktu', () => {
  test('rentang yang tidak dikenal ditolak', async () => {
    const result = await request('GET', '/api/admin/summary?range=kemarin', { user: admin })
    assert.equal(result.status, 400)
  })

  test('pesanan 10 hari lalu masuk 30 hari, tidak masuk 7 hari dan hari ini', async () => {
    const summary = async (range) => (await request('GET', '/api/admin/summary?range=' + range, { user: admin })).body
    const before = { today: await summary('hari-ini'), week: await summary('7-hari'), month: await summary('30-hari') }

    const old = await placeOrder('cod')
    await setStatus(old.order_code, 'selesai')
    await makeOlder(old.order_code, 10)

    const after = { today: await summary('hari-ini'), week: await summary('7-hari'), month: await summary('30-hari') }
    assert.equal(after.month.revenue - before.month.revenue, 10000)
    assert.equal(after.month.totalOrders - before.month.totalOrders, 1)
    assert.equal(after.week.revenue - before.week.revenue, 0)
    assert.equal(after.today.totalOrders - before.today.totalOrders, 0)
    // "Perlu diproses" tidak ikut rentang waktu.
    assert.equal(after.today.needsAction, after.month.needsAction)
  })
})

describe('donat terlaris per produk', () => {
  test('produk yang namanya diganti tetap satu baris dengan nama terbaru', async () => {
    const menu = await request('GET', '/api/menu')
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: 'Donat Lama ' + Date.now(), description: '', price: 5000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
    })
    const id = created.body.id
    rememberMenuItem(id)
    const order = async () => {
      const result = await request('POST', '/api/orders', {
        user: buyer,
        body: { customerName: 'Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: id, quantity: 99 }] },
      })
      await setStatus(result.body.order.order_code, 'selesai')
    }
    // 4 x 99 donat, jadi produk ini pasti paling laris, di atas donat tes lain (3 x 99).
    await order()
    await order()
    const newName = 'Donat Baru ' + Date.now()
    const renamed = await request('PUT', `/api/admin/menu/${id}`, {
      user: admin,
      body: { name: newName, description: '', price: 5000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
    })
    assert.equal(renamed.status, 200, JSON.stringify(renamed.body))
    await order()
    await order()

    const summary = await getSummary()
    assert.equal(summary.bestSellers[0].name, newName)
    assert.equal(summary.bestSellers[0].quantity, 396)
    assert.ok(summary.bestSellers.every((item) => !item.name.startsWith('Donat Lama ')))
  })
})

describe('pencarian nomor HP', () => {
  test('0812, +62 812, dan 0812-xxx saling cocok', async () => {
    const tail = String(Date.now()).slice(-7)
    const result = await request('POST', '/api/orders', {
      user: buyer,
      body: { customerName: 'Pembeli HP', customerPhone: '+62 812-' + tail, deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: productId, quantity: 1 }] },
    })
    assert.equal(result.status, 201, JSON.stringify(result.body))
    const code = result.body.order.order_code
    for (const query of ['0812' + tail, '+62812' + tail, '62 812 ' + tail, tail]) {
      const page = await getPage('q=' + encodeURIComponent(query))
      assert.deepEqual(page.body.orders.map((order) => order.order_code), [code], query)
    }
  })

  test('teks yang ada hurufnya tidak dianggap nomor HP', async () => {
    const page = await getPage('q=' + encodeURIComponent('abc 0812'))
    assert.equal(page.status, 200)
  })
})

describe('rentang waktu memakai hari kalender Jakarta', () => {
  // Awal hari (00.00 WIB) days hari yang lalu, ditambah menit.
  const atJakartaDayStart = (orderCode, days, minutes) =>
    pool.query(
      `UPDATE orders SET created_at = (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') - make_interval(days => $2))
         AT TIME ZONE 'Asia/Jakarta' + make_interval(mins => $3) WHERE order_code = $1`,
      [orderCode, days, minutes]
    )
  const totalOrders = async (range) => (await request('GET', '/api/admin/summary?range=' + range, { user: admin })).body.totalOrders

  test('7 hari = hari ini + 6 hari sebelumnya, mulai 00.00 WIB', async () => {
    const before = await totalOrders('7-hari')
    const inside = await placeOrder('cod')
    await atJakartaDayStart(inside.order_code, 6, 1) // 00.01 WIB, 6 hari lalu: masuk
    const outside = await placeOrder('cod')
    await atJakartaDayStart(outside.order_code, 6, -1) // 23.59 WIB, 7 hari lalu: tidak masuk
    assert.equal((await totalOrders('7-hari')) - before, 1)
  })

  test('hari ini dimulai 00.00 WIB', async () => {
    const before = await totalOrders('hari-ini')
    const yesterday = await placeOrder('cod')
    await atJakartaDayStart(yesterday.order_code, 0, -1) // 23.59 WIB kemarin
    assert.equal((await totalOrders('hari-ini')) - before, 0)
  })
})
