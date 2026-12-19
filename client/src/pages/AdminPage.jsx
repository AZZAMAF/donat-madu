import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Icon from '../components/Icon'
import PasswordInput from '../components/PasswordInput'
import ActivityLog from '../components/ActivityLog'
import ReviewManager from '../components/ReviewManager'
import SalesReport from '../components/SalesReport'
import StatusBadge from '../components/StatusBadge'
import Toast from '../components/Toast'
import VoucherManager from '../components/VoucherManager'
import { useShop } from '../context/ShopContext'
import { BRAND } from '../data/content'
import { categoryLabel, formatRupiah, formatTanggal } from '../utils/format'
import { getFulfillmentCode, ORDER_STATUSES, PAYMENT_STATUS_TEXT, REFUND_TEXT } from '../utils/order'

const inputClass =
  'w-full rounded-[10px] border border-neutral-dark/20 bg-white px-3 py-2.5 text-sm text-neutral-dark outline-none transition focus:border-secondary'

const TABS = [
  { id: 'ringkasan', label: 'Ringkasan', icon: 'chart' },
  { id: 'produk', label: 'Produk', icon: 'box' },
  { id: 'pesanan', label: 'Pesanan', icon: 'bag' },
  { id: 'laporan', label: 'Laporan', icon: 'chart' },
  { id: 'voucher', label: 'Voucher', icon: 'tag' },
  { id: 'ulasan', label: 'Ulasan', icon: 'star' },
  { id: 'aktivitas', label: 'Aktivitas', icon: 'clock' },
]

// Dashboard admin punya route sendiri (/admin) dan tampilan terpisah dari toko.
// Produk dan pesanan dibaca dan diubah lewat server (/api/admin/...), yang mengecek role admin sendiri.
// Pengecekan role di halaman ini hanya untuk tampilan, karena bisa dilewati.
export default function AdminPage() {
  const { user, logout } = useShop()
  // Tab admin yang sedang dibuka.
  const [tab, setTab] = useState('ringkasan')
  // Filter awal tab Pesanan. Diisi 'perlu-diproses' saat kartu "Perlu diproses" di Ringkasan diklik.
  const [orderFilter, setOrderFilter] = useState('')

  // Membuka tab lewat tombol tab: tab Pesanan selalu mulai dari filter Semua.
  const openTab = (id) => {
    setOrderFilter('')
    setTab(id)
  }

  // Membuka tab Pesanan dengan filter tertentu, dipakai oleh tombol di Ringkasan.
  const openOrders = (filter) => {
    setOrderFilter(filter)
    setTab('pesanan')
  }
  // Angka yang dinaikkan tombol "Muat ulang". Ringkasan dan daftar pesanan mengambil data lagi setiap kali angka ini berubah.
  const [reloadKey, setReloadKey] = useState(0)
  const isAdmin = user?.role === 'admin'

  if (!isAdmin) return <AdminLogin />

  return (
    <div className="min-h-screen bg-bg-cream">
      <header className="sticky top-0 z-40 border-b border-white/10 bg-choco-dark px-5 py-4 text-white sm:px-8">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="font-headline text-2xl">{BRAND}</span>
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold text-white">Admin</span>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link to="/" className="text-white/70 hover:text-primary">Lihat toko ↗</Link>
            <button type="button" onClick={logout} className="inline-flex items-center gap-2 rounded-full border border-white/25 px-4 py-2 font-semibold hover:bg-white/10">
              <Icon name="logout" className="size-4" /> Keluar
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1280px] px-5 py-8 sm:px-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="mb-1 font-headline text-4xl text-neutral-dark">Dashboard</h1>
            <p className="text-neutral-dark/60">Kelola produk dan pesanan Madu Donut.</p>
          </div>
          {/* Pesanan baru dari pembeli tidak muncul sendiri, jadi admin bisa mengambil ulang lewat tombol ini. */}
          <button type="button" onClick={() => setReloadKey((key) => key + 1)} className="h-11 shrink-0 whitespace-nowrap rounded-full border border-neutral-dark/25 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-dark hover:bg-white/70">
            Muat ulang pesanan
          </button>
        </div>

        <nav className="mb-8 flex gap-2 overflow-x-auto pb-1" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => openTab(t.id)} className={`inline-flex shrink-0 items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition ${tab === t.id ? 'bg-neutral-dark text-white' : 'bg-white text-neutral-dark hover:bg-white/70'}`}>
              <Icon name={t.icon} className="size-4" /> {t.label}
            </button>
          ))}
        </nav>

        {tab === 'ringkasan' && <Overview onOpenOrders={openOrders} reloadKey={reloadKey} />}
        {tab === 'produk' && <ProductManager />}
        {tab === 'pesanan' && <OrderManager initialFilter={orderFilter} reloadKey={reloadKey} />}
        {tab === 'voucher' && <VoucherManager />}
        {tab === 'ulasan' && <ReviewManager />}
        {tab === 'laporan' && <SalesReport />}
        {tab === 'aktivitas' && <ActivityLog />}
      </div>
      <Toast />
    </div>
  )
}

