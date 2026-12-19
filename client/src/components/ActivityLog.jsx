import { useEffect, useState } from 'react'
import { useShop } from '../context/ShopContext'
import { formatRupiah, formatTanggal } from '../utils/format'

const inputClass =
  'rounded-[10px] border border-neutral-dark/20 bg-white px-3 py-2 text-sm text-neutral-dark outline-none transition focus:border-secondary'

// Nama setiap jenis aktivitas di layar. Kode aslinya ada di logAdmin (server.js).
const ACTION_LABELS = {
  'pesanan.status': 'Ubah status pesanan',
  'pesanan.refund': 'Tandai refund selesai',
  'produk.tambah': 'Tambah produk',
  'produk.ubah': 'Ubah produk',
  'produk.hapus': 'Hapus produk',
  'produk.kembalikan': 'Kembalikan produk',
  'voucher.tambah': 'Tambah voucher',
  'voucher.ubah': 'Ubah voucher',
  'voucher.hapus': 'Hapus voucher',
  'voucher.kembalikan': 'Kembalikan voucher',
  'ulasan.sembunyikan': 'Sembunyikan ulasan',
  'ulasan.tampilkan': 'Tampilkan ulasan',
}

const GROUPS = [
  { value: '', label: 'Semua' },
  { value: 'pesanan', label: 'Pesanan' },
  { value: 'produk', label: 'Produk' },
  { value: 'voucher', label: 'Voucher' },
  { value: 'ulasan', label: 'Ulasan' },
]

const TARGET_PREFIX = { pesanan: 'Pesanan', produk: 'Produk #', voucher: 'Voucher', ulasan: 'Ulasan #' }

// Satu nilai rincian dalam kalimat: harga ditulis rupiah, kosong ditulis "-".
function showValue(key, value) {
  if (value === null || value === undefined || value === '') return key === 'stok' ? 'tanpa batas' : '-'
  if (key === 'harga' || key === 'minimal') return formatRupiah(value)
  return String(value)
}

// Rincian satu catatan dalam satu baris teks, contoh: "harga Rp 12.000 → Rp 15.000".
function describeDetail(log) {
  const detail = log.detail || {}
  if (detail.dari || detail.ke) return `${detail.dari} → ${detail.ke}`
  if (detail.sebelum && detail.sesudah) {
    const changes = Object.keys(detail.sesudah)
      .filter((key) => JSON.stringify(detail.sebelum[key]) !== JSON.stringify(detail.sesudah[key]))
      .map((key) => `${key} ${showValue(key, detail.sebelum[key])} → ${showValue(key, detail.sesudah[key])}`)
    return changes.length ? changes.join(', ') : 'tidak ada yang berubah'
  }
  return Object.entries(detail).map(([key, value]) => `${key}: ${showValue(key, value)}`).join(', ')
}

// Tab Aktivitas di dashboard admin: siapa mengubah apa dan kapan. Hanya bisa dibaca, tidak bisa diubah atau dihapus.
export default function ActivityLog() {
  const { adminGet } = useShop()
  const [group, setGroup] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  // Kapan jalan: saat tab dibuka dan setiap filter atau halaman berubah.
  useEffect(() => {
    let ignore = false
    const query = new URLSearchParams({ page: String(page) })
    if (group) query.set('action', group)
    if (from) query.set('from', from)
    if (to) query.set('to', to)
    adminGet('/logs?' + query.toString()).then((result) => {
      if (ignore) return
      if (result.ok) {
        setData(result.data)
        setError('')
      } else {
        setError(result.message || 'Gagal memuat catatan aktivitas.')
      }
    })
    return () => {
      ignore = true
    }
  }, [group, from, to, page, adminGet])

  // Filter baru selalu mulai dari halaman 1.
  const changeFilter = (setter) => (event) => {
    setter(event.target.value)
    setPage(1)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold text-neutral-dark">Jenis
          <select value={group} onChange={changeFilter(setGroup)} className={`${inputClass} ml-2`}>
            {GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-semibold text-neutral-dark">Dari
          <input type="date" value={from} onChange={changeFilter(setFrom)} className={`${inputClass} ml-2`} />
        </label>
        <label className="text-sm font-semibold text-neutral-dark">Sampai
          <input type="date" value={to} onChange={changeFilter(setTo)} className={`${inputClass} ml-2`} />
        </label>
      </div>

      {error && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{error}</p>}
      {!data && !error && <p className="text-sm text-neutral-dark/60">Memuat catatan...</p>}
      {data && data.logs.length === 0 && <p className="text-neutral-dark/60">Belum ada aktivitas untuk filter ini.</p>}

      {data && data.logs.length > 0 && (
        <div className="overflow-x-auto rounded-[16px] bg-[#FFFDF8]">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="text-neutral-dark/60">
              <tr>
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Admin</th>
                <th className="px-4 py-3 font-semibold">Aktivitas</th>
                <th className="px-4 py-3 font-semibold">Rincian</th>
              </tr>
            </thead>
            <tbody>
              {data.logs.map((log) => (
                <tr key={log.id} className="border-t border-neutral-dark/10 align-top">
                  <td className="whitespace-nowrap px-4 py-3 text-neutral-dark/70">{formatTanggal(log.createdAt)}</td>
                  <td className="px-4 py-3 text-neutral-dark/70">{log.adminEmail}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-neutral-dark">{ACTION_LABELS[log.action] ?? log.action}</p>
                    <p className="text-xs text-neutral-dark/60">{TARGET_PREFIX[log.action.split('.')[0]] ?? ''} {log.target}</p>
                  </td>
                  <td className="px-4 py-3 text-neutral-dark/80">{describeDetail(log)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="rounded-full border border-neutral-dark/20 px-4 py-2 font-semibold disabled:opacity-40">Sebelumnya</button>
          <span className="text-neutral-dark/70">Halaman {data.page} dari {data.totalPages}</span>
          <button type="button" disabled={page >= data.totalPages} onClick={() => setPage(page + 1)} className="rounded-full border border-neutral-dark/20 px-4 py-2 font-semibold disabled:opacity-40">Berikutnya</button>
        </div>
      )}
    </div>
  )
}
