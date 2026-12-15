import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Efek "muncul pelan" saat elemen ber-atribut data-reveal masuk layar.
// - Kartu yang bersebelahan muncul bergantian (stagger) lewat --reveal-delay.
// - Elemen yang baru dirender (menu selesai dimuat, ganti filter) ikut dipantau.
// - Setelah tampil, atribut dilepas supaya efek hover kartu kembali normal.
export default function ScrollReveal() {
  const { pathname } = useLocation()

  // Kapan jalan: setelah tampilan pertama, lalu setiap pindah halaman.
  // Arti [pathname]: pengamat dipasang ulang karena elemen di halaman baru berbeda.
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce || !('IntersectionObserver' in window)) {
      document.querySelectorAll('[data-reveal]').forEach((el) => el.removeAttribute('data-reveal'))
      return undefined
    }

    const show = (el) => {
      el.classList.add('is-visible')
      const delay = parseInt(el.style.getPropertyValue('--reveal-delay'), 10) || 0
      setTimeout(() => {
        el.removeAttribute('data-reveal')
        el.classList.remove('is-visible')
        el.style.removeProperty('--reveal-delay')
      }, 700 + delay)
    }

    // Elemen yang masuk layar bersamaan (satu baris kartu) muncul bergantian dari kiri ke kanan.
    // Elemen yang masuk sendirian langsung tampil tanpa jeda.
    const io = new IntersectionObserver(
      (entries) => {
        const entering = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left)
        entering.forEach((entry, i) => {
          io.unobserve(entry.target)
          entry.target.style.setProperty('--reveal-delay', `${Math.min(i, 5) * 70}ms`)
          show(entry.target)
        })
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.15 },
    )

    // Penanda disimpan per efek (WeakSet), bukan sebagai atribut di DOM. Kalau pakai atribut,
    // React StrictMode di mode dev menjalankan efek dua kali → elemen sudah "ditandai" oleh
    // efek pertama yang sudah dibersihkan, sehingga tidak pernah diamati dan kartu hilang.
    const watched = new WeakSet()
    const watch = (root) => {
      root.querySelectorAll('[data-reveal]').forEach((el) => {
        if (watched.has(el)) return
        watched.add(el)
        io.observe(el)
      })
    }

    watch(document)
    const mo = new MutationObserver(() => watch(document))
    mo.observe(document.body, { childList: true, subtree: true })

    // Pengaman: apa pun yang terjadi, jangan biarkan konten tersembunyi selamanya.
    const safety = setTimeout(() => {
      document.querySelectorAll('[data-reveal]').forEach((el) => {
        const r = el.getBoundingClientRect()
        if (r.top < window.innerHeight && r.bottom > 0) show(el)
      })
    }, 1500)

    return () => {
      clearTimeout(safety)
      io.disconnect()
      mo.disconnect()
    }
  }, [pathname])

  return null
}
