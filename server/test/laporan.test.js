// Tes laporan penjualan admin (GET /api/admin/report dan /api/admin/report.csv).
// Jalankan fitur ini saja: scripts/cek.sh laporan
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { BASE_URL, cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let donutA
let donutB

// Membuat pesanan, lalu memindahkan waktunya ke tanggal lama (jam Jakarta) dan mengatur statusnya,
// supaya laporan di tanggal itu hanya berisi pesanan dari tes ini.
async function makeOrder({ items, payment = 'cod', at, status = 'pending', fulfillment = 'menunggu', name = 'Pembeli Laporan' }) {
  const response = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: name, customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: payment, items: items },
  })
  assert.equal(response.status, 201, JSON.stringify(response.body))
  const code = response.body.order.order_code
  await pool.query('UPDATE orders SET created_at = $1, status = $2, fulfillment_status = $3 WHERE order_code = $4', [at, status, fulfillment, code])
  return code
}

before(async () => {
  await startServer()
  admin = await createUser('Admin Laporan', 'admin')
  buyer = await createUser('Pembeli Laporan')
  const menu = await request('GET', '/api/menu')
  const ids = []
  for (const [name, price] of [['Donat Laporan A', 10000], ['Donat Laporan B', 15000]]) {
    const created = await request('POST', '/api/admin/menu', {
      user: admin,
      body: { name: name, description: '', price: price, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
    })
    rememberMenuItem(created.body.id)
    ids.push(created.body.id)
  }
  ;[donutA, donutB] = ids

  // 10 Maret 2001: COD selesai (2 A + 1 B = 35.000) dan transfer lunas (1 B = 15.000).
  await makeOrder({ items: [{ id: donutA, quantity: 2 }, { id: donutB, quantity: 1 }], at: '2001-03-10T10:00:00+07:00', fulfillment: 'selesai' })
  await makeOrder({ items: [{ id: donutB, quantity: 1 }], payment: 'transfer', at: '2001-03-10T23:30:00+07:00', status: 'paid', fulfillment: 'diproses', name: '=HYPERLINK("x")' })
  // 12 Maret 2001: COD yang belum selesai, dan pesanan batal. Keduanya tidak dihitung.
  await makeOrder({ items: [{ id: donutA, quantity: 5 }], at: '2001-03-12T09:00:00+07:00' })
  await makeOrder({ items: [{ id: donutA, quantity: 5 }], at: '2001-03-12T09:00:00+07:00', status: 'cancelled', fulfillment: 'dibatalkan' })
  // 11 Maret 2001 jam 00.30 WIB (masih 10 Maret UTC): masuk ke tanggal 11.
  await makeOrder({ items: [{ id: donutA, quantity: 1 }], at: '2001-03-11T00:30:00+07:00', fulfillment: 'selesai' })
})
after(cleanup)

describe('laporan penjualan', () => {
  test('total, per hari, per donat, dan per cara bayar', async () => {
    const response = await request('GET', '/api/admin/report?from=2001-03-10&to=2001-03-12', { user: admin })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    const report = response.body
    assert.deepEqual(report.totals, { orders: 3, revenue: 60000, discount: 0, items: 5, averageOrder: 20000 })
    assert.deepEqual(report.days, [
      { date: '2001-03-10', orders: 2, revenue: 50000 },
      { date: '2001-03-11', orders: 1, revenue: 10000 },
      { date: '2001-03-12', orders: 0, revenue: 0 },
    ])
    assert.deepEqual(report.products.map((p) => [p.id, p.quantity, p.revenue]), [[donutA, 3, 30000], [donutB, 2, 30000]])
    assert.deepEqual(report.payments, [{ method: 'cod', orders: 2, revenue: 45000 }, { method: 'transfer', orders: 1, revenue: 15000 }])
  })

  test('rentang tanpa penjualan berisi nol', async () => {
    const response = await request('GET', '/api/admin/report?from=2001-01-01&to=2001-01-02', { user: admin })
    assert.equal(response.body.totals.orders, 0)
    assert.equal(response.body.totals.averageOrder, 0)
    assert.equal(response.body.days.length, 2)
    assert.deepEqual(response.body.products, [])
  })

  test('tanggal yang tidak valid ditolak, dan hanya admin yang boleh', async () => {
    for (const query of ['', 'from=2001-03-10', 'from=2001-02-30&to=2001-03-01', 'from=2001-03-12&to=2001-03-10', 'from=2000-01-01&to=2001-12-31']) {
      const response = await request('GET', `/api/admin/report?${query}`, { user: admin })
      assert.equal(response.status, 400, query)
    }
    assert.equal((await request('GET', '/api/admin/report?from=2001-03-10&to=2001-03-12', { user: buyer })).status, 403)
    assert.equal((await request('GET', '/api/admin/report.csv?from=2001-03-10&to=2001-03-12', { user: buyer })).status, 403)
  })

  test('CSV berisi satu baris per pesanan, dan nama berbentuk rumus tidak dijalankan Excel', async () => {
    const response = await fetch(`${BASE_URL}/api/admin/report.csv?from=2001-03-10&to=2001-03-12`, { headers: { Cookie: admin.cookie } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /text\/csv/)
    assert.match(response.headers.get('content-disposition'), /laporan-2001-03-10-sampai-2001-03-12\.csv/)
    // response.text() membuang BOM, jadi byte awalnya dicek langsung.
    const bytes = Buffer.from(await response.arrayBuffer())
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
    const lines = bytes.subarray(3).toString('utf8').trim().split('\r\n')
    assert.equal(lines.length, 4)
    assert.match(lines[0], /^"Kode Pesanan","Waktu \(WIB\)"/)
    assert.match(lines[1], /"2001-03-10 10:00","Pembeli Laporan","cod","ambil","","Donat Laporan A x2; Donat Laporan B x1","35000","0","0","35000"$/)
    assert.match(lines[2], /"'=HYPERLINK\(""x""\)"/)
  })
})
