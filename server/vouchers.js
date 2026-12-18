// Aturan voucher versi server.
// PENTING: kalau ubah voucher atau ongkir di sini, ubah juga di client/src/data/vouchers.js.
// test/vouchers.test.js gagal kalau isi kedua file tidak sama.
// Server punya salinan sendiri karena
// angka diskon yang dikirim browser bisa diubah orang, jadi tidak boleh langsung dipercaya.
//
// type:
// - percent  : potongan persen dari subtotal, paling banyak sebesar maxDiscount
// - fixed    : potongan nominal tetap
// - shipping : gratis ongkir
// Ongkir untuk pengiriman 'antar', dalam rupiah.
export const SHIPPING_FEE = 10000

export const VOUCHERS = [
  { code: 'HONEY15', type: 'percent', value: 15, maxDiscount: 30000, minSpend: 100000, validUntil: '2026-12-31' },
  { code: 'MADUBARU', type: 'fixed', value: 10000, minSpend: 50000, validUntil: '2026-12-31' },
  { code: 'ONGKIRGRATIS', type: 'shipping', minSpend: 75000, validUntil: '2026-12-31' },
  { code: 'BOXHEMAT', type: 'percent', value: 20, maxDiscount: 60000, minSpend: 250000, validUntil: '2026-12-31' },
  { code: 'MEMBER10', type: 'percent', value: 10, maxDiscount: 20000, minSpend: 60000, validUntil: '2026-12-31' },
  { code: 'HAPPYHOUR', type: 'fixed', value: 5000, minSpend: 40000, validUntil: '2026-12-31' },
  { code: 'FLASHMADU', type: 'percent', value: 25, maxDiscount: 25000, minSpend: 80000, validUntil: '2026-12-31' },
]

// true kalau voucher masih berlaku hari ini. Tanggal dihitung dengan jam Jakarta (WIB),
// supaya voucher tidak berakhir 7 jam lebih awal atau lebih lambat dari tanggal yang tertulis di halaman Promo.
// validUntil ikut dihitung: voucher '2026-12-31' masih bisa dipakai sepanjang 31 Desember.
// Fungsi yang sama ada di client/src/utils/order.js.
export function isVoucherActive(voucher, now = new Date()) {
  // Format sv-SE menghasilkan YYYY-MM-DD, jadi bisa dibandingkan langsung sebagai teks.
  const today = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
  return today <= voucher.validUntil
}

// Menghitung potongan harga dalam rupiah untuk satu voucher.
export function calculateDiscount(voucher, subtotal, shippingFee) {
  if (voucher.type === 'shipping') {
    return shippingFee
  }

  if (voucher.type === 'fixed') {
    return voucher.value
  }

  // Sisanya pasti tipe 'percent'.
  const discount = Math.round((subtotal * voucher.value) / 100)
  if (discount > voucher.maxDiscount) {
    return voucher.maxDiscount
  }
  return discount
}
