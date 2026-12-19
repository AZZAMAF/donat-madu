import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import { rateLimit } from 'express-rate-limit'
import { APIError } from 'better-auth/api'
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node'
import { auth, GOOGLE_LOGIN_ENABLED } from './auth.js'
import { CLIENT_URL, ORDER_RATE_LIMIT, PAYMENT_DEADLINE_HOURS, TRUST_PROXY, WRITE_RATE_LIMIT } from './config.js'
import { deleteOldRateLimits, PostgresStore } from './rate-limit-store.js'
import { notifyBuyer } from './notifications.js'
import pool from './db.js'
import { SHIPPING_FEE, calculateDiscount, findVoucher, isVoucherActive, toVoucher } from './vouchers.js'
import { cancelPayment, createPayment, getPaymentStatus, IS_SIMULATION, simulatePayment, verifyCallback } from './payment-gateway.js'

const app = express()
const PORT = process.env.PORT || 3001

// Browser memblokir request antar alamat yang berbeda (5173 ke 3001) kalau server tidak mengizinkan.
// credentials: true mengizinkan browser ikut mengirim cookie login.
app.use(cors({ origin: CLIENT_URL, credentials: true }))

// Header keamanan untuk semua jawaban: browser tidak menebak jenis file, website tidak boleh dibuka di dalam
// iframe situs lain (mencegah tombol dibajak lewat halaman palsu), dan alamat lengkap tidak dikirim ke situs lain.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'")
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  next()
})

// req.ip berisi IP asli pengunjung. Tanpa proxy (TRUST_PROXY kosong) isinya IP koneksi,
// dan header X-Forwarded-For dari browser diabaikan. Dengan proxy, IP dibaca dari header yang ditulis proxy.
// Dipakai oleh express-rate-limit dan, lewat header di bawah, oleh Better Auth.
app.set('trust proxy', TRUST_PROXY)

// Better Auth hanya membaca IP dari header X-Forwarded-For. Header itu ditulis ulang dengan req.ip,
// supaya batas percobaan masuk dihitung per pengunjung dan tidak bisa diakali dengan header palsu.
app.use('/api/auth', (req, res, next) => {
  req.headers['x-forwarded-for'] = req.ip
  // Hapus akun hanya lewat POST /api/account/delete, yang meminta password atau login ulang lebih dulu.
  if (req.path === '/delete-user' || req.path.startsWith('/delete-user/')) {
    return res.status(404).json({ message: 'Alamat API tidak ditemukan.' })
  }
  next()
})

// Semua alamat /api/auth/... (daftar, login, logout, baca session) diurus Better Auth.
// Harus di atas express.json(), karena Better Auth perlu membaca body request sendiri.
app.all('/api/auth/*splat', toNodeHandler(auth))

// Mengubah body JSON dari request menjadi object JavaScript di req.body.
app.use(express.json())

// Pembatas jumlah request per alamat IP, supaya satu orang tidak bisa membanjiri toko
// dengan pesanan atau alamat palsu. Hitungannya disimpan di tabel rate_limits (lihat rate-limit-store.js),
// jadi tidak hilang saat server di-restart.
// Di belakang proxy (misalnya Nginx atau hosting), isi TRUST_PROXY di .env, supaya yang dihitung IP pengunjung.
// prefix: nama pembatas di tabel rate_limits, supaya tiap pembatas punya hitungan sendiri.
function createLimiter(prefix, maxRequests, message) {
  return rateLimit({
    store: new PostgresStore(pool, prefix),
    // Kalau database sedang bermasalah, request tetap dilayani daripada seluruh toko ikut mati.
    passOnStoreError: true,
    windowMs: 15 * 60 * 1000, // 15 menit
    limit: maxRequests,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { message: message },
  })
}

// Membuat pesanan: bawaannya 20 kali per 15 menit, sudah jauh di atas kebutuhan pembeli biasa.
const orderLimiter = createLimiter('pesanan', ORDER_RATE_LIMIT, 'Terlalu banyak pesanan dalam waktu singkat. Coba lagi beberapa menit lagi.')
// Semua perubahan lain (alamat, bayar, batal, admin): bawaannya 200 kali per 15 menit.
const writeLimiter = createLimiter('tulis', WRITE_RATE_LIMIT, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.')

app.post('/api/orders', orderLimiter)
// GET tidak dibatasi di sini, karena hanya membaca dan tidak mengubah database.
// Callback dari payment gateway juga tidak dibatasi, karena semua callback datang dari IP gateway yang sama.
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.path === '/payments/callback') {
    return next()
  }
  writeLimiter(req, res, next)
})

// Membuat nomor pesanan, contoh: MD-123456AB12.
// Ada bagian acak supaya nomor pesanan orang lain tidak mudah ditebak.
function createOrderCode() {
  const timePart = Date.now().toString().slice(-6)
  const randomPart = Math.random().toString(36).slice(2, 6).toUpperCase()
  return 'MD-' + timePart + randomPart
}

// Menyamakan status satu pesanan dengan payment gateway, lalu mengembalikan status terbarunya.
// Dipakai oleh check-payment, callback, cancel, dan halaman bayar, supaya aturan "lunas" hanya ada di satu tempat.
async function updatePaymentStatus(order) {
  // Tidak perlu bertanya ke gateway kalau pembayarannya belum pernah dibuat (termasuk COD),
  // atau kalau statusnya sudah tidak bisa berubah lagi.
  if (!order.payment_id || order.status !== 'pending') {
    return order.status
  }

  // Nomor pesanan dan jumlahnya harus cocok, supaya pembayaran pesanan lain tidak bisa melunasi pesanan ini.
  const payment = await getPaymentStatus(order.payment_id)
  if (payment.orderCode !== order.order_code || payment.amount !== order.total) {
    throw new Error('Data pembayaran tidak cocok dengan pesanan ' + order.order_code)
  }

  // Cara bayar dan waktu bayar hanya diisi kalau benar-benar lunas.
  let paymentType = null
  let paidAt = null
  if (payment.status === 'paid') {
    paymentType = order.payment_method
    paidAt = new Date()
  }

  // Syarat status = 'pending' menjaga status yang sudah selesai tidak tertimpa
  // kalau ada dua request yang berjalan bersamaan.
  // Pembayaran yang kedaluwarsa atau gagal tidak bisa diulang, jadi pesanannya ikut dibatalkan.
  // Tanpa ini, pesanan itu tetap "Menunggu Konfirmasi" selamanya di dashboard admin.
  const changed = await pool.query(
    `UPDATE orders
     SET status = $1, payment_type = $2, paid_at = $3,
         fulfillment_status = CASE WHEN $1 IN ('expired', 'failed') AND fulfillment_status = 'menunggu'
                                   THEN 'dibatalkan' ELSE fulfillment_status END
     WHERE id = $4 AND status = 'pending' AND $1 <> 'pending'`,
    [payment.status, paymentType, paidAt, order.id]
  )
  // Pembeli dikabari hanya sekali, oleh request yang benar-benar mengubah status ini.
  // 'cancelled' tidak dikabari, karena pembatalan datang dari pembeli sendiri atau dari admin (yang punya email sendiri).
  if (changed.rowCount === 1 && ['paid', 'failed', 'expired'].includes(payment.status)) {
    notifyBuyer(pool, order.id, payment.status)
  }

  // Dibaca lagi dari database, supaya hasilnya pasti status yang tersimpan.
  const result = await pool.query('SELECT status FROM orders WHERE id = $1', [order.id])
  return result.rows[0].status
}

// Membatalkan pesanan online yang tidak dibayar sampai lewat batas waktu (PAYMENT_DEADLINE_HOURS).
// Dipanggil sebelum daftar pesanan dibaca, sebelum membuka pembayaran, dan setiap 10 menit,
// karena tidak ada kabar dari gateway kalau pembeli diam saja. Hasilnya jumlah pesanan yang dibatalkan.
// Semua UPDATE memakai syarat status = 'pending', jadi aman kalau berjalan bersamaan dengan request lain.
async function expireOldOrders() {
  let total = 0

  // 1. Pesanan yang link bayarnya tidak pernah dibuka: tidak ada pembayaran di gateway, jadi diputuskan di sini.
  const withoutLink = await pool.query(
    `UPDATE orders SET status = 'expired', fulfillment_status = 'dibatalkan'
     WHERE payment_method <> 'cod' AND status = 'pending' AND payment_id IS NULL
       AND fulfillment_status = 'menunggu'
       AND created_at <= now() - make_interval(hours => $1)
     RETURNING id`,
    [PAYMENT_DEADLINE_HOURS]
  )
  total = total + withoutLink.rowCount
  for (const row of withoutLink.rows) {
    notifyBuyer(pool, row.id, 'expired')
  }

  // 2. Pesanan yang link bayarnya sudah dibuka: gateway yang memutuskan, karena pembeli mungkin
  //    sudah membayar tepat sebelum batas waktu tapi kabarnya belum sampai.
  const withLink = await pool.query(
    `SELECT * FROM orders
     WHERE payment_method <> 'cod' AND status = 'pending' AND payment_id IS NOT NULL
       AND created_at <= now() - make_interval(hours => $1)`,
    [PAYMENT_DEADLINE_HOURS]
  )
  for (const order of withLink.rows) {
    // Satu pesanan yang bermasalah (misalnya data gateway tidak cocok) tidak boleh menghentikan pesanan lain.
    try {
      const status = await updatePaymentStatus(order)
      if (status !== 'pending' && status !== 'paid') total = total + 1
    } catch (error) {
      console.error('Gagal mengecek pembayaran ' + order.order_code + ':', error.message)
    }
  }

  // 3. Pesanan lama yang sudah kedaluwarsa atau gagal sebelum aturan ini ada, tapi masih "menunggu".
  const leftover = await pool.query(
    `UPDATE orders SET fulfillment_status = 'dibatalkan'
     WHERE status IN ('expired', 'failed') AND fulfillment_status = 'menunggu'`
  )
  total = total + leftover.rowCount
  return total
}

// Menjalankan expireOldOrders tanpa menggagalkan request kalau ada error.
// Daftar pesanan tetap dikirim walaupun pembersihan gagal; error-nya cukup dicetak di terminal.
async function tryExpireOldOrders() {
  try {
    return await expireOldOrders()
  } catch (error) {
    console.error('Gagal membatalkan pesanan kedaluwarsa:', error)
    return 0
  }
}

// Status pesanan yang boleh dipilih admin, sama dengan CHECK di schema.sql.
// Tulisannya di layar ada di client/src/utils/order.js (FULFILLMENT_TEXT).
const FULFILLMENT_STATUSES = ['menunggu', 'diproses', 'dikirim', 'selesai', 'dibatalkan']

// Mengambil daftar pesanan beserta isi dan email pemiliknya, terbaru di atas.
// whereSql dan params dipakai untuk menyaring, contoh: ('WHERE orders.user_id = $1', [5]).
// whereSql selalu ditulis di kode ini sendiri, bukan dari input pengunjung, jadi aman dari SQL injection.
// pageSql opsional untuk membatasi jumlah baris, contoh: 'LIMIT 20 OFFSET 40'. Angkanya juga dari kode sendiri.
// db opsional: client dari pool.connect(), supaya query ini ikut transaksi yang sedang berjalan.
async function loadOrders(whereSql, params, pageSql = '', db = pool) {
  // json_agg menggabungkan semua baris order_items satu pesanan menjadi satu daftar,
  // supaya tidak perlu satu query lagi untuk setiap pesanan.
  // Gambar diambil dari menu_items lewat JOIN. Produk yang sudah dihapus admin tetap punya gambar,
  // karena barisnya hanya ditandai is_active = false.
  const result = await db.query(
    `SELECT orders.*, "user".email AS user_email,
            json_agg(
              json_build_object(
                'id', order_items.menu_item_id, 'name', order_items.item_name,
                'price', order_items.price, 'quantity', order_items.quantity, 'image', menu_items.image
              ) ORDER BY order_items.id
            ) AS items
     FROM orders
     LEFT JOIN "user" ON "user".id = orders.user_id
     JOIN order_items ON order_items.order_id = orders.id
     JOIN menu_items ON menu_items.id = order_items.menu_item_id
     ${whereSql}
     GROUP BY orders.id, "user".email
     ORDER BY orders.created_at DESC, orders.id DESC
     ${pageSql}`,
    params
  )
  return result.rows
}

// Penjaga untuk semua alamat /api/admin/...: hanya akun dengan role 'admin' yang boleh lewat.
// Dicek di server karena pengecekan di AdminPage.jsx bisa dilewati, misalnya memakai curl.
async function requireAdmin(req, res, next) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu.' })
    }
    // role ikut dibaca Better Auth dari tabel user, dan tidak bisa diubah lewat form (lihat auth.js).
    if (session.user.role !== 'admin') {
      return res.status(403).json({ message: 'Halaman ini khusus admin.' })
    }
    // Dipakai logAdmin untuk mencatat siapa yang melakukan perubahan.
    req.user = session.user
    next()
  } catch (error) {
    console.error('Gagal membaca session admin:', error)
    res.status(500).json({ message: 'Gagal memeriksa akun. Coba lagi.' })
  }
}

