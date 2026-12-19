import Icon from './Icon'

// Lima bintang untuk menampilkan rating. value boleh pecahan (4.6): bintang dibulatkan ke yang terdekat.
export function StarDisplay({ value, className = 'size-4' }) {
  const filled = Math.round(value)
  return (
    <span className="flex gap-0.5 text-primary" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <Icon key={i} name="star" className={`${className} ${i < filled ? 'fill-current' : 'text-neutral-dark/20'}`} />
      ))}
    </span>
  )
}

// Pilihan 1 sampai 5 bintang di form ulasan. Dibuat dari radio button, jadi bisa dipilih dengan keyboard.
export function StarPicker({ value, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-neutral-dark">Rating</legend>
      <div className="flex gap-1">
        {[1, 2, 3, 4, 5].map((star) => (
          <label key={star} className="cursor-pointer">
            <input type="radio" name="rating" value={star} checked={value === star} onChange={() => onChange(star)} className="peer sr-only" aria-label={`${star} bintang`} />
            <Icon name="star" className={`size-8 rounded transition peer-focus-visible:ring-2 peer-focus-visible:ring-secondary ${star <= value ? 'fill-current text-primary' : 'text-neutral-dark/25 hover:text-primary/60'}`} />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
