import { useEffect, useState } from 'react'
import { API_URL } from '../data/store'
import { Link } from 'react-router-dom'
import { useShop } from '../context/ShopContext'
import { checkVoucher } from '../utils/order'
import Icon from './Icon'

export default function VoucherInput({ subtotal }) {
  const { voucherCode, setVoucherCode, vouchers } = useShop()
  // Kode yang sedang diketik, belum tentu dipakai.
  const [input, setInput] = useState('')
  // Alasan voucher ditolak. '' artinya tidak ada pesan.
  const [message, setMessage] = useState('')

  // Alasan voucher terpasang tidak ada di daftar toko (misalnya berakhir setelah dipasang kemarin).
  const [appliedStatus, setAppliedStatus] = useState(null)
  const isAppliedMissing = Boolean(voucherCode) && !vouchers.some((v) => v.code === voucherCode)

  // Kapan jalan: saat voucher terpasang tidak ada di daftar toko. Arti [voucherCode, isAppliedMissing]:
  // dicek ulang hanya kalau kodenya berganti atau daftar voucher berubah.
  useEffect(() => {
    // Status kode sebelumnya dibuang dulu, supaya pesannya tidak terbawa ke kode lain.
    setAppliedStatus(null)
    if (!isAppliedMissing) return
    let ignore = false
    fetchVoucherStatus(voucherCode).then((result) => { if (!ignore) setAppliedStatus(result) })
    return () => {
      ignore = true
    }
  }, [voucherCode, isAppliedMissing])

  const status = voucherCode ? checkVoucher(vouchers, voucherCode, subtotal, appliedStatus) : null

  const apply = async () => {
    if (!input.trim()) return
    let result = checkVoucher(vouchers, input, subtotal)
    if (!result.voucher) result = checkVoucher(vouchers, input, subtotal, await fetchVoucherStatus(input))
    setMessage(result.message)
    if (result.voucher) {
      setVoucherCode(result.voucher.code)
      setInput('')
    }
  }

  // Komponen ini tampil di dalam <form> checkout. HTML melarang form di dalam form (halaman jadi
  // ter-reload), jadi di sini dipakai <div> dan tombol Enter ditangani sendiri.
  const handleKeyDown = (event) => {
    if (event.key === 'Enter') {
      // Mencegah Enter ikut mengirim form checkout.
      event.preventDefault()
      apply()
    }
  }

  return (
    <div>
      {voucherCode ? (
        <div className={`flex items-center justify-between gap-3 rounded-[12px] border px-4 py-3 ${status?.ok ? 'border-[#4E7A3A]/30 bg-[#4E7A3A]/10' : 'border-accent-red/30 bg-accent-red/5'}`}>
          <div className="flex min-w-0 items-center gap-3">
            <Icon name="tag" className={`size-5 shrink-0 ${status?.ok ? 'text-[#4E7A3A]' : 'text-accent-red'}`} />
            <div className="min-w-0">
              <p className="font-semibold text-neutral-dark">{voucherCode}</p>
              <p className={`text-xs ${status?.ok ? 'text-[#4E7A3A]' : 'text-accent-red'}`}>{status?.message}</p>
            </div>
          </div>
          <button type="button" onClick={() => { setVoucherCode(''); setMessage('') }} className="shrink-0 text-sm font-semibold text-neutral-dark/60 hover:text-accent-red">
            Lepas
          </button>
        </div>
      ) : (
        <div className="flex gap-2">
          <label htmlFor="voucher" className="sr-only">Kode voucher</label>
          <input
            id="voucher"
            value={input}
            onChange={(e) => setInput(e.target.value.toUpperCase())}
            onKeyDown={handleKeyDown}
            placeholder="Masukkan kode voucher"
            className="min-w-0 flex-1 rounded-full border border-neutral-dark/20 bg-white px-4 py-2.5 text-sm uppercase outline-none focus:border-secondary"
          />
          <button type="button" onClick={apply} className="shrink-0 rounded-full bg-neutral-dark px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-accent-dark">
            Pakai
          </button>
        </div>
      )}
      {!voucherCode && message && <p className="mt-2 text-xs text-accent-red">{message}</p>}
      <Link to="/promo" className="mt-2 inline-block text-xs font-semibold text-accent-dark hover:underline">
        Lihat semua voucher →
      </Link>
    </div>
  )
}

// Status kode voucher dari server: 'aktif', 'berakhir', 'nonaktif', 'tidak-ada', atau null kalau gagal.
async function fetchVoucherStatus(code) {
  try {
    const response = await fetch(`${API_URL}/api/vouchers/${encodeURIComponent(code.trim().toUpperCase())}/status`)
    if (!response.ok) return null
    return (await response.json()).status
  } catch {
    return null
  }
}