// GET /api/config: pengaturan yang perlu diketahui website, contohnya apakah tombol login Google ditampilkan.
app.get('/api/config', (req, res) => {
  res.json({ googleLogin: GOOGLE_LOGIN_ENABLED })
})

// GET /api/vouchers: voucher yang masih bisa dipakai hari ini, untuk halaman Promo, keranjang, dan checkout.
// Voucher yang sudah berakhir atau dihapus admin tidak ikut, supaya pembeli tidak menyalin kode yang pasti ditolak.
app.get('/api/vouchers', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM vouchers
       WHERE is_active AND valid_until >= (now() AT TIME ZONE 'Asia/Jakarta')::date
       ORDER BY valid_until, code`
    )
    const vouchers = result.rows.map(toVoucher).filter((voucher) => isVoucherActive(voucher))
    res.json({ vouchers: vouchers })
  } catch (error) {
    console.error('Gagal mengambil voucher:', error)
    res.status(500).json({ message: 'Gagal memuat voucher.' })
  }
})

// GET /api/vouchers/:code/status: alasan sebuah kode tidak ada di daftar voucher toko.
// Dipakai halaman keranjang supaya pembeli tahu voucher-nya sudah berakhir, bukan salah ketik.
// status: 'aktif', 'berakhir' (lewat tanggal), 'nonaktif' (dihapus admin), atau 'tidak-ada'.
app.get('/api/vouchers/:code/status', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM vouchers WHERE code = $1', [String(req.params.code).trim().toUpperCase()])
    const row = result.rows[0]
    let status = 'tidak-ada'
    if (row && !row.is_active) status = 'nonaktif'
    else if (row) status = isVoucherActive(toVoucher(row)) ? 'aktif' : 'berakhir'
    res.json({ status: status })
  } catch (error) {
    console.error('Gagal mengecek voucher:', error)
    res.status(500).json({ message: 'Gagal mengecek voucher.' })
  }
})

// GET /api/menu: mengirim semua kategori dan donat untuk halaman toko.
app.get('/api/menu', async (req, res) => {
  try {
    // Diurutkan berdasarkan id supaya 'All' selalu menjadi tombol filter pertama.
    const categoryResult = await pool.query('SELECT name FROM categories ORDER BY id')

    // JOIN dipakai karena menu_items hanya menyimpan category_id,
    // sedangkan frontend butuh nama kategorinya.
    const itemResult = await pool.query(
      `SELECT menu_items.id, menu_items.name, menu_items.description, menu_items.price,
              categories.name AS category, menu_items.image, menu_items.stock,
              COALESCE(rating.average, 0)::float AS "ratingAverage", COALESCE(rating.total, 0)::int AS "ratingCount"
       FROM menu_items
       JOIN categories ON categories.id = menu_items.category_id
       -- Rata-rata bintang dari ulasan yang tidak disembunyikan admin, dibulatkan 1 angka di belakang koma.
       LEFT JOIN (
         SELECT menu_item_id, ROUND(AVG(rating), 1) AS average, COUNT(*) AS total
         FROM reviews WHERE NOT is_hidden GROUP BY menu_item_id
       ) AS rating ON rating.menu_item_id = menu_items.id
       WHERE menu_items.is_active
       ORDER BY menu_items.sort_order`
    )

    // Frontend butuh daftar teks ['All', ...], bukan daftar object [{ name: 'All' }, ...].
    const categories = []
    for (const row of categoryResult.rows) {
      categories.push(row.name)
    }

    res.json({ categories: categories, items: itemResult.rows })
  } catch (error) {
    // Detail error hanya dicetak di terminal, supaya info database tidak terlihat pengunjung.
    console.error('Gagal mengambil menu:', error)
    res.status(500).json({ message: 'Gagal memuat menu.' })
  }
})

// POST /api/orders: menyimpan pesanan dari halaman checkout. Wajib login.
app.post('/api/orders', async (req, res) => {
  // 1. Cek login. Better Auth membaca cookie dari request, lalu mencari session-nya di database.
  //    Dicek di server karena pengecekan di frontend bisa dilewati, misalnya memakai curl.
  let session
  try {
    session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
  } catch (error) {
    console.error('Gagal membaca session:', error)
    return res.status(500).json({ message: 'Pesanan gagal disimpan. Coba lagi.' })
  }
  // session bernilai null kalau cookie tidak ada, palsu, atau sudah kedaluwarsa.
  if (!session) {
    return res.status(401).json({ message: 'Kamu harus masuk dulu untuk memesan.' })
  }
  // Id user diambil dari session, BUKAN dari body, supaya orang tidak bisa memesan atas nama akun lain.
  const userId = session.user.id

  // 2. Ambil input. Harga tidak diambil dari sini karena angka dari browser bisa dipalsukan.
  const body = req.body || {}
  const customerName = String(body.customerName || '').trim()
  const customerPhone = String(body.customerPhone || '').trim()
  const customerAddress = String(body.customerAddress || '').trim()
  const note = String(body.note || '').trim()
  const deliveryMethod = body.deliveryMethod
  const paymentMethod = body.paymentMethod
  // Disimpan dengan huruf besar, sama dengan kode di tabel vouchers.
  const voucherCode = body.voucherCode ? String(body.voucherCode).trim().toUpperCase() : null
  const cartItems = body.items

  // 3. Cek input. Frontend juga mengecek, tapi orang bisa mengirim request tanpa lewat website.
  if (customerName.length < 2) {
    return res.status(400).json({ message: 'Nama wajib diisi.' })
  }
  if (customerPhone === '') {
    return res.status(400).json({ message: 'Nomor HP wajib diisi.' })
  }
  if (deliveryMethod !== 'antar' && deliveryMethod !== 'ambil') {
    return res.status(400).json({ message: 'Metode pengiriman tidak valid.' })
  }
  if (deliveryMethod === 'antar' && customerAddress.length < 10) {
    return res.status(400).json({ message: 'Alamat lengkap wajib diisi (min. 10 karakter).' })
  }
  if (paymentMethod !== 'cod' && paymentMethod !== 'transfer' && paymentMethod !== 'qris') {
    return res.status(400).json({ message: 'Metode pembayaran tidak valid.' })
  }
  if (!Array.isArray(cartItems) || cartItems.length === 0) {
    return res.status(400).json({ message: 'Keranjang masih kosong.' })
  }
  for (const cartItem of cartItems) {
    if (!cartItem || !Number.isInteger(cartItem.id) || !Number.isInteger(cartItem.quantity)) {
      return res.status(400).json({ message: 'Isi keranjang tidak valid.' })
    }
    if (cartItem.quantity < 1 || cartItem.quantity > 99) {
      return res.status(400).json({ message: 'Jumlah tiap donat harus 1 sampai 99.' })
    }
  }

  // Satu koneksi khusus, karena BEGIN sampai COMMIT harus berjalan di koneksi yang sama.
  let client
  try {
    client = await pool.connect()

    // 4. Ambil nama dan harga asli tiap donat dari database, sambil menghitung subtotal.
    const orderItems = []
    let subtotal = 0
    for (const cartItem of cartItems) {
      // $1 diisi oleh library pg secara aman, supaya input tidak bisa menjadi perintah SQL (SQL injection).
      // is_active ikut dicek, supaya donat yang sudah dihapus admin tidak bisa dipesan lagi.
      const menuResult = await client.query('SELECT id, name, price FROM menu_items WHERE id = $1 AND is_active', [cartItem.id])
      const menuItem = menuResult.rows[0]
      if (!menuItem) {
        return res.status(400).json({ message: 'Produk tidak tersedia. Hapus donat yang sudah tidak dijual dari keranjang, lalu coba lagi.' })
      }
      orderItems.push({ id: menuItem.id, name: menuItem.name, price: menuItem.price, quantity: cartItem.quantity })
      subtotal = subtotal + menuItem.price * cartItem.quantity
    }

    // 5. Hitung ongkir, diskon, dan total.
    let shippingFee = 0
    if (deliveryMethod === 'antar') {
      shippingFee = SHIPPING_FEE
    }

    let discount = 0
    if (voucherCode) {
      const voucher = await findVoucher(client, voucherCode)
      if (!voucher) {
        return res.status(400).json({ message: `Voucher ${voucherCode} tidak ditemukan atau sudah tidak berlaku.` })
      }
      if (!isVoucherActive(voucher)) {
        return res.status(400).json({ message: `Voucher ${voucher.code} sudah berakhir.` })
      }
      if (subtotal < voucher.minSpend) {
        return res.status(400).json({ message: `Minimal belanja Rp ${voucher.minSpend.toLocaleString('id-ID')} untuk ${voucher.code}.` })
      }
      discount = calculateDiscount(voucher, subtotal, shippingFee)
    }
    const total = subtotal + shippingFee - discount

    // 6. Simpan ke dua tabel. BEGIN membuka transaksi: kalau salah satu INSERT gagal,
    //    semuanya dibatalkan, jadi tidak ada pesanan yang tersimpan tanpa isi.
    await client.query('BEGIN')

    // Kurangi stok tiap donat. Syarat stock >= jumlah dicek oleh database di UPDATE yang sama,
    // jadi dua pembeli yang checkout bersamaan tidak bisa membeli stok terakhir yang sama.
    // Donat yang sama di dua baris keranjang dijumlahkan dulu. Stok NULL (tidak dibatasi) tidak berubah.
    const quantities = new Map()
    for (const orderItem of orderItems) {
      quantities.set(orderItem.id, (quantities.get(orderItem.id) || 0) + orderItem.quantity)
    }
    for (const [menuItemId, quantity] of quantities) {
      const stockResult = await client.query(
        `UPDATE menu_items SET stock = stock - $2
         WHERE id = $1 AND (stock IS NULL OR stock >= $2)`,
        [menuItemId, quantity]
      )
      if (stockResult.rowCount === 0) {
        await client.query('ROLLBACK')
        const left = await pool.query('SELECT name, stock FROM menu_items WHERE id = $1', [menuItemId])
        const item = left.rows[0]
        const message = item.stock === 0
          ? `${item.name} sudah habis. Hapus dari keranjang, lalu coba lagi.`
          : `Stok ${item.name} tinggal ${item.stock}. Kurangi jumlahnya, lalu coba lagi.`
        return res.status(400).json({ message: message })
      }
    }

    // status dan created_at tidak diisi di sini, supaya memakai nilai default
    // dari schema.sql ('pending' dan waktu sekarang). RETURNING mengembalikan baris yang baru dibuat.
    const orderResult = await client.query(
      `INSERT INTO orders
         (order_code, user_id, customer_name, customer_phone, customer_address, note,
          delivery_method, payment_method, subtotal, shipping_fee, discount, voucher_code, total)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        createOrderCode(), userId, customerName, customerPhone, customerAddress, note,
        deliveryMethod, paymentMethod, subtotal, shippingFee, discount, voucherCode, total,
      ]
    )
    const order = orderResult.rows[0]

    // Satu INSERT per jenis donat. order.id menghubungkan isi pesanan dengan pesanannya.
    for (const orderItem of orderItems) {
      await client.query(
        `INSERT INTO order_items (order_id, menu_item_id, item_name, price, quantity)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, orderItem.id, orderItem.name, orderItem.price, orderItem.quantity]
      )
    }

    // COMMIT menyimpan semua perubahan secara permanen.
    await client.query('COMMIT')

    // 7. Kirim pesanan yang tersimpan. Status 201 artinya "data baru berhasil dibuat".
    res.status(201).json({ order: order, items: orderItems })
  } catch (error) {
    if (client) {
      // Membatalkan INSERT yang sempat jalan. Kalau koneksinya putus, ROLLBACK ikut gagal,
      // jadi error-nya cukup dicetak supaya server tidak mati.
      await client.query('ROLLBACK').catch((rollbackError) => console.error('Gagal ROLLBACK:', rollbackError))
    }
    console.error('Gagal menyimpan pesanan:', error)
    res.status(500).json({ message: 'Pesanan gagal disimpan. Coba lagi.' })
  } finally {
    // Koneksi wajib dikembalikan ke pool. Kalau tidak, lama-lama habis dan server macet.
    if (client) {
      client.release()
    }
  }
})

// GET /api/my-orders: semua pesanan milik akun yang sedang login, untuk riwayat di profil.
// Dibaca dari database, jadi riwayatnya sama di browser mana pun dan ikut berubah saat admin mengganti status.
app.get('/api/my-orders', async (req, res) => {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk melihat pesanan.' })
    }

    await tryExpireOldOrders()
    const orders = await loadOrders('WHERE orders.user_id = $1', [session.user.id])
    res.json({ orders: orders })
  } catch (error) {
    console.error('Gagal mengambil riwayat pesanan:', error)
    res.status(500).json({ message: 'Gagal memuat pesanan.' })
  }
})

// GET /api/orders/:orderCode: mengambil satu pesanan beserta isinya. Hanya untuk pemilik pesanan,
// karena isinya ada nama, nomor HP, dan alamat pembeli.
app.get('/api/orders/:orderCode', async (req, res) => {
  const orderCode = req.params.orderCode

  try {
    // Cek login dulu, sama seperti di POST /api/orders.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk melihat pesanan.' })
    }

    // user_id ikut dicek, jadi pesanan milik orang lain dianggap tidak ada (404).
    // Kalau dijawab 403, orang jadi tahu bahwa nomor pesanan itu memang ada.
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE order_code = $1 AND user_id = $2',
      [orderCode, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
    }

    // Nama kolom disamakan dengan respons POST /api/orders lewat AS.
    const itemResult = await pool.query(
      'SELECT menu_item_id AS id, item_name AS name, price, quantity FROM order_items WHERE order_id = $1 ORDER BY order_items.id',
      [order.id]
    )

    res.json({ order: order, items: itemResult.rows })
  } catch (error) {
    console.error('Gagal mengambil pesanan:', error)
    res.status(500).json({ message: 'Gagal memuat pesanan.' })
  }
})

// POST /api/orders/:orderCode/pay: membuat halaman pembayaran, lalu mengirim alamatnya. Hanya untuk pemilik pesanan.
app.post('/api/orders/:orderCode/pay', async (req, res) => {
  const orderCode = req.params.orderCode

  try {
    // 1. Cek login.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk membayar.' })
    }

    // 2. Ambil pesanan. user_id ikut dicek, jadi pesanan milik orang lain dianggap tidak ada (404).
    //    Pesanan yang lewat batas waktu dibatalkan dulu, supaya tidak bisa dibuka link bayarnya.
    await tryExpireOldOrders()
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE order_code = $1 AND user_id = $2',
      [orderCode, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
    }

    // 3. Cek apakah pesanan ini memang bisa dibayar online.
    if (order.payment_method === 'cod') {
      return res.status(400).json({ message: 'Pesanan COD dibayar di tempat.' })
    }
    // Pesanan yang sudah dibatalkan (oleh pembeli atau admin) tidak boleh dibayar.
    if (order.status !== 'pending' || order.fulfillment_status === 'dibatalkan') {
      return res.status(400).json({ message: 'Pesanan ini tidak bisa dibayar lagi.' })
    }

    // 4. Halaman pembayaran yang sudah ada dipakai lagi, supaya satu pesanan tidak bisa dibayar dua kali.
    if (order.payment_url) {
      return res.json({ paymentUrl: order.payment_url })
    }

    // 5. Buat halaman pembayaran. Jumlahnya dari database, bukan dari browser, karena bisa dipalsukan.
    const payment = await createPayment(order)

    // 6. Simpan. COALESCE memakai isi lama kalau sudah ada. Jadi kalau tombol diklik dua kali
    //    bersamaan, kedua request tetap mendapat halaman pembayaran yang sama.
    const updateResult = await pool.query(
      `UPDATE orders
       SET payment_id = COALESCE(payment_id, $1), payment_url = COALESCE(payment_url, $2)
       WHERE id = $3 AND status = 'pending'
       RETURNING payment_url`,
      [payment.paymentId, payment.paymentUrl, order.id]
    )
    // Tidak ada baris yang berubah kalau pesanan dibatalkan tepat saat tombol bayar diklik.
    if (updateResult.rowCount === 0) {
      return res.status(400).json({ message: 'Pesanan ini tidak bisa dibayar lagi.' })
    }

    res.json({ paymentUrl: updateResult.rows[0].payment_url })
  } catch (error) {
    // Pesanannya tetap aman dengan status 'pending', jadi pembeli bisa mencoba lagi.
    console.error('Gagal membuat pembayaran:', error)
    res.status(500).json({ message: 'Pembayaran belum bisa dibuka. Coba lagi.' })
  }
})

// POST /api/orders/:orderCode/check-payment: menyamakan status pesanan dengan payment gateway.
// Hanya untuk pemilik pesanan. Server bertanya sendiri ke gateway dan tidak percaya kata browser,
// karena siapa pun bisa membuka alamat halaman sukses tanpa membayar.
app.post('/api/orders/:orderCode/check-payment', async (req, res) => {
  const orderCode = req.params.orderCode

  try {
    // 1. Cek login.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk melihat pesanan.' })
    }

    // 2. Ambil pesanan milik user ini. Pesanan yang lewat batas waktu dibatalkan dulu,
    //    termasuk yang link bayarnya belum pernah dibuka (gateway tidak tahu tentang pesanan itu).
    await tryExpireOldOrders()
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE order_code = $1 AND user_id = $2',
      [orderCode, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
    }

    // 3. Tanya gateway dan simpan status barunya.
    const status = await updatePaymentStatus(order)
    res.json({ status: status })
  } catch (error) {
    // Status di database tidak diubah kalau gateway tidak bisa dihubungi.
    console.error('Gagal mengecek pembayaran:', error)
    res.status(500).json({ message: 'Status pembayaran belum bisa dicek. Coba lagi.' })
  }
})

// POST /api/orders/:orderCode/cancel: pembeli membatalkan pesanannya sendiri. Hanya untuk pesanan yang belum dibayar.
app.post('/api/orders/:orderCode/cancel', async (req, res) => {
  const orderCode = req.params.orderCode

  try {
    // 1. Cek login.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk membatalkan pesanan.' })
    }

    // 2. Ambil pesanan milik user ini.
    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE order_code = $1 AND user_id = $2',
      [orderCode, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
    }

    // 3. Pesanan yang sudah diproses admin tidak bisa dibatalkan sendiri, karena donatnya mungkin sudah dibuat.
    if (order.fulfillment_status !== 'menunggu') {
      return res.status(400).json({ message: 'Pesanan ini tidak bisa dibatalkan lagi.' })
    }

    // Tanya gateway dulu, karena pembeli mungkin sudah membayar tapi kabarnya belum sampai ke sini.
    const status = await updatePaymentStatus(order)
    if (status !== 'pending') {
      return res.status(400).json({ message: 'Pesanan ini tidak bisa dibatalkan lagi.' })
    }

    // 4. Batalkan di gateway lebih dulu, supaya link bayar yang lama mati sebelum pesanannya dibatalkan.
    //    Hasilnya false kalau pembeli membayar tepat di saat yang sama.
    if (order.payment_id) {
      const isCancelled = await cancelPayment(order.payment_id)
      if (!isCancelled) {
        return res.status(400).json({ message: 'Pesanan ini tidak bisa dibatalkan lagi.' })
      }
    }

    // 5. Simpan pembatalan. Pesanannya tidak dihapus, supaya riwayatnya tetap ada.
    //    Syarat fulfillment_status = 'menunggu' menjaga supaya pesanan yang baru saja diproses admin tidak ikut batal.
    await pool.query(
      `UPDATE orders SET status = 'cancelled', fulfillment_status = 'dibatalkan'
       WHERE id = $1 AND status = 'pending' AND fulfillment_status = 'menunggu'`,
      [order.id]
    )
    res.json({ status: 'cancelled' })
  } catch (error) {
    console.error('Gagal membatalkan pesanan:', error)
    res.status(500).json({ message: 'Pesanan gagal dibatalkan. Coba lagi.' })
  }
})

// POST /api/payments/callback: dipanggil oleh payment gateway setelah pembeli membayar, bukan oleh browser.
// Tidak ada cek login karena gateway tidak punya akun. Sebagai gantinya, gateway mengirim token rahasia.
app.post('/api/payments/callback', async (req, res) => {
  // null artinya tokennya salah, jadi callback ini bukan dari gateway.
  const paymentId = verifyCallback(req)
  if (paymentId === null) {
    return res.status(401).json({ message: 'Token callback salah.' })
  }

  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE payment_id = $1', [paymentId])
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pembayaran tidak ditemukan.' })
    }

    // Status tidak diambil dari isi callback, tapi ditanyakan lagi ke gateway.
    await updatePaymentStatus(order)

    // Pesanan yang sudah batal atau kedaluwarsa tapi tetap dibayar. Bisa terjadi di gateway asli
    // kalau pembeli membayar lewat halaman bayar yang masih terbuka. Uangnya sudah masuk, jadi dicatat
    // 'perlu' refund supaya muncul di filter "Perlu refund" dashboard admin.
    if (order.status !== 'pending' && order.status !== 'paid') {
      const payment = await getPaymentStatus(order.payment_id)
      if (payment.status === 'paid' && payment.orderCode === order.order_code && payment.amount === order.total) {
        const marked = await pool.query(
          "UPDATE orders SET refund_status = 'perlu' WHERE id = $1 AND refund_status IS NULL",
          [order.id]
        )
        if (marked.rowCount === 1) {
          console.error('Pesanan ' + order.order_code + ' dibayar setelah dibatalkan. Dicatat perlu refund.')
        }
      }
    }
    res.json({ message: 'Callback diterima.' })
  } catch (error) {
    console.error('Gagal memproses callback:', error)
    res.status(500).json({ message: 'Callback gagal diproses.' })
  }
})

// ---- KHUSUS SIMULASI ----
// Dua route di bawah hanya melayani halaman /bayar, jadi menjawab 404 kalau memakai gateway asli.
// Callback gateway (POST /api/payments/callback) tidak ikut ditutup.
app.use('/api/payments/:paymentId', (req, res, next) => {
  if (!IS_SIMULATION && req.params.paymentId !== 'callback') {
    return res.status(404).json({ message: 'Pembayaran tidak ditemukan.' })
  }
  next()
})

// GET /api/payments/:paymentId: data untuk halaman bayar. Hanya untuk pemilik pesanan.
app.get('/api/payments/:paymentId', async (req, res) => {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk membayar.' })
    }

    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE payment_id = $1 AND user_id = $2',
      [req.params.paymentId, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pembayaran tidak ditemukan.' })
    }

    // Status dicek dulu, supaya pembayaran yang lewat 24 jam langsung terlihat kedaluwarsa.
    const status = await updatePaymentStatus(order)
    res.json({
      orderCode: order.order_code,
      total: order.total,
      paymentMethod: order.payment_method,
      status: status,
    })
  } catch (error) {
    console.error('Gagal memuat pembayaran:', error)
    res.status(500).json({ message: 'Gagal memuat pembayaran.' })
  }
})

// POST /api/payments/:paymentId/simulate: tombol "Bayar" dan "Gagal" di halaman bayar. Hanya untuk pemilik pesanan.
app.post('/api/payments/:paymentId/simulate', async (req, res) => {
  const body = req.body || {}
  const result = body.result
  if (result !== 'paid' && result !== 'failed') {
    return res.status(400).json({ message: 'Pilihan pembayaran tidak valid.' })
  }

  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu untuk membayar.' })
    }

    const orderResult = await pool.query(
      'SELECT * FROM orders WHERE payment_id = $1 AND user_id = $2',
      [req.params.paymentId, session.user.id]
    )
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pembayaran tidak ditemukan.' })
    }

    // Tabel orders tidak diubah di sini. Perubahannya lewat callback, sama seperti gateway asli.
    const isAccepted = await simulatePayment(order.payment_id, result)
    if (!isAccepted) {
      return res.status(400).json({ message: 'Pembayaran ini sudah tidak berlaku.' })
    }
    res.json({ message: 'Pembayaran diproses.' })
  } catch (error) {
    console.error('Gagal memproses pembayaran:', error)
    res.status(500).json({ message: 'Pembayaran gagal diproses. Coba lagi.' })
  }
})

// ---- ALAMAT TERSIMPAN ----
// Semua alamat di bawah hanya untuk alamat milik akun yang sedang login.

// Batas jumlah alamat per akun, supaya tabel tidak bisa diisi tanpa batas.
const MAX_ADDRESSES = 10
const ADDRESS_LABELS = ['Rumah', 'Kantor', 'Kos', 'Lainnya']

// Penjaga untuk semua alamat /api/addresses/...: wajib login.
// Akun yang login disimpan di req.user, supaya route di bawah tidak perlu membaca session lagi.
async function requireLogin(req, res, next) {
  try {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
    if (!session) {
      return res.status(401).json({ message: 'Kamu harus masuk dulu.' })
    }
    req.user = session.user
    next()
  } catch (error) {
    console.error('Gagal membaca session:', error)
    res.status(500).json({ message: 'Gagal memeriksa akun. Coba lagi.' })
  }
}

// Semua alamat milik satu akun. Alamat utama paling atas.
// "isDefault" memakai tanda kutip supaya nama kolom hasilnya tetap huruf besar-kecil seperti di frontend.
async function listAddresses(userId) {
  const result = await pool.query(
    `SELECT id, label, recipient, phone, address, is_default AS "isDefault"
     FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, id`,
    [userId]
  )
  return result.rows
}

// Mengecek isi form alamat. Hasilnya { address } kalau benar, atau { message } kalau ada yang salah.
function readAddressInput(body) {
  const input = body || {}
  const label = input.label
  const recipient = String(input.recipient || '').trim()
  const phone = String(input.phone || '').trim()
  const address = String(input.address || '').trim()

  if (!ADDRESS_LABELS.includes(label)) {
    return { message: 'Label alamat tidak valid.' }
  }
  if (recipient.length < 2 || recipient.length > 80) {
    return { message: 'Nama penerima harus 2 sampai 80 karakter.' }
  }
  if (!/^[0-9+\- ]{0,20}$/.test(phone)) {
    return { message: 'Nomor HP hanya boleh berisi angka, maksimal 20 karakter.' }
  }
  if (address.length < 10 || address.length > 300) {
    return { message: 'Alamat harus 10 sampai 300 karakter.' }
  }
  return { address: { label, recipient, phone, address, isDefault: input.isDefault === true } }
}

// Menjalankan beberapa query alamat dalam satu transaksi.
// Baris akun dikunci dulu (FOR UPDATE), supaya dua request bersamaan dari akun yang sama
// berjalan bergantian dan aturan "satu alamat utama" tidak bisa dilanggar.
// work(client) mengembalikan pesan error (teks) kalau ada yang salah, atau tidak mengembalikan apa-apa kalau berhasil.
async function changeAddresses(userId, work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT id FROM "user" WHERE id = $1 FOR UPDATE', [userId])
    const errorMessage = await work(client)
    if (errorMessage) {
      await client.query('ROLLBACK')
      return errorMessage
    }
    await client.query('COMMIT')
    return null
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError) => console.error('Gagal ROLLBACK:', rollbackError))
    throw error
  } finally {
    client.release()
  }
}

app.use('/api/addresses', requireLogin)

// ---- HAPUS AKUN ----
// Akun dengan password: password harus diketik lagi. Akun Google (tanpa password): harus baru masuk,
// paling lama ACCOUNT_DELETE_LOGIN_MINUTES menit yang lalu, supaya orang yang meminjam HP tidak bisa menghapus akun.
// Aturan lain (admin, pesanan berjalan, pesanan lama dianonimkan) ada di prepareAccountDeletion (auth.js).
const ACCOUNT_DELETE_LOGIN_MINUTES = 15
app.post('/api/account/delete', requireLogin, async (req, res) => {
  const password = typeof (req.body || {}).password === 'string' ? req.body.password : ''
  try {
    const credential = await pool.query(
      "SELECT 1 FROM account WHERE \"userId\" = $1 AND \"providerId\" = 'credential' AND password IS NOT NULL",
      [req.user.id]
    )
    const hasPassword = credential.rowCount > 0
    if (hasPassword && !password) {
      return res.status(400).json({ message: 'Ketik password kamu untuk menghapus akun.' })
    }
    if (!hasPassword) {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
      const minutes = (Date.now() - new Date(session.session.createdAt).getTime()) / 60000
      if (minutes > ACCOUNT_DELETE_LOGIN_MINUTES) {
        return res.status(403).json({
          message: `Demi keamanan, keluar lalu masuk lagi dengan Google, kemudian hapus akun dalam ${ACCOUNT_DELETE_LOGIN_MINUTES} menit.`,
        })
      }
    }
    const { headers } = await auth.api.deleteUser({
      body: hasPassword ? { password: password } : {},
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
    })
    // Cookie login ikut dihapus dari browser.
    const cookies = headers.getSetCookie()
    if (cookies.length) res.setHeader('Set-Cookie', cookies)
    res.json({ message: 'Akun dihapus.' })
  } catch (error) {
    // Error dari Better Auth: password salah, atau ditolak prepareAccountDeletion.
    if (error instanceof APIError) {
      const message = error.body?.code === 'INVALID_PASSWORD' ? 'Password salah.' : error.body?.message || 'Akun gagal dihapus.'
      return res.status(400).json({ message: message })
    }
    console.error('Gagal menghapus akun:', error)
    res.status(500).json({ message: 'Akun gagal dihapus. Coba lagi.' })
  }
})

// ---- ULASAN DONAT ----
// Siapa saja boleh membaca ulasan. Menulis ulasan hanya untuk pembeli yang pesanannya berisi donat itu
// dan sudah ditandai "selesai" oleh admin, supaya ulasan berasal dari orang yang benar-benar membeli.

// Nama yang ditampilkan di ulasan: kata pertama nama akun, supaya nama lengkap pembeli tidak terlihat orang lain.
function reviewerName(fullName) {
  return String(fullName || '').trim().split(/\s+/)[0] || 'Pembeli'
}

function toReview(row) {
  return {
    id: row.id,
    name: reviewerName(row.user_name),
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

// id donat dari alamat, atau null kalau bukan angka.
function readMenuId(value) {
  const id = Number(value)
  return Number.isInteger(id) && id > 0 ? id : null
}

// true kalau akun ini punya pesanan selesai yang berisi donat ini.
async function hasFinishedOrderWith(userId, menuItemId) {
  const result = await pool.query(
    `SELECT 1 FROM orders JOIN order_items ON order_items.order_id = orders.id
     WHERE orders.user_id = $1 AND orders.fulfillment_status = 'selesai' AND order_items.menu_item_id = $2
     LIMIT 1`,
    [userId, menuItemId]
  )
  return result.rowCount > 0
}

// GET /api/menu/:id/reviews: ulasan terbaru satu donat (paling banyak 50), plus rata-rata dan jumlahnya.
app.get('/api/menu/:id/reviews', async (req, res) => {
  const menuItemId = readMenuId(req.params.id)
  if (!menuItemId) return res.status(404).json({ message: 'Donat tidak ditemukan.' })
  try {
    const summary = await pool.query(
      `SELECT COALESCE(ROUND(AVG(rating), 1), 0)::float AS average, COUNT(*)::int AS total
       FROM reviews WHERE menu_item_id = $1 AND NOT is_hidden`,
      [menuItemId]
    )
    const list = await pool.query(
      `SELECT reviews.*, "user".name AS user_name
       FROM reviews JOIN "user" ON "user".id = reviews.user_id
       WHERE reviews.menu_item_id = $1 AND NOT reviews.is_hidden
       ORDER BY reviews.updated_at DESC, reviews.id DESC
       LIMIT 50`,
      [menuItemId]
    )
    res.json({ average: summary.rows[0].average, count: summary.rows[0].total, reviews: list.rows.map(toReview) })
  } catch (error) {
    console.error('Gagal mengambil ulasan:', error)
    res.status(500).json({ message: 'Gagal memuat ulasan.' })
  }
})

app.use('/api/menu/:id/my-review', requireLogin)

// GET /api/menu/:id/my-review: apakah akun ini boleh mengulas donat ini, dan ulasannya kalau sudah ada.
// Ulasan yang disembunyikan admin tetap terlihat oleh penulisnya, dengan hidden: true.
app.get('/api/menu/:id/my-review', async (req, res) => {
  const menuItemId = readMenuId(req.params.id)
  if (!menuItemId) return res.status(404).json({ message: 'Donat tidak ditemukan.' })
  try {
    const result = await pool.query(
      `SELECT reviews.*, "user".name AS user_name FROM reviews JOIN "user" ON "user".id = reviews.user_id
       WHERE reviews.user_id = $1 AND reviews.menu_item_id = $2`,
      [req.user.id, menuItemId]
    )
    const row = result.rows[0]
    res.json({
      canReview: await hasFinishedOrderWith(req.user.id, menuItemId),
      review: row ? { ...toReview(row), hidden: row.is_hidden } : null,
    })
  } catch (error) {
    console.error('Gagal mengambil ulasan akun:', error)
    res.status(500).json({ message: 'Gagal memuat ulasan.' })
  }
})

// PUT /api/menu/:id/my-review: menulis atau mengubah ulasan. Body: { rating: 1-5, comment: teks ≤ 500 }.
app.put('/api/menu/:id/my-review', async (req, res) => {
  const menuItemId = readMenuId(req.params.id)
  if (!menuItemId) return res.status(404).json({ message: 'Donat tidak ditemukan.' })
  const body = req.body || {}
  const rating = body.rating
  const comment = typeof body.comment === 'string' ? body.comment.trim() : body.comment === undefined ? '' : null
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ message: 'Pilih 1 sampai 5 bintang.' })
  }
  if (comment === null || comment.length > 500) {
    return res.status(400).json({ message: 'Ulasan paling panjang 500 huruf.' })
  }
  try {
    if (!(await hasFinishedOrderWith(req.user.id, menuItemId))) {
      return res.status(403).json({ message: 'Ulasan bisa ditulis setelah pesanan berisi donat ini selesai.' })
    }
    // Ulasan yang diubah setelah disembunyikan admin tetap tersembunyi, supaya tidak bisa muncul lagi dengan diedit.
    await pool.query(
      `INSERT INTO reviews (user_id, menu_item_id, rating, comment) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, menu_item_id) DO UPDATE SET rating = $3, comment = $4, updated_at = now()`,
      [req.user.id, menuItemId, rating, comment]
    )
    res.json({ message: 'Ulasan tersimpan.' })
  } catch (error) {
    console.error('Gagal menyimpan ulasan:', error)
    res.status(500).json({ message: 'Ulasan gagal disimpan.' })
  }
})

// DELETE /api/menu/:id/my-review: menghapus ulasan sendiri.
app.delete('/api/menu/:id/my-review', async (req, res) => {
  const menuItemId = readMenuId(req.params.id)
  if (!menuItemId) return res.status(404).json({ message: 'Donat tidak ditemukan.' })
  try {
    await pool.query('DELETE FROM reviews WHERE user_id = $1 AND menu_item_id = $2', [req.user.id, menuItemId])
    res.json({ message: 'Ulasan dihapus.' })
  } catch (error) {
    console.error('Gagal menghapus ulasan:', error)
    res.status(500).json({ message: 'Ulasan gagal dihapus.' })
  }
})

// ---- KERANJANG DAN WISHLIST DI AKUN ----
// Pengunjung yang belum masuk memakai localStorage. Setelah masuk, website menggabungkan isi browser
// dengan isi akun, lalu menyimpan setiap perubahan ke sini (lihat ShopContext.jsx).
app.use(['/api/saved-items', '/api/cart', '/api/wishlist'], requireLogin)

// Isi keranjang dan wishlist satu akun. Donat yang sudah dihapus admin tidak ikut.
async function loadSavedItems(userId) {
  const cartResult = await pool.query(
    `SELECT cart_items.menu_item_id AS id, cart_items.quantity AS qty
     FROM cart_items JOIN menu_items ON menu_items.id = cart_items.menu_item_id
     WHERE cart_items.user_id = $1 AND menu_items.is_active
     ORDER BY menu_items.sort_order`,
    [userId]
  )
  const wishlistResult = await pool.query(
    `SELECT wishlist_items.menu_item_id AS id
     FROM wishlist_items JOIN menu_items ON menu_items.id = wishlist_items.menu_item_id
     WHERE wishlist_items.user_id = $1 AND menu_items.is_active
     ORDER BY wishlist_items.created_at, wishlist_items.menu_item_id`,
    [userId]
  )
  return { cart: cartResult.rows, wishlist: wishlistResult.rows.map((row) => row.id) }
}

// true kalau semua id ada di menu_items. Donat yang dihapus admin tetap boleh disimpan,
// karena saat dibaca lagi donat itu disaring (lihat loadSavedItems).
async function menuItemsExist(ids) {
  if (ids.length === 0) return true
  const result = await pool.query('SELECT COUNT(*)::int AS total FROM menu_items WHERE id = ANY($1)', [ids])
  return result.rows[0].total === ids.length
}

// GET /api/saved-items: keranjang ({ id, qty }) dan wishlist (daftar id) milik akun yang sedang masuk.
app.get('/api/saved-items', async (req, res) => {
  try {
    res.json(await loadSavedItems(req.user.id))
  } catch (error) {
    console.error('Gagal mengambil keranjang akun:', error)
    res.status(500).json({ message: 'Gagal memuat keranjang.' })
  }
})

// PUT /api/cart: mengganti seluruh isi keranjang akun dengan isi yang dikirim.
app.put('/api/cart', async (req, res) => {
  const items = (req.body || {}).items
  if (!Array.isArray(items) || items.length > 100) {
    return res.status(400).json({ message: 'Isi keranjang tidak valid.' })
  }
  const ids = []
  for (const item of items) {
    if (!item || !Number.isInteger(item.id) || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 99) {
      return res.status(400).json({ message: 'Isi keranjang tidak valid.' })
    }
    ids.push(item.id)
  }
  // Satu jenis donat hanya boleh satu baris, karena jumlahnya ada di qty.
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ message: 'Isi keranjang tidak valid.' })
  }

  let client
  try {
    if (!(await menuItemsExist(ids))) {
      return res.status(400).json({ message: 'Ada donat yang tidak ada di menu.' })
    }
    // Hapus lalu isi lagi di satu transaksi, supaya keranjang tidak pernah terlihat kosong di tengah jalan.
    client = await pool.connect()
    await client.query('BEGIN')
    await client.query('DELETE FROM cart_items WHERE user_id = $1', [req.user.id])
    for (const item of items) {
      await client.query(
        'INSERT INTO cart_items (user_id, menu_item_id, quantity) VALUES ($1, $2, $3)',
        [req.user.id, item.id, item.qty]
      )
    }
    await client.query('COMMIT')
    res.json({ message: 'Keranjang tersimpan.' })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch((rollbackError) => console.error('Gagal ROLLBACK:', rollbackError))
    console.error('Gagal menyimpan keranjang akun:', error)
    res.status(500).json({ message: 'Keranjang gagal disimpan.' })
  } finally {
    if (client) client.release()
  }
})

// PUT /api/wishlist: mengganti seluruh isi wishlist akun dengan daftar id yang dikirim.
app.put('/api/wishlist', async (req, res) => {
  const ids = (req.body || {}).ids
  if (!Array.isArray(ids) || ids.length > 200 || !ids.every(Number.isInteger) || new Set(ids).size !== ids.length) {
    return res.status(400).json({ message: 'Isi wishlist tidak valid.' })
  }

  let client
  try {
    if (!(await menuItemsExist(ids))) {
      return res.status(400).json({ message: 'Ada donat yang tidak ada di menu.' })
    }
    client = await pool.connect()
    await client.query('BEGIN')
    // Donat yang sudah ada di wishlist tetap memakai waktu lamanya, supaya urutannya tidak berubah.
    await client.query('DELETE FROM wishlist_items WHERE user_id = $1 AND NOT (menu_item_id = ANY($2))', [req.user.id, ids])
    for (const id of ids) {
      await client.query(
        'INSERT INTO wishlist_items (user_id, menu_item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.user.id, id]
      )
    }
    await client.query('COMMIT')
    res.json({ message: 'Wishlist tersimpan.' })
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch((rollbackError) => console.error('Gagal ROLLBACK:', rollbackError))
    console.error('Gagal menyimpan wishlist akun:', error)
    res.status(500).json({ message: 'Wishlist gagal disimpan.' })
  } finally {
    if (client) client.release()
  }
})

// true kalau teks berupa id yang bisa ada di database: angka bulat 1 sampai batas kolom INTEGER (2147483647).
// Angka yang lebih besar membuat PostgreSQL error "out of range", jadi dijawab 404 sebelum sampai ke query.
function isDatabaseId(text) {
  return /^\d{1,10}$/.test(text) && Number(text) >= 1 && Number(text) <= 2147483647
}

// Id alamat di alamat URL harus angka. Tanpa ini, /api/addresses/abc membuat query error (500).
app.use('/api/addresses/:id', (req, res, next) => {
  if (!isDatabaseId(req.params.id)) {
    return res.status(404).json({ message: 'Alamat tidak ditemukan.' })
  }
  next()
})

// GET /api/addresses: semua alamat milik akun ini.
app.get('/api/addresses', async (req, res) => {
  try {
    res.json({ addresses: await listAddresses(req.user.id) })
  } catch (error) {
    console.error('Gagal mengambil alamat:', error)
    res.status(500).json({ message: 'Gagal memuat alamat.' })
  }
})

// POST /api/addresses: menambah alamat. Alamat pertama otomatis menjadi alamat utama.
app.post('/api/addresses', async (req, res) => {
  const input = readAddressInput(req.body)
  if (input.message) {
    return res.status(400).json({ message: input.message })
  }
  const address = input.address
  const userId = req.user.id

  try {
    const errorMessage = await changeAddresses(userId, async (client) => {
      const countResult = await client.query('SELECT count(*)::int AS total FROM addresses WHERE user_id = $1', [userId])
      const total = countResult.rows[0].total
      if (total >= MAX_ADDRESSES) {
        return 'Maksimal ' + MAX_ADDRESSES + ' alamat. Hapus alamat lama dulu.'
      }
      const makeDefault = address.isDefault || total === 0
      // Alamat utama lama dilepas dulu, karena hanya boleh ada satu.
      if (makeDefault) {
        await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [userId])
      }
      await client.query(
        `INSERT INTO addresses (user_id, label, recipient, phone, address, is_default)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, address.label, address.recipient, address.phone, address.address, makeDefault]
      )
    })
    if (errorMessage) {
      return res.status(400).json({ message: errorMessage })
    }
    res.status(201).json({ addresses: await listAddresses(userId) })
  } catch (error) {
    console.error('Gagal menambah alamat:', error)
    res.status(500).json({ message: 'Alamat gagal disimpan. Coba lagi.' })
  }
})

