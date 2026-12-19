import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import PasswordInput from '../components/PasswordInput'
import { useShop } from '../context/ShopContext'

const inputClass =
  'w-full rounded-[12px] border border-neutral-dark/20 bg-white px-4 py-3 text-neutral-dark outline-none transition focus:border-secondary'

// Halaman yang dibuka dari link di email lupa password.
// Server mengarahkan ke sini dengan ?token=... kalau link masih berlaku, atau ?error=INVALID_TOKEN kalau tidak.
export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const token = params.get('token')
  const { resetPassword, showToast } = useShop()
  const [form, setForm] = useState({ password: '', confirm: '' })
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (isSubmitting) return
    setError('')
    if (form.password.length < 8) return setError('Password minimal 8 karakter.')
    if (form.password !== form.confirm) return setError('Konfirmasi password tidak sama.')
    setIsSubmitting(true)
    const result = await resetPassword(token, form.password)
    setIsSubmitting(false)
    if (!result.ok) return setError(result.message)
    showToast('Password baru tersimpan. Silakan masuk.')
    navigate('/login')
  }

  return (
    <section className="flex min-h-[70vh] items-center justify-center bg-bg-cream px-6 py-20">
      <div className="w-full max-w-md rounded-[20px] border border-neutral-dark/10 bg-white p-8">
        <h1 className="mb-2 font-headline text-3xl text-neutral-dark">Buat password baru</h1>
        {!token ? (
          <>
            <p role="alert" className="mb-6 text-neutral-dark/70">Link reset tidak berlaku atau sudah kedaluwarsa.</p>
            <Link to="/lupa-password" className="font-semibold text-secondary hover:underline">Minta link baru</Link>
          </>
        ) : (
          <form onSubmit={submit} noValidate className="mt-4 flex flex-col gap-4">
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-neutral-dark">
              Password baru
              <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} autoComplete="new-password" />
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-semibold text-neutral-dark">
              Ulangi password baru
              <PasswordInput value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} className={inputClass} autoComplete="new-password" />
            </label>
            {error && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{error}</p>}
            <button type="submit" disabled={isSubmitting} className="h-12 rounded-full bg-neutral-dark font-semibold text-white transition hover:bg-choco-dark disabled:opacity-60">
              {isSubmitting ? 'Menyimpan...' : 'Simpan password baru'}
            </button>
          </form>
        )}
      </div>
    </section>
  )
}
