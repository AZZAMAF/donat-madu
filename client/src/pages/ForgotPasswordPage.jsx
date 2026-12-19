import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useShop } from '../context/ShopContext'

const inputClass =
  'w-full rounded-[12px] border border-neutral-dark/20 bg-white px-4 py-3 text-neutral-dark outline-none transition focus:border-secondary'

// Halaman lupa password: pembeli mengisi email, lalu link reset dikirim ke email itu.
export default function ForgotPasswordPage() {
  const { lastEmail, requestPasswordReset } = useShop()
  const [email, setEmail] = useState(lastEmail)
  const [error, setError] = useState('')
  // true setelah permintaan terkirim. Pesannya sama walaupun email tidak terdaftar.
  const [isSent, setIsSent] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError('Format email tidak valid.')
    setIsSubmitting(true)
    const result = await requestPasswordReset(email)
    setIsSubmitting(false)
    if (!result.ok) return setError(result.message)
    setIsSent(true)
  }

  return (
    <section className="flex min-h-[70vh] items-center justify-center bg-bg-cream px-6 py-20">
      <div className="w-full max-w-md rounded-[20px] border border-neutral-dark/10 bg-white p-8">
        <h1 className="mb-2 font-headline text-3xl text-neutral-dark">Lupa password</h1>
        {isSent ? (
          <>
            <p role="status" className="mb-6 text-neutral-dark/70">
              Kalau {email.trim()} terdaftar, link untuk membuat password baru sudah dikirim ke email itu. Link berlaku 1 jam.
            </p>
            <Link to="/login" className="font-semibold text-secondary hover:underline">Kembali ke halaman masuk</Link>
          </>
        ) : (
          <>
            <p className="mb-6 text-neutral-dark/65">Masukkan email akunmu. Kami kirim link untuk membuat password baru.</p>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-neutral-dark">
                Email
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} autoComplete="email" />
              </label>
              {error && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{error}</p>}
              <button type="submit" disabled={isSubmitting} className="h-12 rounded-full bg-neutral-dark font-semibold text-white transition hover:bg-choco-dark disabled:opacity-60">
                {isSubmitting ? 'Mengirim...' : 'Kirim link reset'}
              </button>
            </form>
            <Link to="/login" className="mt-5 inline-block text-sm font-semibold text-neutral-dark/60 hover:text-neutral-dark">Kembali ke halaman masuk</Link>
          </>
        )}
      </div>
    </section>
  )
}