// PUT /api/addresses/:id: mengubah alamat. Hanya alamat milik akun ini.
app.put('/api/addresses/:id', async (req, res) => {
  const input = readAddressInput(req.body)
  if (input.message) {
    return res.status(400).json({ message: input.message })
  }
  const address = input.address
  const userId = req.user.id

  try {
    const errorMessage = await changeAddresses(userId, async (client) => {
      // user_id ikut dicek, jadi alamat milik orang lain dianggap tidak ada.
      const oldResult = await client.query('SELECT is_default FROM addresses WHERE id = $1 AND user_id = $2', [req.params.id, userId])
      const oldAddress = oldResult.rows[0]
      if (!oldAddress) {
        return 'Alamat tidak ditemukan.'
      }
      // Alamat utama tetap utama walaupun centangnya dihapus, supaya akun selalu punya satu alamat utama.
      // Untuk mengganti alamat utama, pilih "Jadikan utama" di alamat lain.
      const makeDefault = address.isDefault || oldAddress.is_default
      if (makeDefault) {
        await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1 AND id <> $2', [userId, req.params.id])
      }
      await client.query(
        `UPDATE addresses SET label = $1, recipient = $2, phone = $3, address = $4, is_default = $5
         WHERE id = $6 AND user_id = $7`,
        [address.label, address.recipient, address.phone, address.address, makeDefault, req.params.id, userId]
      )
    })
    if (errorMessage) {
      return res.status(404).json({ message: errorMessage })
    }
    res.json({ addresses: await listAddresses(userId) })
  } catch (error) {
    console.error('Gagal mengubah alamat:', error)
    res.status(500).json({ message: 'Alamat gagal disimpan. Coba lagi.' })
  }
})

