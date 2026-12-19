import { Route, Routes } from 'react-router-dom'
import { useShop } from './context/ShopContext'
import MainLayout from './layouts/MainLayout'
import AdminPage from './pages/AdminPage'
import CartPage from './pages/CartPage'
import CheckoutPage from './pages/CheckoutPage'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import HomePage from './pages/HomePage'
import LoginPage from './pages/LoginPage'
import NotFoundPage from './pages/NotFoundPage'
import OrderSuccessPage from './pages/OrderSuccessPage'
import PaymentPage from './pages/PaymentPage'
import ProductDetailPage from './pages/ProductDetailPage'
import ProfilePage from './pages/ProfilePage'
import PromoPage from './pages/PromoPage'
import ResetPasswordPage from './pages/ResetPasswordPage'
import WishlistPage from './pages/WishlistPage'

// Peta semua halaman. Header, footer, dan notifikasi ada di MainLayout
// supaya tampil sama di setiap halaman toko. Admin punya tampilan sendiri.
export default function App() {
  const { isSessionLoading, isOrdersLoading, isAddressesLoading } = useShop()

  // Halaman yang butuh data akun menunggu dulu sampai server menjawab siapa yang login.
  // Tanpa ini, orang yang sudah login akan terlempar ke halaman login setiap kali refresh.
  const loadingText = <p className="px-6 py-24 text-center text-neutral-dark/60">Memuat...</p>

  return (
    <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/promo" element={<PromoPage />} />
        <Route path="/menu/:id" element={<ProductDetailPage />} />
        <Route path="/keranjang" element={<CartPage />} />
        {/* Menunggu alamat tersimpan juga, karena form checkout diisi dari alamat utama saat pertama tampil. */}
        <Route path="/checkout" element={isSessionLoading || isAddressesLoading ? loadingText : <CheckoutPage />} />
        <Route path="/bayar/:paymentId" element={isSessionLoading ? loadingText : <PaymentPage />} />
        {/* Menunggu riwayat pesanan dari server, supaya pesanan tidak sempat tampil "tidak ditemukan" saat di-refresh. */}
        <Route path="/pesanan-berhasil/:orderId" element={isSessionLoading || isOrdersLoading ? loadingText : <OrderSuccessPage />} />
        <Route path="/wishlist" element={<WishlistPage />} />
        <Route path="/login" element={isSessionLoading ? loadingText : <LoginPage />} />
        <Route path="/lupa-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/profil" element={isSessionLoading ? loadingText : <ProfilePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
      <Route path="/admin" element={isSessionLoading ? loadingText : <AdminPage />} />
    </Routes>
  )
}
