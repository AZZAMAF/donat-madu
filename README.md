# Donat Madu

Brand: Donat Madu, donat homemade dengan madu asli sebagai pemanis alami.

- `client/`: frontend React (Vite)
- `server/`: backend Express + PostgreSQL

## Menjalankan project

Yang dibutuhkan: Node.js 22 dan PostgreSQL.

### 1. Siapkan database

Buat user dan database. Perintah pertama akan meminta password baru untuk `donat_user`.

```bash
sudo -u postgres createuser --pwprompt donat_user
sudo -u postgres createdb -O donat_user donat_madu_dev
```

### 2. Isi file .env

```bash
cd server
npm install
cp .env.example .env
```

Buka `server/.env`, lalu ganti `USER` dan `PASSWORD`:

```
DATABASE_URL=postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev
PORT=3001
```

File `.env` tidak ikut masuk git karena berisi password.

### 3. Buat tabel dan isi menu

Cukup sekali, dari folder `server`. Ganti alamatnya dengan isi `DATABASE_URL` kamu.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f schema.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f seed.sql
```

### 4. Jalankan server dan client

Server dan client jalan bersamaan, jadi butuh dua terminal.

```bash
# terminal 1
cd server
npm run dev      # http://localhost:3001
```

```bash
# terminal 2
cd client
npm install      # cukup sekali
npm run dev      # http://localhost:5173
```

Kalau mengubah class Tailwind, jalankan juga `npm run css` di folder `client`.

### Database untuk tes (opsional)

Supaya pesanan percobaan tidak bercampur dengan data dev, pakai database terpisah:

```bash
sudo -u postgres createdb -O donat_user donat_madu_test
```

Ulangi langkah 3 dengan nama database `donat_madu_test`, lalu jalankan server dengan alamat itu:

```bash
DATABASE_URL="postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_test" npm run dev
```

## Alur checkout

```
Klik "Pesan Sekarang"            client/src/pages/CheckoutPage.jsx   submit()
        |
        v
fetch POST /api/orders           client/src/context/ShopContext.jsx  placeOrder()
        |
        v
Route Express                    server/server.js   app.post('/api/orders')
  cek input -> ambil harga asli dari menu_items -> hitung ongkir, diskon, total
        |
        v
SQL dalam satu transaction       BEGIN -> INSERT orders -> INSERT order_items -> COMMIT
        |                        (kalau ada yang gagal: ROLLBACK, semuanya batal)
        v
Tabel orders + order_items       PostgreSQL, status 'pending'
        |
        v
Halaman "Pesanan Berhasil"       client/src/pages/OrderSuccessPage.jsx
```

## Tabel

| Tabel | Isi |
|---|---|
| `categories` | Kategori menu |
| `menu_items` | 18 donat yang dijual |
| `orders` | Satu baris per checkout. `user_id` masih NULL sampai ada login, `status` awalnya `pending` |
| `order_items` | Donat di dalam tiap pesanan |

## Endpoint

| Method | Alamat | Fungsi |
|---|---|---|
| GET | `/api/menu` | Semua kategori dan donat |
| POST | `/api/orders` | Menyimpan pesanan |
| GET | `/api/orders/:orderCode` | Satu pesanan beserta isinya |

## Komponen tugas React

| Tugas | File |
|---|---|
| Counter (`useState`) | `qty` di `client/src/pages/ProductDetailPage.jsx`, tombolnya di `client/src/components/QuantityCounter.jsx` |
| To-do list (`useState`) | `client/src/components/Wishlist.jsx` |
| Fetch data (`useEffect`) | `loadMenu` di `client/src/context/ShopContext.jsx` |

## Batasan yang perlu diketahui

Login dan halaman admin masih **simulasi** di `localStorage`, belum tersambung ke database.

- **Edit, tambah, dan hapus produk di admin hanya berlaku di browser itu.** Checkout tetap memakai harga dari database, dan produk buatan admin ditolak dengan pesan "Produk tidak tersedia".
- **Sebelum demo checkout, buka Admin > Produk, lalu klik "Reset data awal"** supaya menu yang tampil berasal dari database. Kosongkan juga keranjang yang berisi produk editan admin.
- Checkout wajib login, tapi pengecekannya hanya di frontend. Server belum mengecek login, jadi `user_id` di tabel `orders` masih NULL.
- Ubah status dan pembatalan pesanan hanya berubah di layar. Di database statusnya tetap `pending`.
- Admin hanya melihat pesanan yang dibuat di browser yang sama.
- Aturan voucher ada di `client/src/data/vouchers.js` dan `server/vouchers.js`. Kalau diubah, ubah dua-duanya.

Akun admin demo: `admin@madudonut.id` / `admin123`.

## Halaman

| # | Halaman | Route |
|---|---------|-------|
| 1 | Home (landing page) | `/` |
| 2 | Promo & Voucher (carousel) | `/promo` |
| 3 | Detail Produk | `/menu/:id` |
| 4 | Keranjang | `/keranjang` |
| 5 | Checkout | `/checkout` |
| 6 | Pesanan Berhasil (tombol kirim detail ke WhatsApp) | `/pesanan-berhasil/:orderId` |
| 7 | Wishlist | `/wishlist` |
| 8 | Login / Daftar | `/login` |
| 9 | Profil & Riwayat Pesanan | `/profil` |
| 10 | Admin Dashboard | `/admin` |

Bonus: halaman 404 untuk route yang tidak ada.

Kalau client di-deploy (Vercel/Netlify), atur rewrite semua route ke `index.html` supaya refresh di `/promo` dan lainnya tidak 404.