// POST /api/addresses/:id/default: menjadikan satu alamat sebagai alamat utama.
app.post('/api/addresses/:id/default', async (req, res) => {
  const userId = req.user.id
  try {
    const errorMessage = await changeAddresses(userId, async (client) => {
      const found = await client.query('SELECT id FROM addresses WHERE id = $1 AND user_id = $2', [req.params.id, userId])
      if (found.rowCount === 0) {
        return 'Alamat tidak ditemukan.'
      }
      // Dua query terpisah: alamat utama lama dilepas dulu, baru alamat pilihan dijadikan utama.
      // Kalau digabung jadi satu UPDATE, PostgreSQL mengecek aturan "satu alamat utama" per baris
      // dan bisa menolak karena sesaat ada dua alamat utama.
      await client.query('UPDATE addresses SET is_default = false WHERE user_id = $1', [userId])
      await client.query('UPDATE addresses SET is_default = true WHERE id = $1 AND user_id = $2', [req.params.id, userId])
    })
    if (errorMessage) {
      return res.status(404).json({ message: errorMessage })
    }
    res.json({ addresses: await listAddresses(userId) })
  } catch (error) {
    console.error('Gagal mengganti alamat utama:', error)
    res.status(500).json({ message: 'Alamat utama gagal diganti. Coba lagi.' })
  }
})

