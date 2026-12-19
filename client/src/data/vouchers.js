// Daftar voucher ada di database dan diatur admin dari dashboard (tab Voucher).
// Website mengambilnya lewat GET /api/vouchers (lihat ShopContext.jsx).
// File ini hanya berisi ongkir, label jenis voucher, dan isi tetap halaman Promo.

// Ongkir untuk pengiriman 'antar'. PENTING: harus sama dengan SHIPPING_FEE di server/vouchers.js.
export const SHIPPING_FEE = 10000

export const VOUCHER_TYPE_LABELS = {
  percent: 'Diskon %',
  fixed: 'Potongan Harga',
  shipping: 'Gratis Ongkir',
}

export const PROMO_PROGRAMS = [
  { title: 'Beli 6 Lebih Hemat', description: '6-Box Honey Assortment lebih hemat dibanding beli enam donat satuan.', icon: 'box' },
  { title: 'Ulang Tahun Gratis Donat', description: 'Tunjukkan KTP di toko saat ulang tahun, dapat 1 Classic Wildflower Glaze gratis.', icon: 'star' },
  { title: 'Antar Hangat 45 Menit', description: 'Pesanan se-Jakarta Selatan sampai dalam 45 menit, masih hangat.', icon: 'truck' },
  { title: 'Kumpulkan Poin Madu', description: 'Setiap belanja Rp 10.000 dapat 1 poin. 50 poin bisa ditukar 1 box donat.', icon: 'flower' },
]

export const PROMO_SLIDES = [
  {
    eyebrow: 'Promo Akhir Tahun',
    title: 'Diskon 15% untuk Semua Donat Madu',
    description: 'Pakai kode HONEY15 untuk belanja minimal Rp 100.000.',
    code: 'HONEY15',
    image: '/images/menu-1.jpg',
    bg: '#F2A81D',
    dark: true,
  },
  {
    eyebrow: 'Khusus Pelanggan Baru',
    title: 'Pesanan Pertama Hemat Rp 10.000',
    description: 'Coba donat madu favoritmu dengan kode MADUBARU.',
    code: 'MADUBARU',
    image: '/images/menu-6.jpg',
    bg: '#BD4A42',
  },
  {
    eyebrow: 'Antar Hangat',
    title: 'Gratis Ongkir Se-Jakarta',
    description: 'Belanja minimal Rp 75.000 dan donat sampai tanpa ongkir.',
    code: 'ONGKIRGRATIS',
    image: '/images/menu-3.jpg',
    bg: '#718D62',
  },
  {
    eyebrow: 'Untuk Kantor & Acara',
    title: 'Box Sharing Hemat 20%',
    description: 'Pesan 12-Box Office Sharing lebih hemat dengan kode BOXHEMAT.',
    code: 'BOXHEMAT',
    image: '/images/menu-9.jpg',
    bg: '#5C7181',
  },
]
