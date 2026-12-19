// Aturan hitung voucher versi server. Daftar vouchernya ada di tabel vouchers (lihat add-vouchers.sql),
// dan diatur admin dari dashboard. Server menghitung diskonnya sendiri, karena angka dari browser bisa diubah orang.
// Aturan yang sama ada di client/src/utils/order.js. test/vouchers.test.js gagal kalau hasil keduanya berbeda.
//
// type:
// - percent  : potongan persen dari subtotal, paling banyak sebesar maxDiscount
// - fixed    : potongan nominal tetap, paling banyak sebesar subtotal
// - shipping : gratis ongkir
// Ongkir untuk pengiriman 'antar', dalam rupiah. Harus sama dengan SHIPPING_FEE di client/src/data/vouchers.js.
export const SHIPPING_FEE = 10000

// Satu baris tabel vouchers menjadi object yang dipakai server dan website.
export function toVoucher(row) {
  return {
    code: row.code,
    title: row.title,
    description: row.description,
    type: row.type,
    value: row.value,
    maxDiscount: row.max_discount,
    minSpend: row.min_spend,
    color: row.color,
    // DATE dibaca sebagai teks YYYY-MM-DD (lihat db.js), jadi tidak bergeser karena zona waktu.
    validUntil: row.valid_until,
    flash: row.is_flash,
    isActive: row.is_active,
  }
}

// Mencari voucher yang belum dihapus berdasarkan kode. Huruf kecil dianggap sama dengan huruf besar.
// Hasilnya null kalau tidak ada. Masa berlakunya dicek terpisah dengan isVoucherActive.
export async function findVoucher(db, code) {
  const result = await db.query('SELECT * FROM vouchers WHERE code = $1 AND is_active', [String(code).trim().toUpperCase()])
  return result.rows[0] ? toVoucher(result.rows[0]) : null
}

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

  // Potongan tetap tidak boleh lebih besar dari harga donatnya, supaya total tidak minus.
  if (voucher.type === 'fixed') {
    return Math.min(voucher.value, subtotal)
  }

  // Sisanya pasti tipe 'percent'.
  const discount = Math.round((subtotal * voucher.value) / 100)
  if (discount > voucher.maxDiscount) {
    return voucher.maxDiscount
  }
  return discount
}
