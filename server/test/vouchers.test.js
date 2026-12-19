// Tes aturan hitung voucher yang dipakai bersama oleh client dan server.
// Daftar vouchernya sendiri ada di database (tabel vouchers), dites di voucher-admin.test.js.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as clientData from '../../client/src/data/vouchers.js'
import * as clientOrder from '../../client/src/utils/order.js'
import * as serverData from '../vouchers.js'

test('ongkir client dan server sama', () => {
  assert.equal(clientData.SHIPPING_FEE, serverData.SHIPPING_FEE)
})

test('voucher berlaku sampai akhir tanggal validUntil, jam Jakarta, di client dan server', () => {
  const voucher = { validUntil: '2026-12-31' }
  for (const isActive of [serverData.isVoucherActive, clientOrder.isVoucherActive]) {
    assert.equal(isActive(voucher, new Date('2026-12-31T16:59:00Z')), true)
    assert.equal(isActive(voucher, new Date('2026-12-31T17:01:00Z')), false)
  }
})

test('potongan client dan server sama untuk semua jenis voucher', () => {
  const vouchers = [
    { code: 'PERSEN', type: 'percent', value: 15, maxDiscount: 30000, minSpend: 0, validUntil: '2099-12-31' },
    { code: 'TETAP', type: 'fixed', value: 10000, minSpend: 0, validUntil: '2099-12-31' },
    { code: 'ONGKIR', type: 'shipping', value: null, minSpend: 0, validUntil: '2099-12-31' },
  ]
  for (const voucher of vouchers) {
    for (const price of [5000, 60000, 400000]) {
      const cart = [{ price: price, qty: 1 }]
      const client = clientOrder.calculateTotals(cart, voucher.code, 'antar', vouchers)
      const server = serverData.calculateDiscount(voucher, price, serverData.SHIPPING_FEE)
      assert.equal(client.discount, server, `${voucher.code} untuk ${price}`)
    }
  }
})

test('potongan tetap tidak lebih besar dari subtotal', () => {
  assert.equal(serverData.calculateDiscount({ type: 'fixed', value: 10000 }, 4000, 0), 4000)
})

test('pesan kode yang tidak ada di daftar toko mengikuti status dari server', () => {
  const { checkVoucher } = clientOrder
  assert.equal(checkVoucher([], 'lama1', 50000, 'berakhir').message, 'Voucher LAMA1 sudah berakhir.')
  assert.equal(checkVoucher([], 'LAMA1', 50000, 'nonaktif').message, 'Voucher LAMA1 sudah tidak berlaku.')
  assert.equal(checkVoucher([], 'LAMA1', 50000, 'tidak-ada').message, 'Kode voucher tidak ditemukan.')
  assert.equal(checkVoucher([], 'LAMA1', 50000).message, 'Kode voucher tidak ditemukan.')
})
