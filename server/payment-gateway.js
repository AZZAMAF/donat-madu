// Memilih payment gateway dari PAYMENT_GATEWAY di .env:
// - kosong atau 'simulasi': payment-simulasi.js, tanpa uang sungguhan (bawaan, dipakai di laptop dan tes).
// - 'midtrans': payment-midtrans.js, Midtrans Snap (sandbox atau production, lihat MIDTRANS_IS_PRODUCTION).
// Hanya file gateway yang dipilih yang dimuat, jadi isi .env gateway lain tidak wajib ada.
const name = process.env.PAYMENT_GATEWAY || 'simulasi'
if (name !== 'simulasi' && name !== 'midtrans') {
  throw new Error('PAYMENT_GATEWAY harus kosong, "simulasi", atau "midtrans". Isinya sekarang: ' + name)
}
// Di production (NODE_ENV=production, contohnya di Docker), simulasi ditolak kecuali diizinkan sendiri,
// karena di halaman bayar simulasi pembeli bisa menandai pesanan lunas tanpa membayar.
if (name === 'simulasi' && process.env.NODE_ENV === 'production' && process.env.ALLOW_PAYMENT_SIMULATION !== 'true') {
  throw new Error('PAYMENT_GATEWAY belum diisi. Di production isi PAYMENT_GATEWAY=midtrans, atau ALLOW_PAYMENT_SIMULATION=true khusus untuk mencoba (pesanan bisa lunas tanpa bayar).')
}
const gateway = name === 'midtrans' ? await import('./payment-midtrans.js') : await import('./payment-simulasi.js')

export const GATEWAY_NAME = name
export const { IS_SIMULATION, createPayment, getPaymentStatus, cancelPayment, verifyCallback, simulatePayment } = gateway
