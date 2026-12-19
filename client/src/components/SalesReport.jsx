import { useEffect, useState } from 'react'
import { API_URL } from '../data/store'
import { useShop } from '../context/ShopContext'
import { formatRupiah } from '../utils/format'
import { PAYMENT_METHODS } from '../utils/order'

const inputClass =
  'rounded-[10px] border border-neutral-dark/20 bg-white px-3 py-2 text-sm text-neutral-dark outline-none transition focus:border-secondary'

// Tanggal hari ini di Jakarta, sebagai teks YYYY-MM-DD. Format sv-SE menghasilkan bentuk itu.
function jakartaToday() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' })
}

// Menggeser tanggal teks sebanyak days hari. Dihitung di UTC supaya tidak terpengaruh zona waktu browser.
function shiftDate(text, days) {
  const date = new Date(text + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

// Rentang cepat di atas laporan. Setiap fungsi mengembalikan [dari, sampai].
const PRESETS = [
  { id: '7-hari', label: '7 hari', range: (today) => [shiftDate(today, -6), today] },
  { id: '30-hari', label: '30 hari', range: (today) => [shiftDate(today, -29), today] },
  { id: 'bulan-ini', label: 'Bulan ini', range: (today) => [today.slice(0, 8) + '01', today] },
  {
    id: 'bulan-lalu',
    label: 'Bulan lalu',
    range: (today) => {
      const lastDay = shiftDate(today.slice(0, 8) + '01', -1)
      return [lastDay.slice(0, 8) + '01', lastDay]
    },
  },
]

// 19 Des, dari '2026-12-19'.
function shortDate(text) {
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })
}

const paymentLabel = (method) => PAYMENT_METHODS.find((p) => p.value === method)?.label ?? method