// DELETE /api/addresses/:id: menghapus alamat. Kalau alamat utama yang dihapus,
// alamat paling lama yang tersisa menjadi alamat utama.
app.delete('/api/addresses/:id', async (req, res) => {
  const userId = req.user.id
  try {
    const errorMessage = await changeAddresses(userId, async (client) => {
      const deleted = await client.query(
        'DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING is_default',
        [req.params.id, userId]
      )
      if (deleted.rowCount === 0) {
        return 'Alamat tidak ditemukan.'
      }
      if (deleted.rows[0].is_default) {
        await client.query(
          `UPDATE addresses SET is_default = true
           WHERE id = (SELECT id FROM addresses WHERE user_id = $1 ORDER BY id LIMIT 1)`,
          [userId]
        )
      }
    })
    if (errorMessage) {
      return res.status(404).json({ message: errorMessage })
    }
    res.json({ addresses: await listAddresses(userId) })
  } catch (error) {
    console.error('Gagal menghapus alamat:', error)
    res.status(500).json({ message: 'Alamat gagal dihapus. Coba lagi.' })
  }
})

// ---- KHUSUS ADMIN ----
// Mencatat satu perubahan oleh admin ke admin_logs (tab Aktivitas). Dipanggil setelah perubahannya tersimpan.
// Kalau pencatatan gagal, perubahannya tetap berlaku dan error-nya dicetak di log server.
async function logAdmin(req, action, target, detail = {}) {
  try {
    await pool.query(
      'INSERT INTO admin_logs (admin_id, admin_email, action, target, detail) VALUES ($1, $2, $3, $4, $5)',
      [req.user.id, req.user.email, action, String(target), JSON.stringify(detail)]
    )
  } catch (error) {
    console.error('Gagal mencatat aktivitas admin:', action, target, error)
  }
}

// Semua alamat di bawah melewati requireAdmin dulu, jadi pembeli biasa mendapat 403.
app.use('/api/admin', requireAdmin)

// Mengecek isi form produk dari dashboard admin.
// Hasilnya { product } kalau benar, atau { message } kalau ada yang salah.
async function readProductInput(body) {
  const input = body || {}
  const name = String(input.name || '').trim()
  const description = String(input.description || '').trim()
  const price = input.price
  const image = String(input.image || '')

  if (name.length < 3) {
    return { message: 'Nama produk minimal 3 karakter.' }
  }
  if (!Number.isInteger(price) || price < 1000 || price > 1000000) {
    return { message: 'Harga harus angka bulat antara Rp 1.000 dan Rp 1.000.000.' }
  }
  // Gambar hanya boleh dari folder /images milik website, supaya admin tidak bisa
  // memasukkan alamat aneh seperti javascript:... ke tag <img>.
  if (!/^\/images\/[\w-]+\.(jpg|jpeg|png|webp)$/.test(image)) {
    return { message: 'Pilih gambar dari daftar yang tersedia.' }
  }

  // Kategori dikirim berupa nama, lalu dicari id-nya. 'All' hanya tombol filter, bukan kategori sungguhan.
  const categoryResult = await pool.query("SELECT id FROM categories WHERE name = $1 AND name <> 'All'", [input.category])
  const category = categoryResult.rows[0]
  if (!category) {
    return { message: 'Kategori tidak valid.' }
  }

  // Stok: null artinya tidak dibatasi. Tidak dikirim (undefined) artinya stok lama tidak diubah.
  const stock = input.stock
  if (stock !== undefined && stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 9999)) {
    return { message: 'Stok harus angka bulat 0 sampai 9999, atau dikosongkan kalau tidak dibatasi.' }
  }

  return { product: { name, description, price, image, categoryId: category.id, stock } }
}

// Jumlah pesanan per halaman di tab Pesanan.
const ADMIN_PAGE_SIZE = 20

// Syarat SQL untuk pesanan yang uangnya sudah diterima: online yang lunas, atau COD yang selesai.
// Pesanan yang dibatalkan admin tidak dihitung walaupun lunas, karena uangnya dikembalikan.
const EARNED_ORDER_SQL = `orders.fulfillment_status <> 'dibatalkan' AND (
  (orders.payment_method = 'cod' AND orders.fulfillment_status = 'selesai')
  OR (orders.payment_method <> 'cod' AND orders.status = 'paid'))`

// Syarat SQL untuk pesanan yang menunggu tindakan admin: COD baru, atau pesanan online yang sudah lunas.
// Pesanan online yang belum dibayar tidak dihitung, karena admin belum boleh memprosesnya.
const NEEDS_ACTION_SQL = `orders.fulfillment_status = 'menunggu' AND (
  orders.payment_method = 'cod' OR orders.status = 'paid')`

// Filter tambahan di tab Pesanan selain kode status: pesanan yang bisa langsung diproses admin.
const NEEDS_ACTION_FILTER = 'perlu-diproses'

// Filter tambahan kedua: pesanan batal yang uangnya belum dikembalikan ke pembeli.
const NEEDS_REFUND_FILTER = 'perlu-refund'
const NEEDS_REFUND_SQL = "orders.refund_status = 'perlu'"

// Mengubah teks pencarian menjadi pola ILIKE. \, % dan _ diberi garis miring terbalik di depannya,
// supaya dicari sebagai huruf biasa, bukan sebagai wildcard.
function toSearchPattern(text) {
  return '%' + text.replace(/[\\%_]/g, (char) => '\\' + char) + '%'
}

// Nomor HP di database dalam bentuk yang sama dengan normalizePhone: hanya angka, awalan 62 menjadi 0.
// Bentuk ini harus sama persis dengan index orders_search_phone di add-indexes.sql, supaya index-nya terpakai.
const normalPhoneSql = "regexp_replace(regexp_replace(orders.customer_phone, '[^0-9]', '', 'g'), '^62', '0')"

// Mengubah teks pencarian yang berbentuk nomor HP, contoh '+62 812-345', menjadi '0812345'.
// Hasilnya '' kalau teks itu bukan nomor HP (ada huruf) atau angkanya kurang dari 3.
function normalizePhone(text) {
  if (!/^[0-9+\-\s()]+$/.test(text)) return ''
  const digits = text.replace(/[^0-9]/g, '').replace(/^62/, '0')
  return digits.length >= 3 ? digits : ''
}

