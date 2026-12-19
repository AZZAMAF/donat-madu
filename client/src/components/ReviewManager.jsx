import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useShop } from '../context/ShopContext'
import { formatTanggal } from '../utils/format'
import { StarDisplay } from './StarRating'

// Tab Ulasan di dashboard admin: 100 ulasan terbaru. Admin bisa menyembunyikan ulasan
// (misalnya kata kasar atau iklan), lalu menampilkannya lagi. Ulasan tersembunyi tidak ikut rata-rata bintang.
export default function ReviewManager() {
  const { adminGet, setReviewHidden, showToast } = useShop()
  const [reviews, setReviews] = useState([])
  const [loadError, setLoadError] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  const load = async () => {
    const result = await adminGet('/reviews')
    if (result.ok) setReviews(result.data.reviews)
    setLoadError(result.ok ? '' : result.message)
    setIsLoading(false)
  }
  // Kapan jalan: satu kali, saat tab Ulasan dibuka.
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggle = async (review) => {
    const result = await setReviewHidden(review.id, !review.hidden)
    showToast(result.ok ? result.data.message : result.message || 'Ulasan gagal diubah.')
    if (result.ok) await load()
  }

  if (isLoading) return <p className="text-sm text-neutral-dark/60">Memuat ulasan...</p>

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-neutral-dark/70">{reviews.length} ulasan terbaru</p>
      {loadError && <p role="alert" className="rounded-[10px] bg-accent-red/10 px-4 py-2 text-sm text-accent-red">{loadError}</p>}
      {!loadError && reviews.length === 0 && <p className="text-neutral-dark/60">Belum ada ulasan.</p>}
      <ul className="grid gap-3">
        {reviews.map((review) => (
          <li key={review.id} className={`rounded-[16px] border p-5 ${review.hidden ? 'border-accent-red/30 bg-accent-red/5' : 'border-neutral-dark/10 bg-[#FFFDF8]'}`}>
            <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link to={`/menu/${review.menuItemId}`} className="font-semibold text-neutral-dark hover:text-accent-dark">{review.itemName}</Link>
                <p className="text-xs text-neutral-dark/60">{review.userName} · {review.email} · {formatTanggal(review.updatedAt)}</p>
              </div>
              <div className="flex items-center gap-3">
                {review.hidden && <span className="rounded-full bg-accent-red/10 px-3 py-1 text-xs font-semibold text-accent-red">Disembunyikan</span>}
                <button type="button" onClick={() => toggle(review)} aria-label={`${review.hidden ? 'Tampilkan' : 'Sembunyikan'} ulasan ${review.userName} untuk ${review.itemName}`}
                  className="rounded-full border border-neutral-dark/20 px-4 py-1.5 text-sm font-semibold text-neutral-dark hover:bg-neutral-dark/5">
                  {review.hidden ? 'Tampilkan' : 'Sembunyikan'}
                </button>
              </div>
            </div>
            <span className="sr-only">{review.rating} dari 5 bintang</span>
            <StarDisplay value={review.rating} />
            {review.comment && <p className="mt-2 text-sm leading-relaxed text-neutral-dark/80">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </div>
  )
}
