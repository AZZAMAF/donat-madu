// Voucher dan ongkir ditulis di dua tempat: server/vouchers.js (dipakai menghitung harga)
// dan client/src/data/vouchers.js (dipakai menampilkan harga). Tes ini gagal kalau keduanya berbeda,
// supaya harga di layar tidak berbeda dengan harga yang ditagih server.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as clientData from '../../client/src/data/vouchers.js'
import * as serverData from '../vouchers.js'

// Hanya aturan hitungan yang dibandingkan. Judul, warna, dan deskripsi hanya ada di client.
function rules(voucher) {
  return {
    code: voucher.code,
    type: voucher.type,
    // Voucher ongkir tidak memakai value di server, karena potongannya selalu sebesar ongkir.
    value: voucher.type === 'shipping' ? null : voucher.value,
    maxDiscount: voucher.maxDiscount ?? null,
    minSpend: voucher.minSpend,
    validUntil: voucher.validUntil,
  }
}

test('ongkir client dan server sama', () => {
  assert.equal(clientData.SHIPPING_FEE, serverData.SHIPPING_FEE)
})

test('voucher berlaku sampai akhir tanggal validUntil, jam Jakarta', () => {
  const voucher = { validUntil: '2026-12-31' }
  // 31 Desember 23.59 WIB sama dengan 16.59 UTC.
  assert.equal(serverData.isVoucherActive(voucher, new Date('2026-12-31T16:59:00Z')), true)
  // 1 Januari 00.01 WIB sama dengan 31 Desember 17.01 UTC.
  assert.equal(serverData.isVoucherActive(voucher, new Date('2026-12-31T17:01:00Z')), false)
})

test('aturan voucher client dan server sama', () => {
  assert.deepEqual(clientData.VOUCHERS.map(rules), serverData.VOUCHERS.map(rules))
})