// GET /api/admin/orders?status=menunggu&q=budi&page=2: satu halaman pesanan untuk tab Pesanan.
// status boleh kosong (semua pesanan), salah satu kode status, atau 'perlu-diproses'.
// q (opsional) mencari di nomor pesanan, nama pembeli, nomor HP, dan email akun.
// Jawabannya juga berisi jumlah pesanan per status untuk tombol filter, sesuai pencarian q.
app.get('/api/admin/orders', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : ''
  if (status !== '' && status !== NEEDS_ACTION_FILTER && status !== NEEDS_REFUND_FILTER && !FULFILLMENT_STATUSES.includes(status)) {
    return res.status(400).json({ message: 'Status tidak valid.' })
  }
  const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : ''
  // Halaman yang bukan angka bulat positif dianggap halaman 1.
  const page = /^[1-9]\d{0,5}$/.test(String(req.query.page || '')) ? Number(req.query.page) : 1

  // Syarat pencarian dipakai bersama oleh daftar pesanan dan jumlah per status.
  const searchParams = []
  let searchSql = 'TRUE'
  if (search !== '') {
    searchParams.push(toSearchPattern(search))
    searchSql = `(orders.order_code ILIKE $1 OR orders.customer_name ILIKE $1
                  OR orders.customer_phone ILIKE $1 OR "user".email ILIKE $1)`
    // Nomor HP juga dicari dalam bentuk angka saja, jadi '0812', '+62812', dan '0812-' saling cocok.
    const phone = normalizePhone(search)
    if (phone !== '') {
      searchParams.push('%' + phone + '%')
      searchSql = `(${searchSql.slice(1, -1)} OR ${normalPhoneSql} LIKE $2)`
    }
  }

  let statusSql = 'TRUE'
  const listParams = [...searchParams]
  if (status === NEEDS_ACTION_FILTER) {
    statusSql = NEEDS_ACTION_SQL
  } else if (status === NEEDS_REFUND_FILTER) {
    statusSql = NEEDS_REFUND_SQL
  } else if (status !== '') {
    listParams.push(status)
    statusSql = `orders.fulfillment_status = $${listParams.length}`
  }

  try {
    await tryExpireOldOrders()
  } catch (error) {
    // tryExpireOldOrders sudah menangkap error-nya sendiri. Ini hanya jaga-jaga.
    console.error('Gagal membersihkan pesanan kedaluwarsa:', error)
  }

  // Daftar dan jumlah dibaca dalam satu transaksi REPEATABLE READ, jadi keduanya melihat data yang sama
  // walaupun ada pesanan baru masuk di antara dua query.
  const client = await pool.connect()
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')

    const offset = (page - 1) * ADMIN_PAGE_SIZE
    const orders = await loadOrders(
      `WHERE ${searchSql} AND ${statusSql}`, listParams, `LIMIT ${ADMIN_PAGE_SIZE} OFFSET ${offset}`, client
    )

    // Jumlah per status, untuk angka di tombol filter dan untuk menghitung jumlah halaman.
    const countResult = await client.query(
      `SELECT orders.fulfillment_status, count(*)::int AS total,
              (count(*) FILTER (WHERE ${NEEDS_ACTION_SQL}))::int AS needs_action,
              (count(*) FILTER (WHERE ${NEEDS_REFUND_SQL}))::int AS needs_refund
       FROM orders LEFT JOIN "user" ON "user".id = orders.user_id
       WHERE ${searchSql}
       GROUP BY orders.fulfillment_status`,
      searchParams
    )
    await client.query('COMMIT')

    const counts = { semua: 0, [NEEDS_ACTION_FILTER]: 0, [NEEDS_REFUND_FILTER]: 0 }
    for (const code of FULFILLMENT_STATUSES) {
      counts[code] = 0
    }
    for (const row of countResult.rows) {
      counts[row.fulfillment_status] = row.total
      counts.semua = counts.semua + row.total
      counts[NEEDS_ACTION_FILTER] = counts[NEEDS_ACTION_FILTER] + row.needs_action
      counts[NEEDS_REFUND_FILTER] = counts[NEEDS_REFUND_FILTER] + row.needs_refund
    }

    const total = status === '' ? counts.semua : counts[status]
    res.json({
      orders: orders,
      page: page,
      pageSize: ADMIN_PAGE_SIZE,
      totalPages: Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE)),
      counts: counts,
    })
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    console.error('Gagal mengambil pesanan admin:', error)
    res.status(500).json({ message: 'Gagal memuat pesanan.' })
  } finally {
    client.release()
  }
})

// Syarat SQL: pesanan dibuat sejak pukul 00.00 WIB, (days - 1) hari kalender yang lalu.
// days = 1 berarti hari ini saja, days = 7 berarti hari ini ditambah 6 hari sebelumnya.
function sinceJakartaDaysSql(days) {
  return `orders.created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta')
    - interval '${days - 1} days') AT TIME ZONE 'Asia/Jakarta'`
}

// Rentang waktu tab Ringkasan, dihitung per hari kalender dengan jam Jakarta.
// Isinya potongan SQL yang ditulis di kode ini sendiri, jadi aman dipakai langsung di query.
// true kalau text berbentuk YYYY-MM-DD dan ada di kalender.
// new Date('2099-02-30') menjadi 2 Maret, jadi hasilnya dibandingkan lagi dengan teks aslinya.
function isCalendarDate(text) {
  const date = new Date(text + 'T00:00:00Z')
  return /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

// ---- LAPORAN PENJUALAN ----
// Laporan memakai aturan pendapatan yang sama dengan tab Ringkasan (EARNED_ORDER_SQL): COD yang selesai,
// atau pesanan online yang lunas, dan tidak dibatalkan. Tanggal pesanan dihitung dengan jam Jakarta.
const REPORT_MAX_DAYS = 366
const REPORT_DATE_SQL = "(orders.created_at AT TIME ZONE 'Asia/Jakarta')::date"

// Membaca ?from=YYYY-MM-DD&to=YYYY-MM-DD. Hasil { from, to } atau { message } kalau tidak valid.
function readReportRange(query) {
  const from = String(query.from || '')
  const to = String(query.to || '')
  if (!isCalendarDate(from) || !isCalendarDate(to)) return { message: 'Tanggal laporan tidak valid.' }
  if (from > to) return { message: 'Tanggal awal harus sebelum tanggal akhir.' }
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1
  if (days > REPORT_MAX_DAYS) return { message: `Laporan paling panjang ${REPORT_MAX_DAYS} hari.` }
  return { from, to }
}

// GET /api/admin/report?from=2026-12-01&to=2026-12-31: total, per hari, per donat, dan per cara bayar.
// Hari tanpa penjualan tetap ada (nilainya 0), supaya grafik tidak melompati tanggal.
app.get('/api/admin/report', async (req, res) => {
  const range = readReportRange(req.query)
  if (range.message) return res.status(400).json({ message: range.message })
  const params = [range.from, range.to]
  const where = `${REPORT_DATE_SQL} BETWEEN $1::date AND $2::date AND ${EARNED_ORDER_SQL}`
  try {
    const totals = await pool.query(
      `SELECT count(*)::int AS orders, COALESCE(sum(total), 0)::bigint AS revenue,
              COALESCE(sum(discount), 0)::bigint AS discount
       FROM orders WHERE ${where}`,
      params
    )
    const items = await pool.query(
      `SELECT COALESCE(sum(order_items.quantity), 0)::int AS items
       FROM order_items JOIN orders ON orders.id = order_items.order_id WHERE ${where}`,
      params
    )
    const days = await pool.query(
      `SELECT to_char(day, 'YYYY-MM-DD') AS date, count(orders.id)::int AS orders, COALESCE(sum(orders.total), 0)::bigint AS revenue
       FROM generate_series($1::date, $2::date, interval '1 day') AS day
       LEFT JOIN orders ON ${REPORT_DATE_SQL} = day::date AND ${EARNED_ORDER_SQL}
       GROUP BY day ORDER BY day`,
      params
    )
    // Dikelompokkan per produk. Pendapatan per donat memakai harga saat dibeli (order_items.price), sebelum diskon.
    const products = await pool.query(
      `SELECT menu_items.id, menu_items.name, sum(order_items.quantity)::int AS quantity,
              sum(order_items.quantity * order_items.price)::bigint AS revenue
       FROM order_items
       JOIN orders ON orders.id = order_items.order_id
       JOIN menu_items ON menu_items.id = order_items.menu_item_id
       WHERE ${where}
       GROUP BY menu_items.id, menu_items.name
       ORDER BY quantity DESC, revenue DESC, menu_items.name`,
      params
    )
    const payments = await pool.query(
      `SELECT payment_method AS method, count(*)::int AS orders, sum(total)::bigint AS revenue
       FROM orders WHERE ${where} GROUP BY payment_method ORDER BY revenue DESC`,
      params
    )
    const total = totals.rows[0]
    const orderCount = total.orders
    // Library pg mengirim bigint sebagai teks. Rupiah aman diubah ke Number.
    res.json({
      from: range.from,
      to: range.to,
      totals: {
        orders: orderCount,
        revenue: Number(total.revenue),
        discount: Number(total.discount),
        items: items.rows[0].items,
        averageOrder: orderCount > 0 ? Math.round(Number(total.revenue) / orderCount) : 0,
      },
      days: days.rows.map((row) => ({ date: row.date, orders: row.orders, revenue: Number(row.revenue) })),
      products: products.rows.map((row) => ({ id: row.id, name: row.name, quantity: row.quantity, revenue: Number(row.revenue) })),
      payments: payments.rows.map((row) => ({ method: row.method, orders: row.orders, revenue: Number(row.revenue) })),
    })
  } catch (error) {
    console.error('Gagal membuat laporan:', error)
    res.status(500).json({ message: 'Gagal memuat laporan.' })
  }
})

// Satu sel CSV. Tanda kutip digandakan, dan sel yang diawali = + - @ diberi ' di depannya,
// supaya nama pembeli seperti "=HYPERLINK(...)" tidak dijalankan sebagai rumus di Excel.
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text
  return `"${text.replace(/"/g, '""')}"`
}

