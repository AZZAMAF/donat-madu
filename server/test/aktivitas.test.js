// Tes catatan aktivitas admin (admin_logs dan GET /api/admin/logs).
// Jalankan fitur ini saja: scripts/cek.sh aktivitas
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer } from './helpers.js'

let admin
let buyer
let productId

// Catatan terbaru milik admin tes ini untuk satu target.
async function latestLog(target) {
  const result = await pool.query('SELECT * FROM admin_logs WHERE admin_id = $1 AND target = $2 ORDER BY id DESC LIMIT 1', [admin.id, String(target)])
  return result.rows[0]
}

before(async () => {
  await startServer()
  admin = await createUser('Admin Aktivitas', 'admin')
  buyer = await createUser('Pembeli Aktivitas')
})
after(async () => {
  await pool.query('DELETE FROM admin_logs WHERE admin_id = $1', [admin.id])
  await cleanup()
})

describe('catatan aktivitas admin', () => {
  test('tambah, ubah, hapus, dan kembalikan produk tercatat dengan isi sebelum dan sesudah', async () => {
    const menu = await request('GET', '/api/menu')
    const body = { name: 'Donat Aktivitas', description: '', price: 12000, category: menu.body.categories[1], image: '/images/menu-1.jpg', stock: 10 }
    const created = await request('POST', '/api/admin/menu', { user: admin, body: body })
    productId = created.body.id
    rememberMenuItem(productId)
    assert.equal((await latestLog(productId)).action, 'produk.tambah')

    await request('PUT', `/api/admin/menu/${productId}`, { user: admin, body: { ...body, price: 15000 } })
    const changed = await latestLog(productId)
    assert.equal(changed.action, 'produk.ubah')
    assert.equal(changed.admin_email, admin.email)
    assert.deepEqual(changed.detail, { sebelum: { nama: 'Donat Aktivitas', harga: 12000, stok: 10 }, sesudah: { nama: 'Donat Aktivitas', harga: 15000, stok: 10 } })

    await request('DELETE', `/api/admin/menu/${productId}`, { user: admin })
    assert.equal((await latestLog(productId)).action, 'produk.hapus')
    await request('POST', `/api/admin/menu/${productId}/restore`, { user: admin })
    assert.equal((await latestLog(productId)).action, 'produk.kembalikan')
  })

  test('perubahan status pesanan tercatat dari dan ke', async () => {
    const order = await request('POST', '/api/orders', {
      user: buyer,
      body: { customerName: 'Pembeli', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: 'cod', items: [{ id: productId, quantity: 1 }] },
    })
    const code = order.body.order.order_code
    await request('PATCH', `/api/admin/orders/${code}/status`, { user: admin, body: { status: 'diproses' } })
    const log = await latestLog(code)
    assert.equal(log.action, 'pesanan.status')
    assert.deepEqual(log.detail, { dari: 'menunggu', ke: 'diproses' })
    // Status yang sama tidak dicatat lagi.
    await request('PATCH', `/api/admin/orders/${code}/status`, { user: admin, body: { status: 'diproses' } })
    const count = await pool.query('SELECT count(*)::int AS total FROM admin_logs WHERE target = $1', [code])
    assert.equal(count.rows[0].total, 1)
  })

  test('daftar catatan: terbaru dulu, bisa difilter, dan hanya untuk admin', async () => {
    const all = await request('GET', '/api/admin/logs', { user: admin })
    assert.equal(all.status, 200)
    assert.equal(all.body.logs[0].action, 'pesanan.status')
    const products = await request('GET', '/api/admin/logs?action=produk', { user: admin })
    assert.ok(products.body.logs.length >= 4)
    assert.ok(products.body.logs.every((log) => log.action.startsWith('produk.')))
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
    assert.ok((await request('GET', `/api/admin/logs?from=${today}&to=${today}`, { user: admin })).body.logs.length >= 5)
    assert.equal((await request('GET', '/api/admin/logs?from=2001-01-01&to=2001-01-02', { user: admin })).body.logs.length, 0)

    assert.equal((await request('GET', '/api/admin/logs?action=hapus', { user: admin })).status, 400)
    assert.equal((await request('GET', '/api/admin/logs?from=2026-02-30', { user: admin })).status, 400)
    assert.equal((await request('GET', '/api/admin/logs', { user: buyer })).status, 403)
  })

  test('tidak ada alamat untuk menghapus atau mengubah catatan', async () => {
    const log = await latestLog(productId)
    assert.equal((await request('DELETE', `/api/admin/logs/${log.id}`, { user: admin })).status, 404)
    assert.equal((await request('PUT', `/api/admin/logs/${log.id}`, { user: admin, body: {} })).status, 404)
  })
})
