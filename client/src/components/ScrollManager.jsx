import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// Saat pindah halaman: kalau URL punya #anchor (misal /#menu-list) gulir ke bagian itu,
// kalau tidak, kembali ke atas halaman.
// Posisi scroll diatur sendiri (bukan dipulihkan browser), dan lompat ke atas dilakukan
// instan. Kalau pakai smooth scroll, halaman "lewat" semua section saat naik sehingga
// animasi muncul (ScrollReveal) sudah habis diputar sebelum terlihat.
if ('scrollRestoration' in window.history) window.history.scrollRestoration = 'manual'

export default function ScrollManager() {
  const { pathname, hash } = useLocation()

  // Kapan jalan: setelah tampilan pertama, lalu setiap kali pathname atau hash (bagian #anchor) berubah.
  useEffect(() => {
    if (!hash) {
      window.scrollTo({ top: 0, behavior: 'instant' })
      return
    }
    let tries = 0
    const timer = setInterval(() => {
      const target = document.getElementById(decodeURIComponent(hash.slice(1)))
      tries += 1
      if (target || tries > 20) {
        clearInterval(timer)
        target?.scrollIntoView({ behavior: 'smooth' })
      }
    }, 50)
    return () => clearInterval(timer)
  }, [pathname, hash])

  return null
}
