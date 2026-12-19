import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import EmptyState from '../components/EmptyState'
import OrderSummary from '../components/OrderSummary'
import PageShell from '../components/PageShell'
import VoucherInput from '../components/VoucherInput'
import { useShop } from '../context/ShopContext'
import { formatRupiah } from '../utils/format'
import { calculateTotals, DELIVERY_METHODS, PAYMENT_METHODS } from '../utils/order'

const inputClass =
  'w-full rounded-[12px] border border-neutral-dark/20 bg-white px-4 py-3 text-neutral-dark outline-none transition focus:border-secondary'

export default function CheckoutPage() {
  const navigate = useNavigate()
  const { cart, user, voucherCode, placeOrder, getPaymentUrl, showToast, vouchers } = useShop()
  const savedAddresses = user?.addresses ?? []
  const mainAddress = savedAddresses.find((a) => a.isDefault)
  // Isi form. Nilai awalnya diambil dari alamat utama atau profil kalau sudah login.
  const [form, setForm] = useState({
    name: mainAddress?.recipient ?? user?.name ?? '',
    phone: mainAddress?.phone || user?.phone || '',
    address: mainAddress?.address ?? '',
    note: '',
    delivery: 'antar',
    payment: 'cod',
  })
  // Pesan error per kolom, contoh: { name: 'Nama wajib diisi.' }.
  const [errors, setErrors] = useState({})
  // true selama pesanan sedang dikirim, supaya klik dua kali tidak membuat dua pesanan.
  const [isSubmitting, setIsSubmitting] = useState(false)
  // Pesan di atas tombol kalau pesanan gagal dibuat. '' artinya tidak ada error.
  const [submitError, setSubmitError] = useState('')

  const totals = calculateTotals(cart, voucherCode, form.delivery, vouchers)

  // Keranjang sudah kosong karena pesanan berhasil dibuat, dan halaman pembayaran sedang dibuka.
  if (isSubmitting && cart.length === 0) {
    return <p className="px-6 py-24 text-center text-neutral-dark/60">Membuka pembayaran...</p>
  }

  if (cart.length === 0) {
    return (
      <PageShell title="Checkout" breadcrumb={[{ label: 'Keranjang', to: '/keranjang' }, { label: 'Checkout' }]}>
        <EmptyState title="Belum ada yang mau di-checkout" description="Tambahkan donat ke keranjang dulu, ya." />
      </PageShell>
    )
  }

  // Checkout wajib login. Dicek di halaman ini, bukan di tombolnya, supaya berlaku dari mana pun
  // pelanggan datang. ?redirect=/checkout membuat pelanggan kembali ke sini setelah masuk atau daftar.
  // replace: tombol Back tidak memantul lagi ke checkout.
  if (!user) {
    return <Navigate to="/login?redirect=/checkout" replace />
  }

  const update = (field) => (event) => {
    setForm({ ...form, [field]: event.target.value })
    if (errors[field]) setErrors({ ...errors, [field]: undefined })
    setSubmitError('')
  }

  const validate = () => {
    const next = {}
    if (form.name.trim().length < 2) next.name = 'Nama wajib diisi.'
    if (!/^(\+62|62|0)8\d{7,11}$/.test(form.phone.replace(/[\s-]/g, ''))) next.phone = 'Nomor HP tidak valid, contoh 0812xxxxxxx.'
    if (form.delivery === 'antar' && form.address.trim().length < 10) next.address = 'Alamat lengkap wajib diisi (min. 10 karakter).'
    setErrors(next)

    // Pindahkan kursor ke kolom pertama yang salah. Di HP kolomnya jauh di atas tombol,
    // jadi tanpa ini tombol terlihat seperti tidak berfungsi.
    const firstWrongField = Object.keys(next)[0]
    if (firstWrongField) {
      document.querySelector(`[name="${firstWrongField}"]`).focus()
      setSubmitError('Pesanan belum dibuat. Lengkapi dulu kolom yang bertanda merah.')
      return false
    }
    return true
  }

  // async karena harus menunggu jawaban server sebelum pindah halaman.
  const submit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return
    if (!validate()) return

    setIsSubmitting(true)
    setSubmitError('')
    const result = await placeOrder({
      items: cart,
      customer: { name: form.name.trim(), phone: form.phone.trim(), address: form.address.trim(), note: form.note.trim() },
      delivery: form.delivery,
      payment: form.payment,
      voucherCode: totals.voucher?.code ?? null,
    })

    // Pesanan gagal: tampilkan alasannya dan tetap di halaman ini.
    if (!result.ok) {
      setIsSubmitting(false)
      setSubmitError(result.message)
      return
    }

    const orderPage = `/pesanan-berhasil/${result.order.id}`

    // COD dibayar di tempat, jadi langsung ke halaman sukses.
    if (form.payment === 'cod') {
      navigate(orderPage)
      return
    }

    const payment = await getPaymentUrl(result.order.id)
    // Pembayaran gagal dibuka, tapi pesanannya sudah tersimpan.
    // Di halaman sukses ada tombol "Bayar sekarang" untuk mencoba lagi.
    if (!payment.ok) {
      showToast(payment.message)
      navigate(orderPage)
      return
    }

    // Bukan navigate(), karena alamat pembayaran gateway asli ada di website lain.
    // replace: tombol Back tidak kembali ke checkout yang keranjangnya sudah kosong.
    window.location.replace(payment.paymentUrl)
  }

  return (
    <PageShell
      title="Checkout"
      description="Isi data pengiriman, cek ringkasan, lalu buat pesananmu."
      breadcrumb={[{ label: 'Keranjang', to: '/keranjang' }, { label: 'Checkout' }]}
    >
      <form onSubmit={submit} noValidate className="grid items-start gap-8 lg:grid-cols-[1fr_400px]">
        <div className="flex flex-col gap-6">
          <fieldset className="rounded-[16px] border border-neutral-dark/10 bg-white p-6">
            <legend className="float-left mb-4 w-full font-headline text-2xl text-neutral-dark">1. Data Pemesan</legend>
            <div className="clear-both grid gap-4 sm:grid-cols-2">
              <Field label="Nama lengkap" error={errors.name}>
                <input name="name" value={form.name} onChange={update('name')} className={inputClass} autoComplete="name" />
              </Field>
              <Field label="Nomor WhatsApp" error={errors.phone}>
                <input name="phone" value={form.phone} onChange={update('phone')} className={inputClass} inputMode="tel" placeholder="0812xxxxxxx" autoComplete="tel" />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-[16px] border border-neutral-dark/10 bg-white p-6">
            <legend className="float-left mb-4 w-full font-headline text-2xl text-neutral-dark">2. Pengiriman</legend>
            <div className="clear-both grid gap-3 sm:grid-cols-2">
              {DELIVERY_METHODS.map((method) => (
                <Choice key={method.value} name="delivery" checked={form.delivery === method.value} value={method.value} onChange={update('delivery')} label={method.label} note={method.note} />
              ))}
            </div>
            {form.delivery === 'antar' && savedAddresses.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-sm font-semibold text-neutral-dark">Pilih alamat tersimpan</p>
                <div className="flex flex-wrap gap-2">
                  {savedAddresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => { setForm({ ...form, name: a.recipient, phone: a.phone || form.phone, address: a.address }); setErrors({}) }}
                      className={`rounded-full border px-4 py-2 text-sm font-semibold transition ${form.address === a.address ? 'border-secondary bg-primary/15 text-neutral-dark' : 'border-neutral-dark/20 text-neutral-dark/70 hover:border-neutral-dark/50'}`}
                    >
                      {a.label}{a.isDefault ? ' (utama)' : ''}
                    </button>
                  ))}
                  <Link to="/profil#alamat" className="rounded-full px-3 py-2 text-sm font-semibold text-accent-dark hover:underline">Kelola alamat</Link>
                </div>
              </div>
            )}
            {form.delivery === 'antar' && (
              <div className="mt-4">
                <Field label="Alamat lengkap" error={errors.address}>
                  <textarea name="address" value={form.address} onChange={update('address')} rows={3} className={inputClass} placeholder="Nama jalan, nomor rumah, kecamatan, patokan" autoComplete="street-address" />
                </Field>
              </div>
            )}
            <div className="mt-4">
              <Field label="Catatan (opsional)">
                <input value={form.note} onChange={update('note')} className={inputClass} placeholder="Contoh: tolong dibungkus kado" />
              </Field>
            </div>
          </fieldset>

          <fieldset className="rounded-[16px] border border-neutral-dark/10 bg-white p-6">
            <legend className="float-left mb-4 w-full font-headline text-2xl text-neutral-dark">3. Pembayaran</legend>
            <div className="clear-both grid gap-3 sm:grid-cols-3">
              {PAYMENT_METHODS.map((method) => (
                <Choice key={method.value} name="payment" checked={form.payment === method.value} value={method.value} onChange={update('payment')} label={method.label} />
              ))}
            </div>
          </fieldset>
        </div>

        <aside className="rounded-[16px] border border-neutral-dark/10 bg-white p-6 lg:sticky lg:top-28">
          <h2 className="mb-5 font-headline text-2xl text-neutral-dark">Ringkasan Pesanan</h2>
          <ul className="mb-5 flex flex-col gap-3 border-b border-neutral-dark/10 pb-5">
            {cart.map((item) => (
              <li key={item.id} className="flex items-center gap-3">
                <img src={item.image} alt="" className="size-12 rounded-[10px] bg-gold-pale object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-neutral-dark">{item.name}</p>
                  <p className="text-xs text-neutral-dark/60">{item.qty} × {formatRupiah(item.price)}</p>
                </div>
                <span className="text-sm font-semibold text-neutral-dark">{formatRupiah(item.price * item.qty)}</span>
              </li>
            ))}
          </ul>
          <div className="mb-5">
            <VoucherInput subtotal={totals.subtotal} />
          </div>
          <OrderSummary totals={totals} />

          {submitError && <p role="alert" className="mt-5 text-sm text-accent-red">{submitError}</p>}

          <button type="submit" className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-neutral-dark font-semibold text-white transition hover:bg-choco-dark">
            Pesan Sekarang
          </button>
        </aside>
      </form>
    </PageShell>
  )
}

function Field({ label, error, children }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-semibold text-neutral-dark">
      {label}
      {children}
      {error && <span className="text-xs font-medium text-accent-red">{error}</span>}
    </label>
  )
}

function Choice({ name, value, checked, onChange, label, note }) {
  return (
    <label className={`flex cursor-pointer items-start gap-3 rounded-[12px] border p-4 transition ${checked ? 'border-secondary bg-primary/10' : 'border-neutral-dark/15 hover:border-neutral-dark/40'}`}>
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="mt-1 accent-[#C97F0D]" />
      <span>
        <span className="block font-semibold text-neutral-dark">{label}</span>
        {note && <span className="text-xs text-neutral-dark/60">{note}</span>}
      </span>
    </label>
  )
}
