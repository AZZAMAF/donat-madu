import { useEffect, useState } from 'react'
import { useShop } from '../context/ShopContext'
import { VOUCHER_TYPE_LABELS } from '../data/vouchers'
import { formatRupiah } from '../utils/format'
import { isVoucherActive } from '../utils/order'

const inputClass =
  'w-full rounded-[10px] border border-neutral-dark/20 bg-white px-3 py-2.5 text-sm text-neutral-dark outline-none transition focus:border-secondary'

const EMPTY_VOUCHER = {
  code: '', title: '', description: '', type: 'percent', value: '', maxDiscount: '', minSpend: '',
  color: '#F2A81D', validUntil: '', flash: false,
}

// 31 Desember 2026, dari teks '2026-12-31'. Tanggal dibaca sebagai tanggal biasa, tanpa zona waktu.
function formatDate(text) {
  const [year, month, day] = text.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

// Ringkasan potongan satu voucher, contoh: "15% (maks. Rp 30.000)".
function describeDiscount(voucher) {
  if (voucher.type === 'percent') return `${voucher.value}% (maks. ${formatRupiah(voucher.maxDiscount)})`
  if (voucher.type === 'fixed') return formatRupiah(voucher.value)
  return 'Gratis ongkir'
}

// Tab Voucher di dashboard admin: daftar semua voucher, tambah, ubah (termasuk perpanjang), hapus, dan kembalikan.
// Semua aturan dicek lagi di server (readVoucherInput di server.js).
export default function VoucherManager() {
  const { adminGet, saveVoucher, setVoucherActive, showToast } = useShop()
  // Semua voucher dari GET /api/admin/vouchers, termasuk yang berakhir dan dihapus.
  const [vouchers, setVouchers] = useState([])
  const [loadError, setLoadError] = useState('')
  // Isi form. null artinya form tertutup.
  const [editing, setEditing] = useState(null)
  // true kalau form untuk voucher baru, false kalau mengubah voucher lama.
  const [isNew, setIsNew] = useState(false)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const load = async () => {
    const result = await adminGet('/vouchers')
    if (result.ok) setVouchers(result.data.vouchers)
    setLoadError(result.ok ? '' : result.message)
  }
  // Kapan jalan: satu kali, saat tab Voucher dibuka.
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const openForm = (voucher) => {
    setError('')
    setIsNew(!voucher)
    // Angka kosong ditulis '' supaya kolom input tidak berisi "null".
    setEditing(voucher
      ? { ...voucher, value: voucher.value ?? '', maxDiscount: voucher.maxDiscount ?? '' }
      : { ...EMPTY_VOUCHER })
  }

  // Kolom angka kosong dikirim sebagai null, isinya dikirim sebagai angka.
  const toNumber = (text) => (text === '' || text === null ? null : Number(text))

  const submit = async (event) => {
    event.preventDefault()
    if (isSaving) return
    setError('')
    const body = {
      code: editing.code.trim().toUpperCase(),
      title: editing.title.trim(),
      description: editing.description.trim(),
      type: editing.type,
      value: editing.type === 'shipping' ? null : toNumber(editing.value),
      maxDiscount: editing.type === 'percent' ? toNumber(editing.maxDiscount) : null,
      minSpend: toNumber(editing.minSpend) ?? 0,
      color: editing.color,
      validUntil: editing.validUntil,
      isFlash: editing.flash,
    }
    setIsSaving(true)
    const result = await saveVoucher(body, isNew)
    setIsSaving(false)
    if (!result.ok) return setError(result.message)
    showToast(isNew ? `Voucher ${body.code} ditambahkan` : `Voucher ${body.code} diperbarui`)
    setEditing(null)
    load()
  }

  const toggleActive = async (voucher) => {
    if (voucher.isActive && !window.confirm(`Hapus voucher ${voucher.code}? Pembeli tidak bisa memakainya lagi.`)) return
    const result = await setVoucherActive(voucher.code, !voucher.isActive)
    if (!result.ok) return showToast(result.message)
    showToast(voucher.isActive ? `Voucher ${voucher.code} dihapus` : `Voucher ${voucher.code} dikembalikan`)
    load()
  }

  const update = (field) => (event) => setEditing({ ...editing, [field]: event.target.value })

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-neutral-dark/70">{vouchers.length} voucher</p>
        <button type="button" onClick={() => openForm(null)} className="rounded-full bg-neutral-dark px-5 py-2.5 text-sm font-semibold text-white hover:bg-choco-dark">Tambah Voucher</button>
      </div>

      {loadError && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{loadError}</p>}

      {editing && (
        <form onSubmit={submit} noValidate className="grid gap-4 rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6 md:grid-cols-2">
          <h2 className="font-headline text-2xl text-neutral-dark md:col-span-2">{isNew ? 'Voucher Baru' : `Edit: ${editing.code}`}</h2>
          <label className="text-sm font-semibold text-neutral-dark">Kode
            <input value={editing.code} onChange={update('code')} disabled={!isNew} placeholder="HONEY15" className={`${inputClass} mt-1 uppercase disabled:bg-cream-deep disabled:text-neutral-dark/60`} />
          </label>
          <label className="text-sm font-semibold text-neutral-dark">Judul<input value={editing.title} onChange={update('title')} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Jenis
            <select value={editing.type} onChange={update('type')} className={`${inputClass} mt-1`}>
              {Object.entries(VOUCHER_TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {editing.type !== 'shipping' && (
            <label className="text-sm font-semibold text-neutral-dark">{editing.type === 'percent' ? 'Diskon (%)' : 'Potongan (Rp)'}
              <input type="number" min="1" value={editing.value} onChange={update('value')} className={`${inputClass} mt-1`} />
            </label>
          )}
          {editing.type === 'percent' && (
            <label className="text-sm font-semibold text-neutral-dark">Potongan maksimal (Rp)<input type="number" min="1" value={editing.maxDiscount} onChange={update('maxDiscount')} className={`${inputClass} mt-1`} /></label>
          )}
          <label className="text-sm font-semibold text-neutral-dark">Minimal belanja (Rp)<input type="number" min="0" value={editing.minSpend} onChange={update('minSpend')} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Berlaku sampai<input type="date" value={editing.validUntil} onChange={update('validUntil')} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Warna kartu<input type="color" value={editing.color} onChange={update('color')} className="mt-1 h-11 w-full rounded-[10px] border border-neutral-dark/20 bg-white px-1" /></label>
          <label className="text-sm font-semibold text-neutral-dark md:col-span-2">Deskripsi<textarea rows={2} value={editing.description} onChange={update('description')} className={`${inputClass} mt-1`} /></label>
          <label className="flex items-center gap-2 text-sm text-neutral-dark/75 md:col-span-2">
            <input type="checkbox" checked={editing.flash} onChange={(e) => setEditing({ ...editing, flash: e.target.checked })} className="size-4 accent-[#C97F0D]" />
            Tandai sebagai Flash di halaman Promo
          </label>
          {error && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red md:col-span-2">{error}</p>}
          <div className="flex items-center gap-4 md:col-span-2">
            <button type="submit" disabled={isSaving} className="rounded-full bg-neutral-dark px-6 py-2.5 text-sm font-semibold text-white hover:bg-choco-dark disabled:opacity-60">{isSaving ? 'Menyimpan...' : 'Simpan'}</button>
            <button type="button" onClick={() => setEditing(null)} className="text-sm font-semibold text-neutral-dark/60 hover:text-neutral-dark">Batal</button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8]">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-neutral-dark/10 text-xs uppercase tracking-wider text-neutral-dark/55">
            <tr><th className="p-4">Kode</th><th className="p-4">Potongan</th><th className="p-4">Min. belanja</th><th className="p-4">Berlaku sampai</th><th className="p-4 text-right">Aksi</th></tr>
          </thead>
          <tbody className="divide-y divide-neutral-dark/10">
            {vouchers.map((v) => {
              const isExpired = !isVoucherActive(v)
              return (
                <tr key={v.code} className={v.isActive ? '' : 'opacity-60'}>
                  <td className="p-4">
                    <div className="flex items-center gap-2">
                      <span className="size-3 rounded-full" style={{ background: v.color }} aria-hidden="true" />
                      <span className="font-semibold text-neutral-dark">{v.code}</span>
                      {!v.isActive && <span className="rounded-full bg-neutral-dark/10 px-2 py-0.5 text-xs font-semibold text-neutral-dark/70">Dihapus</span>}
                      {v.isActive && isExpired && <span className="rounded-full bg-accent-red/10 px-2 py-0.5 text-xs font-semibold text-accent-red">Berakhir</span>}
                    </div>
                    <p className="mt-1 text-xs text-neutral-dark/60">{v.title}</p>
                  </td>
                  <td className="p-4 text-neutral-dark/80">{describeDiscount(v)}</td>
                  <td className="p-4 text-neutral-dark/80">{formatRupiah(v.minSpend)}</td>
                  <td className="p-4 text-neutral-dark/80">{formatDate(v.validUntil)}</td>
                  <td className="p-4">
                    <div className="flex justify-end gap-2">
                      {v.isActive && (
                        <button type="button" onClick={() => openForm(v)} aria-label={`Edit voucher ${v.code}`} className="rounded-full border border-neutral-dark/20 px-4 py-1.5 text-xs font-semibold text-neutral-dark hover:bg-neutral-dark/5">Edit</button>
                      )}
                      <button type="button" onClick={() => toggleActive(v)} aria-label={`${v.isActive ? 'Hapus' : 'Kembalikan'} voucher ${v.code}`} className={`rounded-full px-4 py-1.5 text-xs font-semibold ${v.isActive ? 'border border-accent-red/30 text-accent-red hover:bg-accent-red/10' : 'bg-neutral-dark text-white hover:bg-choco-dark'}`}>
                        {v.isActive ? 'Hapus' : 'Kembalikan'}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
