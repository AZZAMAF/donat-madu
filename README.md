<div align="center">

# 🍩 Madu Donut

**Donat homemade dengan madu asli sebagai pemanis alami.**
Toko online sederhana: pilih donat, masukkan keranjang, lalu pesanan langsung terkirim ke WhatsApp penjual.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38BDF8?logo=tailwindcss&logoColor=white)
![React Router](https://img.shields.io/badge/React_Router-7-CA4245?logo=reactrouter&logoColor=white)

<img src="docs/screenshots/beranda.jpg" alt="Halaman beranda Madu Donut" width="900" />

</div>

---

## ✨ Fitur Utama

| | Fitur | Keterangan |
|---|---|---|
| 🛒 | **Keranjang** | Tambah, ubah jumlah, dan hapus donat. Isi keranjang tetap ada walau browser di-refresh. |
| 💬 | **Checkout ke WhatsApp** | Pesanan otomatis jadi pesan WhatsApp yang rapi, tinggal kirim ke penjual. |
| 🏷️ | **Promo & Voucher** | Carousel promo yang bergeser pelan, plus kode voucher yang bisa dipakai saat checkout. |
| ❤️ | **Wishlist** | Simpan donat favorit dan beri catatan rasa. |
| 📦 | **Riwayat & Batal Pesanan** | Lihat status pesanan, dan batalkan selama belum dikonfirmasi. |
| 🛠️ | **Admin Dashboard** | Ringkasan penjualan, tambah/edit/hapus produk, dan ubah status pesanan. |
| 📱 | **Responsif & Animasi** | Nyaman di HP maupun laptop, dengan animasi halus saat halaman di-scroll. |

---

## 🧭 Alur Pemesanan

```mermaid
flowchart LR
    A[🏠 Beranda] --> B[🍩 Detail Produk]
    B --> C[🛒 Keranjang]
    C --> D[📝 Checkout]
    D -->|kirim pesan| E[💬 WhatsApp Penjual]
    D --> F[✅ Pesanan Berhasil]
    F --> G[👤 Profil & Riwayat]
    H[🛠️ Admin] -->|ubah status| G
```

1. Pembeli memilih donat di **Beranda**, lalu membuka **Detail Produk**.
2. Donat dimasukkan ke **Keranjang**.
3. Di **Checkout**, pembeli mengisi data dan memakai voucher.
4. Pesanan terkirim ke **WhatsApp** penjual dan muncul halaman **Pesanan Berhasil**.
5. **Admin** mengubah status pesanan (Menunggu → Diproses → Dikirim → Selesai), dan pembeli bisa memantaunya di **Profil**.

---

## 📸 Tampilan

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/menu.jpg" alt="Menu" /><p align="center"><b>Menu</b>: filter per kategori</p></td>
    <td width="50%"><img src="docs/screenshots/detail.jpg" alt="Detail produk" /><p align="center"><b>Detail Produk</b></p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/keranjang.jpg" alt="Keranjang" /><p align="center"><b>Keranjang</b></p></td>
    <td><img src="docs/screenshots/checkout.jpg" alt="Checkout" /><p align="center"><b>Checkout</b>: kirim ke WhatsApp</p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/pesanan-berhasil.jpg" alt="Pesanan berhasil" /><p align="center"><b>Pesanan Berhasil</b></p></td>
    <td><img src="docs/screenshots/profil.jpg" alt="Profil dan riwayat" /><p align="center"><b>Profil & Riwayat Pesanan</b></p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/promo.jpg" alt="Promo dan voucher" /><p align="center"><b>Promo & Voucher</b></p></td>
    <td><img src="docs/screenshots/login.jpg" alt="Login" /><p align="center"><b>Login / Daftar</b></p></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/admin.jpg" alt="Admin dashboard" /><p align="center"><b>Admin Dashboard</b></p></td>
    <td align="center"><img src="docs/screenshots/hp.jpg" alt="Tampilan HP" width="200" /><p align="center"><b>Tampilan di HP</b></p></td>
  </tr>
</table>

---

## 🗺️ Daftar Halaman

| # | Halaman | Route |
|---|---|---|
| 1 | Beranda | `/` |
| 2 | Promo & Voucher | `/promo` |
| 3 | Detail Produk | `/menu/:id` |
| 4 | Keranjang | `/keranjang` |
| 5 | Checkout | `/checkout` |
| 6 | Pesanan Berhasil | `/pesanan-berhasil/:orderId` |
| 7 | Wishlist | `/wishlist` |
| 8 | Login / Daftar | `/login` |
| 9 | Profil & Riwayat | `/profil` |
| 10 | Admin Dashboard | `/admin` |
| + | Halaman 404 | route lain |

---

## ⚙️ Cara Kerja

- **React Router** mengatur perpindahan halaman tanpa reload.
- **ShopContext** (`src/context/ShopContext.jsx`) menjadi pusat data: keranjang, wishlist, akun, pesanan, dan produk. Semua halaman membaca data dari tempat yang sama.
- **localStorage** dipakai sebagai pengganti database, jadi data tidak hilang saat refresh.
- **`public/menu.json`** berisi 18 menu awal. Kalau admin mengubah produk, daftar baru disimpan di localStorage dan dipakai menggantikan `menu.json` (tombol *Reset data awal* mengembalikannya).

```
src/
├── components/   # Header, Footer, MenuCard, Hero, dll.
├── context/      # ShopContext: pusat data toko
├── data/         # teks halaman, akun demo, kunci penyimpanan
├── hooks/        # useLocalStorage
├── layouts/      # MainLayout (header + footer)
├── pages/        # 10 halaman + 404
└── utils/        # format harga, kategori, pesanan
```

---

## 🚀 Menjalankan di Laptop

```bash
npm install
npm run css     # terminal 1: Tailwind (biarkan jalan)
npm run dev     # terminal 2: buka http://localhost:5173
```

Build produksi: `npm run build`

### Akun demo

| Peran | Email | Password |
|---|---|---|
| Admin | `admin@madudonut.id` | `admin123` |
| Pelanggan | `pelanggan@madudonut.id` | `demo123` |

> Login di proyek ini adalah **simulasi** untuk keperluan tugas, belum memakai server atau database sungguhan.

---

## 🔭 Pengembangan Berikutnya

- Backend dan database asli (misalnya Node.js + MySQL) supaya data bisa dipakai bersama.
- Login yang aman dengan password terenkripsi di server.
- Pembayaran online (QRIS / e-wallet).

<div align="center">

Dibuat dengan 🍯 untuk tugas mata kuliah Pemrograman Web.

</div>