function AdminLogin() {
  const { login, user } = useShop()
  // Email yang diketik di form login admin.
  const [email, setEmail] = useState('')
  // Password yang diketik di form login admin.
  const [password, setPassword] = useState('')
  // Pesan error login. '' artinya tidak ada.
  const [error, setError] = useState('')

  // async karena email dan password dicek di server.
  const submit = async (event) => {
    event.preventDefault()
    const result = await login(email, password)
    if (!result.ok) setError(result.message)
    else if (result.role !== 'admin') setError('Akun ini bukan akun admin.')
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-choco-dark px-5 py-12">
      <form onSubmit={submit} className="w-full max-w-sm rounded-[20px] bg-bg-cream p-8">
        <p className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-accent-dark">Area Admin</p>
        <h1 className="mb-2 font-headline text-3xl text-neutral-dark">Masuk Dashboard</h1>
        {user && <p className="mb-4 text-sm text-accent-red">Kamu masuk sebagai {user.email}, bukan admin.</p>}
        <div className="mt-4 flex flex-col gap-3">
          <label className="text-sm font-semibold text-neutral-dark">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Password<div className="mt-1"><PasswordInput value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} /></div></label>
          {error && <p role="alert" className="text-sm text-accent-red">{error}</p>}
          <button type="submit" className="mt-2 h-11 rounded-full bg-neutral-dark font-semibold text-white hover:bg-choco-dark">Masuk</button>
        </div>
        <Link to="/" className="mt-4 inline-block text-sm font-semibold text-accent-dark hover:underline">← Kembali ke toko</Link>
      </form>
    </div>
  )
}

// Pesan error yang tampil di atas tab kalau data admin gagal diambil.
function LoadError({ message }) {
  return <p role="alert" className="rounded-[12px] bg-accent-red/10 px-4 py-3 text-sm text-accent-red">{message}</p>
}

// Pilihan rentang waktu di tab Ringkasan. code dikirim ke server, label tampil di tombol.
const SUMMARY_RANGES = [
  { code: 'hari-ini', label: 'Hari ini' },
  { code: '7-hari', label: '7 hari' },
  { code: '30-hari', label: '30 hari' },
  { code: 'semua', label: 'Semua' },
]

