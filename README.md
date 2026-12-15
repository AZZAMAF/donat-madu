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

Buka `server/.env`, lalu isi semuanya:

| Nama | Isi |
|---|---|
| `DATABASE_URL` | `postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev` |
| `PORT` | `3001` |
| `BETTER_AUTH_SECRET` | Teks acak untuk menandatangani cookie login. Buat dengan `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | `http://localhost:3001` |
| `ADMIN_EMAIL` | Email akun admin |
| `ADMIN_PASSWORD` | Password akun admin, minimal 8 karakter |

File `.env` tidak ikut masuk git karena berisi password dan secret.

### 3. Buat tabel, isi menu, dan buat akun admin

Cukup sekali, dari folder `server`. Ganti alamatnya dengan isi `DATABASE_URL` kamu.
Urutannya tidak boleh ditukar, karena tabel `orders` terhubung ke tabel `user` yang dibuat oleh `auth-schema.sql`.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f auth-schema.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f schema.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f seed.sql
node seed-admin.js
```

`seed-admin.js` membuat satu akun admin dari `ADMIN_EMAIL` dan `ADMIN_PASSWORD`. Hanya cara ini yang bisa membuat admin, karena akun dari form daftar selalu menjadi `customer`.

**Database lama yang dibuat sebelum ada login** tidak perlu dibuat ulang. Tambahkan tabel login dan hubungkan `orders` ke `user`, lalu jalankan `node seed-admin.js`. Pesanan lama tetap ada dengan `user_id` NULL.

```bash
npx auth@1.7.30 migrate --config ./auth.js
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -c 'ALTER TABLE orders ADD FOREIGN KEY (user_id) REFERENCES "user" (id)'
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

Buka website lewat **http://localhost:5173**, jangan `127.0.0.1:5173`. Server hanya mengizinkan alamat `http://localhost:5173`, dan browser menganggap `localhost` dan `127.0.0.1` sebagai dua situs berbeda. Jadi lewat `127.0.0.1`, menu dan login tidak akan jalan.

Kalau mengubah class Tailwind, jalankan juga `npm run css` di folder `client`.

### Database untuk tes (opsional)

Supaya pesanan percobaan tidak bercampur dengan data dev, pakai database terpisah:

```bash
sudo -u postgres createdb -O donat_user donat_madu_test
```

Ulangi langkah 3 dengan nama database `donat_madu_test`. Untuk `seed-admin.js` dan server, tulis alamatnya di depan perintah:

```bash
DATABASE_URL="postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_test" node seed-admin.js
DATABASE_URL="postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_test" npm run dev
```

## Alur login

