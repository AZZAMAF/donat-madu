import { Link, useNavigate } from 'react-router-dom'
import { useShop } from '../context/ShopContext'
import { PROMO_SLIDES } from '../data/vouchers'
import { getActivePromoSlides } from '../utils/order'
import PromoCarousel from './PromoCarousel'
import SectionHeading from './SectionHeading'

// Carousel promo di landing page. Klik slide membawa ke halaman Promo yang lengkap.
export default function PromoHighlight() {
  const navigate = useNavigate()
  const { vouchers } = useShop()
  // Slide yang vouchernya sudah berakhir tidak ditampilkan.
  const slides = getActivePromoSlides(PROMO_SLIDES, vouchers)
  // Tidak ada promo yang berlaku: bagian promo di landing page disembunyikan.
  if (slides.length === 0) return null

  return (
    <section id="promo" className="bg-bg-cream px-6 pb-16 pt-14 sm:px-10 md:pb-24 md:pt-20 lg:px-16">
      <div className="mx-auto max-w-[1200px]">
        <div className="mb-8 flex flex-col items-start justify-between gap-4 md:flex-row md:items-end">
          <SectionHeading eyebrow="Promo Hari Ini" title="Lebih Manis, Lebih Hemat" />
          <Link data-reveal to="/promo" className="flex items-center gap-2 border-b border-neutral-dark pb-1 font-semibold text-neutral-dark transition hover:border-secondary hover:text-accent-dark">
            Lihat semua promo <span aria-hidden="true">→</span>
          </Link>
        </div>
        <div data-reveal>
          <PromoCarousel slides={slides} ctaLabel="Lihat Promo" onCta={(slide) => navigate(`/promo#${slide.code}`)} />
        </div>
      </div>
    </section>
  )
}
