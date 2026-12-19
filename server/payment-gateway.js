// Memilih payment gateway dari PAYMENT_GATEWAY di .env:
// - kosong atau 'simulasi': payment-simulasi.js, tanpa uang sungguhan (bawaan, dipakai di laptop dan tes).
// - 'midtrans': payment-midtrans.js, Midtrans Snap (sandbox atau production, lihat MIDTRANS_IS_PRODUCTION).
// Hanya file gateway yang dipilih yang dimuat, jadi isi .env gateway lain tidak wajib ada.
const name = process.env.PAYMENT_GATEWAY || 'simulasi'
if (name !== 'simulasi' && name !== 'midtrans') {
  throw new Error('PAYMENT_GATEWAY harus kosong, "simulasi", atau "midtrans". Isinya sekarang: ' + name)
}
const gateway = name === 'midtrans' ? await import('./payment-midtrans.js') : await import('./payment-simulasi.js')

export const GATEWAY_NAME = name
export const { IS_SIMULATION, createPayment, getPaymentStatus, cancelPayment, verifyCallback, simulatePayment } = gateway