Login memakai library [Better Auth](https://www.better-auth.com). Semua pengaturannya ada di `server/auth.js`.

```
Form Masuk                       client/src/pages/LoginPage.jsx      submit()
        |
        v
authClient.signIn.email()        client/src/context/ShopContext.jsx  login()
        |                        (mengirim POST /api/auth/sign-in/email)
        v
Better Auth di server            server/server.js   app.all('/api/auth/*splat')
  cari user lewat email -> hash password yang diketik -> cocokkan dengan hash di tabel account
        |                        (kalau salah: 401, "Email atau password salah.")
        v
Session baru di database         tabel session: token, pemilik, dan kapan berakhir (7 hari)
        |
        v
Cookie di browser                berisi token session, disimpan dan dikirim otomatis oleh browser
        |
        v
POST /api/orders                 server/server.js   auth.api.getSession()
  baca cookie -> cari session di database -> dapat id user -> simpan ke orders.user_id
                                 (kalau tidak ada session: 401, kembali ke halaman login)
```

- **Di mana password di-hash?** Di server, oleh Better Auth, memakai algoritma scrypt. Yang tersimpan di kolom `account.password` hanya hasil hash, yang tidak bisa dibalik menjadi password asli.
- **Kenapa refresh tidak membuat logout?** Saat website dibuka, `loadSession` di `ShopContext.jsx` bertanya ke server siapa pemilik cookie itu.
- **Kenapa cookie, bukan `localStorage`?** Cookie-nya `HttpOnly`, jadi tidak bisa dibaca JavaScript. Kalau ada script jahat di halaman, token login tidak bisa dicuri lewat script itu.
- **Kenapa cookie dari port 3001 bisa dipakai di port 5173?** Browser tidak menghitung port saat menentukan situs, jadi keduanya dianggap satu situs. Server juga harus mengizinkannya lewat `credentials: true` di CORS, dan `fetch` memakai `credentials: 'include'`.

## Alur checkout

```
Klik "Pesan Sekarang"            client/src/pages/CheckoutPage.jsx   submit()
        |
        v
fetch POST /api/orders           client/src/context/ShopContext.jsx  placeOrder()
        |
        v
Route Express                    server/server.js   app.post('/api/orders')
  cek login -> cek input -> ambil harga asli dari menu_items -> hitung ongkir, diskon, total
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
| `user` | Satu baris per akun: nama, email, nomor HP, dan role (`customer` atau `admin`). Tidak ada password di sini |
| `account` | Cara masuk tiap akun. Kolom `password` berisi hash |
| `session` | Login yang sedang berlaku: token, pemilik, dan kapan berakhir. Dihapus saat logout |
| `verification` | Dibuat otomatis oleh Better Auth, tidak dipakai |
| `categories` | Kategori menu |
| `menu_items` | 18 donat yang dijual |
| `orders` | Satu baris per checkout. `user_id` berisi id pembeli (NULL untuk pesanan sebelum ada login), `status` awalnya `pending` |
| `order_items` | Donat di dalam tiap pesanan |

## Endpoint

| Method | Alamat | Fungsi |
|---|---|---|
| GET | `/api/menu` | Semua kategori dan donat |
| POST | `/api/orders` | Menyimpan pesanan. Wajib login (401 kalau belum) |
| GET | `/api/orders/:orderCode` | Satu pesanan beserta isinya. Hanya pemiliknya: 401 kalau belum login, 404 kalau milik orang lain |
| POST | `/api/auth/sign-up/email` | Daftar |
| POST | `/api/auth/sign-in/email` | Masuk |
| POST | `/api/auth/sign-out` | Keluar |
| GET | `/api/auth/get-session` | Data akun yang sedang login |

Alamat `/api/auth/...` disediakan Better Auth. Library ini juga punya alamat bawaan lain, misalnya ganti password, yang tidak dipakai website ini.

## Komponen tugas React

| Tugas | File |
|---|---|
| Counter (`useState`) | `qty` di `client/src/pages/ProductDetailPage.jsx`, tombolnya di `client/src/components/QuantityCounter.jsx` |
| To-do list (`useState`) | `client/src/components/Wishlist.jsx` |
| Fetch data (`useEffect`) | `loadMenu` di `client/src/context/ShopContext.jsx` |

## Batasan yang perlu diketahui

Login sudah asli, tapi isi dashboard admin masih **simulasi** di `localStorage`, belum tersambung ke database.

- **Edit, tambah, dan hapus produk di admin hanya berlaku di browser itu.** Checkout tetap memakai harga dari database, dan produk buatan admin ditolak dengan pesan "Produk tidak tersedia".
- **Sebelum demo checkout, buka Admin > Produk, lalu klik "Reset data awal"** supaya menu yang tampil berasal dari database. Kosongkan juga keranjang yang berisi produk editan admin.
- Alamat tersimpan dan perubahan data diri hanya ada di browser itu. Tabel `user` tidak ikut berubah.
- Riwayat pesanan di profil hanya menampilkan pesanan yang dibuat di browser yang sama.
- Belum ada lupa password, verifikasi email, dan login Google. Tombol Google hanya menampilkan pesan.
- Ubah status dan pembatalan pesanan hanya berubah di layar. Di database statusnya tetap `pending`.
- Admin hanya melihat pesanan yang dibuat di browser yang sama.
- Aturan voucher ada di `client/src/data/vouchers.js` dan `server/vouchers.js`. Kalau diubah, ubah dua-duanya.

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