// Tab Laporan di dashboard admin: pendapatan per hari, donat terlaris, cara bayar, dan unduh CSV.
// Pendapatan dihitung sama seperti tab Ringkasan: COD yang selesai dan pesanan online yang lunas.
export default function SalesReport() {
  const { adminGet, showToast } = useShop()
  const [range, setRange] = useState(() => PRESETS[0].range(jakartaToday()))
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  // Hari yang sedang ditunjuk kursor di grafik. null kalau tidak ada.
  const [hovered, setHovered] = useState(null)
  const [from, to] = range

  // Kapan jalan: saat tab dibuka dan setiap rentang tanggal berubah.
  useEffect(() => {
    if (!from || !to) return
    let ignore = false
    setIsLoading(true)
    adminGet(`/report?from=${from}&to=${to}`).then((result) => {
      if (ignore) return
      setIsLoading(false)
      if (result.ok) {
        setReport(result.data)
        setError('')
      } else {
        setError(result.message || 'Gagal memuat laporan.')
      }
    })
    return () => {
      ignore = true
    }
  }, [from, to, adminGet])

  // File CSV diambil lewat fetch (dengan cookie login), lalu diunduh dari memori browser.
  const downloadCsv = async () => {
    try {
      const response = await fetch(`${API_URL}/api/admin/report.csv?from=${from}&to=${to}`, { credentials: 'include' })
      if (!response.ok) throw new Error('Status ' + response.status)
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `laporan-${from}-sampai-${to}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (downloadError) {
      console.error('Gagal mengunduh CSV:', downloadError)
      showToast('File laporan gagal diunduh.')
    }
  }

  const activePreset = PRESETS.find((preset) => preset.range(jakartaToday()).join() === range.join())?.id
  const maxRevenue = report ? Math.max(...report.days.map((d) => d.revenue), 1) : 1
  const totals = report?.totals

  return (
    <div className="flex flex-col gap-6">
      {/* Semua filter di satu baris. */}
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Rentang cepat">
          {PRESETS.map((preset) => (
            <button key={preset.id} type="button" aria-pressed={activePreset === preset.id} onClick={() => setRange(preset.range(jakartaToday()))}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${activePreset === preset.id ? 'bg-neutral-dark text-white' : 'bg-white text-neutral-dark hover:bg-white/70'}`}>
              {preset.label}
            </button>
          ))}
        </div>
        <label className="text-sm font-semibold text-neutral-dark">Dari
          <input type="date" value={from} max={to} onChange={(e) => setRange([e.target.value, to])} className={`${inputClass} ml-2`} />
        </label>
        <label className="text-sm font-semibold text-neutral-dark">Sampai
          <input type="date" value={to} min={from} onChange={(e) => setRange([from, e.target.value])} className={`${inputClass} ml-2`} />
        </label>
        <button type="button" onClick={downloadCsv} disabled={!report || isLoading} className="ml-auto rounded-full bg-neutral-dark px-5 py-2.5 text-sm font-semibold text-white hover:bg-choco-dark disabled:opacity-50">
          Unduh CSV
        </button>
      </div>

      {error && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{error}</p>}
      {isLoading && !report && <p className="text-sm text-neutral-dark/60">Memuat laporan...</p>}

      {report && (
        <div className={`flex flex-col gap-6 transition-opacity ${isLoading ? 'opacity-60' : ''}`} aria-busy={isLoading}>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ['Pendapatan', formatRupiah(totals.revenue)],
              ['Pesanan', totals.orders.toLocaleString('id-ID')],
              ['Donat terjual', totals.items.toLocaleString('id-ID')],
              ['Rata-rata per pesanan', formatRupiah(totals.averageOrder)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-[16px] bg-[#FFFDF8] p-5">
                <dt className="text-sm text-neutral-dark/60">{label}</dt>
                <dd className="mt-1 font-headline text-3xl text-neutral-dark">{value}</dd>
              </div>
            ))}
          </dl>
          {totals.discount > 0 && <p className="-mt-3 text-sm text-neutral-dark/60">Sudah dipotong voucher {formatRupiah(totals.discount)}.</p>}

          {/* Grafik pendapatan per hari. Satu seri, jadi tanpa legenda. Angka lengkapnya ada di tabel di bawahnya. */}
          <section className="rounded-[16px] bg-[#FFFDF8] p-5">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold text-neutral-dark">Pendapatan per hari</h2>
              <p className="text-sm text-neutral-dark/70" aria-live="polite">
                {hovered ? `${shortDate(hovered.date)}: ${formatRupiah(hovered.revenue)} · ${hovered.orders} pesanan` : `Tertinggi ${formatRupiah(maxRevenue === 1 ? 0 : maxRevenue)}`}
              </p>
            </div>
            <div className="flex h-48 items-end gap-[2px] border-b border-neutral-dark/15" aria-hidden="true" onMouseLeave={() => setHovered(null)}>
              {report.days.map((day) => (
                // Area sentuh selebar kolom dan setinggi grafik, lebih besar dari batangnya.
                <div key={day.date} className="flex h-full flex-1 items-end" onMouseEnter={() => setHovered(day)}>
                  <div
                    className={`w-full rounded-t-[4px] transition-colors ${hovered?.date === day.date ? 'bg-accent-dark' : 'bg-primary'}`}
                    style={{ height: day.revenue > 0 ? `max(2px, ${(day.revenue / maxRevenue) * 100}%)` : 0 }}
                  />
                </div>
              ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-neutral-dark/60" aria-hidden="true">
              <span>{shortDate(report.from)}</span>
              <span>{shortDate(report.to)}</span>
            </div>
            <details className="mt-4 text-sm">
              <summary className="cursor-pointer font-semibold text-neutral-dark/70">Lihat tabel per hari</summary>
              <table className="mt-3 w-full text-left">
                <thead className="text-neutral-dark/60"><tr><th className="py-1 font-semibold">Tanggal</th><th className="py-1 text-right font-semibold">Pesanan</th><th className="py-1 text-right font-semibold">Pendapatan</th></tr></thead>
                <tbody>
                  {report.days.map((day) => (
                    <tr key={day.date} className="border-t border-neutral-dark/10"><td className="py-1">{shortDate(day.date)}</td><td className="py-1 text-right">{day.orders}</td><td className="py-1 text-right">{formatRupiah(day.revenue)}</td></tr>
                  ))}
                </tbody>
              </table>
            </details>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-[16px] bg-[#FFFDF8] p-5">
              <h2 className="mb-3 font-semibold text-neutral-dark">Penjualan per donat</h2>
              {report.products.length === 0 ? <p className="text-sm text-neutral-dark/60">Belum ada penjualan di rentang ini.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-neutral-dark/60"><tr><th className="py-1 font-semibold">Donat</th><th className="py-1 text-right font-semibold">Terjual</th><th className="py-1 text-right font-semibold">Pendapatan*</th></tr></thead>
                  <tbody>
                    {report.products.map((product) => (
                      <tr key={product.id} className="border-t border-neutral-dark/10"><td className="py-1.5">{product.name}</td><td className="py-1.5 text-right">{product.quantity}</td><td className="py-1.5 text-right">{formatRupiah(product.revenue)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              {report.products.length > 0 && <p className="mt-2 text-xs text-neutral-dark/50">* Harga donat sebelum ongkir dan voucher.</p>}
            </section>
            <section className="rounded-[16px] bg-[#FFFDF8] p-5">
              <h2 className="mb-3 font-semibold text-neutral-dark">Cara bayar</h2>
              {report.payments.length === 0 ? <p className="text-sm text-neutral-dark/60">Belum ada penjualan di rentang ini.</p> : (
                <table className="w-full text-left text-sm">
                  <thead className="text-neutral-dark/60"><tr><th className="py-1 font-semibold">Cara bayar</th><th className="py-1 text-right font-semibold">Pesanan</th><th className="py-1 text-right font-semibold">Pendapatan</th></tr></thead>
                  <tbody>
                    {report.payments.map((payment) => (
                      <tr key={payment.method} className="border-t border-neutral-dark/10"><td className="py-1.5">{paymentLabel(payment.method)}</td><td className="py-1.5 text-right">{payment.orders}</td><td className="py-1.5 text-right">{formatRupiah(payment.revenue)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