// Tab Ringkasan. Semua angka dihitung server (GET /api/admin/summary), bukan dari daftar pesanan di browser.
function Overview({ onOpenOrders, reloadKey }) {
  const { products, loadAdminSummary } = useShop()
  // Rentang waktu yang dipilih, berupa code dari SUMMARY_RANGES.
  const [range, setRange] = useState('semua')
  // Data ringkasan dari server. null selama belum datang.
  const [summary, setSummary] = useState(null)
  // Pesan error kalau ringkasan gagal diambil. '' artinya tidak ada.
  const [error, setError] = useState('')

  // Kapan jalan: saat tab dibuka, setiap kali rentang waktu diganti, dan setiap kali tombol "Muat ulang" ditekan.
  // ignore mencegah jawaban lama menimpa jawaban baru kalau tombol ditekan berkali-kali.
  useEffect(() => {
    let ignore = false
    const load = async () => {
      const result = await loadAdminSummary(range)
      if (ignore) return
      if (result.ok) setSummary(result.data)
      setError(result.ok ? '' : result.message)
    }
    load()
    return () => { ignore = true }
  }, [range, reloadKey, loadAdminSummary])

  if (error) return <LoadError message={error} />
  if (!summary) return <p className="text-neutral-dark/60">Memuat ringkasan...</p>

  const orders = summary.latestOrders
  // id dipakai sebagai key, karena dua donat bisa punya nama yang sama.
  const best = summary.bestSellers.map((item) => [item.id, item.name, item.quantity])
  const maxSold = best[0]?.[2] ?? 1

  return (
    <div className="flex flex-col gap-6">
      {/* Rentang waktu hanya mengatur pendapatan, total pesanan, dan donat terlaris. */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Rentang waktu">
        {SUMMARY_RANGES.map((item) => (
          <FilterButton key={item.code} active={range === item.code} onClick={() => setRange(item.code)}>{item.label}</FilterButton>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Pendapatan" value={formatRupiah(summary.revenue)} icon="chart" />
        <StatCard label="Total pesanan" value={summary.totalOrders} icon="bag" />
        {/* Hanya pesanan yang bisa langsung diproses: COD baru dan pesanan online yang sudah lunas. */}
        <StatCard label="Perlu diproses" value={summary.needsAction} icon="check" highlight={summary.needsAction > 0} onClick={() => onOpenOrders('perlu-diproses')} />
        <StatCard label="Produk aktif" value={products.length} icon="box" />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6">
          <h2 className="mb-5 font-headline text-2xl text-neutral-dark">Donat Terlaris</h2>
          {best.length === 0 ? (
            <p className="text-sm text-neutral-dark/60">Belum ada penjualan.</p>
          ) : (
            <ul className="flex flex-col gap-4">
              {best.map(([id, name, qty]) => (
                <li key={id}>
                  <div className="mb-1 flex justify-between text-sm"><span className="font-semibold text-neutral-dark">{name}</span><span className="text-neutral-dark/60">{qty} pcs</span></div>
                  <div className="h-2.5 rounded-full bg-cream-deep"><div className="h-full rounded-full bg-primary" style={{ width: `${(qty / maxSold) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6">
          <div className="mb-5 flex items-center justify-between">
            <h2 className="font-headline text-2xl text-neutral-dark">Pesanan Terbaru</h2>
            <button type="button" onClick={() => onOpenOrders('')} className="text-sm font-semibold text-accent-dark hover:underline">Semua →</button>
          </div>
          {orders.length === 0 ? (
            <p className="text-sm text-neutral-dark/60">Belum ada pesanan. Coba buat pesanan dari halaman toko.</p>
          ) : (
            <ul className="divide-y divide-neutral-dark/10">
              {orders.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                  <div><p className="font-semibold text-neutral-dark">{o.customer.name}</p><p className="text-xs text-neutral-dark/55">{o.id}</p></div>
                  <div className="flex items-center gap-3"><StatusBadge status={o.status} /><span className="font-semibold">{formatRupiah(o.total)}</span></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

// onClick opsional: kalau diisi, kartu menjadi tombol (contohnya membuka daftar pesanan yang perlu diproses).
function StatCard({ label, value, icon, highlight, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag type={onClick ? 'button' : undefined} onClick={onClick} className={`rounded-[20px] border p-5 text-left ${onClick ? 'transition hover:-translate-y-0.5 hover:shadow-md' : ''} ${highlight ? 'border-neutral-dark bg-neutral-dark text-white' : 'border-neutral-dark/10 bg-[#FFFDF8] text-neutral-dark'}`}>
      <span className={`mb-4 grid size-10 place-items-center rounded-full ${highlight ? 'bg-white/15' : 'bg-cream-deep'}`}>
        <Icon name={icon} className="size-5" />
      </span>
      <p className={`mb-1 text-xs font-semibold uppercase tracking-[0.12em] ${highlight ? 'text-white/60' : 'text-neutral-dark/50'}`}>{label}</p>
      <p className="text-2xl font-bold">{value}</p>
      {onClick && <p className={`mt-2 text-xs font-semibold ${highlight ? 'text-white/70' : 'text-accent-dark'}`}>Lihat pesanan →</p>}
    </Tag>
  )
}

const EMPTY_PRODUCT = { name: '', category: '', price: '', description: '', image: '/images/menu-1.jpg', stock: null }
const IMAGE_OPTIONS = Array.from({ length: 9 }, (_, i) => `/images/menu-${i + 1}.jpg`)

function ProductManager() {
  const { products, categories, saveProduct, deleteProduct, restoreProduct, adminGet, showToast } = useShop()
  // true kalau daftar produk yang dihapus sedang dibuka.
  const [showDeleted, setShowDeleted] = useState(false)
  // Produk yang dihapus, dari server. null artinya belum diambil.
  const [deletedProducts, setDeletedProducts] = useState(null)
  // Pesan error daftar produk yang dihapus. '' artinya tidak ada.
  const [deletedError, setDeletedError] = useState('')
  // Produk yang sedang diedit atau ditambah.
  const [editing, setEditing] = useState(null) // null = form tertutup
  // Id produk yang menunggu konfirmasi hapus.
  const [confirmDelete, setConfirmDelete] = useState(null)
  // Pesan error form produk. '' artinya tidak ada.
  const [error, setError] = useState('')
  // true selama produk sedang disimpan atau dihapus, supaya tombol tidak diklik dua kali.
  const [isSaving, setIsSaving] = useState(false)
  const categoryOptions = categories.filter((c) => c !== 'All')

  const openForm = (product) => {
    setError('')
    setEditing(product ? { ...product } : { ...EMPTY_PRODUCT, category: categoryOptions[0] ?? '' })
  }

  // async karena produk disimpan ke database lewat server. Server juga mengecek isinya.
  const submit = async (event) => {
    event.preventDefault()
    const price = Number(editing.price)
    if (editing.name.trim().length < 3) return setError('Nama produk minimal 3 karakter.')
    if (!Number.isInteger(price) || price < 1000) return setError('Harga minimal Rp 1.000, tanpa koma.')
    // Kolom stok kosong artinya tidak dibatasi.
    const stock = editing.stock === null || editing.stock === '' ? null : Number(editing.stock)
    if (stock !== null && (!Number.isInteger(stock) || stock < 0)) return setError('Stok harus angka bulat 0 atau lebih, atau dikosongkan.')
    setIsSaving(true)
    const result = await saveProduct({ ...editing, name: editing.name.trim(), description: editing.description.trim(), price, stock })
    setIsSaving(false)
    if (!result.ok) return setError(result.message)
    showToast(editing.id ? 'Produk diperbarui' : 'Produk ditambahkan')
    setEditing(null)
  }

  // Mengambil ulang daftar produk yang dihapus. Dipanggil saat daftarnya dibuka, dan setelah hapus atau kembalikan.
  const loadDeleted = async () => {
    const result = await adminGet('/deleted-menu')
    if (result.ok) setDeletedProducts(result.data.items)
    setDeletedError(result.ok ? '' : result.message)
  }

  const toggleDeleted = () => {
    if (!showDeleted) loadDeleted()
    setShowDeleted(!showDeleted)
  }

  const remove = async (product) => {
    setIsSaving(true)
    const result = await deleteProduct(product.id)
    setIsSaving(false)
    setConfirmDelete(null)
    showToast(result.ok ? 'Produk dihapus' : result.message)
    if (result.ok && showDeleted) loadDeleted()
  }

  const restore = async (product) => {
    setIsSaving(true)
    const result = await restoreProduct(product.id)
    setIsSaving(false)
    showToast(result.ok ? `${product.name} tampil lagi di toko` : result.message)
    if (result.ok) loadDeleted()
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-neutral-dark/65">{products.length} produk</p>
        <div className="flex gap-2">
          <button type="button" onClick={toggleDeleted} aria-expanded={showDeleted} className="rounded-full border border-neutral-dark/25 bg-white px-4 py-2.5 text-sm font-semibold text-neutral-dark hover:bg-white/70">
            {showDeleted ? 'Tutup produk dihapus' : 'Produk dihapus'}
          </button>
          <button type="button" onClick={() => openForm(null)} className="inline-flex items-center gap-2 rounded-full bg-neutral-dark px-5 py-2.5 text-sm font-semibold text-white hover:bg-choco-dark">
            <Icon name="plus" className="size-4" /> Tambah Produk
          </button>
        </div>
      </div>

      {/* Produk yang dihapus hanya disembunyikan di database, jadi bisa ditampilkan lagi. */}
      {showDeleted && (
        <section className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6">
          <h2 className="mb-3 font-headline text-2xl text-neutral-dark">Produk dihapus</h2>
          {deletedError && <p role="alert" className="text-sm text-accent-red">{deletedError}</p>}
          {!deletedError && deletedProducts === null && <p className="text-sm text-neutral-dark/60">Memuat produk...</p>}
          {deletedProducts?.length === 0 && <p className="text-sm text-neutral-dark/60">Tidak ada produk yang dihapus.</p>}
          {deletedProducts?.length > 0 && (
            <ul className="divide-y divide-neutral-dark/10">
              {deletedProducts.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                  <img src={p.image} alt="" className="size-10 rounded-[10px] object-cover" />
                  <span className="min-w-0 flex-1 font-semibold text-neutral-dark">{p.name}</span>
                  <span className="text-sm text-neutral-dark/70">{formatRupiah(p.price)}</span>
                  <button type="button" disabled={isSaving} onClick={() => restore(p)} className="rounded-full bg-neutral-dark px-4 py-1.5 text-xs font-semibold text-white hover:bg-choco-dark disabled:opacity-60">Kembalikan</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {editing && (
        <form onSubmit={submit} className="grid gap-4 rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-6 md:grid-cols-2">
          <h2 className="font-headline text-2xl text-neutral-dark md:col-span-2">{editing.id ? `Edit: ${editing.name}` : 'Produk Baru'}</h2>
          <label className="text-sm font-semibold text-neutral-dark">Nama<input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Harga (Rp)<input type="number" min="1000" step="500" value={editing.price} onChange={(e) => setEditing({ ...editing, price: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark">Kategori
            <select value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} className={`${inputClass} mt-1`}>
              {categoryOptions.map((c) => <option key={c} value={c}>{categoryLabel(c)}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-neutral-dark">Gambar
            <select value={editing.image} onChange={(e) => setEditing({ ...editing, image: e.target.value })} className={`${inputClass} mt-1`}>
              {[...new Set([...IMAGE_OPTIONS, editing.image])].map((src) => <option key={src} value={src}>{src.split('/').pop()}</option>)}
            </select>
          </label>
          <label className="text-sm font-semibold text-neutral-dark">Stok (kosongkan kalau tidak dibatasi)<input type="number" min="0" value={editing.stock ?? ''} onChange={(e) => setEditing({ ...editing, stock: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <label className="text-sm font-semibold text-neutral-dark md:col-span-2">Deskripsi<textarea rows={3} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className={`${inputClass} mt-1`} /></label>
          <div className="flex items-center gap-4 md:col-span-2">
            <img src={editing.image} alt="" className="size-16 rounded-[10px] object-cover" />
            {error && <p role="alert" className="text-sm text-accent-red">{error}</p>}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={() => setEditing(null)} className="rounded-full border border-neutral-dark/25 px-5 py-2.5 text-sm font-semibold">Batal</button>
              <button type="submit" disabled={isSaving} className="rounded-full bg-neutral-dark px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-dark disabled:opacity-60">{isSaving ? 'Menyimpan...' : 'Simpan'}</button>
            </div>
          </div>
        </form>
      )}

      <div className="overflow-x-auto rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8]">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-neutral-dark/10 text-xs uppercase tracking-wider text-neutral-dark/55">
            <tr><th className="p-4">Produk</th><th className="p-4">Kategori</th><th className="p-4">Harga</th><th className="p-4 text-right">Aksi</th></tr>
          </thead>
          <tbody className="divide-y divide-neutral-dark/10">
            {products.map((p) => (
              <tr key={p.id}>
                <td className="p-4">
                  <div className="flex items-center gap-3">
                    <img src={p.image} alt="" className="size-11 rounded-[8px] object-cover" />
                    <span className="font-semibold text-neutral-dark">{p.name}</span>
                    {p.stock === 0 && <span className="rounded-full bg-accent-red/10 px-2 py-0.5 text-xs font-semibold text-accent-red">Habis</span>}
                    {p.stock > 0 && <span className="text-xs text-neutral-dark/55">Stok {p.stock}</span>}
                  </div>
                </td>
                <td className="p-4 text-neutral-dark/70">{categoryLabel(p.category)}</td>
                <td className="p-4 font-semibold text-accent-dark">{formatRupiah(p.price)}</td>
                <td className="p-4">
                  <div className="flex justify-end gap-2">
                    {confirmDelete === p.id ? (
                      <>
                        <button type="button" disabled={isSaving} onClick={() => remove(p)} className="rounded-full bg-accent-red px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">Ya, hapus</button>
                        <button type="button" onClick={() => setConfirmDelete(null)} className="rounded-full border border-neutral-dark/25 px-3 py-1.5 text-xs font-semibold">Batal</button>
                      </>
                    ) : (
                      <>
                        <button type="button" onClick={() => openForm(p)} aria-label={`Edit ${p.name}`} className="grid size-9 place-items-center rounded-full text-neutral-dark/60 hover:bg-neutral-dark/5 hover:text-neutral-dark"><Icon name="edit" className="size-4" /></button>
                        <button type="button" onClick={() => setConfirmDelete(p.id)} aria-label={`Hapus ${p.name}`} className="grid size-9 place-items-center rounded-full text-neutral-dark/60 hover:bg-accent-red/10 hover:text-accent-red"><Icon name="trash" className="size-4" /></button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// Tombol filter berbentuk pil, dipakai di tab Ringkasan dan tab Pesanan.
function FilterButton({ active, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={`rounded-full px-4 py-2 text-xs font-semibold transition ${active ? 'bg-neutral-dark text-white' : 'bg-white text-neutral-dark hover:bg-white/70'}`}>
      {children}
    </button>
  )
}

// Filter di tab Pesanan. code dikirim ke server ('' untuk semua). "Perlu diproses" hanya berisi
// COD baru dan pesanan online yang sudah lunas, berbeda dari "Menunggu Konfirmasi" yang juga berisi
// pesanan online yang belum dibayar.
const ORDER_FILTERS = [
  { code: '', label: 'Semua' },
  { code: 'perlu-diproses', label: 'Perlu diproses' },
  // Pesanan batal yang uangnya belum dikembalikan ke pembeli.
  { code: 'perlu-refund', label: 'Perlu refund' },
  ...ORDER_STATUSES.map((text) => ({ code: getFulfillmentCode(text), label: text })),
]

// Tab Pesanan. Pesanan diambil per halaman (20 pesanan), lalu disaring dan dicari di server.
function OrderManager({ initialFilter, reloadKey }) {
  const { loadAdminOrders, updateOrderStatus, markRefunded, showToast } = useShop()
  // Filter yang sedang dipilih, berupa code dari ORDER_FILTERS. Awalnya dari AdminPage
  // (tab ini dibuat ulang setiap kali dibuka, jadi initialFilter selalu terbaca).
  const [filter, setFilter] = useState(initialFilter)
  // Isi kotak pencarian, berubah setiap kali admin mengetik.
  const [searchText, setSearchText] = useState('')
  // Pencarian yang dikirim ke server. Diisi 300 ms setelah admin berhenti mengetik,
  // supaya server tidak ditanya di setiap huruf.
  const [search, setSearch] = useState('')
  // Halaman yang sedang dibuka, mulai dari 1.
  const [page, setPage] = useState(1)
  // Jawaban server untuk halaman ini: { orders, page, totalPages, counts }. null selama belum datang.
  const [result, setResult] = useState(null)
  // Pesan error kalau pesanan gagal diambil. '' artinya tidak ada.
  const [error, setError] = useState('')
  // Angka yang dinaikkan setelah status diubah, supaya halaman ini diambil ulang.
  const [refreshKey, setRefreshKey] = useState(0)
  // Nomor pesanan yang detailnya sedang terbuka. null artinya tidak ada.
  const [open, setOpen] = useState(null)
  // Nomor pesanan yang statusnya sedang disimpan. null artinya tidak ada.
  const [savingId, setSavingId] = useState(null)

  // Kapan jalan: setiap kali isi kotak pencarian berubah. Timer lama dibatalkan kalau admin masih mengetik.
  // Pencarian baru selalu kembali ke halaman 1.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchText.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchText])

  // Kapan jalan: saat tab dibuka, dan setiap kali filter, pencarian, halaman, refreshKey, atau reloadKey berubah.
  // ignore mencegah jawaban halaman lama menimpa halaman baru kalau admin cepat berpindah halaman.
  useEffect(() => {
    let ignore = false
    const load = async () => {
      const response = await loadAdminOrders(filter, search, page)
      if (ignore) return
      // Halaman bisa jadi kosong kalau pesanan terakhirnya baru pindah status. Pindah ke halaman terakhir yang ada.
      if (response.ok && response.data.page > response.data.totalPages) {
        setPage(response.data.totalPages)
        return
      }
      if (response.ok) setResult(response.data)
      setError(response.ok ? '' : response.message)
    }
    load()
    return () => { ignore = true }
  }, [filter, search, page, refreshKey, reloadKey, loadAdminOrders])

  // Pindah halaman lewat tombol di bawah daftar, lalu kembali ke atas supaya pesanan pertama langsung terlihat.
  const goToPage = (number) => {
    setPage(number)
    window.scrollTo({ top: 0 })
  }

  // Ganti filter selalu kembali ke halaman 1, karena jumlah halamannya berbeda.
  const chooseFilter = (status) => {
    setFilter(status)
    setPage(1)
  }

  // Status disimpan ke database, lalu halaman diambil ulang. Kalau server menolak,
  // pilihan di layar kembali ke status lama, karena select memakai o.status yang tidak berubah.
  const changeStatus = async (order, status) => {
    setSavingId(order.id)
    const response = await updateOrderStatus(order.id, status)
    setSavingId(null)
    showToast(response.ok ? `${order.id}: ${status}` : response.message)
    if (response.ok) setRefreshKey((key) => key + 1)
  }

  // Kotak pencarian selalu tampil, juga saat memuat atau error, supaya teks yang sedang diketik tidak hilang.
  // Dipanggil setelah admin mengembalikan uang pembeli, misalnya lewat transfer.
  const confirmRefund = async (order) => {
    if (!window.confirm(`Uang ${formatRupiah(order.total)} untuk ${order.id} sudah dikembalikan ke pembeli?`)) return
    setSavingId(order.id)
    const response = await markRefunded(order.id)
    setSavingId(null)
    showToast(response.ok ? `${order.id}: refund dicatat` : response.message)
    if (response.ok) setRefreshKey((key) => key + 1)
  }

  const searchBox = (
    <input
      type="search"
      value={searchText}
      onChange={(event) => setSearchText(event.target.value)}
      maxLength={100}
      placeholder="Cari nomor pesanan, nama, HP, atau email"
      aria-label="Cari pesanan"
      className="w-full rounded-full border border-neutral-dark/20 bg-white px-5 py-2.5 text-sm text-neutral-dark outline-none focus:border-primary sm:max-w-md"
    />
  )

  if (error) return <div className="flex flex-col gap-5">{searchBox}<LoadError message={error} /></div>
  if (!result) return <div className="flex flex-col gap-5">{searchBox}<p className="text-neutral-dark/60">Memuat pesanan...</p></div>

  const shown = result.orders
  // Jumlah per filter dari server, sesuai pencarian. Kunci 'semua' untuk filter Semua.
  const countFor = (code) => result.counts[code === '' ? 'semua' : code] ?? 0

  return (
    <div className="flex flex-col gap-5">
      {searchBox}
      <div className="flex flex-wrap gap-2">
        {ORDER_FILTERS.map((item) => (
          <FilterButton key={item.code} active={filter === item.code} onClick={() => chooseFilter(item.code)}>
            {item.label} ({countFor(item.code)})
          </FilterButton>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8] p-10 text-center text-neutral-dark/60">{search ? `Tidak ada pesanan yang cocok dengan "${search}".` : 'Tidak ada pesanan.'}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((o) => (
            <li key={o.id} className="rounded-[20px] border border-neutral-dark/10 bg-[#FFFDF8]">
              <div className="flex flex-wrap items-center gap-4 p-5">
                <button type="button" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id} className="min-w-0 flex-1 text-left">
                  <p className="font-semibold text-neutral-dark">{o.id} · {o.customer.name}</p>
                  <p className="text-xs text-neutral-dark/55">{formatTanggal(o.createdAt)} · {o.items.length} jenis donat · {o.delivery === 'antar' ? 'Diantar' : 'Ambil di toko'}</p>
                </button>
                {/* Status bayar ditampilkan di luar detail, karena pesanan online yang belum lunas tidak bisa diproses. */}
                <StatusBadge status={o.payment === 'cod' ? 'COD' : PAYMENT_STATUS_TEXT[o.paymentStatus]} />
                {o.refundStatus && <StatusBadge status={REFUND_TEXT[o.refundStatus]} />}
                {o.refundStatus === 'perlu' && (
                  <button type="button" disabled={savingId === o.id} onClick={() => confirmRefund(o)} className="rounded-full border border-neutral-dark/25 bg-white px-3 py-2 text-xs font-semibold text-neutral-dark hover:bg-white/70 disabled:opacity-60">
                    Tandai sudah refund
                  </button>
                )}
                <strong className="text-accent-dark">{formatRupiah(o.total)}</strong>
                <label className="sr-only" htmlFor={`status-${o.id}`}>Status {o.id}</label>
                {/* Pesanan batal dikunci, karena server menolak menghidupkannya lagi. */}
                <select id={`status-${o.id}`} value={o.status} disabled={savingId === o.id || o.status === 'Dibatalkan'} onChange={(e) => changeStatus(o, e.target.value)} className="rounded-full border border-neutral-dark/20 bg-cream-deep px-3 py-2 text-xs font-semibold text-neutral-dark disabled:opacity-60">
                  {ORDER_STATUSES.map((s) => <option key={s}>{s}</option>)}
                </select>
              </div>
              {open === o.id && (
                <div className="grid gap-4 border-t border-neutral-dark/10 p-5 text-sm md:grid-cols-2">
                  <ul className="flex flex-col gap-1.5">
                    {o.items.map((i) => <li key={i.id} className="flex justify-between gap-3"><span>{i.qty}× {i.name}</span><span className="font-semibold">{formatRupiah(i.price * i.qty)}</span></li>)}
                    {o.discount > 0 && <li className="flex justify-between text-[#4E7A3A]"><span>Diskon {o.voucherCode}</span><span>− {formatRupiah(o.discount)}</span></li>}
                  </ul>
                  <dl className="flex flex-col gap-1.5 text-neutral-dark/75">
                    <div><dt className="inline font-semibold text-neutral-dark">HP: </dt><dd className="inline">{o.customer.phone}</dd></div>
                    {o.delivery === 'antar' && <div><dt className="inline font-semibold text-neutral-dark">Alamat: </dt><dd className="inline">{o.customer.address}</dd></div>}
                    <div><dt className="inline font-semibold text-neutral-dark">Bayar: </dt><dd className="inline"><span className="uppercase">{o.payment}</span>{o.payment !== 'cod' && ` · ${PAYMENT_STATUS_TEXT[o.paymentStatus] ?? o.paymentStatus}`}</dd></div>
                    {o.customer.note && <div><dt className="inline font-semibold text-neutral-dark">Catatan: </dt><dd className="inline">{o.customer.note}</dd></div>}
                    {o.refundedAt && <div><dt className="inline font-semibold text-neutral-dark">Refund: </dt><dd className="inline">{formatTanggal(o.refundedAt)}</dd></div>}
                    <div><dt className="inline font-semibold text-neutral-dark">Akun: </dt><dd className="inline">{o.userEmail ?? 'Tanpa akun (pesanan lama)'}</dd></div>
                  </dl>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {result.totalPages > 1 && (
        <nav className="flex items-center justify-center gap-3 text-sm" aria-label="Halaman pesanan">
          <button type="button" onClick={() => goToPage(page - 1)} disabled={page <= 1} className="rounded-full border border-neutral-dark/25 bg-white px-4 py-2 font-semibold text-neutral-dark disabled:opacity-40">← Sebelumnya</button>
          <span className="text-neutral-dark/70">Halaman {result.page} dari {result.totalPages}</span>
          <button type="button" onClick={() => goToPage(page + 1)} disabled={page >= result.totalPages} className="rounded-full border border-neutral-dark/25 bg-white px-4 py-2 font-semibold text-neutral-dark disabled:opacity-40">Berikutnya →</button>
        </nav>
      )}
    </div>
  )
}
