import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import CancelOrderButton from '../components/CancelOrderButton'
import Icon from '../components/Icon'
import OrderSummary from '../components/OrderSummary'
import PageShell from '../components/PageShell'
import { useShop } from '../context/ShopContext'
import { WHATSAPP_NUMBER } from '../data/store'
import { formatRupiah, formatTanggal } from '../utils/format'
import { buildWhatsAppText, canPayOrder, DELIVERY_METHODS, getOrderStatusText, PAYMENT_METHODS, whatsAppLink } from '../utils/order'
import NotFoundPage from './NotFoundPage'

// Kalimat di bawah ucapan terima kasih, mengikuti status pembayaran.
function getMessage(order) {
  const status = getOrderStatusText(order)

  if (status === 'Dibatalkan') {
    return 'Pesanan ini tidak akan diproses. Kamu bisa pesan lagi kapan saja.'
  }
  // Pesanan batal yang uangnya sudah diterima toko (lihat REFUND_TEXT di utils/order.js).
  if (status === 'Menunggu Refund') {
    return `Pesanan ini dibatalkan. Uangmu sedang dikembalikan, admin akan menghubungi lewat WhatsApp ${order.customer.phone}.`
  }
  if (status === 'Dana Dikembalikan') {
    return 'Pesanan ini dibatalkan dan uangmu sudah dikembalikan. Kamu bisa pesan lagi kapan saja.'
  }
  if (status === 'Menunggu Pembayaran') {
    return 'Pesananmu sudah kami terima dan sedang menunggu pembayaran.'
  }
  if (status === 'Lunas') {
    return `Pembayaranmu sudah kami terima. Admin akan menghubungi lewat WhatsApp ${order.customer.phone}.`
  }
  if (status === 'Kedaluwarsa') {
    return 'Batas waktu pembayaran pesanan ini sudah habis. Kamu bisa pesan lagi kapan saja.'
  }
  if (status === 'Gagal') {
    return 'Pembayaran pesanan ini gagal. Kamu bisa pesan lagi kapan saja.'
  }
  return `Pesananmu sudah kami terima dan sedang menunggu konfirmasi. Admin akan menghubungi lewat WhatsApp ${order.customer.phone}.`
}

// Judul halaman, mengikuti status pesanan.
function getTitle(order) {
  const status = getOrderStatusText(order)

  if (status === 'Dibatalkan' || status === 'Menunggu Refund' || status === 'Dana Dikembalikan') return 'Pesanan Dibatalkan'
  if (status === 'Menunggu Pembayaran') return 'Menunggu Pembayaran'
  if (status === 'Gagal') return 'Pembayaran Gagal'
  if (status === 'Kedaluwarsa') return 'Pembayaran Kedaluwarsa'
  return 'Pesanan Berhasil!'
}

export default function OrderSuccessPage() {
  const { orderId } = useParams()
  const { getOrder, user, checkPayment, payOrder } = useShop()
  const order = getOrder(orderId)

  // Hanya pesanan online milik akun yang sedang login. COD tidak punya pembayaran online.
  const needsPaymentCheck = Boolean(order && user && order.userEmail === user.email && order.payment !== 'cod')

  // Menanyakan status pembayaran asli ke server, karena membuka halaman ini bukan bukti sudah membayar.
  // Kapan jalan: setelah halaman tampil, lalu saat nomor pesanan atau needsPaymentCheck berubah
  // (misalnya data login baru selesai dimuat setelah refresh).
  useEffect(() => {
    if (needsPaymentCheck) {
      checkPayment(orderId)
    }
  }, [orderId, needsPaymentCheck, checkPayment])

  if (!order) return <NotFoundPage message="Pesanan dengan nomor ini tidak ditemukan." />
  const cancelled = order.status === 'Dibatalkan'
  const title = getTitle(order)
  // Centang hijau bisa membuat pembeli mengira sudah membayar, jadi ikon hanya tampil
  // untuk pesanan yang berhasil (centang) dan yang dibatalkan (tempat sampah).
  const showIcon = title === 'Pesanan Berhasil!' || cancelled

  return (
    <PageShell title={title} breadcrumb={[{ label: title.replace('!', '') }]}>
      <div className="mx-auto max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          {showIcon && (
            <span className={`mb-5 grid size-20 place-items-center rounded-full text-white shadow-lg ${cancelled ? 'bg-accent-red' : 'bg-[#4E7A3A]'}`}>
              <Icon name={cancelled ? 'trash' : 'check'} className="size-10" />
            </span>
          )}
          <h2 className="mb-2 font-headline text-3xl text-neutral-dark">
            {cancelled ? 'Pesanan sudah dibatalkan' : `Terima kasih, ${order.customer.name}!`}
          </h2>
          <p className="max-w-md text-neutral-dark/65">
            {getMessage(order)}
          </p>
        </div>

        <div className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6">
          <div className="mb-5 grid gap-4 border-b border-neutral-dark/10 pb-5 text-sm sm:grid-cols-2">
            <Info label="Nomor pesanan" value={order.id} strong />
            <Info label="Waktu pesan" value={formatTanggal(order.createdAt)} />
            <Info label="Status" value={getOrderStatusText(order)} />
            <Info label="Pengiriman" value={DELIVERY_METHODS.find((d) => d.value === order.delivery)?.label} />
            <Info label="Pembayaran" value={PAYMENT_METHODS.find((p) => p.value === order.payment)?.label} />
            {order.delivery === 'antar' && <Info label="Alamat" value={order.customer.address} />}
          </div>

          <ul className="mb-5 flex flex-col gap-2 border-b border-neutral-dark/10 pb-5 text-sm">
            {order.items.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span className="text-neutral-dark">{item.qty}× {item.name}</span>
                <span className="font-semibold text-neutral-dark">{formatRupiah(item.price * item.qty)}</span>
              </li>
            ))}
          </ul>

          <OrderSummary totals={{ ...order, voucher: order.voucherCode ? { code: order.voucherCode } : null }} />
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {canPayOrder(order) && (
            <button type="button" onClick={() => payOrder(order.id)} className="inline-flex h-12 items-center rounded-full bg-neutral-dark px-6 font-semibold text-white transition hover:bg-choco-dark">
              Bayar sekarang
            </button>
          )}
          {!cancelled && <a
            href={whatsAppLink(WHATSAPP_NUMBER, buildWhatsAppText(order))}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-12 items-center gap-2 rounded-full bg-[#25D366] px-6 font-semibold text-white transition hover:bg-[#1EBE5A]"
          >
            <Icon name="whatsapp" className="size-5" /> Kirim detail ke WhatsApp
          </a>}
          <Link to={user ? '/profil' : '/login?redirect=/profil'} className="inline-flex h-12 items-center rounded-full border border-neutral-dark/40 px-6 font-semibold text-neutral-dark transition hover:bg-neutral-dark/5">
            Lihat Riwayat Pesanan
          </Link>
          <Link to="/#menu-list" className="inline-flex h-12 items-center rounded-full bg-neutral-dark px-6 font-semibold text-white transition hover:bg-choco-dark">
            Belanja Lagi
          </Link>
        </div>
        <div className="mt-4 flex justify-center">
          <CancelOrderButton order={order} />
        </div>
      </div>
    </PageShell>
  )
}

function Info({ label, value, strong }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wider text-neutral-dark/50">{label}</p>
      <p className={strong ? 'font-headline text-xl text-accent-dark' : 'font-semibold text-neutral-dark'}>{value}</p>
    </div>
  )
}
