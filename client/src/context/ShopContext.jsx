import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { ADMIN_ACCOUNT, API_URL, DEMO_CUSTOMER, STORAGE_KEYS } from '../data/store'
import useLocalStorage from '../hooks/useLocalStorage'

// Semua data yang dipakai bersama oleh banyak halaman ada di sini:
// produk, keranjang, wishlist, akun, pesanan, dan voucher yang sedang dipakai.
//
// Yang dari database (lewat server): daftar menu dan penyimpanan pesanan baru.
// Yang masih simulasi di localStorage: akun, edit produk admin, ubah status, dan pembatalan.
//
// useLocalStorage dipakai seperti useState, tapi isinya tidak hilang saat halaman di-refresh.
const ShopContext = createContext(null)

export function ShopProvider({ children }) {
  // --- PRODUK ---
  // Daftar donat dari database. Awalnya kosong karena data baru datang setelah fetch selesai.
  const [baseMenu, setBaseMenu] = useState([])
  // Nama kategori dari database, dipakai untuk tombol filter menu.
  const [categories, setCategories] = useState([])
  // true selama menu masih diambil, supaya halaman bisa menampilkan "Memuat menu...".
  const [loading, setLoading] = useState(true)
  // Pesan error kalau menu gagal diambil. null artinya tidak ada error.
  const [error, setError] = useState(null)
  // Daftar produk versi admin (simulasi). null artinya admin belum mengedit apa pun.
  const [customProducts, setCustomProducts] = useLocalStorage(STORAGE_KEYS.products, null)

  // TUGAS: FETCH DATA DENGAN useEffect.
  // Mengambil menu dari server Express, yang membacanya dari PostgreSQL.
  // Kapan jalan: satu kali, setelah tampilan pertama muncul.
  // Arti dependency array []: tidak ada nilai yang dipantau, jadi effect tidak diulang saat
  // state berubah. Tanpa [], setiap setBaseMenu memicu render, lalu fetch lagi, tanpa henti.
  // (Di mode dev request terlihat dua kali karena StrictMode sengaja mengulang effect.)
  useEffect(() => {
    // Fungsi async dibuat di dalam, karena fungsi yang diberikan ke useEffect tidak boleh async.
    const loadMenu = async () => {
      try {
        const response = await fetch(`${API_URL}/api/menu`)
        // fetch tidak menganggap status 500 sebagai error, jadi harus dicek sendiri.
        if (!response.ok) {
          throw new Error('Server menjawab dengan status ' + response.status)
        }
        const data = await response.json()
        setBaseMenu(data.items)
        setCategories(data.categories)
      } catch (fetchError) {
        console.error('Gagal memuat menu:', fetchError)
        setError('Gagal memuat menu.')
      } finally {
        // Dijalankan saat berhasil maupun gagal, supaya tulisan "Memuat menu..." selalu hilang.
        setLoading(false)
      }
    }

    loadMenu()
  }, [])

  // Kalau admin pernah mengedit produk di browser ini, versi admin yang tampil, bukan dari database.
  const products = customProducts ?? baseMenu
  // Mencari satu produk. Number() dipakai karena id dari URL berupa teks.
  // [products]: fungsi ini dibuat ulang hanya saat daftar produk berubah.
  const getProduct = useCallback((id) => products.find((p) => p.id === Number(id)), [products])

  // Admin menyimpan produk (simulasi, hanya di browser ini). Ada id = edit, tanpa id = produk baru.
  // Produk baru tidak ada di database, jadi server akan menolaknya saat checkout.
  const saveProduct = (product) => {
    const list = products
    if (product.id) {
      setCustomProducts(list.map((p) => (p.id === product.id ? product : p)))
    } else {
      const nextId = list.reduce((max, p) => Math.max(max, p.id), 0) + 1
      setCustomProducts([...list, { ...product, id: nextId }])
    }
  }
  // Admin menghapus produk (simulasi, database tidak berubah).
  const deleteProduct = (id) => setCustomProducts(products.filter((p) => p.id !== id))
  // Membuang semua editan admin, sehingga menu dari database tampil lagi.
  const resetProducts = () => setCustomProducts(null)

  // --- TOAST (notifikasi kecil) ---
  // Notifikasi yang sedang tampil. null artinya tidak ada.
  const [toast, setToast] = useState(null)
  // Menampilkan notifikasi. id dari waktu membuat pesan yang sama tetap dianggap baru.
  // []: fungsi cukup dibuat sekali karena tidak bergantung pada state lain.
  const showToast = useCallback((message) => setToast({ message, id: Date.now() }), [])
  // Menghilangkan notifikasi secara otomatis setelah 2,6 detik.
  // Kapan jalan: setelah tampilan pertama, lalu setiap kali toast berubah.
  // Arti dependency array [toast]: effect hanya diulang kalau isi toast berganti.
  // return membersihkan timer lama, supaya notifikasi baru tidak ikut hilang terlalu cepat.
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 2600)
    return () => clearTimeout(timer)
  }, [toast])

  // --- KERANJANG ---
  // Isi keranjang. Satu item: { id, name, price, image, qty }.
  const [cart, setCart] = useLocalStorage(STORAGE_KEYS.cart, [])
  // true kalau panel keranjang kecil di header sedang terbuka.
  const [isCartOpen, setIsCartOpen] = useState(false)

  // Menambah donat ke keranjang. Kalau donatnya sudah ada, cukup jumlahnya yang ditambah (maksimal 99).
  const addToCart = (item, qty = 1) => {
    setCart((current) => {
      const available = current.find((c) => c.id === item.id)
      if (available) {
        return current.map((c) => (c.id === item.id ? { ...c, qty: Math.min(99, c.qty + qty) } : c))
      }
      const { id, name, price, image } = item
      return [...current, { id, name, price, image, qty }]
    })
    showToast(`${item.name} masuk keranjang`)
  }
  // Menghapus satu jenis donat dari keranjang.
  const removeFromCart = (id) => setCart((current) => current.filter((c) => c.id !== id))
  // Mengganti jumlah satu jenis donat.
  const changeQty = (id, qty) => setCart((current) => current.map((c) => (c.id === id ? { ...c, qty } : c)))
  // Mengosongkan keranjang, dipakai juga setelah checkout berhasil.
  const clearCart = () => setCart([])
  // Jumlah semua donat, untuk angka di ikon keranjang. Dihitung dari cart, jadi tidak perlu state sendiri.
  const totalQty = cart.reduce((total, item) => total + item.qty, 0)

  // --- VOUCHER YANG DIPILIH ---
  // Kode voucher yang sedang dipakai. '' artinya tidak memakai voucher.
  const [voucherCode, setVoucherCode] = useLocalStorage(STORAGE_KEYS.voucher, '')

  // --- WISHLIST ---
  // Daftar id donat yang diberi tanda hati, contoh: [1, 14].
  const [wishlist, setWishlist] = useLocalStorage(STORAGE_KEYS.wishlist, [])
  // Mengecek apakah satu donat ada di wishlist.
  const isWishlisted = (id) => wishlist.includes(id)
  // Tombol hati: hapus kalau sudah ada, tambahkan kalau belum ada.
  const toggleWishlist = (item) => {
    if (wishlist.includes(item.id)) {
      setWishlist(wishlist.filter((id) => id !== item.id))
      showToast(`${item.name} dihapus dari wishlist`)
    } else {
      setWishlist([...wishlist, item.id])
      showToast(`${item.name} masuk wishlist`)
    }
  }

  // --- AKUN (SIMULASI, tersimpan di localStorage) ---
  // Semua akun yang pernah daftar di browser ini.
  const [users, setUsers] = useLocalStorage(STORAGE_KEYS.users, [])
  // "Ingat saya" dimatikan: sesi hanya bertahan selama tab browser masih terbuka
  // (sessionStorage hilang saat tab ditutup). Dicek sekali sebelum sesi dibaca.
  // useState dipakai hanya karena fungsinya jalan di render pertama, nilainya tidak dipakai.
  useState(() => {
    try {
      if (localStorage.getItem(STORAGE_KEYS.remember) === 'false' && !sessionStorage.getItem(STORAGE_KEYS.remember)) {
        localStorage.removeItem(STORAGE_KEYS.session)
      }
    } catch {
      // localStorage tidak tersedia, abaikan
    }
  })
  // Akun yang sedang masuk. null artinya belum login.
  const [user, setUser] = useLocalStorage(STORAGE_KEYS.session, null)
  // Email terakhir yang dipakai masuk, untuk mengisi form login otomatis.
  const [lastEmail, setLastEmail] = useLocalStorage(STORAGE_KEYS.lastEmail, '')

  // Menandai akun sebagai sedang masuk. Dipanggil oleh register, login, dan loginWithGoogle.
  const startSession = (account, remember = true) => {
    try {
      localStorage.setItem(STORAGE_KEYS.remember, String(remember))
      sessionStorage.setItem(STORAGE_KEYS.remember, '1')
    } catch {
      // abaikan
    }
    setLastEmail(account.email)
    setUser(withoutPassword(account))
  }

  // Mendaftarkan akun baru, lalu langsung masuk. Email yang sudah terdaftar ditolak.
  const register = ({ name, email, phone, password }) => {
    const cleanEmail = email.trim().toLowerCase()
    if (cleanEmail === ADMIN_ACCOUNT.email || users.some((u) => u.email === cleanEmail)) {
      return { ok: false, message: 'Email sudah terdaftar. Silakan masuk.' }
    }
    const newUser = { name: name.trim(), email: cleanEmail, phone: phone.trim(), password, address: '', role: 'customer', provider: 'email', addresses: [] }
    setUsers([...users, newUser])
    startSession(newUser)
    return { ok: true }
  }

  // Masuk dengan email dan password (simulasi, dicek di browser).
  const login = (email, password, remember = true) => {
    const cleanEmail = email.trim().toLowerCase()
    if (cleanEmail === ADMIN_ACCOUNT.email && password === ADMIN_ACCOUNT.password) {
      startSession(ADMIN_ACCOUNT, remember)
      return { ok: true, role: 'admin' }
    }
    // Akun pelanggan demo dibuat otomatis saat pertama kali dipakai.
    let list = users
    if (cleanEmail === DEMO_CUSTOMER.email && !users.some((u) => u.email === DEMO_CUSTOMER.email)) {
      list = [...users, DEMO_CUSTOMER]
      setUsers(list)
    }
    const found = list.find((u) => u.email === cleanEmail && u.password === password)
    if (!found) {
      const known = cleanEmail === ADMIN_ACCOUNT.email || list.some((u) => u.email === cleanEmail)
      return { ok: false, message: known ? 'Password salah. Coba lagi.' : 'Email tidak terdaftar. Cek lagi ejaannya atau daftar akun baru.' }
    }
    startSession(found, remember)
    return { ok: true, role: found.role }
  }

  // Login Google: data profil (nama, email, foto) datang dari Google atau dari mode demo.
  // Kalau email belum pernah terdaftar, akun baru dibuat otomatis.
  const loginWithGoogle = ({ name, email, picture }) => {
    const cleanEmail = email.trim().toLowerCase()
    const existing = users.find((u) => u.email === cleanEmail)
    const account = existing
      ? { ...existing, picture: picture || existing.picture, provider: 'google' }
      : { name, email: cleanEmail, phone: '', address: '', picture, role: 'customer', provider: 'google', addresses: [] }
    setUsers(existing ? users.map((u) => (u.email === cleanEmail ? account : u)) : [...users, account])
    startSession(account)
    return { ok: true, role: account.role }
  }

  // Keluar dari akun.
  const logout = () => setUser(null)

  // Mengubah data akun yang sedang masuk, di sesi dan di daftar semua akun.
  const updateProfile = (changes) => {
    const updated = { ...user, ...changes }
    setUser(updated)
    setUsers(users.map((u) => (u.email === user.email ? { ...u, ...changes } : u)))
  }

  // --- ALAMAT TERSIMPAN (milik user yang sedang masuk) ---
  // Menambah atau mengedit alamat. Hanya satu alamat yang boleh menjadi alamat utama.
  const saveAddress = (address) => {
    const list = user.addresses ?? []
    const saved = address.id ? address : { ...address, id: Date.now(), isDefault: address.isDefault || list.length === 0 }
    let next = address.id ? list.map((a) => (a.id === saved.id ? saved : a)) : [...list, saved]
    if (saved.isDefault) next = next.map((a) => ({ ...a, isDefault: a.id === saved.id }))
    const main = next.find((a) => a.isDefault)
    updateProfile({ addresses: next, address: main?.address ?? user.address })
  }
  // Menghapus alamat. Kalau alamat utama yang dihapus, alamat pertama yang tersisa menggantikannya.
  const deleteAddress = (id) => {
    let next = (user.addresses ?? []).filter((a) => a.id !== id)
    if (next.length && !next.some((a) => a.isDefault)) next = next.map((a, i) => ({ ...a, isDefault: i === 0 }))
    updateProfile({ addresses: next, address: next.find((a) => a.isDefault)?.address ?? '' })
  }
  // Menjadikan satu alamat sebagai alamat utama.
  const setDefaultAddress = (id) => {
    const next = (user.addresses ?? []).map((a) => ({ ...a, isDefault: a.id === id }))
    updateProfile({ addresses: next, address: next.find((a) => a.isDefault)?.address ?? '' })
  }

  // --- PESANAN ---
  // Salinan pesanan di browser ini, untuk halaman sukses, riwayat profil, dan admin.
  // Pesanan aslinya tersimpan di PostgreSQL.
  const [orders, setOrders] = useLocalStorage(STORAGE_KEYS.orders, [])

  // Mengirim pesanan ke server supaya disimpan ke database.
  // Hasilnya { ok: true, order } kalau berhasil, atau { ok: false, message } kalau gagal.
  const placeOrder = async (orderData) => {
    try {
      // Harga tidak dikirim, karena server mengambil harga asli dari database.
      const orderItems = []
      for (const cartItem of orderData.items) {
        orderItems.push({ id: cartItem.id, quantity: cartItem.qty })
      }

      const response = await fetch(`${API_URL}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: orderData.customer.name,
          customerPhone: orderData.customer.phone,
          customerAddress: orderData.customer.address,
          note: orderData.customer.note,
          deliveryMethod: orderData.delivery,
          paymentMethod: orderData.payment,
          voucherCode: orderData.voucherCode,
          items: orderItems,
        }),
      })
      const data = await response.json()

      // Pesanan ditolak server. Keranjang tidak dikosongkan supaya pelanggan bisa memperbaikinya.
      if (!response.ok) {
        return { ok: false, message: data.message }
      }

      // Server tidak mengirim gambar, jadi gambarnya diambil dari keranjang.
      const savedItems = []
      for (const savedItem of data.items) {
        const cartItem = orderData.items.find((item) => item.id === savedItem.id)
        savedItems.push({
          id: savedItem.id,
          name: savedItem.name,
          price: savedItem.price,
          image: cartItem.image,
          qty: savedItem.quantity,
        })
      }

      // Nama kolom database diubah ke nama yang sudah dipakai halaman-halaman lain.
      const order = {
        id: data.order.order_code,
        items: savedItems,
        customer: orderData.customer,
        delivery: data.order.delivery_method,
        payment: data.order.payment_method,
        subtotal: data.order.subtotal,
        shipping: data.order.shipping_fee,
        discount: data.order.discount,
        total: data.order.total,
        voucherCode: data.order.voucher_code,
        userEmail: user?.email ?? null,
        // Di database statusnya 'pending', di layar ditulis dalam bahasa Indonesia.
        status: 'Menunggu Konfirmasi',
        createdAt: data.order.created_at,
      }
      setOrders((current) => [order, ...current])
      clearCart()
      setVoucherCode('')
      return { ok: true, order: order }
    } catch (fetchError) {
      // Masuk ke sini kalau server mati atau koneksi terputus.
      console.error('Gagal mengirim pesanan:', fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }
  // Admin mengganti status pesanan (simulasi, status di database tetap 'pending').
  const updateOrderStatus = (id, status) =>
    setOrders((current) => current.map((o) => (o.id === id ? { ...o, status } : o)))
  // Pelanggan membatalkan pesanan (simulasi, status di database tetap 'pending').
  const cancelOrder = (id) =>
    setOrders((current) => current.map((o) => (o.id === id ? { ...o, status: 'Dibatalkan', cancelledAt: new Date().toISOString() } : o)))
  // Mencari satu pesanan berdasarkan nomornya.
  const getOrder = (id) => orders.find((o) => o.id === id)

  const value = {
    products, categories, loading, error, getProduct, saveProduct, deleteProduct, resetProducts,
    cart, isCartOpen, setIsCartOpen, addToCart, removeFromCart, changeQty, clearCart, totalQty,
    voucherCode, setVoucherCode,
    wishlist, isWishlisted, toggleWishlist,
    user, lastEmail, register, login, loginWithGoogle, logout, updateProfile, saveAddress, deleteAddress, setDefaultAddress,
    orders, placeOrder, updateOrderStatus, cancelOrder, getOrder,
    toast, showToast,
  }

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>
}

// Membuang password sebelum akun disimpan sebagai sesi.
function withoutPassword(account) {
  const { password: _password, ...rest } = account
  return rest
}

// Dipakai halaman dan komponen untuk mengambil data dari ShopContext.
// eslint-disable-next-line react-refresh/only-export-components
export function useShop() {
  const context = useContext(ShopContext)
  if (!context) throw new Error('useShop harus dipakai di dalam <ShopProvider>.')
  return context
}
