import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import EmptyState from '../components/EmptyState'
import PageShell from '../components/PageShell'
import { useShop } from '../context/ShopContext'
import { API_URL } from '../data/store'
import { formatRupiah } from '../utils/format'
import { PAYMENT_METHODS } from '../utils/order'

// Halaman bayar SIMULASI, pengganti halaman milik payment gateway.
// Kalau nanti memakai gateway asli, pembeli dikirim ke website gateway dan halaman ini tidak dipakai lagi.
export default function PaymentPage() {
  const { paymentId } = useParams()
  const { user, showToast } = useShop()
  const navigate = useNavigate()
  // Data pembayaran dari server: { orderCode, total, paymentMethod, status }. null artinya belum datang.
  const [payment, setPayment] = useState(null)
  // Pesan kalau data gagal diambil. '' artinya tidak ada error.
  const [error, setError] = useState('')
  // true selama pilihan sedang dikirim, supaya tombol tidak bisa diklik dua kali.
  const [isSending, setIsSending] = useState(false)

  const isLoggedIn = Boolean(user)

  // Mengambil nomor pesanan dan total dari server. Totalnya tidak diambil dari browser karena bisa diubah orang.
  // Kapan jalan: setelah halaman tampil, lalu kalau paymentId atau status login berubah.
  useEffect(() => {
    if (!isLoggedIn) return

    const loadPayment = async () => {
      try {
        const response = await fetch(`${API_URL}/api/payments/${paymentId}`, { credentials: 'include' })
        const data = await response.json()
        if (!response.ok) {
          setError(data.message)
          return
        }
        setPayment(data)
      } catch (fetchError) {
        console.error('Gagal memuat pembayaran:', fetchError)
        setError('Tidak bisa terhubung ke server. Coba lagi sebentar lagi.')
      }
    }

    loadPayment()
  }, [paymentId, isLoggedIn])

  // Hanya pemilik pesanan yang boleh membayar, jadi harus masuk dulu.
  if (!user) {
    return <Navigate to={`/login?redirect=/bayar/${paymentId}`} replace />
  }

  if (error) {
    return (
      <PageShell title="Pembayaran" breadcrumb={[{ label: 'Pembayaran' }]}>
        <EmptyState title="Pembayaran tidak bisa dibuka" description={error} actionLabel="Lihat Riwayat Pesanan" actionTo="/profil" />
      </PageShell>
    )
  }

  if (!payment) {
    return <p className="px-6 py-24 text-center text-neutral-dark/60">Memuat...</p>
  }

  const orderPage = `/pesanan-berhasil/${payment.orderCode}`

  // Pembayaran yang sudah selesai atau dibatalkan tidak bisa dipakai lagi.
  if (payment.status !== 'pending') {
    return (
      <PageShell title="Pembayaran" breadcrumb={[{ label: 'Pembayaran' }]}>
        <EmptyState title="Pembayaran sudah tidak berlaku" description={`Pesanan ${payment.orderCode} sudah dibayar, dibatalkan, gagal, atau melewati batas waktu.`} actionLabel="Lihat pesanan" actionTo={orderPage} />
      </PageShell>
    )
  }

  // Mengirim pilihan pembeli. result berisi 'paid' atau 'failed'.
  const sendResult = async (result) => {
    setIsSending(true)
    try {
      const response = await fetch(`${API_URL}/api/payments/${paymentId}/simulate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ result: result }),
      })
      const data = await response.json()
      if (!response.ok) {
        showToast(data.message)
        setIsSending(false)
        return
      }
      // Halaman sukses akan menanyakan status aslinya ke server.
      // replace: tombol Back tidak kembali ke halaman bayar yang sudah selesai.
      navigate(orderPage, { replace: true })
    } catch (fetchError) {
      console.error('Gagal mengirim pembayaran:', fetchError)
      showToast('Tidak bisa terhubung ke server. Coba lagi.')
      setIsSending(false)
    }
  }

  return (
    <PageShell title="Pembayaran" breadcrumb={[{ label: 'Pembayaran' }]}>
      <div className="mx-auto max-w-2xl">
        <p className="mb-6 rounded-[14px] bg-accent-red/10 px-4 py-3 text-center font-semibold text-accent-red">
          Mode Simulasi — tidak ada uang sungguhan
        </p>

        <div className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6">
          <div className="mb-5 grid gap-4 border-b border-neutral-dark/10 pb-5 text-sm sm:grid-cols-2">
            <div>
              <p className="text-xs uppercase tracking-wider text-neutral-dark/50">Nomor pesanan</p>
              <p className="font-headline text-xl text-accent-dark">{payment.orderCode}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wider text-neutral-dark/50">Metode pembayaran</p>
              <p className="font-semibold text-neutral-dark">{PAYMENT_METHODS.find((p) => p.value === payment.paymentMethod)?.label}</p>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <p className="font-semibold text-neutral-dark">Total</p>
            <p className="font-headline text-2xl text-accent-dark">{formatRupiah(payment.total)}</p>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <button type="button" disabled={isSending} onClick={() => sendResult('paid')} className="inline-flex h-12 items-center rounded-full bg-neutral-dark px-6 font-semibold text-white transition hover:bg-choco-dark">
            Bayar (simulasi berhasil)
          </button>
          <button type="button" disabled={isSending} onClick={() => sendResult('failed')} className="inline-flex h-12 items-center rounded-full border border-accent-red/40 px-6 font-semibold text-accent-red transition hover:bg-accent-red/5">
            Gagal (simulasi)
          </button>
          {/* Batal hanya meninggalkan halaman ini. Pesanan tetap menunggu pembayaran dan bisa dibayar nanti. */}
          <button type="button" disabled={isSending} onClick={() => navigate(orderPage, { replace: true })} className="inline-flex h-12 items-center rounded-full border border-neutral-dark/40 px-6 font-semibold text-neutral-dark transition hover:bg-neutral-dark/5">
            Batal
          </button>
        </div>
      </div>
    </PageShell>
  )
}
