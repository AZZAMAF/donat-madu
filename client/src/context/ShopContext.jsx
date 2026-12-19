import { createAuthClient } from 'better-auth/client'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { API_URL, STORAGE_KEYS } from '../data/store'
import useLocalStorage from '../hooks/useLocalStorage'
import { getFulfillmentCode, toClientOrder } from '../utils/order'

// Semua data yang dipakai bersama oleh banyak halaman ada di sini:
// produk, keranjang, wishlist, akun, pesanan, dan voucher yang sedang dipakai.
//
// Yang dari database (lewat server): daftar menu, login, pesanan, pembayaran, pembatalan,
// serta edit produk dan ubah status pesanan oleh admin.
// Alamat tersimpan dan data diri juga di database.
// Yang tetap di localStorage (tidak perlu login): keranjang, wishlist, dan voucher yang dipilih.
//
// useLocalStorage dipakai seperti useState, tapi isinya tidak hilang saat halaman di-refresh.
const ShopContext = createContext(null)

// Penghubung ke Better Auth di server. Isinya fungsi siap pakai: signUp, signIn, signOut, getSession.
// Cookie login dikirim dan disimpan otomatis, jadi kita tidak perlu mengurusnya sendiri.
const authClient = createAuthClient({ baseURL: API_URL })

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

  // Mengambil menu dari server Express, yang membacanya dari PostgreSQL.
  // Dibuat terpisah dari useEffect, supaya bisa dipanggil lagi setelah admin mengubah produk.
  // []: fungsi cukup dibuat sekali karena hanya memakai fungsi set dari useState.
  const loadMenu = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/menu`)
      // fetch tidak menganggap status 500 sebagai error, jadi harus dicek sendiri.
      if (!response.ok) {
        throw new Error('Server menjawab dengan status ' + response.status)
      }
      const data = await response.json()
      setBaseMenu(data.items)
      setCategories(data.categories)
      setError(null)
    } catch (fetchError) {
      console.error('Gagal memuat menu:', fetchError)
      setError('Gagal memuat menu.')
    } finally {
      // Dijalankan saat berhasil maupun gagal, supaya tulisan "Memuat menu..." selalu hilang.
      setLoading(false)
    }
  }, [])

  // TUGAS: FETCH DATA DENGAN useEffect.
  // Mengambil menu dari server Express, yang membacanya dari PostgreSQL.
  // Kapan jalan: satu kali, setelah tampilan pertama muncul.
  // Arti dependency array []: tidak ada nilai yang dipantau, jadi effect tidak diulang saat
  // state berubah. Tanpa [], setiap setBaseMenu memicu render, lalu fetch lagi, tanpa henti.
  // (Di mode dev request terlihat dua kali karena StrictMode sengaja mengulang effect.)
  // loadMenu tidak pernah berubah (lihat useCallback di atas), jadi effect ini tetap jalan sekali.
  useEffect(() => {
    loadMenu()
  }, [loadMenu])

  // --- VOUCHER ---
  // Voucher yang masih bisa dipakai hari ini, dari tabel vouchers (GET /api/vouchers).
  // Kosong saat server mati: semua kode voucher dianggap tidak ada, dan server tetap mengecek ulang saat checkout.
  const [vouchers, setVouchers] = useState([])
  const loadVouchers = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/api/vouchers`)
      if (!response.ok) throw new Error('Server menjawab dengan status ' + response.status)
      const data = await response.json()
      setVouchers(data.vouchers)
    } catch (fetchError) {
      console.error('Gagal memuat voucher:', fetchError)
    }
  }, [])
  useEffect(() => {
    loadVouchers()
  }, [loadVouchers])

  const products = baseMenu
  // Mencari satu produk. Number() dipakai karena id dari URL berupa teks.
  // [products]: fungsi ini dibuat ulang hanya saat daftar produk berubah.
  const getProduct = useCallback((id) => products.find((p) => p.id === Number(id)), [products])

  // Mengirim request yang butuh login ke server, lalu membaca jawabannya.
  // Hasilnya { ok: true, data } kalau berhasil, atau { ok: false, message } kalau gagal.
  const apiRequest = async (path, method, body) => {
    try {
      const response = await fetch(`${API_URL}${path}`, {
        method: method,
        // Cookie login harus ikut, karena server mengecek akun (dan role admin) dari session.
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      })
      const data = await response.json()
      if (!response.ok) {
        return { ok: false, message: data.message }
      }
      return { ok: true, data: data }
    } catch (fetchError) {
      console.error('Request gagal:', path, fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }
  // Request ke /api/admin/..., hanya berhasil kalau akunnya admin.
  const adminRequest = (path, method, body) => apiRequest(`/api/admin${path}`, method, body)

  // Admin menyimpan produk ke database. Ada id = edit, tanpa id = produk baru.
  // Setelah berhasil, menu diambil ulang supaya toko dan dashboard memakai data terbaru.
  const saveProduct = async (product) => {
    const body = {
      name: product.name,
      description: product.description,
      price: product.price,
      category: product.category,
      image: product.image,
      // null artinya stok tidak dibatasi.
      stock: product.stock,
    }
    const result = product.id
      ? await adminRequest(`/menu/${product.id}`, 'PUT', body)
      : await adminRequest('/menu', 'POST', body)
    if (result.ok) await loadMenu()
    return result
  }
  // Admin menghapus produk. Di database produknya hanya disembunyikan, supaya pesanan lama tetap utuh.
  const deleteProduct = async (id) => {
    const result = await adminRequest(`/menu/${id}`, 'DELETE')
    if (result.ok) await loadMenu()
    return result
  }

  // Admin menyimpan voucher. isNew true = voucher baru (POST), false = mengubah voucher lama (PUT).
  // Setelah berhasil, daftar voucher toko diambil ulang, supaya halaman Promo dan checkout ikut berubah.
  const saveVoucher = async (voucher, isNew) => {
    const result = isNew
      ? await adminRequest('/vouchers', 'POST', voucher)
      : await adminRequest(`/vouchers/${voucher.code}`, 'PUT', voucher)
    if (result.ok) await loadVouchers()
    return result
  }
  // Admin menghapus (isActive false) atau mengembalikan (isActive true) voucher.
  const setVoucherActive = async (code, isActive) => {
    const result = isActive
      ? await adminRequest(`/vouchers/${code}/restore`, 'POST')
      : await adminRequest(`/vouchers/${code}`, 'DELETE')
    if (result.ok) await loadVouchers()
    return result
  }

  // Admin mengembalikan produk yang sudah dihapus, supaya tampil lagi di toko.
  const restoreProduct = async (id) => {
    const result = await adminRequest(`/menu/${id}/restore`, 'POST')
    if (result.ok) await loadMenu()
    return result
  }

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

  // Jumlah terbanyak satu donat yang boleh ada di keranjang: sisa stok, atau 99 kalau stoknya tidak dibatasi.
  // Stok dibaca dari daftar menu terbaru. Server tetap mengecek lagi saat checkout.
  const getMaxQty = (id) => {
    const stock = products.find((p) => p.id === id)?.stock
    return stock === null || stock === undefined ? 99 : Math.min(99, stock)
  }

  // Menambah donat ke keranjang. Kalau donatnya sudah ada, cukup jumlahnya yang ditambah (maksimal sisa stok).
  const addToCart = (item, qty = 1) => {
    const maxQty = getMaxQty(item.id)
    if (maxQty === 0) {
      showToast(`${item.name} sudah habis`)
      return
    }
    const inCart = cart.find((c) => c.id === item.id)?.qty ?? 0
    if (inCart >= maxQty) {
      showToast(`Stok ${item.name} tinggal ${maxQty}`)
      return
    }
    setCart((current) => {
      const available = current.find((c) => c.id === item.id)
      if (available) {
        return current.map((c) => (c.id === item.id ? { ...c, qty: Math.min(maxQty, c.qty + qty) } : c))
      }
      const { id, name, price, image } = item
      return [...current, { id, name, price, image, qty: Math.min(maxQty, qty) }]
    })
    showToast(`${item.name} masuk keranjang`)
  }
  // Menghapus satu jenis donat dari keranjang.
  const removeFromCart = (id) => setCart((current) => current.filter((c) => c.id !== id))
  // Mengganti jumlah satu jenis donat.
  const changeQty = (id, qty) => setCart((current) => current.map((c) => (c.id === id ? { ...c, qty: Math.min(qty, Math.max(1, getMaxQty(id))) } : c)))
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

  // --- AKUN (LOGIN ASLI LEWAT BETTER AUTH) ---
  // Data akun dari server: id, name, email, phone, role. null artinya belum login.
  // Password tidak pernah disimpan di sini. Bukti login berupa cookie yang dijaga browser.
  const [account, setAccount] = useState(null)
  // true selama kita belum tahu apakah pengunjung sudah login. Dipakai App.jsx supaya
  // halaman profil tidak langsung melempar ke login saat di-refresh.
  const [isSessionLoading, setIsSessionLoading] = useState(true)
  // Alamat tersimpan milik akun yang sedang login, dari database. Alamat utama paling depan.
  const [addresses, setAddresses] = useState([])
  // true selama alamat masih diambil, supaya form checkout tidak terisi kosong saat di-refresh.
  const [isAddressesLoading, setIsAddressesLoading] = useState(true)
  // Email terakhir yang dipakai masuk, untuk mengisi form login otomatis.
  const [lastEmail, setLastEmail] = useLocalStorage(STORAGE_KEYS.lastEmail, '')

  // true kalau server mengaktifkan login Google (GET /api/config). Tombol Google hanya tampil kalau true.
  const [isGoogleLoginEnabled, setIsGoogleLoginEnabled] = useState(false)
  useEffect(() => {
    fetch(`${API_URL}/api/config`)
      .then((response) => (response.ok ? response.json() : null))
      .then((config) => setIsGoogleLoginEnabled(Boolean(config?.googleLogin)))
      // Server mati: tombol Google tidak ditampilkan.
      .catch(() => setIsGoogleLoginEnabled(false))
  }, [])

  // Akun yang dipakai semua halaman: data dari server ditambah alamat tersimpannya.
  let user = null
  if (account) {
    user = { ...account, addresses: addresses }
  }

  // --- KERANJANG DAN WISHLIST DI AKUN ---
  // Belum masuk: keranjang dan wishlist hanya ada di localStorage.
  // Baru masuk atau daftar: isi browser digabung dengan isi akun (jumlah donat yang sama dijumlahkan),
  // lalu hasilnya disimpan ke akun. Setelah itu setiap perubahan ikut disimpan ke akun.
  // Keluar: keranjang dan wishlist di browser dikosongkan, karena isinya milik akun tadi.
  // savedItemsOwner mencatat akun pemilik isi browser. Kalau sama dengan akun yang masuk (misalnya setelah refresh),
  // isi browser hanya salinan isi akun, jadi tidak digabung supaya jumlahnya tidak dobel.
  const [savedItemsOwner, setSavedItemsOwner] = useLocalStorage(STORAGE_KEYS.savedItemsOwner, null)
  // Id akun yang isinya sudah selesai digabung. Selama belum, perubahan keranjang tidak dikirim ke server.
  const syncedUserId = useRef(null)
  // Tanda "ada perubahan yang belum sampai ke server", disimpan langsung di localStorage supaya tidak memicu render.
  // Perubahan dikirim 400 ms setelah terjadi. Kalau halaman ditutup atau pindah sebelum itu, tanda ini tetap ada,
  // dan saat halaman dibuka lagi isi browser dipakai, bukan isi akun yang belum sempat diperbarui.
  const isUnsaved = (key) => localStorage.getItem(key) === 'true'
  const setUnsaved = (key, value) => (value ? localStorage.setItem(key, 'true') : localStorage.removeItem(key))
  const accountId = account?.id ?? null
  useEffect(() => {
    if (isSessionLoading) return
    if (!accountId) {
      // Baru saja keluar, atau isi browser milik akun yang session-nya sudah habis.
      if (syncedUserId.current !== null || savedItemsOwner !== null) {
        setCart([])
        setWishlist([])
        setSavedItemsOwner(null)
        setUnsaved(STORAGE_KEYS.cartUnsaved, false)
        setUnsaved(STORAGE_KEYS.wishlistUnsaved, false)
        syncedUserId.current = null
      }
      return
    }
    // Daftar menu dibutuhkan untuk nama, harga, dan gambar donat di keranjang akun.
    // Kalau menu gagal dimuat, penggabungan ditunda: tanpa menu semua donat dianggap tidak dijual,
    // dan keranjang kosong akan tersimpan ke akun.
    if (loading || error || products.length === 0 || syncedUserId.current === accountId) return

    // Isi browser saat penggabungan dimulai. Kalau isi browser hanya salinan isi akun (setelah refresh),
    // yang ditambahkan ke isi akun hanya perubahan sejak saat ini. Kalau isi browser milik pengunjung,
    // semuanya ditambahkan. Dengan begitu donat yang ditambahkan selagi menunggu server tidak hilang.
    const isGuestCopy = savedItemsOwner !== accountId
    // Isi browser milik akun ini yang punya perubahan belum terkirim: isi browser yang dipakai.
    const keepLocalCart = !isGuestCopy && isUnsaved(STORAGE_KEYS.cartUnsaved)
    const keepLocalWishlist = !isGuestCopy && isUnsaved(STORAGE_KEYS.wishlistUnsaved)
    const startCart = isGuestCopy ? [] : cart
    const startWishlist = isGuestCopy ? [] : wishlist

    let ignore = false
    const mergeSavedItems = async () => {
      const result = await apiRequest('/api/saved-items', 'GET')
      if (ignore || !result.ok) return
      syncedUserId.current = accountId
      setSavedItemsOwner(accountId)
      setCart((current) => {
        const quantities = new Map()
        if (keepLocalCart) {
          for (const item of current) quantities.set(item.id, item.qty)
        } else {
          for (const item of result.data.cart) quantities.set(item.id, item.qty)
          // Tambahan dari browser: semua isi milik pengunjung, atau perubahan sejak penggabungan dimulai.
          for (const item of current) {
            const before = startCart.find((c) => c.id === item.id)?.qty ?? 0
            if (item.qty > before) quantities.set(item.id, (quantities.get(item.id) || 0) + item.qty - before)
          }
        }
        const merged = []
        for (const [id, qty] of quantities) {
          const product = products.find((p) => p.id === id)
          // Donat yang sudah tidak dijual dibuang dari keranjang.
          if (!product || product.stock === 0) continue
          const maxQty = product.stock === null || product.stock === undefined ? 99 : Math.min(99, product.stock)
          merged.push({ id, name: product.name, price: product.price, image: product.image, qty: Math.min(qty, maxQty) })
        }
        return merged
      })
      setWishlist((current) => {
        if (keepLocalWishlist) return current.filter((id) => products.some((p) => p.id === id))
        const added = current.filter((id) => !startWishlist.includes(id))
        return [...new Set([...result.data.wishlist, ...added])].filter((id) => products.some((p) => p.id === id))
      })
    }
    mergeSavedItems()
    return () => {
      ignore = true
    }
    // Hanya diulang saat akun berganti atau menu selesai dimuat. cart dan wishlist dibaca sekali saat penggabungan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, isSessionLoading, loading, error])

  // Menyimpan keranjang ke akun setiap kali isinya berubah, setelah penggabungan selesai.
  // Ditunda 400 ms, supaya menekan + lima kali cepat hanya mengirim satu request.
  useEffect(() => {
    if (!accountId || syncedUserId.current !== accountId) return
    setUnsaved(STORAGE_KEYS.cartUnsaved, true)
    // ignore: perubahan yang lebih baru sudah menunggu, jadi tanda belum-terkirim jangan dihapus dulu.
    let ignore = false
    const timer = setTimeout(() => {
      apiRequest('/api/cart', 'PUT', { items: cart.map((item) => ({ id: item.id, qty: item.qty })) })
        .then((result) => {
          if (!result.ok) return console.error('Keranjang gagal disimpan ke akun:', result.message)
          if (!ignore) setUnsaved(STORAGE_KEYS.cartUnsaved, false)
        })
    }, 400)
    return () => {
      ignore = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, accountId])

  // Sama seperti di atas, untuk wishlist.
  useEffect(() => {
    if (!accountId || syncedUserId.current !== accountId) return
    setUnsaved(STORAGE_KEYS.wishlistUnsaved, true)
    let ignore = false
    const timer = setTimeout(() => {
      apiRequest('/api/wishlist', 'PUT', { ids: wishlist })
        .then((result) => {
          if (!result.ok) return console.error('Wishlist gagal disimpan ke akun:', result.message)
          if (!ignore) setUnsaved(STORAGE_KEYS.wishlistUnsaved, false)
        })
    }, 400)
    return () => {
      ignore = true
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wishlist, accountId])

  // Mengambil alamat setiap kali akun berganti (login, logout, atau selesai membaca session).
  // Kapan jalan: setelah session selesai dibaca, lalu setiap kali email akun berubah.
  // Arti dependency array [addressOwner, isSessionLoading]: tidak diulang saat state lain berubah.
  const addressOwner = account?.email ?? null
  useEffect(() => {
    if (isSessionLoading) return
    if (!addressOwner) {
      setAddresses([])
      setIsAddressesLoading(false)
      return
    }
    // ignore menjadi true kalau akun sudah berganti sebelum fetch selesai.
    let ignore = false
    const loadAddresses = async () => {
      setIsAddressesLoading(true)
      try {
        const response = await fetch(`${API_URL}/api/addresses`, { credentials: 'include' })
        const data = await response.json()
        if (!response.ok) throw new Error(data.message)
        if (!ignore) setAddresses(data.addresses)
      } catch (fetchError) {
        console.error('Gagal memuat alamat:', fetchError)
      } finally {
        if (!ignore) setIsAddressesLoading(false)
      }
    }
    loadAddresses()
    return () => { ignore = true }
  }, [addressOwner, isSessionLoading])

  // Menanyakan ke server: "cookie ini milik siapa?", supaya tetap login setelah refresh.
  // Kapan jalan: satu kali, setelah tampilan pertama muncul.
  // Arti dependency array []: tidak ada nilai yang dipantau, jadi tidak diulang saat state berubah.
  useEffect(() => {
    const loadSession = async () => {
      // Data login simulasi versi lama berisi password asli, jadi dihapus dari browser.
      localStorage.removeItem('madu_donat_users')
      localStorage.removeItem('madu_donat_session')
      localStorage.removeItem('madu_donat_remember')
      // Salinan pesanan, produk editan admin, dan alamat versi lama. Sekarang semuanya dibaca dari database.
      localStorage.removeItem(STORAGE_KEYS.oldOrders)
      localStorage.removeItem(STORAGE_KEYS.oldProducts)
      localStorage.removeItem(STORAGE_KEYS.oldProfiles)

      try {
        // data bernilai null kalau belum login.
        const { data } = await authClient.getSession()
        if (data) {
          // Cara masuk akun ini: 'google' kalau hanya terhubung dengan Google, selain itu 'email'.
          // Dipakai halaman profil untuk menulis "Masuk dengan Google".
          // Kalau daftar akun gagal dibaca, pengguna tetap dianggap masuk, hanya tulisannya 'email'.
          let provider = 'email'
          try {
            const { data: linkedAccounts } = await authClient.listAccounts()
            const providers = (linkedAccounts || []).map((item) => item.providerId)
            if (providers.includes('google') && !providers.includes('credential')) provider = 'google'
          } catch (accountsError) {
            console.error('Gagal membaca cara masuk akun:', accountsError)
          }
          setAccount({ ...data.user, provider: provider })
        }
      } catch (sessionError) {
        // Masuk ke sini kalau server mati. Pengunjung dianggap belum login.
        console.error('Gagal membaca session:', sessionError)
      } finally {
        setIsSessionLoading(false)
      }
    }

    loadSession()
  }, [])

  // Mendaftarkan akun baru. Better Auth langsung membuat session, jadi tidak perlu login lagi.
  // Hasilnya { ok: true } kalau berhasil, atau { ok: false, message } kalau gagal.
  const register = async ({ name, email, phone, password }) => {
    try {
      const { data, error: authError } = await authClient.signUp.email({
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password: password,
        // Link verifikasi di email membuka halaman profil setelah email terverifikasi.
        callbackURL: window.location.origin + '/profil?verifikasi=berhasil',
      })
      if (authError) {
        // Pesan dari Better Auth berbahasa Inggris, jadi kita tulis sendiri berdasarkan kodenya.
        if (authError.code === 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL') {
          return { ok: false, message: 'Email sudah terdaftar. Silakan masuk.' }
        }
        if (authError.status === 429) {
          return { ok: false, message: 'Terlalu banyak percobaan daftar. Tunggu 10 detik, lalu coba lagi.' }
        }
        return { ok: false, message: 'Pendaftaran gagal. Coba lagi.' }
      }
      setAccount(data.user)
      setLastEmail(data.user.email)
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal mendaftar:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Masuk dengan email dan password. Password dicek di server, bukan di browser.
  // remember false: cookie hilang saat browser ditutup.
  const login = async (email, password, remember = true) => {
    try {
      const { data, error: authError } = await authClient.signIn.email({
        email: email.trim(),
        password: password,
        rememberMe: remember,
      })
      if (authError) {
        // Pesannya sama untuk email maupun password yang salah,
        // supaya orang tidak bisa mencari tahu email mana yang terdaftar.
        if (authError.status === 401) {
          return { ok: false, message: 'Email atau password salah.' }
        }
        // 429 artinya terlalu banyak percobaan (batasnya 3 kali per 10 detik, lihat auth.js).
        if (authError.status === 429) {
          return { ok: false, message: 'Terlalu banyak percobaan masuk. Tunggu 10 detik, lalu coba lagi.' }
        }
        return { ok: false, message: 'Gagal masuk. Coba lagi.' }
      }
      setAccount(data.user)
      setLastEmail(data.user.email)
      return { ok: true, role: data.user.role }
    } catch (networkError) {
      console.error('Gagal masuk:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Masuk dengan Google: browser pindah ke halaman login Google, lalu kembali ke redirect di website ini.
  // Akun baru dibuat otomatis saat pertama kali masuk. Kalau gagal atau dibatalkan, kembali ke /login?error=google.
  const loginWithGoogle = async (redirect = '/profil') => {
    try {
      const { error: authError } = await authClient.signIn.social({
        provider: 'google',
        callbackURL: window.location.origin + redirect,
        errorCallbackURL: window.location.origin + '/login?error=google',
      })
      if (authError) {
        return { ok: false, message: 'Login Google gagal. Coba lagi.' }
      }
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal masuk dengan Google:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Keluar dari akun. Session di database ikut dihapus, jadi cookie lama tidak bisa dipakai lagi.
  // Menghapus akun yang sedang masuk. password kosong untuk akun Google (server meminta login ulang).
  // Setelah berhasil, akun dikeluarkan dari layar, dan keranjang serta wishlist di browser ikut kosong.
  const deleteAccount = async (password) => {
    const result = await apiRequest('/api/account/delete', 'POST', { password: password })
    if (result.ok) setAccount(null)
    return result
  }

  const logout = async () => {
    try {
      const { error: authError } = await authClient.signOut()
      if (authError) {
        showToast('Gagal keluar. Coba lagi.')
        return
      }
      setAccount(null)
    } catch (networkError) {
      // Akun tidak dihapus dari layar, karena di server pengguna sebenarnya masih login.
      console.error('Gagal keluar:', networkError)
      showToast('Gagal keluar. Coba lagi.')
    }
  }

  // Mengubah nama dan nomor HP di tabel user lewat Better Auth (POST /api/auth/update-user).
  // Email dan role tidak bisa diubah dari sini: Better Auth menolak email, dan role dikunci di auth.js.
  // Hasilnya { ok: true } kalau berhasil, atau { ok: false, message } kalau gagal.
  const updateProfile = async ({ name, phone }) => {
    try {
      const { error: authError } = await authClient.updateUser({ name: name, phone: phone })
      if (authError) {
        return { ok: false, message: authError.message || 'Data diri gagal disimpan. Coba lagi.' }
      }
      setAccount((current) => ({ ...current, name: name, phone: phone }))
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal menyimpan data diri:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Lupa password: meminta link reset dikirim ke email. Jawabannya selalu sama, terdaftar atau tidak,
  // supaya orang tidak bisa mencari tahu email mana yang punya akun.
  // Link di email membuka /reset-password?token=... di website ini.
  const requestPasswordReset = async (email) => {
    try {
      const { error: authError } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: window.location.origin + '/reset-password',
      })
      if (authError) {
        if (authError.status === 429) {
          return { ok: false, message: 'Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.' }
        }
        return { ok: false, message: 'Permintaan gagal. Coba lagi.' }
      }
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal meminta reset password:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Menyimpan password baru dengan token dari link email. Semua session lama ikut keluar (lihat auth.js).
  const resetPassword = async (token, newPassword) => {
    try {
      const { error: authError } = await authClient.resetPassword({ token: token, newPassword: newPassword })
      if (authError) {
        if (authError.code === 'INVALID_TOKEN') {
          return { ok: false, message: 'Link reset sudah tidak berlaku. Minta link baru.' }
        }
        return { ok: false, message: 'Password gagal diganti. Coba lagi.' }
      }
      setAccount(null)
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal mengganti password:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // Mengirim ulang link verifikasi ke email user yang sedang masuk.
  const resendVerificationEmail = async () => {
    try {
      const { error: authError } = await authClient.sendVerificationEmail({
        email: account.email,
        callbackURL: window.location.origin + '/profil?verifikasi=berhasil',
      })
      if (authError) {
        if (authError.status === 429) {
          return { ok: false, message: 'Terlalu banyak permintaan. Tunggu sebentar, lalu coba lagi.' }
        }
        return { ok: false, message: 'Email verifikasi gagal dikirim. Coba lagi.' }
      }
      return { ok: true }
    } catch (networkError) {
      console.error('Gagal mengirim email verifikasi:', networkError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }

  // --- ALAMAT TERSIMPAN (milik user yang sedang masuk) ---
  // Semua aturan alamat utama ada di server. Setiap jawaban server berisi daftar alamat terbaru,
  // jadi layar cukup mengganti daftarnya dengan jawaban itu.
  const changeAddresses = async (path, method, body) => {
    const result = await apiRequest(`/api/addresses${path}`, method, body)
    if (result.ok) setAddresses(result.data.addresses)
    return result
  }
  // Menambah alamat (tanpa id) atau mengubah alamat (dengan id).
  const saveAddress = (address) => {
    const body = {
      label: address.label,
      recipient: address.recipient,
      phone: address.phone,
      address: address.address,
      isDefault: address.isDefault,
    }
    return address.id ? changeAddresses(`/${address.id}`, 'PUT', body) : changeAddresses('', 'POST', body)
  }
  // Menghapus alamat. Kalau alamat utama yang dihapus, server memilih alamat paling lama sebagai penggantinya.
  const deleteAddress = (id) => changeAddresses(`/${id}`, 'DELETE')
  // Menjadikan satu alamat sebagai alamat utama.
  const setDefaultAddress = (id) => changeAddresses(`/${id}/default`, 'POST')

  // --- PESANAN ---
  // Pesanan milik akun yang sedang login, dari database. Dipakai halaman sukses dan riwayat profil.
  const [orders, setOrders] = useState([])
  // true selama riwayat pesanan masih diambil, supaya halaman sukses tidak menampilkan "tidak ditemukan".
  const [isOrdersLoading, setIsOrdersLoading] = useState(true)
  // Email akun, atau null kalau belum login. Dipakai sebagai dependency di bawah.
  const accountEmail = account?.email ?? null

  // Mengambil riwayat pesanan setiap kali akun berganti (login, logout, atau selesai membaca session).
  // Kapan jalan: setelah session selesai dibaca, lalu setiap kali accountEmail berubah.
  // Arti dependency array [accountEmail, isSessionLoading]: tidak diulang saat state lain berubah.
  useEffect(() => {
    if (isSessionLoading) return
    if (!accountEmail) {
      setOrders([])
      setIsOrdersLoading(false)
      return
    }
    // ignore menjadi true kalau akun sudah berganti sebelum fetch selesai,
    // supaya pesanan akun lama tidak menimpa pesanan akun baru.
    let ignore = false
    const loadMyOrders = async () => {
      setIsOrdersLoading(true)
      try {
        const response = await fetch(`${API_URL}/api/my-orders`, { credentials: 'include' })
        const data = await response.json()
        if (!response.ok) throw new Error(data.message)
        if (!ignore) setOrders(data.orders.map(toClientOrder))
      } catch (fetchError) {
        console.error('Gagal memuat riwayat pesanan:', fetchError)
      } finally {
        if (!ignore) setIsOrdersLoading(false)
      }
    }
    loadMyOrders()
    return () => { ignore = true }
  }, [accountEmail, isSessionLoading])

  // --- DATA UNTUK ADMIN ---
  // Datanya tidak disimpan di sini, tapi di AdminPage, karena hanya halaman itu yang memakainya.
  // Server menolak (403) kalau akunnya bukan admin.

  // GET ke /api/admin/... Hasilnya { ok: true, data } atau { ok: false, message }.
  // []: fungsi cukup dibuat sekali, supaya useEffect di AdminPage tidak berulang terus.
  const adminGet = useCallback(async (path) => {
    try {
      const response = await fetch(`${API_URL}/api/admin${path}`, { credentials: 'include' })
      const data = await response.json()
      if (!response.ok) {
        return { ok: false, message: data.message }
      }
      return { ok: true, data: data }
    } catch (fetchError) {
      console.error('Gagal memuat data admin:', fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }, [])

  // --- ULASAN ---
  // Ulasan satu donat untuk semua pengunjung. Hasil data: { average, count, reviews }.
  const loadReviews = useCallback(async (menuItemId) => {
    try {
      const response = await fetch(`${API_URL}/api/menu/${menuItemId}/reviews`)
      const data = await response.json()
      if (!response.ok) return { ok: false, message: data.message }
      return { ok: true, data: data }
    } catch (fetchError) {
      console.error('Gagal memuat ulasan:', fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server.' }
    }
  }, [])
  // Ulasan akun yang sedang masuk. Hasil data: { canReview, review }.
  const loadMyReview = (menuItemId) => apiRequest(`/api/menu/${menuItemId}/my-review`, 'GET')
  // Setelah ulasan berubah, menu dimuat ulang supaya rata-rata bintang di kartu menu ikut berubah.
  const saveMyReview = async (menuItemId, rating, comment) => {
    const result = await apiRequest(`/api/menu/${menuItemId}/my-review`, 'PUT', { rating, comment })
    if (result.ok) await loadMenu()
    return result
  }
  const deleteMyReview = async (menuItemId) => {
    const result = await apiRequest(`/api/menu/${menuItemId}/my-review`, 'DELETE')
    if (result.ok) await loadMenu()
    return result
  }
  // Admin: menyembunyikan (hidden true) atau menampilkan lagi satu ulasan.
  const setReviewHidden = async (reviewId, hidden) => {
    const result = await apiRequest(`/api/admin/reviews/${reviewId}/${hidden ? 'hide' : 'show'}`, 'POST')
    if (result.ok) await loadMenu()
    return result
  }

  // Satu halaman pesanan. status berupa kode database atau 'perlu-diproses' ('' untuk semua),
  // search teks pencarian ('' kalau tidak mencari), page mulai dari 1.
  // Hasil data: { orders, page, totalPages, counts }.
  const loadAdminOrders = useCallback(async (status, search, page) => {
    const query = new URLSearchParams({ page: String(page) })
    if (status) query.set('status', status)
    if (search) query.set('q', search)
    const result = await adminGet('/orders?' + query.toString())
    if (!result.ok) return result
    return { ok: true, data: { ...result.data, orders: result.data.orders.map(toClientOrder) } }
  }, [adminGet])

  // Angka untuk tab Ringkasan. range: 'hari-ini', '7-hari', '30-hari', atau 'semua'.
  // Hasil data: { revenue, totalOrders, needsAction, bestSellers, latestOrders }.
  const loadAdminSummary = useCallback(async (range) => {
    const result = await adminGet('/summary?range=' + range)
    if (!result.ok) return result
    return { ok: true, data: { ...result.data, latestOrders: result.data.latestOrders.map(toClientOrder) } }
  }, [adminGet])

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
        // Tanpa ini browser tidak mengirim cookie login ke port lain, dan server menjawab 401.
        credentials: 'include',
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

      // 401 artinya login sudah tidak berlaku, misalnya session habis. Akun dikosongkan, lalu
      // CheckoutPage otomatis mengarahkan ke halaman login. Keranjang tidak disentuh.
      if (response.status === 401) {
        setAccount(null)
        showToast('Sesi kamu habis. Silakan masuk lagi.')
        return { ok: false, message: data.message }
      }

      // Pesanan ditolak server. Keranjang tidak dikosongkan supaya pelanggan bisa memperbaikinya.
      if (!response.ok) {
        return { ok: false, message: data.message }
      }

      // Server tidak mengirim gambar dan email, jadi gambarnya diambil dari keranjang.
      const itemsWithImage = data.items.map((savedItem) => {
        const cartItem = orderData.items.find((item) => item.id === savedItem.id)
        return { ...savedItem, image: cartItem.image }
      })
      const order = toClientOrder({ ...data.order, items: itemsWithImage, user_email: user?.email })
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
  // Menanyakan status pembayaran ke server, lalu memperbarui salinan pesanan di browser ini.
  // [setOrders]: fungsi ini cukup dibuat sekali, supaya useEffect yang memakainya tidak berulang terus.
  const checkPayment = useCallback(async (id) => {
    try {
      const response = await fetch(`${API_URL}/api/orders/${id}/check-payment`, {
        method: 'POST',
        // Cookie login harus ikut, karena server hanya menjawab pemilik pesanan.
        credentials: 'include',
      })
      const data = await response.json()
      // Kalau gagal, status lama tetap tampil. Jangan menebak pesanan sudah lunas.
      if (!response.ok) {
        console.error('Gagal mengecek pembayaran:', data.message)
        return
      }
      const changes = { paymentStatus: data.status }
      // Pesanan yang sudah batal di database juga harus tampil batal di halaman lain.
      // Pembayaran yang kedaluwarsa atau gagal ikut membatalkan pesanan di server (lihat updatePaymentStatus).
      if (data.status === 'cancelled' || data.status === 'expired' || data.status === 'failed') {
        changes.status = 'Dibatalkan'
      }
      setOrders((current) => current.map((o) => (o.id === id ? { ...o, ...changes } : o)))
    } catch (fetchError) {
      console.error('Gagal mengecek pembayaran:', fetchError)
    }
  }, [setOrders])
  // Admin mengganti status pesanan di database. status berupa tulisan di layar, contoh 'Diproses'.
  // Hasilnya { ok: true, order } dengan pesanan versi database, atau { ok: false, message } kalau gagal.
  const updateOrderStatus = async (id, status) => {
    const result = await adminRequest(`/orders/${id}/status`, 'PATCH', { status: getFulfillmentCode(status) })
    if (!result.ok) return result
    return { ok: true, order: toClientOrder(result.data.order) }
  }
  // Admin menandai uang pesanan batal sudah dikembalikan ke pembeli. Uangnya sendiri dikirim di luar website.
  // Hasilnya { ok: true, order } dengan pesanan versi database, atau { ok: false, message } kalau gagal.
  const markRefunded = async (id) => {
    const result = await adminRequest(`/orders/${id}/refund`, 'POST')
    if (!result.ok) return result
    return { ok: true, order: toClientOrder(result.data.order) }
  }
  // Meminta alamat halaman pembayaran ke server.
  // Hasilnya { ok: true, paymentUrl } kalau berhasil, atau { ok: false, message } kalau gagal.
  const getPaymentUrl = async (id) => {
    try {
      const response = await fetch(`${API_URL}/api/orders/${id}/pay`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) {
        // Status diperbarui, karena penyebabnya bisa jadi pesanan sudah dibayar di tab lain.
        checkPayment(id)
        return { ok: false, message: data.message }
      }
      return { ok: true, paymentUrl: data.paymentUrl }
    } catch (fetchError) {
      console.error('Gagal membuka pembayaran:', fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }
  // Tombol "Bayar sekarang" di halaman sukses dan riwayat pesanan.
  const payOrder = async (id) => {
    const result = await getPaymentUrl(id)
    if (!result.ok) {
      showToast(result.message)
      return
    }
    // Bukan navigate(), karena alamat pembayaran gateway asli ada di website lain.
    window.location.href = result.paymentUrl
  }
  // Pelanggan membatalkan pesanan. Disimpan ke database, dan link bayarnya ikut dimatikan.
  // Hasilnya { ok: true } kalau berhasil, atau { ok: false, message } kalau gagal.
  const cancelOrder = async (id) => {
    try {
      const response = await fetch(`${API_URL}/api/orders/${id}/cancel`, {
        method: 'POST',
        credentials: 'include',
      })
      const data = await response.json()
      if (!response.ok) {
        // Status diperbarui, karena penyebabnya bisa jadi pesanan sudah dibayar di tab lain.
        checkPayment(id)
        return { ok: false, message: data.message }
      }
      setOrders((current) => current.map((o) => (
        o.id === id ? { ...o, status: 'Dibatalkan', paymentStatus: 'cancelled', cancelledAt: new Date().toISOString() } : o
      )))
      return { ok: true }
    } catch (fetchError) {
      console.error('Gagal membatalkan pesanan:', fetchError)
      return { ok: false, message: 'Tidak bisa terhubung ke server. Coba lagi sebentar lagi.' }
    }
  }
  // Mencari satu pesanan berdasarkan nomornya.
  const getOrder = (id) => orders.find((o) => o.id === id)

  const value = {
    products, categories, loading, error, getProduct, saveProduct, deleteProduct, restoreProduct,
    cart, isCartOpen, setIsCartOpen, addToCart, removeFromCart, changeQty, clearCart, totalQty, getMaxQty,
    voucherCode, setVoucherCode,
    wishlist, isWishlisted, toggleWishlist,
    user, isSessionLoading, isAddressesLoading, lastEmail, register, login, loginWithGoogle, isGoogleLoginEnabled, logout, updateProfile, requestPasswordReset, resetPassword, resendVerificationEmail, deleteAccount, saveAddress, deleteAddress, setDefaultAddress,
    orders, isOrdersLoading, placeOrder, checkPayment, getPaymentUrl, payOrder, cancelOrder, getOrder,
    vouchers, saveVoucher, setVoucherActive,
    loadReviews, loadMyReview, saveMyReview, deleteMyReview, setReviewHidden,
    adminGet, loadAdminOrders, loadAdminSummary, updateOrderStatus, markRefunded,
    toast, showToast,
  }

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>
}

// Dipakai halaman dan komponen untuk mengambil data dari ShopContext.
// eslint-disable-next-line react-refresh/only-export-components
export function useShop() {
  const context = useContext(ShopContext)
  if (!context) throw new Error('useShop harus dipakai di dalam <ShopProvider>.')
  return context
}
