import { FOOTER } from './content'

// Alamat server Express. Cukup diubah di sini kalau port atau alamat server berubah.
export const API_URL = 'http://localhost:3001'

// Nomor WhatsApp toko diambil dari kontak footer supaya cukup diubah di satu tempat.
export const WHATSAPP_NUMBER = FOOTER.contact.phone.replace(/\D/g, '')

export const STORAGE_KEYS = {
  cart: 'madu_donat_cart',
  wishlist: 'madu_donat_wishlist',
  notes: 'madu_donat_wishlist_notes',
  // Key lama: dulu pesanan dan produk editan admin disimpan di browser. Sekarang hanya dihapus saat halaman dibuka.
  oldOrders: 'madu_donat_orders',
  oldProducts: 'madu_donat_products',
  // Key lama untuk alamat dan data diri. Sekarang keduanya ada di database.
  oldProfiles: 'madu_donat_profiles',
  voucher: 'madu_donat_voucher',
  lastEmail: 'madu_donat_last_email',
}
