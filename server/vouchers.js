// Aturan voucher versi server.
// PENTING: kalau ubah voucher di sini, ubah juga di client/src/data/vouchers.js.
// Server punya salinan sendiri karena
// angka diskon yang dikirim browser bisa diubah orang, jadi tidak boleh langsung dipercaya.
//
// type:
// - percent  : potongan persen dari subtotal, paling banyak sebesar maxDiscount
// - fixed    : potongan nominal tetap
// - shipping : gratis ongkir
export const VOUCHERS = [
  { code: 'HONEY15', type: 'percent', value: 15, maxDiscount: 30000, minSpend: 100000 },
  { code: 'MADUBARU', type: 'fixed', value: 10000, minSpend: 50000 },
  { code: 'ONGKIRGRATIS', type: 'shipping', minSpend: 75000 },
  { code: 'BOXHEMAT', type: 'percent', value: 20, maxDiscount: 60000, minSpend: 250000 },
  { code: 'MEMBER10', type: 'percent', value: 10, maxDiscount: 20000, minSpend: 60000 },
  { code: 'HAPPYHOUR', type: 'fixed', value: 5000, minSpend: 40000 },
  { code: 'FLASHMADU', type: 'percent', value: 25, maxDiscount: 25000, minSpend: 80000 },
]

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
