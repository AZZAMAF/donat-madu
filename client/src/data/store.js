import { FOOTER } from './content'

// Alamat server Express. Diambil dari VITE_API_URL di client/.env kalau ada (lihat client/.env.example).
// Vite hanya membaca variabel yang namanya diawali VITE_, dan nilainya ikut masuk ke file build.
// Kosong ('') artinya website dan API ada di alamat yang sama (server mengirim website, lihat CLIENT_DIST).
export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001'

// Nomor WhatsApp toko diambil dari kontak footer supaya cukup diubah di satu tempat.
export const WHATSAPP_NUMBER = FOOTER.contact.phone.replace(/\D/g, '')

export const STORAGE_KEYS = {
  cart: 'madu_donat_cart',
  wishlist: 'madu_donat_wishlist',
  // Id akun pemilik keranjang dan wishlist di browser. null artinya milik pengunjung yang belum masuk.
  savedItemsOwner: 'madu_donat_saved_owner',
  // 'true' kalau ada perubahan keranjang atau wishlist yang belum sampai ke server (lihat ShopContext.jsx).
  cartUnsaved: 'madu_donat_cart_unsaved',
  wishlistUnsaved: 'madu_donat_wishlist_unsaved',
  notes: 'madu_donat_wishlist_notes',
  // Key lama: dulu pesanan dan produk editan admin disimpan di browser. Sekarang hanya dihapus saat halaman dibuka.
  oldOrders: 'madu_donat_orders',
  oldProducts: 'madu_donat_products',
  // Key lama untuk alamat dan data diri. Sekarang keduanya ada di database.
  oldProfiles: 'madu_donat_profiles',
  voucher: 'madu_donat_voucher',
  lastEmail: 'madu_donat_last_email',
}
