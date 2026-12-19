import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useShop } from '../context/ShopContext'
import { StarDisplay, StarPicker } from './StarRating'

// 19 Desember 2026, dari waktu ISO.
function formatDate(iso) {
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })
}

// Bagian "Ulasan Pembeli" di halaman detail donat: daftar ulasan, dan form untuk pembeli
// yang pesanannya berisi donat ini sudah selesai. Aturannya dicek lagi di server.
export default function ProductReviews({ productId }) {
  const { user, isSessionLoading, loadReviews, loadMyReview, saveMyReview, deleteMyReview, showToast } = useShop()
  // { average, count, reviews } dari server. null selama dimuat.
  const [summary, setSummary] = useState(null)
  const [loadError, setLoadError] = useState('')
  // { canReview, review } untuk akun yang masuk. null kalau belum masuk atau masih dimuat.
  const [mine, setMine] = useState(null)
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [isEditing, setIsEditing] = useState(false)
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  // Dinaikkan setelah menyimpan atau menghapus, supaya daftar dan ulasan sendiri dimuat ulang.
  const [reloadKey, setReloadKey] = useState(0)

  // Kapan jalan: saat halaman dibuka dan setiap reloadKey naik.
  useEffect(() => {
    let ignore = false
    loadReviews(productId).then((result) => {
      if (ignore) return
      if (result.ok) setSummary(result.data)
      else setLoadError(result.message || 'Gagal memuat ulasan.')
    })
    return () => {
      ignore = true
    }
  }, [productId, reloadKey, loadReviews])

  const email = user?.email ?? null
  // Kapan jalan: setelah session dibaca, saat akun berganti, dan setiap reloadKey naik.
  // loadMyReview dibuat ulang setiap render, jadi tidak dimasukkan supaya tidak fetch tanpa henti.
  useEffect(() => {
    if (isSessionLoading || !email) {
      setMine(null)
      return
    }
    let ignore = false
    loadMyReview(productId).then((result) => {
      if (ignore || !result.ok) return
      setMine(result.data)
      setRating(result.data.review?.rating ?? 0)
      setComment(result.data.review?.comment ?? '')
    })
    return () => {
      ignore = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId, email, isSessionLoading, reloadKey])

  const submit = async (event) => {
    event.preventDefault()
    if (rating < 1) return setError('Pilih 1 sampai 5 bintang.')
    setIsSaving(true)
    const result = await saveMyReview(productId, rating, comment)
    setIsSaving(false)
    if (!result.ok) return setError(result.message || 'Ulasan gagal disimpan.')
    setError('')
    setIsEditing(false)
    showToast('Ulasan tersimpan. Terima kasih!')
    setReloadKey((key) => key + 1)
  }

  const remove = async () => {
    if (!window.confirm('Hapus ulasan kamu untuk donat ini?')) return
    const result = await deleteMyReview(productId)
    if (!result.ok) return showToast(result.message || 'Ulasan gagal dihapus.')
    setRating(0)
    setComment('')
    showToast('Ulasan dihapus.')
    setReloadKey((key) => key + 1)
  }

  const myReview = mine?.review
  const showForm = mine?.canReview && (!myReview || isEditing)

  return (
    <section className="mt-20" aria-labelledby="judul-ulasan">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <h2 id="judul-ulasan" className="font-headline text-3xl text-neutral-dark">Ulasan Pembeli</h2>
        {summary && summary.count > 0 && (
          <p className="flex items-center gap-2 text-sm text-neutral-dark/70">
            <StarDisplay value={summary.average} />
            <span><strong className="text-neutral-dark">{summary.average.toLocaleString('id-ID')}</strong> dari 5 · {summary.count} ulasan</span>
          </p>
        )}
      </div>

      {/* Ulasan sendiri dan form. */}
      {!email && !isSessionLoading && (
        <p className="mb-6 rounded-[12px] bg-white px-4 py-3 text-sm text-neutral-dark/70">
          Sudah pernah beli donat ini? <Link to="/login" className="font-semibold text-accent-dark hover:underline">Masuk</Link> untuk menulis ulasan.
        </p>
      )}
      {mine && !mine.canReview && !myReview && (
        <p className="mb-6 rounded-[12px] bg-white px-4 py-3 text-sm text-neutral-dark/70">
          Ulasan bisa ditulis setelah pesanan berisi donat ini selesai.
        </p>
      )}
      {myReview && !isEditing && (
        <div className="mb-6 rounded-[16px] border border-primary/40 bg-primary/10 p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-neutral-dark">Ulasan kamu</p>
            <div className="flex gap-3 text-sm font-semibold">
              {mine.canReview && <button type="button" onClick={() => setIsEditing(true)} className="text-accent-dark hover:underline">Ubah</button>}
              <button type="button" onClick={remove} className="text-accent-red hover:underline">Hapus</button>
            </div>
          </div>
          <StarDisplay value={myReview.rating} />
          {myReview.comment && <p className="mt-2 text-neutral-dark/80">{myReview.comment}</p>}
          {myReview.hidden && <p className="mt-2 text-xs text-accent-red">Ulasan ini disembunyikan admin, jadi tidak terlihat pembeli lain.</p>}
        </div>
      )}
      {showForm && (
        <form onSubmit={submit} className="mb-8 grid gap-4 rounded-[16px] bg-white p-5" noValidate>
          <StarPicker value={rating} onChange={setRating} />
          <div>
            <label htmlFor="komentar-ulasan" className="mb-2 block text-sm font-semibold text-neutral-dark">Ceritakan rasanya (boleh kosong)</label>
            <textarea id="komentar-ulasan" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} rows={3}
              className="w-full rounded-[12px] border border-neutral-dark/20 px-4 py-3 text-neutral-dark outline-none focus:border-secondary" />
            <p className="mt-1 text-right text-xs text-neutral-dark/50">{comment.length}/500</p>
          </div>
          {error && <p role="alert" className="text-sm text-accent-red">{error}</p>}
          <div className="flex gap-3">
            <button type="submit" disabled={isSaving} className="h-11 rounded-full bg-neutral-dark px-6 font-semibold text-white transition hover:bg-choco-dark disabled:opacity-50">
              {isSaving ? 'Menyimpan...' : 'Kirim Ulasan'}
            </button>
            {isEditing && (
              <button type="button" onClick={() => { setIsEditing(false); setRating(myReview.rating); setComment(myReview.comment); setError('') }} className="h-11 rounded-full border border-neutral-dark/30 px-6 font-semibold text-neutral-dark">
                Batal
              </button>
            )}
          </div>
        </form>
      )}

      {/* Daftar ulasan. */}
      {loadError && <p className="text-sm text-accent-red">{loadError}</p>}
      {!summary && !loadError && <p className="text-sm text-neutral-dark/60">Memuat ulasan...</p>}
      {summary && summary.count === 0 && <p className="text-neutral-dark/60">Belum ada ulasan untuk donat ini.</p>}
      {summary && summary.count > 0 && (
        <ul className="grid gap-4 md:grid-cols-2">
          {summary.reviews.map((review) => (
            <li key={review.id} className="rounded-[16px] bg-white p-5">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="font-semibold text-neutral-dark">{review.name}</p>
                <p className="text-xs text-neutral-dark/50">{formatDate(review.updatedAt)}</p>
              </div>
              <span className="sr-only">{review.rating} dari 5 bintang</span>
              <StarDisplay value={review.rating} />
              {review.comment && <p className="mt-2 leading-relaxed text-neutral-dark/80">{review.comment}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