// GET /api/admin/report.csv?from=...&to=...: satu baris per pesanan yang dihitung di laporan, untuk dibuka di Excel.
app.get('/api/admin/report.csv', async (req, res) => {
  const range = readReportRange(req.query)
  if (range.message) return res.status(400).json({ message: range.message })
  try {
    const result = await pool.query(
      `SELECT orders.order_code, to_char(orders.created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD HH24:MI') AS waktu,
              orders.customer_name, orders.payment_method, orders.delivery_method, orders.voucher_code,
              orders.subtotal, orders.shipping_fee, orders.discount, orders.total,
              (SELECT string_agg(order_items.item_name || ' x' || order_items.quantity, '; ' ORDER BY order_items.id)
               FROM order_items WHERE order_items.order_id = orders.id) AS isi
       FROM orders
       WHERE ${REPORT_DATE_SQL} BETWEEN $1::date AND $2::date AND ${EARNED_ORDER_SQL}
       ORDER BY orders.created_at, orders.id`,
      [range.from, range.to]
    )
    const header = ['Kode Pesanan', 'Waktu (WIB)', 'Nama Pembeli', 'Pembayaran', 'Pengiriman', 'Voucher', 'Isi', 'Subtotal', 'Ongkir', 'Diskon', 'Total']
    const lines = [header.map(csvCell).join(',')]
    for (const row of result.rows) {
      lines.push([
        row.order_code, row.waktu, row.customer_name, row.payment_method, row.delivery_method, row.voucher_code, row.isi,
        row.subtotal, row.shipping_fee, row.discount, row.total,
      ].map(csvCell).join(','))
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="laporan-${range.from}-sampai-${range.to}.csv"`)
    // \uFEFF (BOM) membuat Excel membaca file sebagai UTF-8, jadi huruf seperti "é" tidak rusak.
    res.send('\uFEFF' + lines.join('\r\n') + '\r\n')
  } catch (error) {
    console.error('Gagal membuat CSV laporan:', error)
    res.status(500).json({ message: 'Gagal membuat file laporan.' })
  }
})

const SUMMARY_RANGES = {
  'hari-ini': sinceJakartaDaysSql(1),
  '7-hari': sinceJakartaDaysSql(7),
  '30-hari': sinceJakartaDaysSql(30),
  semua: 'TRUE',
}

// GET /api/admin/summary?range=7-hari: angka untuk tab Ringkasan, dihitung di database
// supaya browser tidak perlu mengambil semua pesanan.
// range mengatur pendapatan, total pesanan, dan donat terlaris. "Perlu diproses" dan pesanan terbaru
// tidak ikut rentang waktu, karena pesanan lama yang belum diproses tetap harus terlihat.
app.get('/api/admin/summary', async (req, res) => {
  const range = typeof req.query.range === 'string' && req.query.range !== '' ? req.query.range : 'semua'
  if (!Object.hasOwn(SUMMARY_RANGES, range)) {
    return res.status(400).json({ message: 'Rentang waktu tidak valid.' })
  }
  const rangeSql = SUMMARY_RANGES[range]

  try {
    await tryExpireOldOrders()

    const totalsResult = await pool.query(
      `SELECT
         (count(*) FILTER (WHERE ${rangeSql}))::int AS total_orders,
         -- bigint, karena int berhenti di sekitar Rp 2,1 miliar.
         COALESCE(sum(orders.total) FILTER (WHERE ${rangeSql} AND ${EARNED_ORDER_SQL}), 0)::bigint AS revenue,
         (count(*) FILTER (WHERE ${NEEDS_ACTION_SQL}))::int AS needs_action
       FROM orders`
    )

    // Donat terlaris dari pesanan yang sama dengan pendapatan. Dikelompokkan per produk (menu_item_id),
    // jadi produk yang namanya diganti tetap satu baris, dengan nama terbarunya.
    const bestResult = await pool.query(
      `SELECT menu_items.id AS id, menu_items.name AS name, sum(order_items.quantity)::int AS quantity
       FROM order_items
       JOIN orders ON orders.id = order_items.order_id
       JOIN menu_items ON menu_items.id = order_items.menu_item_id
       WHERE ${rangeSql} AND ${EARNED_ORDER_SQL}
       GROUP BY menu_items.id, menu_items.name
       ORDER BY quantity DESC, name
       LIMIT 5`
    )

    const latest = await loadOrders('', [], 'LIMIT 5')
    const totals = totalsResult.rows[0]
    res.json({
      range: range,
      // Library pg mengirim bigint sebagai teks, supaya angka sangat besar tidak berubah. Rupiah aman diubah ke Number.
      revenue: Number(totals.revenue),
      totalOrders: totals.total_orders,
      needsAction: totals.needs_action,
      bestSellers: bestResult.rows,
      latestOrders: latest,
    })
  } catch (error) {
    console.error('Gagal mengambil ringkasan admin:', error)
    res.status(500).json({ message: 'Gagal memuat ringkasan.' })
  }
})

// PATCH /api/admin/orders/:orderCode/status: admin mengganti status pesanan.
app.patch('/api/admin/orders/:orderCode/status', async (req, res) => {
  const body = req.body || {}
  const newStatus = body.status
  if (!FULFILLMENT_STATUSES.includes(newStatus)) {
    return res.status(400).json({ message: 'Status tidak valid.' })
  }

  try {
    const orderResult = await pool.query('SELECT * FROM orders WHERE order_code = $1', [req.params.orderCode])
    const order = orderResult.rows[0]
    if (!order) {
      return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
    }

    // Pesanan batal tidak bisa dihidupkan lagi, karena link bayarnya sudah dimatikan.
    if (order.fulfillment_status === 'dibatalkan') {
      return res.status(400).json({ message: 'Pesanan yang sudah dibatalkan tidak bisa diubah lagi.' })
    }

    // Hasil UPDATE di bawah. rowCount 0 artinya pesanan baru saja dibatalkan orang lain, jadi tidak ada yang berubah.
    let changed
    if (newStatus === 'dibatalkan') {
      // Cek pembayaran dulu, karena pembeli mungkin sudah membayar tapi kabarnya belum sampai.
      const paymentStatus = await updatePaymentStatus(order)
      // Link bayar dimatikan dulu, supaya pesanan yang dibatalkan admin tidak bisa dibayar lagi.
      // Hasilnya false kalau pembeli membayar tepat di saat yang sama.
      if (paymentStatus === 'pending' && order.payment_id) {
        const isCancelled = await cancelPayment(order.payment_id)
        if (!isCancelled) {
          return res.status(400).json({ message: 'Pembeli baru saja membayar. Muat ulang halaman, lalu coba lagi.' })
        }
      }
      // Status pembayaran ikut menjadi 'cancelled' hanya kalau belum dibayar.
      // Pesanan yang sudah lunas tetap 'paid', dan uangnya dikembalikan toko secara manual.
      // Supaya tidak terlupa, pesanan yang uangnya sudah diterima dicatat 'perlu' refund:
      // online yang lunas, atau COD yang sudah selesai (uang tunai sudah dibayar ke kurir atau toko).
      // Di sebelah kanan SET, kolom masih berisi nilai lama, jadi fulfillment_status di sini status sebelum batal.
      changed = await pool.query(
        `UPDATE orders
         SET fulfillment_status = 'dibatalkan',
             status = CASE WHEN status = 'pending' THEN 'cancelled' ELSE status END,
             refund_status = CASE
               WHEN status = 'paid' OR (payment_method = 'cod' AND fulfillment_status = 'selesai') THEN 'perlu'
             END
         WHERE id = $1 AND fulfillment_status <> 'dibatalkan'`,
        [order.id]
      )
    } else {
      // Pesanan online baru boleh diproses setelah lunas, supaya donat tidak dibuat atau dikirim
      // untuk pesanan yang belum dibayar. COD dibayar di tempat, jadi boleh langsung diproses.
      // 'menunggu' tetap boleh, supaya admin bisa membatalkan langkah yang salah klik.
      if (newStatus !== 'menunggu' && order.payment_method !== 'cod') {
        const paymentStatus = await updatePaymentStatus(order)
        if (paymentStatus !== 'paid') {
          return res.status(400).json({ message: 'Pesanan online ini belum lunas, jadi belum bisa diproses.' })
        }
      }
      // Syarat <> 'dibatalkan' menjaga pesanan yang baru saja dibatalkan pembeli tidak hidup lagi.
      changed = await pool.query(
        "UPDATE orders SET fulfillment_status = $1 WHERE id = $2 AND fulfillment_status <> 'dibatalkan'",
        [newStatus, order.id]
      )
    }

    // Pembeli dikabari hanya kalau statusnya benar-benar berganti dan tersimpan.
    if (newStatus !== order.fulfillment_status && changed.rowCount === 1) {
      notifyBuyer(pool, order.id, 'status')
      await logAdmin(req, 'pesanan.status', order.order_code, { dari: order.fulfillment_status, ke: newStatus })
    }

    // Dikirim balik dari database, supaya layar admin memakai status yang benar-benar tersimpan.
    const orders = await loadOrders('WHERE orders.id = $1', [order.id])
    res.json({ order: orders[0] })
  } catch (error) {
    console.error('Gagal mengubah status pesanan:', error)
    res.status(500).json({ message: 'Status gagal diubah. Coba lagi.' })
  }
})

// POST /api/admin/orders/:orderCode/refund: admin menandai uang pesanan batal sudah dikembalikan.
// Hanya untuk pesanan yang tercatat 'perlu' refund. Uangnya sendiri dikembalikan toko di luar website.
app.post('/api/admin/orders/:orderCode/refund', async (req, res) => {
  try {
    // Syarat refund_status = 'perlu' ada di UPDATE, jadi dua klik bersamaan hanya berhasil sekali.
    const updated = await pool.query(
      `UPDATE orders SET refund_status = 'selesai', refunded_at = now()
       WHERE order_code = $1 AND refund_status = 'perlu'
       RETURNING id`,
      [req.params.orderCode]
    )
    if (updated.rowCount === 0) {
      const found = await pool.query('SELECT 1 FROM orders WHERE order_code = $1', [req.params.orderCode])
      if (found.rowCount === 0) {
        return res.status(404).json({ message: 'Pesanan tidak ditemukan.' })
      }
      return res.status(400).json({ message: 'Pesanan ini tidak sedang menunggu refund.' })
    }
    notifyBuyer(pool, updated.rows[0].id, 'refunded')
    await logAdmin(req, 'pesanan.refund', req.params.orderCode)
    const orders = await loadOrders('WHERE orders.id = $1', [updated.rows[0].id])
    res.json({ order: orders[0] })
  } catch (error) {
    console.error('Gagal mencatat refund:', error)
    res.status(500).json({ message: 'Refund gagal dicatat. Coba lagi.' })
  }
})

// Id produk di alamat harus angka. Tanpa ini, alamat seperti /api/admin/menu/abc membuat query error (500).
app.use('/api/admin/menu/:id', (req, res, next) => {
  if (!isDatabaseId(req.params.id)) {
    return res.status(404).json({ message: 'Produk tidak ditemukan.' })
  }
  next()
})

// POST /api/admin/menu: menambah donat baru. Langsung tampil di toko dan bisa dipesan.
app.post('/api/admin/menu', async (req, res) => {
  try {
    const input = await readProductInput(req.body)
    if (input.message) {
      return res.status(400).json({ message: input.message })
    }
    const product = input.product

    // Produk baru ditaruh paling bawah di halaman menu.
    const result = await pool.query(
      `INSERT INTO menu_items (name, description, price, category_id, image, stock, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM menu_items))
       RETURNING id`,
      [product.name, product.description, product.price, product.categoryId, product.image, product.stock ?? null]
    )
    await logAdmin(req, 'produk.tambah', result.rows[0].id, { nama: product.name, harga: product.price, stok: product.stock ?? null })
    res.status(201).json({ id: result.rows[0].id })
  } catch (error) {
    console.error('Gagal menambah produk:', error)
    res.status(500).json({ message: 'Produk gagal disimpan. Coba lagi.' })
  }
})

// PUT /api/admin/menu/:id: mengubah donat. Pesanan lama tidak ikut berubah,
// karena nama dan harganya sudah disalin ke order_items.
app.put('/api/admin/menu/:id', async (req, res) => {
  try {
    const input = await readProductInput(req.body)
    if (input.message) {
      return res.status(400).json({ message: input.message })
    }
    const product = input.product

    // Isi sebelum diubah, untuk catatan aktivitas.
    const before = (await pool.query('SELECT name, price, stock FROM menu_items WHERE id = $1', [req.params.id])).rows[0]
    const result = await pool.query(
      `UPDATE menu_items SET name = $1, description = $2, price = $3, category_id = $4, image = $5,
         stock = CASE WHEN $7 THEN $8::integer ELSE stock END
       WHERE id = $6 AND is_active`,
      [product.name, product.description, product.price, product.categoryId, product.image, req.params.id,
        product.stock !== undefined, product.stock ?? null]
    )
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Produk tidak ditemukan.' })
    }
    await logAdmin(req, 'produk.ubah', req.params.id, {
      sebelum: { nama: before.name, harga: before.price, stok: before.stock },
      sesudah: { nama: product.name, harga: product.price, stok: product.stock === undefined ? before.stock : product.stock },
    })
    res.json({ message: 'Produk diperbarui.' })
  } catch (error) {
    console.error('Gagal mengubah produk:', error)
    res.status(500).json({ message: 'Produk gagal disimpan. Coba lagi.' })
  }
})

// DELETE /api/admin/menu/:id: menghapus donat dari toko.
// Barisnya tidak dihapus sungguhan, hanya ditandai is_active = false, karena pesanan lama masih menunjuk ke sana.
app.delete('/api/admin/menu/:id', async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE menu_items SET is_active = false WHERE id = $1 AND is_active RETURNING name',
      [req.params.id]
    )
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Produk tidak ditemukan.' })
    }
    await logAdmin(req, 'produk.hapus', req.params.id, { nama: result.rows[0].name })
    res.json({ message: 'Produk dihapus.' })
  } catch (error) {
    console.error('Gagal menghapus produk:', error)
    res.status(500).json({ message: 'Produk gagal dihapus. Coba lagi.' })
  }
})

// GET /api/admin/deleted-menu: produk yang sudah dihapus (disembunyikan), supaya admin bisa mengembalikannya.
// Alamatnya bukan /api/admin/menu/deleted, karena 'deleted' akan dibaca sebagai id produk.
// ---- VOUCHER (ADMIN) ----

// Mengecek isi form voucher dari dashboard admin.
// Hasilnya { voucher } kalau benar, atau { message } kalau ada yang salah.
function readVoucherInput(body) {
  const input = body || {}
  const code = String(input.code || '').trim().toUpperCase()
  const title = String(input.title || '').trim()
  const description = String(input.description || '').trim()
  const type = input.type
  const minSpend = input.minSpend
  const color = String(input.color || '')
  const validUntil = String(input.validUntil || '')
  // Rupiah dan persen harus angka bulat. Kosong (null) hanya boleh untuk kolom yang memang tidak dipakai.
  const isWholeNumber = (value) => Number.isInteger(value) && value >= 0 && value <= 10000000

  if (!/^[A-Z0-9]{3,20}$/.test(code)) {
    return { message: 'Kode voucher 3 sampai 20 huruf atau angka, tanpa spasi.' }
  }
  if (title.length < 3 || title.length > 80) {
    return { message: 'Judul voucher 3 sampai 80 karakter.' }
  }
  if (description.length > 300) {
    return { message: 'Deskripsi voucher maksimal 300 karakter.' }
  }
  if (!isWholeNumber(minSpend)) {
    return { message: 'Minimal belanja harus angka bulat 0 atau lebih.' }
  }
  if (!isCalendarDate(validUntil)) {
    return { message: 'Tanggal berakhir tidak valid.' }
  }
  if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
    return { message: 'Warna harus kode warna, contoh #F2A81D.' }
  }

  let value = null
  let maxDiscount = null
  if (type === 'percent') {
    value = input.value
    maxDiscount = input.maxDiscount
    if (!Number.isInteger(value) || value < 1 || value > 100) {
      return { message: 'Diskon persen harus 1 sampai 100.' }
    }
    if (!isWholeNumber(maxDiscount) || maxDiscount < 1) {
      return { message: 'Isi batas potongan untuk diskon persen.' }
    }
  } else if (type === 'fixed') {
    value = input.value
    if (!isWholeNumber(value) || value < 1) {
      return { message: 'Potongan harus angka bulat lebih dari 0.' }
    }
    // Potongan lebih besar dari minimal belanja membuat pesanan murah jadi gratis.
    if (value > minSpend) {
      return { message: 'Potongan tidak boleh lebih besar dari minimal belanja.' }
    }
  } else if (type !== 'shipping') {
    return { message: 'Jenis voucher tidak valid.' }
  }

  return {
    voucher: { code, title, description, type, value, maxDiscount, minSpend, color, validUntil, isFlash: input.isFlash === true },
  }
}

// GET /api/admin/vouchers: semua voucher, termasuk yang sudah berakhir dan yang dihapus.
// GET /api/admin/reviews: 100 ulasan terbaru, termasuk yang disembunyikan, dengan nama lengkap dan email penulis.
app.get('/api/admin/reviews', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT reviews.id, reviews.rating, reviews.comment, reviews.is_hidden, reviews.updated_at,
              menu_items.id AS menu_item_id, menu_items.name AS item_name, "user".name AS user_name, "user".email
       FROM reviews
       JOIN menu_items ON menu_items.id = reviews.menu_item_id
       JOIN "user" ON "user".id = reviews.user_id
       ORDER BY reviews.updated_at DESC, reviews.id DESC
       LIMIT 100`
    )
    res.json({
      reviews: result.rows.map((row) => ({
        id: row.id, rating: row.rating, comment: row.comment, hidden: row.is_hidden, updatedAt: row.updated_at,
        menuItemId: row.menu_item_id, itemName: row.item_name, userName: row.user_name, email: row.email,
      })),
    })
  } catch (error) {
    console.error('Gagal mengambil ulasan admin:', error)
    res.status(500).json({ message: 'Gagal memuat ulasan.' })
  }
})

