// Tes tulisan dan tombol status pesanan di layar (client/src/utils/order.js).
// Tidak butuh server atau database. Jalankan: scripts/cek.sh status
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canCancelOrder, canPayOrder, getOrderStatusText, isOrderEarned, toClientOrder } from '../../client/src/utils/order.js'

// Satu baris pesanan seperti yang dikirim server. Kolom bisa ditimpa lewat changes.
function serverRow(changes = {}) {
  return {
    order_code: 'MD-TES', customer_name: 'Budi', customer_phone: '0811', customer_address: '', note: '',
    delivery_method: 'ambil', payment_method: 'transfer', subtotal: 10000, shipping_fee: 0, discount: 0,
    voucher_code: null, total: 10000, user_email: 'budi@example.test', status: 'pending',
    fulfillment_status: 'menunggu', created_at: '2026-12-18T00:00:00Z',
    items: [{ id: 1, name: 'Donat', price: 10000, quantity: 1, image: '/images/menu-1.jpg' }],
    ...changes,
  }
}

const order = (changes) => toClientOrder(serverRow(changes))

test('toClientOrder mengubah nama kolom database ke bentuk yang dipakai halaman', () => {
  const result = order()
  assert.equal(result.id, 'MD-TES')
  assert.equal(result.status, 'Menunggu Konfirmasi')
  assert.equal(result.paymentStatus, 'pending')
  assert.deepEqual(result.items[0], { id: 1, name: 'Donat', price: 10000, image: '/images/menu-1.jpg', qty: 1 })
})

test('tulisan status mengikuti status bayar dan status dari admin', () => {
  const cases = [
    [{}, 'Menunggu Pembayaran'],
    [{ status: 'paid' }, 'Lunas'],
    [{ status: 'paid', fulfillment_status: 'dikirim' }, 'Dikirim'],
    [{ status: 'expired', fulfillment_status: 'dibatalkan' }, 'Kedaluwarsa'],
    [{ status: 'failed', fulfillment_status: 'dibatalkan' }, 'Gagal'],
    [{ status: 'cancelled', fulfillment_status: 'dibatalkan' }, 'Dibatalkan'],
    // Pesanan lunas yang dibatalkan admin: uangnya dikembalikan, jadi yang tampil "Dibatalkan".
    [{ status: 'paid', fulfillment_status: 'dibatalkan' }, 'Dibatalkan'],
    [{ payment_method: 'cod' }, 'Menunggu Konfirmasi'],
    [{ payment_method: 'cod', fulfillment_status: 'selesai' }, 'Selesai'],
  ]
  for (const [changes, expected] of cases) {
    assert.equal(getOrderStatusText(order(changes)), expected, JSON.stringify(changes))
  }
})

test('tombol bayar dan batal hanya untuk pesanan yang belum dibayar dan belum diproses', () => {
  assert.equal(canPayOrder(order()), true)
  assert.equal(canCancelOrder(order()), true)
  assert.equal(canPayOrder(order({ status: 'expired', fulfillment_status: 'dibatalkan' })), false)
  assert.equal(canCancelOrder(order({ status: 'paid' })), false)
  assert.equal(canPayOrder(order({ payment_method: 'cod' })), false)
  assert.equal(canCancelOrder(order({ payment_method: 'cod' })), true)
  assert.equal(canCancelOrder(order({ payment_method: 'cod', fulfillment_status: 'diproses' })), false)
})

test('pendapatan hanya dari pesanan lunas dan COD yang selesai', () => {
  assert.equal(isOrderEarned(order()), false)
  assert.equal(isOrderEarned(order({ status: 'paid' })), true)
  assert.equal(isOrderEarned(order({ status: 'paid', fulfillment_status: 'dibatalkan' })), false)
  assert.equal(isOrderEarned(order({ status: 'expired', fulfillment_status: 'dibatalkan' })), false)
  assert.equal(isOrderEarned(order({ payment_method: 'cod' })), false)
  assert.equal(isOrderEarned(order({ payment_method: 'cod', fulfillment_status: 'selesai' })), true)
})
