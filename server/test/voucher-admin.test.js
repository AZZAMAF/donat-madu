// Tes voucher di database: daftar voucher untuk website, dipakai saat checkout, dan dikelola admin.
// Jalankan fitur ini saja: scripts/cek.sh voucher-admin
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let productId
// Kode voucher buatan tes, dihapus lagi di akhir.
const createdCodes = []

before(async () => {
  await startServer()
  admin = await createUser('Admin Voucher', 'admin')
  buyer = await createUser('Pembeli Voucher')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Voucher', description: '', price: 50000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  productId = created.body.id
  rememberMenuItem(productId)
})
after(async () => {
  await pool.query('DELETE FROM vouchers WHERE code = ANY($1)', [createdCodes])
  await cleanup()
})

function newCode() {
  const code = 'TES' + Math.random().toString(36).slice(2, 8).toUpperCase()
  createdCodes.push(code)
  return code
}

// Voucher contoh yang valid. Isinya bisa ditimpa lewat changes.
function voucherBody(code, changes = {}) {
  return {
    code: code, title: 'Voucher Tes', description: 'Untuk tes.', type: 'fixed', value: 5000,
    maxDiscount: null, minSpend: 20000, color: '#F2A81D', validUntil: '2099-12-31', isFlash: false, ...changes,
  }
}

function placeOrder(voucherCode, quantity = 1) {
  return request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', voucherCode: voucherCode, items: [{ id: productId, quantity: quantity }] },
  })
}

describe('voucher dari database', () => {
  test('GET /api/vouchers hanya berisi voucher aktif yang belum berakhir', async () => {
    const active = newCode()
    const expired = newCode()
    const deleted = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(active) })
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(expired, { validUntil: '2020-01-01' }) })
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(deleted) })
    await request('DELETE', `/api/admin/vouchers/${deleted}`, { user: admin })

    const response = await request('GET', '/api/vouchers')
    assert.equal(response.status, 200)
    const codes = response.body.vouchers.map((v) => v.code)
    assert.ok(codes.includes(active))
    assert.ok(!codes.includes(expired))
    assert.ok(!codes.includes(deleted))
    const found = response.body.vouchers.find((v) => v.code === active)
    assert.deepEqual(
      { type: found.type, value: found.value, minSpend: found.minSpend, validUntil: found.validUntil },
      { type: 'fixed', value: 5000, minSpend: 20000, validUntil: '2099-12-31' }
    )
  })

  test('voucher buatan admin bisa dipakai checkout, dengan kode huruf kecil sekalipun', async () => {
    const code = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(code, { type: 'percent', value: 10, maxDiscount: 3000 }) })
    const order = await placeOrder(code.toLowerCase())
    assert.equal(order.status, 201, JSON.stringify(order.body))
    assert.equal(order.body.order.discount, 3000)
    assert.equal(order.body.order.voucher_code, code)
  })

  test('voucher yang diperpanjang admin bisa dipakai lagi', async () => {
    const code = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(code, { validUntil: '2020-01-01' }) })
    assert.equal((await placeOrder(code)).status, 400)
    const updated = await request('PUT', `/api/admin/vouchers/${code}`, { user: admin, body: voucherBody(code, { validUntil: '2099-12-31' }) })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))
    assert.equal((await placeOrder(code)).status, 201)
  })

  test('voucher yang dihapus tidak bisa dipakai, dan bisa dikembalikan', async () => {
    const code = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(code) })
    await request('DELETE', `/api/admin/vouchers/${code}`, { user: admin })
    assert.equal((await placeOrder(code)).status, 400)
    const restored = await request('POST', `/api/admin/vouchers/${code}/restore`, { user: admin })
    assert.equal(restored.status, 200)
    assert.equal((await placeOrder(code)).status, 201)
  })

  test('status voucher dan pesan checkout membedakan berakhir, dihapus, dan salah ketik', async () => {
    const expired = newCode()
    const removed = newCode()
    const active = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(expired, { validUntil: '2020-01-01' }) })
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(removed) })
    await request('DELETE', `/api/admin/vouchers/${removed}`, { user: admin })
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(active) })

    const statusOf = async (code) => (await request('GET', `/api/vouchers/${code}/status`)).body.status
    assert.equal(await statusOf(expired), 'berakhir')
    assert.equal(await statusOf(removed), 'nonaktif')
    assert.equal(await statusOf(active.toLowerCase()), 'aktif')
    assert.equal(await statusOf('SALAHKETIK1'), 'tidak-ada')

    assert.match((await placeOrder(expired)).body.message, /sudah berakhir/)
    assert.match((await placeOrder('SALAHKETIK1')).body.message, /tidak ditemukan/)
    const bigSpend = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(bigSpend, { minSpend: 5000000 }) })
    assert.match((await placeOrder(bigSpend)).body.message, /Minimal belanja Rp 5\.000\.000/)
  })

  test('voucher bawaan ada di database', async () => {
    const result = await pool.query("SELECT code FROM vouchers WHERE code IN ('HONEY15', 'ONGKIRGRATIS')")
    assert.equal(result.rowCount, 2)
  })
})

describe('admin mengelola voucher', () => {
  test('daftar admin berisi semua voucher, termasuk yang berakhir dan dihapus', async () => {
    const code = newCode()
    await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(code, { validUntil: '2020-01-01' }) })
    await request('DELETE', `/api/admin/vouchers/${code}`, { user: admin })
    const response = await request('GET', '/api/admin/vouchers', { user: admin })
    assert.equal(response.status, 200)
    const found = response.body.vouchers.find((v) => v.code === code)
    assert.equal(found.isActive, false)
  })

  test('pembeli tidak bisa mengelola voucher', async () => {
    const code = newCode()
    const response = await request('POST', '/api/admin/vouchers', { user: buyer, body: voucherBody(code) })
    assert.equal(response.status, 403)
    assert.equal((await request('GET', '/api/admin/vouchers', { user: buyer })).status, 403)
  })

  test('kode yang sudah dipakai ditolak', async () => {
    const response = await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody('HONEY15') })
    assert.equal(response.status, 409)
  })

  test('isi voucher yang tidak valid ditolak', async () => {
    const bad = [
      { code: 'ab' },
      { code: 'ADA SPASI' },
      { title: '' },
      { type: 'lain' },
      { type: 'percent', value: 150, maxDiscount: 1000 },
      { type: 'percent', value: 10, maxDiscount: null },
      { type: 'fixed', value: 0 },
      { type: 'fixed', value: 30000, minSpend: 20000 },
      { minSpend: -1 },
      { color: 'merah' },
      { validUntil: '31-12-2099' },
      { validUntil: '2099-02-30' },
    ]
    for (const changes of bad) {
      const code = newCode()
      const response = await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(changes.code ?? code, changes) })
      assert.equal(response.status, 400, JSON.stringify(changes))
    }
  })

  test('voucher gratis ongkir menyimpan value kosong', async () => {
    const code = newCode()
    const response = await request('POST', '/api/admin/vouchers', { user: admin, body: voucherBody(code, { type: 'shipping', value: 999 }) })
    assert.equal(response.status, 201, JSON.stringify(response.body))
    const saved = await pool.query('SELECT value FROM vouchers WHERE code = $1', [code])
    assert.equal(saved.rows[0].value, null)
  })

  test('mengubah voucher yang tidak ada menjawab 404', async () => {
    const response = await request('PUT', '/api/admin/vouchers/TIDAKADA99', { user: admin, body: voucherBody('TIDAKADA99') })
    assert.equal(response.status, 404)
  })
})