// POST /api/admin/reviews/:id/hide dan /show: menyembunyikan atau menampilkan lagi satu ulasan.
for (const [action, isHidden] of [['hide', true], ['show', false]]) {
  app.post(`/api/admin/reviews/:id/${action}`, async (req, res) => {
    const id = readMenuId(req.params.id)
    if (!id) return res.status(404).json({ message: 'Ulasan tidak ditemukan.' })
    try {
      const result = await pool.query('UPDATE reviews SET is_hidden = $1 WHERE id = $2 RETURNING menu_item_id, rating', [isHidden, id])
      if (result.rowCount === 0) return res.status(404).json({ message: 'Ulasan tidak ditemukan.' })
      await logAdmin(req, isHidden ? 'ulasan.sembunyikan' : 'ulasan.tampilkan', id, { produk: result.rows[0].menu_item_id, bintang: result.rows[0].rating })
      res.json({ message: isHidden ? 'Ulasan disembunyikan.' : 'Ulasan ditampilkan lagi.' })
    } catch (error) {
      console.error('Gagal mengubah ulasan:', error)
      res.status(500).json({ message: 'Ulasan gagal diubah.' })
    }
  })
}

// GET /api/admin/logs?action=pesanan&from=2026-12-01&to=2026-12-31&page=1: catatan aktivitas admin, terbaru dulu.
// action: awalan jenis aktivitas ('pesanan', 'produk', 'voucher', 'ulasan'), boleh kosong. from dan to boleh kosong.
const ADMIN_LOG_GROUPS = ['pesanan', 'produk', 'voucher', 'ulasan']
const ADMIN_LOG_PAGE_SIZE = 50
app.get('/api/admin/logs', async (req, res) => {
  const group = String(req.query.action || '')
  const from = String(req.query.from || '')
  const to = String(req.query.to || '')
  if (group && !ADMIN_LOG_GROUPS.includes(group)) return res.status(400).json({ message: 'Jenis aktivitas tidak valid.' })
  if ((from && !isCalendarDate(from)) || (to && !isCalendarDate(to))) return res.status(400).json({ message: 'Tanggal tidak valid.' })
  const page = /^[1-9]\d{0,5}$/.test(String(req.query.page || '')) ? Number(req.query.page) : 1

  // Setiap syarat memakai parameter $n, jadi isi dari alamat tidak pernah ditempel ke SQL.
  const conditions = []
  const params = []
  if (group) {
    params.push(group + '.%')
    conditions.push(`action LIKE $${params.length}`)
  }
  if (from) {
    params.push(from)
    conditions.push(`(created_at AT TIME ZONE 'Asia/Jakarta')::date >= $${params.length}::date`)
  }
  if (to) {
    params.push(to)
    conditions.push(`(created_at AT TIME ZONE 'Asia/Jakarta')::date <= $${params.length}::date`)
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : ''
  try {
    const total = (await pool.query(`SELECT count(*)::int AS total FROM admin_logs ${where}`, params)).rows[0].total
    const rows = await pool.query(
      `SELECT id, admin_email, action, target, detail, created_at FROM admin_logs ${where}
       ORDER BY created_at DESC, id DESC LIMIT ${ADMIN_LOG_PAGE_SIZE} OFFSET ${(page - 1) * ADMIN_LOG_PAGE_SIZE}`,
      params
    )
    res.json({
      logs: rows.rows.map((row) => ({
        id: row.id, adminEmail: row.admin_email, action: row.action, target: row.target, detail: row.detail, createdAt: row.created_at,
      })),
      page: page,
      totalPages: Math.max(1, Math.ceil(total / ADMIN_LOG_PAGE_SIZE)),
    })
  } catch (error) {
    console.error('Gagal mengambil catatan aktivitas:', error)
    res.status(500).json({ message: 'Gagal memuat catatan aktivitas.' })
  }
})

app.get('/api/admin/vouchers', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM vouchers ORDER BY is_active DESC, valid_until DESC, code')
    res.json({ vouchers: result.rows.map(toVoucher) })
  } catch (error) {
    console.error('Gagal mengambil voucher admin:', error)
    res.status(500).json({ message: 'Gagal memuat voucher.' })
  }
})

// POST /api/admin/vouchers: menambah voucher baru.
app.post('/api/admin/vouchers', async (req, res) => {
  const input = readVoucherInput(req.body)
  if (input.message) {
    return res.status(400).json({ message: input.message })
  }
  const v = input.voucher
  try {
    const result = await pool.query(
      `INSERT INTO vouchers (code, title, description, type, value, max_discount, min_spend, color, valid_until, is_flash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (code) DO NOTHING
       RETURNING *`,
      [v.code, v.title, v.description, v.type, v.value, v.maxDiscount, v.minSpend, v.color, v.validUntil, v.isFlash]
    )
    // Kode yang sama tidak boleh dipakai lagi, termasuk kode voucher yang sudah dihapus,
    // karena pesanan lama menyimpan kode itu.
    if (result.rowCount === 0) {
      return res.status(409).json({ message: 'Kode voucher sudah dipakai. Pilih kode lain.' })
    }
    await logAdmin(req, 'voucher.tambah', v.code, { judul: v.title, jenis: v.type, nilai: v.value, berlakuSampai: v.validUntil })
    res.status(201).json({ voucher: toVoucher(result.rows[0]) })
  } catch (error) {
    console.error('Gagal menambah voucher:', error)
    res.status(500).json({ message: 'Voucher gagal disimpan. Coba lagi.' })
  }
})

// PUT /api/admin/vouchers/:code: mengubah voucher, termasuk memperpanjang tanggal berakhirnya.
// Kodenya sendiri tidak bisa diubah, karena pesanan lama menyimpan kode itu.
app.put('/api/admin/vouchers/:code', async (req, res) => {
  const input = readVoucherInput({ ...req.body, code: req.params.code })
  if (input.message) {
    return res.status(400).json({ message: input.message })
  }
  const v = input.voucher
  try {
    const beforeRow = (await pool.query('SELECT * FROM vouchers WHERE code = $1', [v.code])).rows[0]
    const result = await pool.query(
      `UPDATE vouchers
       SET title = $2, description = $3, type = $4, value = $5, max_discount = $6,
           min_spend = $7, color = $8, valid_until = $9, is_flash = $10
       WHERE code = $1
       RETURNING *`,
      [v.code, v.title, v.description, v.type, v.value, v.maxDiscount, v.minSpend, v.color, v.validUntil, v.isFlash]
    )
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Voucher tidak ditemukan.' })
    }
    const summary = (row) => ({ judul: row.title, jenis: row.type, nilai: row.value, minimal: row.min_spend, berlakuSampai: row.valid_until })
    await logAdmin(req, 'voucher.ubah', v.code, { sebelum: summary(beforeRow), sesudah: summary(result.rows[0]) })
    res.json({ voucher: toVoucher(result.rows[0]) })
  } catch (error) {
    console.error('Gagal mengubah voucher:', error)
    res.status(500).json({ message: 'Voucher gagal disimpan. Coba lagi.' })
  }
})

// DELETE /api/admin/vouchers/:code: menghapus voucher. Barisnya hanya ditandai is_active = false.
// POST /api/admin/vouchers/:code/restore: mengembalikan voucher yang dihapus.
for (const [method, path, isActive] of [['delete', '/api/admin/vouchers/:code', false], ['post', '/api/admin/vouchers/:code/restore', true]]) {
  app[method](path, async (req, res) => {
    try {
      const result = await pool.query(
        'UPDATE vouchers SET is_active = $2 WHERE code = $1 RETURNING *',
        [String(req.params.code).toUpperCase(), isActive]
      )
      if (result.rowCount === 0) {
        return res.status(404).json({ message: 'Voucher tidak ditemukan.' })
      }
      await logAdmin(req, isActive ? 'voucher.kembalikan' : 'voucher.hapus', result.rows[0].code)
      res.json({ voucher: toVoucher(result.rows[0]) })
    } catch (error) {
      console.error('Gagal mengubah voucher:', error)
      res.status(500).json({ message: 'Voucher gagal diubah. Coba lagi.' })
    }
  })
}

app.get('/api/admin/deleted-menu', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT menu_items.id, menu_items.name, menu_items.description, menu_items.price,
              categories.name AS category, menu_items.image
       FROM menu_items
       JOIN categories ON categories.id = menu_items.category_id
       WHERE NOT menu_items.is_active
       ORDER BY menu_items.name`
    )
    res.json({ items: result.rows })
  } catch (error) {
    console.error('Gagal mengambil produk yang dihapus:', error)
    res.status(500).json({ message: 'Gagal memuat produk yang dihapus.' })
  }
})

// POST /api/admin/menu/:id/restore: menampilkan lagi produk yang sudah dihapus.
// Harganya tetap harga terakhir sebelum dihapus. Kalau perlu diubah, edit setelah dikembalikan.
app.post('/api/admin/menu/:id/restore', async (req, res) => {
  try {
    const result = await pool.query(
      'UPDATE menu_items SET is_active = true WHERE id = $1 AND NOT is_active RETURNING name',
      [req.params.id]
    )
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Produk yang dihapus tidak ditemukan.' })
    }
    await logAdmin(req, 'produk.kembalikan', req.params.id, { nama: result.rows[0].name })
    res.json({ message: 'Produk dikembalikan.' })
  } catch (error) {
    console.error('Gagal mengembalikan produk:', error)
    res.status(500).json({ message: 'Produk gagal dikembalikan. Coba lagi.' })
  }
})

// GET /api/health: dipakai hosting atau Docker untuk mengecek server dan database masih hidup.
app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ ok: true })
  } catch (error) {
    console.error('Cek kesehatan gagal:', error)
    res.status(503).json({ ok: false })
  }
})

// Alamat /api yang tidak ada menjawab JSON, bukan halaman website.
app.use('/api', (req, res) => {
  res.status(404).json({ message: 'Alamat API tidak ditemukan.' })
})

// ---- WEBSITE DI SERVER YANG SAMA (PRODUCTION) ----
// Kalau CLIENT_DIST diisi (contoh: ../client/dist hasil npm run build), server ini juga mengirim website-nya,
// jadi website dan API ada di satu alamat. Saat development, website tetap dijalankan Vite di port 5173.
const CLIENT_DIST = process.env.CLIENT_DIST ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), process.env.CLIENT_DIST) : null
if (CLIENT_DIST) {
  if (!fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
    throw new Error(`CLIENT_DIST tidak berisi index.html: ${CLIENT_DIST}. Jalankan npm run build di folder client dulu.`)
  }
  // File di /assets namanya berisi hash, jadi aman disimpan browser selama setahun.
  app.use('/assets', express.static(path.join(CLIENT_DIST, 'assets'), { immutable: true, maxAge: '1y' }))
  app.use(express.static(CLIENT_DIST, { index: false }))
  // Content-Security-Policy untuk website: script hanya dari alamat sendiri, jadi script sisipan orang lain
  // tidak dijalankan browser. Font dari Google Fonts, gambar produk boleh dari https (admin bisa memakai link gambar).
  // connect-src 'self': website hanya memanggil API di alamat yang sama.
  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "connect-src 'self'",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '))
    next()
  })

  // Alamat lain (/menu/3, /profil, ...) dijawab index.html, lalu React Router yang memilih halamannya.
  // Alamat yang berbentuk file (ada titik, contoh /images/salah.png) tetap 404, supaya gambar rusak tidak terlihat seperti halaman.
  app.get('/{*path}', (req, res) => {
    if (path.extname(req.path)) return res.status(404).end()
    res.setHeader('Cache-Control', 'no-cache')
    res.sendFile(path.join(CLIENT_DIST, 'index.html'))
  })
}

// Pembersihan pertama saat server menyala, lalu setiap 10 menit.
tryExpireOldOrders()
setInterval(tryExpireOldOrders, 10 * 60 * 1000)

// Hitungan batas request yang sudah habis waktunya dihapus setiap jam.
setInterval(() => {
  deleteOldRateLimits(pool).catch((error) => console.error('Gagal menghapus hitungan batas request lama:', error))
}, 60 * 60 * 1000)

app.listen(PORT, () => {
  console.log('Server jalan di http://localhost:' + PORT)
})
