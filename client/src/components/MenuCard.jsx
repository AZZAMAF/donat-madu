import { Link } from 'react-router-dom'
import { useShop } from '../context/ShopContext'
import { formatRupiah } from '../utils/format'
import Icon from './Icon'
import { StarDisplay } from './StarRating'

export default function MenuCard({ item, onAddToCart }) {
  const { isWishlisted, toggleWishlist } = useShop()
  const liked = isWishlisted(item.id)

  return (
    <article data-reveal className="group flex flex-col overflow-hidden rounded-[20px] bg-[#FFFDF8] shadow-[0_4px_8px_rgba(59,42,30,0.06)] transition duration-300 hover:-translate-y-1.5 hover:shadow-[0_16px_32px_rgba(59,42,30,0.14)]">
      <div className="relative h-[260px] overflow-hidden bg-gold-pale">
        <Link to={`/menu/${item.id}`} aria-label={`Lihat detail ${item.name}`}>
          <img src={item.image} alt={item.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
        </Link>
        <button
          type="button"
          onClick={() => toggleWishlist(item)}
          aria-pressed={liked}
          aria-label={liked ? `Hapus ${item.name} dari wishlist` : `Simpan ${item.name} ke wishlist`}
          className={`absolute right-4 top-4 grid size-11 place-items-center rounded-full bg-white shadow-md transition hover:scale-110 ${liked ? 'text-accent-red' : 'text-neutral-dark hover:text-accent-red'}`}
        >
          <Icon name="heart" className={`size-5 ${liked ? 'fill-current' : ''}`} />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-6">
        <h3 className="mb-2 font-headline text-2xl leading-tight text-neutral-dark">
          <Link to={`/menu/${item.id}`} className="transition hover:text-accent-dark">{item.name}</Link>
        </h3>
        {item.ratingCount > 0 && (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-neutral-dark/60">
            <StarDisplay value={item.ratingAverage} className="size-3.5" />
            <span>{item.ratingAverage.toLocaleString('id-ID')} ({item.ratingCount})</span>
          </p>
        )}
        <p className="mb-5 text-sm leading-relaxed text-[#7A6455]">{item.description}</p>

        {/* Baris bawah: harga di kiri, aksi di kanan (seperti Figma). */}
        <div className="mt-auto flex items-center justify-between gap-3">
          <div>
            <strong className="text-lg font-bold text-neutral-dark">{formatRupiah(item.price)}</strong>
            {item.stock === 0 && <p className="text-xs font-semibold text-accent-red">Habis</p>}
            {item.stock > 0 && item.stock <= 5 && <p className="text-xs font-semibold text-accent-dark">Sisa {item.stock}</p>}
          </div>
          <div className="flex items-center gap-2">
            <Link to={`/menu/${item.id}`} className="grid h-11 place-items-center rounded-full border border-neutral-dark/15 px-4 text-sm font-semibold text-neutral-dark transition hover:border-primary hover:bg-primary/15">
              Detail
            </Link>
            <button
              type="button"
              onClick={() => onAddToCart(item)}
              disabled={item.stock === 0}
              aria-label={item.stock === 0 ? `${item.name} habis` : `Tambah ${item.name} ke keranjang`}
              className="grid size-11 disabled:cursor-not-allowed disabled:opacity-40 place-items-center rounded-full bg-primary text-neutral-dark shadow-[0_4px_12px_rgba(242,168,29,0.4)] transition hover:scale-105 hover:bg-primary-dark"
            >
              <Icon name="plus" className="size-5" />
            </button>
          </div>
        </div>
      </div>
    </article>
  )
}
