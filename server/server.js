import express from 'express'
import cors from 'cors'
import { toNodeHandler, fromNodeHeaders } from 'better-auth/node'
import { auth } from './auth.js'
import pool from './db.js'
import { VOUCHERS, calculateDiscount } from './vouchers.js'

const app = express()
const PORT = process.env.PORT || 3001
// Kalau ubah ongkir di sini, ubah juga SHIPPING_FEE di client/src/data/vouchers.js.
const SHIPPING_FEE = 10000

// Browser memblokir request antar port yang berbeda (5173 ke 3001) kalau server tidak mengizinkan.
// credentials: true mengizinkan browser ikut mengirim cookie login.
app.use(cors({ origin: 'http://localhost:5173', credentials: true }))

// Semua alamat /api/auth/... (daftar, login, logout, baca session) diurus Better Auth.
// Harus di atas express.json(), karena Better Auth perlu membaca body request sendiri.
app.all('/api/auth/*splat', toNodeHandler(auth))

// Mengubah body JSON dari request menjadi object JavaScript di req.body.
app.use(express.json())

// Membuat nomor pesanan, contoh: MD-123456AB12.
// Ada bagian acak supaya nomor pesanan orang lain tidak mudah ditebak.
function createOrderCode() {
  const timePart = Date.now().toString().slice(-6)
  const randomPart = Math.random().toString(36).slice(2, 6).toUpperCase()
  return 'MD-' + timePart + randomPart
}

// GET /api/menu: mengirim semua kategori dan donat untuk halaman toko.
app.get('/api/menu', async (req, res) => {
  try {
    // Diurutkan berdasarkan id supaya 'All' selalu menjadi tombol filter pertama.
    const categoryResult = await pool.query('SELECT name FROM categories ORDER BY id')

    // JOIN dipakai karena menu_items hanya menyimpan category_id,
    // sedangkan frontend butuh nama kategorinya.
    const itemResult = await pool.query(
      `SELECT menu_items.id, menu_items.name, menu_items.description, menu_items.price,
              categories.name AS category, menu_items.image
       FROM menu_items
       JOIN categories ON categories.id = menu_items.category_id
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
  const voucherCode = body.voucherCode || null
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
      const menuResult = await client.query('SELECT id, name, price FROM menu_items WHERE id = $1', [cartItem.id])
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
      const voucher = VOUCHERS.find((item) => item.code === voucherCode)
      if (!voucher || subtotal < voucher.minSpend) {
        return res.status(400).json({ message: 'Voucher tidak bisa dipakai untuk pesanan ini.' })
      }
      discount = calculateDiscount(voucher, subtotal, shippingFee)
    }
    const total = subtotal + shippingFee - discount

    // 6. Simpan ke dua tabel. BEGIN membuka transaksi: kalau salah satu INSERT gagal,
    //    semuanya dibatalkan, jadi tidak ada pesanan yang tersimpan tanpa isi.
    await client.query('BEGIN')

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

app.listen(PORT, () => {
  console.log('Server jalan di http://localhost:' + PORT)
})
