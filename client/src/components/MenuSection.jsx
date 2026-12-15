import { useState } from 'react'
import { Link } from 'react-router-dom'
import { categoryLabel } from '../utils/format'
import MenuCard from './MenuCard'
import SectionHeading from './SectionHeading'

const INITIAL_COUNT = 6

export default function MenuSection({ menus, categories, loading, error, onAddToCart }) {
  // Kategori yang sedang dipilih. 'All' artinya semua.
  const [activeCategory, setActiveCategory] = useState('All')
  // true setelah tombol "Tampilkan menu lainnya" diklik.
  const [showAll, setShowAll] = useState(false)

  const filtered = activeCategory === 'All' ? menus : menus.filter((item) => item.category === activeCategory)
  // Landing page cukup 6 kartu dulu supaya tidak jadi scroll panjang; sisanya lewat tombol.
  const visible = showAll ? filtered : filtered.slice(0, INITIAL_COUNT)
  const hiddenCount = filtered.length - visible.length

  return (
    <section id="menu-list" className="bg-cream-deep px-6 py-16 sm:px-10 md:py-24 lg:px-16">
      <div className="mx-auto max-w-[1200px]">
        <SectionHeading eyebrow="Menu Kami" title="Satu Gigitan Manis untuk Setiap Suasana" align="center" />

        {/* Filter di tengah dalam satu baris; di HP bisa digeser ke samping. */}
        <div
          role="tablist"
          aria-label="Filter menu berdasarkan kategori"
          className="-mx-6 mb-8 mt-8 flex gap-2 overflow-x-auto px-6 pb-2 sm:mx-0 sm:justify-center sm:px-0"
        >
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={activeCategory === category}
              onClick={() => {
                setActiveCategory(category)
                setShowAll(false)
              }}
              className={`h-11 shrink-0 rounded-full px-5 text-sm font-semibold transition border-2 ${activeCategory === category ? 'border-neutral-dark bg-neutral-dark text-white' : 'border-white bg-transparent text-[#7A6455] hover:bg-white hover:text-neutral-dark'}`}
            >
              {categoryLabel(category)}
            </button>
          ))}
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {loading && <p>Memuat menu...</p>}
          {error && <p>{error}</p>}
          {!loading && !error && filtered.length === 0 && (
            <p className="col-span-full py-16 text-center text-neutral-dark/60">Belum ada menu di kategori ini.</p>
          )}
          {!loading && !error && visible.map((item) => (
            <MenuCard key={item.id} item={item} onAddToCart={onAddToCart} />
          ))}
        </div>
        {!loading && !error && hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setShowAll(true)}
            className="mx-auto mt-10 flex h-12 items-center gap-2 rounded-full border border-neutral-dark/25 bg-white px-7 font-semibold text-neutral-dark transition hover:border-neutral-dark hover:bg-neutral-dark hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-dark"
          >
            Tampilkan {hiddenCount} menu lainnya
          </button>
        )}
        <Link to="/promo" className="mx-auto mt-8 flex min-h-11 w-fit items-center gap-2 border-b border-neutral-dark pb-1 font-semibold text-neutral-dark transition hover:border-accent-dark hover:text-accent-dark">Lihat Promo & Voucher Hari Ini <span aria-hidden="true">→</span></Link>
      </div>
    </section>
  )
}
