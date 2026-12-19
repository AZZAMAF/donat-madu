// Tes payment gateway Midtrans (payment-midtrans.js) tanpa akun Midtrans sungguhan.
// Tes ini menyalakan server Midtrans palsu di port 3098 yang meniru API Snap dan API status Midtrans,
// lalu server toko dijalankan dengan PAYMENT_GATEWAY=midtrans dan alamat API diarahkan ke server palsu itu.
// Jalankan fitur ini saja: scripts/cek.sh midtrans
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import http from 'node:http'
import { after, before, describe, test } from 'node:test'
import { cleanup, createUser, pool, rememberMenuItem, request, startServer, waitForEmail } from './helpers.js'

const SERVER_KEY = 'SB-Mid-server-tes-123'
const FAKE_PORT = 3098
const FAKE_URL = 'http://localhost:' + FAKE_PORT

// Transaksi di server Midtrans palsu, per order_id: { gross_amount, transaction_status, fraud_status }.
const transactions = new Map()
// Isi request Snap terakhir, supaya tes bisa memeriksa yang dikirim server toko.
const snapRequests = []
let fakeMidtrans
let admin
let buyer
let productId

// Membaca body JSON dari request ke server palsu.
async function readBody(req) {
  let text = ''
  for await (const chunk of req) text += chunk
  return text ? JSON.parse(text) : {}
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

before(async () => {
  fakeMidtrans = http.createServer(async (req, res) => {
    // Midtrans memakai Basic auth: server key sebagai username, password kosong.
    if (req.headers.authorization !== 'Basic ' + Buffer.from(SERVER_KEY + ':').toString('base64')) {
      return send(res, 401, { status_code: '401', status_message: 'Unauthorized' })
    }
    const body = await readBody(req)
    if (req.method === 'POST' && req.url === '/snap/v1/transactions') {
      snapRequests.push(body)
      const orderId = body.transaction_details.order_id
      return send(res, 201, { token: 'token-' + orderId, redirect_url: FAKE_URL + '/snap/v4/redirection/token-' + orderId })
    }
    const match = req.url.match(/^\/v2\/([^/]+)\/(status|cancel)$/)
    if (match) {
      const transaction = transactions.get(match[1])
      if (!transaction) {
        return send(res, 404, { status_code: '404', status_message: "Transaction doesn't exist." })
      }
      if (match[2] === 'cancel') {
        if (transaction.transaction_status !== 'pending') {
          return send(res, 412, { status_code: '412', status_message: 'Merchant cannot modify the status of the transaction' })
        }
        transaction.transaction_status = 'cancel'
      }
      return send(res, 200, { status_code: '200', order_id: match[1], ...transaction })
    }
    send(res, 404, { status_code: '404' })
  })
  await new Promise((resolve) => fakeMidtrans.listen(FAKE_PORT, resolve))

  await startServer({
    PAYMENT_GATEWAY: 'midtrans',
    MIDTRANS_SERVER_KEY: SERVER_KEY,
    MIDTRANS_API_URL: FAKE_URL,
    MIDTRANS_SNAP_URL: FAKE_URL + '/snap/v1/transactions',
  })
  admin = await createUser('Admin Midtrans', 'admin')
  buyer = await createUser('Pembeli Midtrans')
  const menu = await request('GET', '/api/menu')
  const created = await request('POST', '/api/admin/menu', {
    user: admin,
    body: { name: 'Donat Midtrans', description: '', price: 20000, category: menu.body.categories[1], image: '/images/menu-1.jpg' },
  })
  productId = created.body.id
  rememberMenuItem(productId)
})

after(async () => {
  await cleanup()
  fakeMidtrans?.close()
})

// Membuat pesanan online, lalu membuka pembayarannya. Hasilnya { orderCode, paymentUrl, total }.
async function placeAndPay(paymentMethod = 'transfer') {
  const order = await request('POST', '/api/orders', {
    user: buyer,
    body: { customerName: 'Pembeli Midtrans', customerPhone: '0811', deliveryMethod: 'ambil', paymentMethod: paymentMethod, items: [{ id: productId, quantity: 1 }] },
  })
  assert.equal(order.status, 201, JSON.stringify(order.body))
  const orderCode = order.body.order.order_code
  const pay = await request('POST', `/api/orders/${orderCode}/pay`, { user: buyer })
  assert.equal(pay.status, 200, JSON.stringify(pay.body))
  return { orderCode, paymentUrl: pay.body.paymentUrl, total: order.body.order.total }
}

// Notifikasi HTTP dari Midtrans, lengkap dengan signature_key yang benar (atau salah kalau key diganti).
function notification(orderCode, statusCode, grossAmount, key = SERVER_KEY) {
  const signature = crypto.createHash('sha512').update(orderCode + statusCode + grossAmount + key).digest('hex')
  return { order_id: orderCode, status_code: statusCode, gross_amount: grossAmount, transaction_status: 'settlement', signature_key: signature }
}

async function orderRow(orderCode) {
  const result = await pool.query('SELECT status, fulfillment_status, payment_type, refund_status FROM orders WHERE order_code = $1', [orderCode])
  return result.rows[0]
}

describe('Midtrans', () => {
  test('membuka pembayaran membuat transaksi Snap dengan jumlah dari database dan batas waktu pesanan', async () => {
    const { orderCode, paymentUrl, total } = await placeAndPay('qris')
    assert.equal(paymentUrl, FAKE_URL + '/snap/v4/redirection/token-' + orderCode)
    const sent = snapRequests.find((item) => item.transaction_details.order_id === orderCode)
    assert.equal(sent.transaction_details.gross_amount, total)
    assert.deepEqual(sent.enabled_payments, ['other_qris', 'gopay', 'shopeepay'])
    assert.equal(sent.expiry.unit, 'hour')
    assert.equal(sent.expiry.duration, 24)
    assert.match(sent.expiry.start_time, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \+0700$/)
    assert.match(sent.callbacks.finish, new RegExp('/pesanan-berhasil/' + orderCode + '$'))
  })

  test('notifikasi settlement yang asli membuat pesanan lunas, dan pembeli dikabari', async () => {
    const { orderCode, total } = await placeAndPay()
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'settlement' })
    const response = await request('POST', '/api/payments/callback', { body: notification(orderCode, '200', total + '.00') })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    const row = await orderRow(orderCode)
    assert.equal(row.status, 'paid')
    assert.equal(row.payment_type, 'transfer')
    await waitForEmail(buyer.email, 'Pembayaran pesanan ' + orderCode + ' diterima')
  })

  test('notifikasi dengan signature salah ditolak, dan status tidak berubah', async () => {
    const { orderCode, total } = await placeAndPay()
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'settlement' })
    const response = await request('POST', '/api/payments/callback', { body: notification(orderCode, '200', total + '.00', 'key-palsu') })
    assert.equal(response.status, 401)
    assert.equal((await orderRow(orderCode)).status, 'pending')
  })

  test('status diambil dari API Midtrans, bukan dari isi notifikasi', async () => {
    const { orderCode, total } = await placeAndPay()
    // Notifikasinya bilang settlement dengan signature benar, tapi di Midtrans transaksinya masih pending.
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'pending' })
    await request('POST', '/api/payments/callback', { body: notification(orderCode, '200', total + '.00') })
    assert.equal((await orderRow(orderCode)).status, 'pending')
  })

  test('jumlah yang berbeda di Midtrans tidak melunasi pesanan', async () => {
    const { orderCode, total } = await placeAndPay()
    transactions.set(orderCode, { gross_amount: (total - 1000) + '.00', transaction_status: 'settlement' })
    const response = await request('POST', `/api/orders/${orderCode}/check-payment`, { user: buyer })
    assert.equal(response.status, 500)
    assert.equal((await orderRow(orderCode)).status, 'pending')
  })

  test('capture kartu yang ditandai challenge belum dianggap lunas', async () => {
    const { orderCode, total } = await placeAndPay()
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'capture', fraud_status: 'challenge' })
    await request('POST', `/api/orders/${orderCode}/check-payment`, { user: buyer })
    assert.equal((await orderRow(orderCode)).status, 'pending')
    transactions.get(orderCode).fraud_status = 'accept'
    await request('POST', `/api/orders/${orderCode}/check-payment`, { user: buyer })
    assert.equal((await orderRow(orderCode)).status, 'paid')
  })

  test('expire dan deny dari Midtrans membatalkan pesanan', async () => {
    for (const [midtransStatus, expected] of [['expire', 'expired'], ['deny', 'failed']]) {
      const { orderCode, total } = await placeAndPay()
      transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: midtransStatus })
      await request('POST', `/api/orders/${orderCode}/check-payment`, { user: buyer })
      const row = await orderRow(orderCode)
      assert.equal(row.status, expected)
      assert.equal(row.fulfillment_status, 'dibatalkan')
    }
  })

  test('pembeli membatalkan pesanan: transaksi pending di Midtrans ikut dibatalkan', async () => {
    const { orderCode, total } = await placeAndPay()
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'pending' })
    const response = await request('POST', `/api/orders/${orderCode}/cancel`, { user: buyer })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal(transactions.get(orderCode).transaction_status, 'cancel')
    assert.equal((await orderRow(orderCode)).status, 'cancelled')
  })

  test('pesanan yang belum dipilih cara bayarnya di Snap tetap bisa dibatalkan', async () => {
    // Snap baru membuat transaksi setelah pembeli memilih cara bayar, jadi API status menjawab 404.
    const { orderCode } = await placeAndPay()
    const response = await request('POST', `/api/orders/${orderCode}/cancel`, { user: buyer })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal((await orderRow(orderCode)).status, 'cancelled')
  })

  test('pesanan tanpa transaksi di Midtrans kedaluwarsa setelah batas waktu', async () => {
    const { orderCode } = await placeAndPay()
    await pool.query("UPDATE orders SET created_at = now() - interval '25 hours' WHERE order_code = $1", [orderCode])
    await request('GET', '/api/admin/orders?q=' + orderCode, { user: admin })
    assert.equal((await orderRow(orderCode)).status, 'expired')
  })

  test('uang yang masuk setelah pesanan dibatalkan dicatat perlu refund', async () => {
    // Pembeli membatalkan sebelum memilih cara bayar, lalu tetap membayar lewat link Snap yang masih terbuka.
    const { orderCode, total } = await placeAndPay()
    await request('POST', `/api/orders/${orderCode}/cancel`, { user: buyer })
    transactions.set(orderCode, { gross_amount: total + '.00', transaction_status: 'settlement' })
    const response = await request('POST', '/api/payments/callback', { body: notification(orderCode, '200', total + '.00') })
    assert.equal(response.status, 200)
    const row = await orderRow(orderCode)
    assert.equal(row.status, 'cancelled')
    assert.equal(row.refund_status, 'perlu')
  })

  test('halaman bayar simulasi tidak bisa dipakai saat memakai Midtrans', async () => {
    const { orderCode } = await placeAndPay()
    const response = await request('POST', `/api/payments/${orderCode}/simulate`, { user: buyer, body: { result: 'paid' } })
    assert.equal(response.status, 404)
    assert.equal((await orderRow(orderCode)).status, 'pending')
  })
})
