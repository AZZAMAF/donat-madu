# Donat Madu

Brand: Donat Madu, donat homemade dengan madu asli sebagai pemanis alami.

- `client/`: frontend React (Vite)
- `server/`: backend Express + PostgreSQL


Mau menaruh website di internet (VPS, domain, HTTPS)? Lihat [DEPLOY.md](DEPLOY.md). Database bisa disiapkan dengan satu perintah: `node migrate.js` dari folder `server` (aman diulang).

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
| `CLIENT_URL` | Alamat website, tanpa garis miring di akhir. Biarkan `http://localhost:5173` kalau dijalankan di laptop |
| `BETTER_AUTH_SECRET` | Teks acak untuk menandatangani cookie login. Buat dengan `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | `http://localhost:3001` |
| `ADMIN_EMAIL` | Email akun admin |
| `ADMIN_PASSWORD` | Password akun admin, minimal 8 karakter |
| `PAYMENT_CALLBACK_TOKEN` | Teks acak untuk callback pembayaran. Buat dengan `openssl rand -hex 32` |

File `.env` tidak ikut masuk git karena berisi password dan secret.

### 3. Buat tabel, isi menu, dan buat akun admin

Cukup sekali, dari folder `server`. Ganti alamatnya dengan isi `DATABASE_URL` kamu.
Urutannya tidak boleh ditukar, karena tabel `orders` terhubung ke tabel `user` yang dibuat oleh `auth-schema.sql`.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f auth-schema.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f schema.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f seed.sql
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-indexes.sql
node seed-admin.js
```

`seed-admin.js` membuat satu akun admin dari `ADMIN_EMAIL` dan `ADMIN_PASSWORD`. Hanya cara ini yang bisa membuat admin, karena akun dari form daftar selalu menjadi `customer`.

**Database lama yang dibuat sebelum ada login** tidak perlu dibuat ulang. Tambahkan tabel login dan hubungkan `orders` ke `user`, lalu jalankan `node seed-admin.js`. Pesanan lama tetap ada dengan `user_id` NULL.

```bash
npx auth@1.7.30 migrate --config ./auth.js
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -c 'ALTER TABLE orders ADD FOREIGN KEY (user_id) REFERENCES "user" (id)'
```

**Database lama yang dibuat sebelum ada fitur pembayaran** cukup menjalankan `add-payment.sql` sekali. Pesanan lama tidak berubah.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-payment.sql
```

**Database lama yang dibuat sebelum dashboard admin tersambung ke database** cukup menjalankan `add-admin.sql` sekali. File ini menambah kolom `orders.fulfillment_status` dan `menu_items.is_active`. Pesanan lama menjadi "Menunggu Konfirmasi", kecuali yang sudah dibatalkan.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-admin.sql
```

**Database lama yang dibuat sebelum alamat disimpan di database** cukup menjalankan `add-addresses.sql` sekali. Alamat lama yang dulu tersimpan di browser tidak ikut pindah, jadi perlu disimpan ulang dari halaman profil.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-addresses.sql
```

**Database lama yang dibuat sebelum ada catatan refund** cukup menjalankan `add-refund.sql` sekali. File ini menambah kolom `orders.refund_status` dan `orders.refunded_at`. Pesanan online lunas yang sudah dibatalkan ditandai "Menunggu Refund", supaya admin mengeceknya.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-refund.sql
```

**Database lama yang dibuat sebelum hitungan batas request disimpan di database** perlu menjalankan `add-rate-limit.sql` sekali. Tanpa tabel ini, batas percobaan masuk dan daftar tidak bisa dihitung. File ini aman dijalankan berkali-kali.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-rate-limit.sql
```

**Database lama yang dibuat sebelum ada stok produk** perlu menjalankan `add-stock.sql` sekali. File ini aman dijalankan berkali-kali.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-stock.sql
```

**Semua database perlu menjalankan `add-vouchers.sql`**, termasuk database baru setelah `schema.sql`. File ini membuat tabel `vouchers` dan mengisi voucher bawaan. Aman dijalankan berkali-kali: voucher yang sudah ada tidak ditimpa.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-vouchers.sql
```

**Database lama yang dibuat sebelum keranjang tersimpan di akun** perlu menjalankan `add-saved-items.sql` sekali. File ini aman dijalankan berkali-kali.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-saved-items.sql
```

**Semua database perlu menjalankan `add-reviews.sql`**, termasuk database baru setelah `schema.sql`. File ini membuat tabel `reviews` untuk ulasan donat, dan aman dijalankan berkali-kali.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-reviews.sql
```

**Semua database** sebaiknya menjalankan `add-indexes.sql`, supaya daftar pesanan tetap cepat saat pesanannya sudah banyak. File ini aman dijalankan berkali-kali.

```bash
psql "postgresql://donat_user:PASSWORD_KAMU@localhost:5432/donat_madu_dev" -v ON_ERROR_STOP=1 -f add-indexes.sql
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

### Tes otomatis

Tes menjalankan server sungguhan di port 3099 dengan database `donat_madu_test`, lalu mengecek aturan admin, produk, status pesanan, pembayaran, alamat, data diri, dan voucher. Database tes harus sudah dibuat dan diisi (langkah di atas).

```bash
cd server
npm test
```

Cara yang lebih singkat: `scripts/cek.sh` dari folder project. Script ini hanya menampilkan ringkasan dan tes yang gagal, lalu menyimpan log lengkap di `/tmp/madu-donut-cek/`.

```bash
scripts/cek.sh                # semua tes + build client
scripts/cek.sh kedaluwarsa    # satu fitur saja (nama file di server/test tanpa .test.js)
scripts/cek.sh --list         # daftar nama tes
```

`ui-admin` menguji dashboard admin di browser sungguhan. Tes ini menyalakan Vite di port 5199 dan butuh Google Chrome atau Chromium (atur `CHROME_PATH` kalau lokasinya berbeda). Kalau browser tidak ditemukan, tes ini dilewati.

`ui-pembeli` menguji alur pembeli di browser: checkout transfer sampai lunas, checkout COD lalu dibatalkan dari profil, dan ubah data diri. Tes ini menyalakan Vite di port 5198, dengan syarat browser yang sama seperti `ui-admin`.

**Pencarian pesanan lebih cepat dengan `pg_trgm`.** `add-indexes.sql` membuat index pencarian kalau extension `pg_trgm` tersedia (paket `postgresql-contrib`, contohnya `sudo dnf install postgresql-contrib`). Tanpa paket itu, file tetap berjalan dan pencarian tetap bekerja, hanya lebih lambat saat pesanan sudah puluhan ribu.

Nama database diambil dari `DATABASE_URL` di `.env`, dengan nama database diganti menjadi `donat_madu_test`. Kalau alamatnya berbeda, isi `TEST_DATABASE_URL`. Tes menolak jalan kalau nama databasenya tidak berakhiran `_test`, karena tes membuat dan menghapus data. Yang dihapus hanya data buatan tes sendiri.

Kalau server tidak berjalan di `http://localhost:3001`, salin `client/.env.example` menjadi `client/.env` lalu isi `VITE_API_URL`.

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

## Email (lupa password, verifikasi, kabar pesanan)

Semua email dikirim lewat `server/mailer.js`. Isinya teks biasa, tanpa gambar.

- **Lupa password:** tautan "Lupa password?" di halaman masuk membuka `/lupa-password`. Link di email berlaku 1 jam, hanya bisa dipakai sekali, dan membuka `/reset-password`. Setelah password diganti, semua session lama akun itu ikut keluar. Jawaban server selalu sama, email terdaftar atau tidak, supaya orang tidak bisa mencari tahu email mana yang punya akun.
- **Verifikasi email:** link dikirim saat daftar, dan bisa dikirim ulang dari halaman profil. Akun tetap bisa dipakai sebelum diverifikasi, karena akun lama dibuat sebelum ada verifikasi.
- **Kabar pesanan** (`server/notifications.js`): pembeli dapat email saat pembayaran diterima, gagal, atau kedaluwarsa, saat admin mengubah status pesanan, saat pesanan dibatalkan admin, dan saat refund selesai. Email yang gagal terkirim hanya dicatat di terminal, jadi perubahan pesanannya tetap tersimpan.

Kalau `SMTP_HOST` di `.env` kosong, email **tidak dikirim**. Isinya dicetak di terminal server dalam baris yang diawali `[EMAIL]`, jadi link reset dan verifikasi bisa disalin dari situ saat mencoba di laptop. Untuk mengirim sungguhan, isi `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, dan `MAIL_FROM` (contoh untuk Gmail ada di `.env.example`).

## Login Google

Tombol "Lanjutkan dengan Google" di halaman masuk hanya tampil kalau `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` diisi di `server/.env`.

1. Buka [Google Cloud Console](https://console.cloud.google.com) > APIs & Services > Credentials, lalu buat **OAuth client ID** jenis "Web application".
2. Di "Authorized redirect URIs", isi `http://localhost:3001/api/auth/callback/google` (ganti dengan alamat server kalau sudah online).
3. Salin Client ID dan Client Secret ke `server/.env`, lalu restart server.

Akun baru dibuat otomatis saat pertama kali masuk dengan Google, dan emailnya langsung terverifikasi. Kalau emailnya sama dengan akun email yang sudah ada, keduanya menjadi satu akun, tapi hanya kalau email akun lama itu sudah diverifikasi. Kalau belum, login Google ditolak dan kembali ke halaman masuk. Aturan ini mencegah orang membuat akun dengan email orang lain lebih dulu, lalu ikut masuk ke akun itu saat pemiliknya login dengan Google.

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
        +-- COD ------------->   Halaman "Pesanan Berhasil"   client/src/pages/OrderSuccessPage.jsx
        |
        +-- transfer / QRIS ->   Halaman bayar, lihat "Alur pembayaran"
```

## Alur pembayaran

Ada dua payment gateway, dipilih lewat `PAYMENT_GATEWAY` di `server/.env`. `server/payment-gateway.js` memuat salah satunya:

- **Simulasi** (bawaan, `PAYMENT_GATEWAY` kosong): `server/payment-simulasi.js`. Tidak ada uang sungguhan. Dipakai di laptop dan tes otomatis.
- **Midtrans Snap** (`PAYMENT_GATEWAY=midtrans`): `server/payment-midtrans.js`. Lihat "Memakai Midtrans" di bawah.

Diagram di bawah memakai gateway simulasi. Dengan Midtrans, halaman `/bayar` diganti halaman bayar Midtrans, dan callback dikirim Midtrans sendiri.

```
Checkout dengan transfer / QRIS  client/src/pages/CheckoutPage.jsx   submit()
        |
        v
POST /api/orders/:orderCode/pay  server/server.js -> createPayment() di server/payment-simulasi.js
  jumlah diambil dari tabel orders -> simpan ke fake_payments -> kirim payment_url
        |
        v
Halaman /bayar/:paymentId        client/src/pages/PaymentPage.jsx
  "Bayar (simulasi berhasil)" / "Gagal (simulasi)" / "Batal"
        |                        (Batal: pesanan tetap pending, bisa dibayar lagi lewat "Bayar sekarang")
        v
Gateway palsu                    simulatePayment() di server/payment-simulasi.js
  ubah status di fake_payments -> kirim callback dengan token rahasia
        |
        v
POST /api/payments/callback      server/server.js
  verifyCallback(): token salah ditolak (401)
  getPaymentStatus(): status ditanyakan lagi, nomor pesanan dan jumlahnya harus cocok
  -> baru tabel orders diubah
        |
        v
Halaman "Pesanan Berhasil"       POST /api/orders/:orderCode/check-payment
                                 menampilkan status asli dari database
```

| Status di database | Tulisan di layar | Artinya |
|---|---|---|
| `pending` | Menunggu Pembayaran (COD: Menunggu Konfirmasi) | Belum dibayar |
| `paid` | Lunas | Sudah dibayar |
| `failed` | Gagal | Pembayaran gagal, tidak bisa diulang. Pesanan otomatis dibatalkan |
| `expired` | Kedaluwarsa | Tidak dibayar dalam 24 jam sejak pesanan dibuat. Pesanan otomatis dibatalkan |
| `cancelled` | Dibatalkan | Dibatalkan pembeli atau admin sebelum dibayar, link bayarnya ikut mati |

Kalau pesanan yang sudah batal atau kedaluwarsa ternyata tetap dibayar (bisa terjadi di Midtrans, lihat di bawah), callback mencatatnya "perlu refund", jadi pesanan itu muncul di filter "Perlu refund" dashboard admin.

- **Kenapa status dicek ulang setelah callback?** Isi callback bisa dipalsukan. Yang dipercaya hanya jawaban gateway saat server bertanya sendiri.
- **Kenapa membuka halaman sukses tidak membuat pesanan lunas?** Siapa pun bisa mengetik alamatnya. Statusnya selalu dibaca dari server.
- **Kenapa `fake_payments` terpisah dari `orders`?** Pada gateway asli, data pembayaran ada di server milik gateway.

### Memakai Midtrans

1. Daftar di [dashboard Midtrans](https://dashboard.midtrans.com). Untuk mencoba, pakai mode **Sandbox**: uangnya tidak sungguhan.
2. Salin **Server Key** dari Settings > Access Keys ke `server/.env`, lalu isi `PAYMENT_GATEWAY=midtrans`. Untuk toko yang sudah jalan, tambahkan `MIDTRANS_IS_PRODUCTION=true` dan pakai Server Key production.
3. Di Settings > Payment > Notification URL, isi `https://ALAMAT_SERVER/api/payments/callback`. Alamatnya harus bisa dibuka dari internet, jadi saat di laptop butuh alat seperti ngrok. Tanpa ini, pesanan tetap lunas saat pembeli kembali ke halaman pesanan, karena halaman itu menanyakan statusnya ke Midtrans.
4. Restart server. Tombol bayar sekarang membuka halaman Snap Midtrans. Pembayaran sandbox dicoba lewat [simulator Midtrans](https://simulator.sandbox.midtrans.com).

Yang perlu diketahui:

- Pilihan "Transfer" di checkout membuka virtual account bank (BCA, BNI, BRI, Permata, Mandiri). Pilihan "QRIS" membuka QRIS, GoPay, dan ShopeePay.
- Nomor pesanan dipakai sebagai `order_id` di Midtrans. Batas bayar di Snap sama dengan batas 24 jam sejak pesanan dibuat.
- Notifikasi dicek lewat `signature_key`, lalu statusnya tetap ditanyakan lagi ke API Midtrans.
- Pembayaran kartu yang ditandai `challenge` oleh Midtrans belum dianggap lunas sampai diterima di dashboard Midtrans.
- Halaman Snap yang sudah dibuka tidak bisa ditutup lewat API kalau pembeli belum memilih cara bayar. Kalau pembeli membatalkan pesanan lalu tetap membayar lewat halaman itu, pesanannya dicatat "perlu refund".
- Halaman `/bayar` dan tabel `fake_payments` hanya dipakai gateway simulasi. Saat memakai Midtrans, route simulasinya menjawab 404.
- `server/test/midtrans.test.js` mengetes semua alur ini dengan server Midtrans palsu, jadi tidak butuh akun Midtrans.

## Tabel

| Tabel | Isi |
|---|---|
| `user` | Satu baris per akun: nama, email, nomor HP, dan role (`customer` atau `admin`). Tidak ada password di sini |
| `account` | Cara masuk tiap akun. Kolom `password` berisi hash |
| `session` | Login yang sedang berlaku: token, pemilik, dan kapan berakhir. Dihapus saat logout |
| `verification` | Dibuat otomatis oleh Better Auth, tidak dipakai |
| `categories` | Kategori menu |
| `menu_items` | Donat yang dijual (18 dari `seed.sql`). Produk yang dihapus admin tidak ikut terhapus, hanya `is_active` menjadi `false`, karena pesanan lama masih menunjuk ke sana |
| `orders` | Satu baris per checkout. `user_id` berisi id pembeli (NULL untuk pesanan sebelum ada login), `status` awalnya `pending`. Kolom `payment_id`, `payment_url`, `payment_type`, dan `paid_at` berisi data pembayaran (NULL untuk COD). `fulfillment_status` adalah status yang diatur admin: `menunggu`, `diproses`, `dikirim`, `selesai`, atau `dibatalkan` |
| `order_items` | Donat di dalam tiap pesanan |
| `addresses` | Alamat tersimpan, maksimal 10 per akun. Database menolak kalau satu akun punya dua alamat utama |
| `fake_payments` | Data milik payment gateway simulasi: jumlah, status, dan batas waktu bayar (24 jam sejak pesanan dibuat) |

## Endpoint

| Method | Alamat | Fungsi |
|---|---|---|
| GET | `/api/menu` | Semua kategori dan donat |
| POST | `/api/orders` | Menyimpan pesanan. Wajib login (401 kalau belum) |
| GET | `/api/orders/:orderCode` | Satu pesanan beserta isinya. Hanya pemiliknya: 401 kalau belum login, 404 kalau milik orang lain |
| POST | `/api/orders/:orderCode/pay` | Membuat halaman pembayaran. Hanya pemiliknya, bukan untuk COD |
| POST | `/api/orders/:orderCode/check-payment` | Mengecek status pembayaran ke gateway. Hanya pemiliknya |
| GET | `/api/my-orders` | Semua pesanan milik akun yang sedang login, untuk riwayat di profil |
| POST | `/api/orders/:orderCode/cancel` | Membatalkan pesanan yang belum dibayar dan belum diproses admin. Hanya pemiliknya |
| POST | `/api/payments/callback` | Kabar dari gateway. Wajib membawa token rahasia |
| GET | `/api/payments/:paymentId` | Khusus simulasi: data halaman bayar. Hanya pemilik pesanan |
| POST | `/api/payments/:paymentId/simulate` | Khusus simulasi: tombol bayar dan gagal. Hanya pemilik pesanan |
| GET | `/api/addresses` | Alamat tersimpan milik akun yang sedang login |
| POST | `/api/addresses` | Menambah alamat. Alamat pertama otomatis menjadi alamat utama |
| PUT | `/api/addresses/:id` | Mengubah alamat. Hanya pemiliknya |
| DELETE | `/api/addresses/:id` | Menghapus alamat. Kalau alamat utama yang dihapus, alamat paling lama menjadi penggantinya |
| POST | `/api/addresses/:id/default` | Menjadikan satu alamat sebagai alamat utama |
| GET | `/api/admin/orders?status=&q=&page=` | Khusus admin: 20 pesanan per halaman, terbaru di atas. `status` (opsional) berupa `menunggu`, `diproses`, `dikirim`, `selesai`, `dibatalkan`, atau `perlu-diproses` (COD baru dan pesanan online yang sudah lunas). `q` (opsional) mencari nomor pesanan, nama pembeli, nomor HP, dan email akun. Nomor HP cocok walaupun ditulis beda, contohnya `0812...`, `+62 812...`, atau pakai tanda hubung. Jawabannya juga berisi jumlah halaman dan jumlah pesanan per status sesuai pencarian |
| GET | `/api/admin/summary?range=` | Khusus admin: pendapatan, total pesanan, dan 5 donat terlaris dalam rentang `hari-ini`, `7-hari`, `30-hari`, atau `semua` (bawaan). Rentang dihitung per hari kalender mulai pukul 00.00 WIB, jadi `7-hari` artinya hari ini ditambah 6 hari sebelumnya. Ditambah jumlah pesanan yang perlu diproses dan 5 pesanan terbaru, yang tidak ikut rentang waktu. Donat terlaris dihitung per produk, jadi produk yang diganti namanya tetap satu baris |
| PATCH | `/api/admin/orders/:orderCode/status` | Khusus admin: mengganti status pesanan. Membatalkan pesanan yang belum dibayar ikut mematikan link bayarnya |
| POST | `/api/admin/menu` | Khusus admin: menambah donat |
| PUT | `/api/admin/menu/:id` | Khusus admin: mengubah donat |
| DELETE | `/api/admin/menu/:id` | Khusus admin: menyembunyikan donat dari toko |
| POST | `/api/auth/sign-up/email` | Daftar |
| POST | `/api/auth/sign-in/email` | Masuk |
| POST | `/api/auth/sign-out` | Keluar |
| GET | `/api/auth/get-session` | Data akun yang sedang login |
| POST | `/api/auth/update-user` | Mengubah nama dan nomor HP dari halaman Data Diri. Email dan role tidak bisa diubah. Isinya dicek di `databaseHooks` di `auth.js` |

Alamat `/api/admin/...` menjawab 401 kalau belum login dan 403 kalau akunnya bukan admin. Role dicek di server, bukan hanya di halaman admin.

Alamat `/api/auth/...` disediakan Better Auth. Library ini juga punya alamat bawaan lain, misalnya ganti password, yang tidak dipakai website ini.

## Komponen tugas React

| Tugas | File |
|---|---|
| Counter (`useState`) | `qty` di `client/src/pages/ProductDetailPage.jsx`, tombolnya di `client/src/components/QuantityCounter.jsx` |
| To-do list (`useState`) | `client/src/components/Wishlist.jsx` |
| Fetch data (`useEffect`) | `loadMenu` di `client/src/context/ShopContext.jsx` |

## Batasan yang perlu diketahui

Produk, voucher, pesanan, status dari admin, alamat tersimpan, dan data diri sudah tersimpan di database.

- Keranjang dan wishlist: pengunjung yang belum masuk memakai `localStorage`. Saat masuk atau daftar, isi browser digabung ke akun (jumlah donat yang sama dijumlahkan, tabel `cart_items` dan `wishlist_items`), lalu setiap perubahan ikut disimpan ke akun. Akun yang sama di HP atau browser lain melihat isi yang sama. Setelah keluar, keranjang dan wishlist di browser dikosongkan, tapi isi akun tetap ada.
- Voucher yang dipilih masih hanya di `localStorage`.
- Ulasan donat (tabel `reviews`): pembeli yang punya pesanan **selesai** berisi donat itu bisa memberi 1 sampai 5 bintang dan komentar (boleh kosong, paling panjang 500 huruf) di halaman detail donat. Satu akun satu ulasan per donat, bisa diubah dan dihapus. Yang tampil ke pembeli lain hanya nama depan. Admin bisa menyembunyikan ulasan di tab **Ulasan**, dan ulasan tersembunyi tidak ikut rata-rata bintang. Ulasan yang diedit setelah disembunyikan tetap tersembunyi.
- Laporan penjualan: tab **Laporan** di dashboard admin menampilkan pendapatan, jumlah pesanan, donat terjual, dan rata-rata per pesanan untuk rentang tanggal (paling panjang 366 hari, jam Jakarta), plus grafik per hari, penjualan per donat, dan cara bayar. Aturan pendapatannya sama dengan tab Ringkasan: COD yang selesai dan pesanan online yang lunas. Tombol **Unduh CSV** mengunduh satu baris per pesanan untuk dibuka di Excel (`GET /api/admin/report.csv`).
- Catatan aktivitas admin (tabel `admin_logs`, `add-admin-logs.sql`, ikut dijalankan `migrate.js`): ubah status pesanan, refund, tambah/ubah/hapus/kembalikan produk dan voucher, serta sembunyikan/tampilkan ulasan dicatat bersama email admin, waktu, dan isi sebelum dan sesudahnya. Dibaca di tab **Aktivitas**. Tidak ada alamat API untuk mengubah atau menghapus catatan.
- Hapus akun: pembeli menghapus akunnya sendiri di Profil, tab **Data Diri** (`POST /api/account/delete`). Akun email wajib mengetik password; akun Google harus masuk paling lama 15 menit sebelumnya. Akun, session, alamat, keranjang, wishlist, dan ulasan ikut terhapus. Pesanan lama tetap disimpan untuk laporan dan pembukuan, tapi dilepas dari akun, dan nama, nomor HP, alamat, serta catatannya dikosongkan. Ditolak kalau masih ada pesanan yang berjalan (menunggu, diproses, dikirim), dan akun admin tidak bisa dihapus dari sini. Alamat bawaan Better Auth `/api/auth/delete-user` ditutup supaya aturan ini tidak bisa dilewati.

- Login Google dan Midtrans baru aktif kalau kuncinya diisi di `.env`. Tanpa itu, tombol Google tidak tampil dan pembayaran memakai simulasi.
- Pesanan lunas yang dibatalkan admin tetap tercatat `paid`. Uangnya dikembalikan toko di luar website, lalu admin menekan "Tandai sudah refund".
- Pesanan yang sudah dibatalkan tidak bisa diubah ke status lain lagi.
- Pesanan yang dibuat sebelum ada login tidak punya pemilik di database, jadi tidak bisa dibatalkan atau dibayar.
- Voucher disimpan di tabel `vouchers` dan diatur admin di tab **Voucher** dashboard: tambah, ubah, perpanjang, hapus, dan kembalikan. Kode voucher tidak bisa diubah atau dipakai ulang, karena pesanan lama menyimpan kodenya. Cara hitung potongan ada di `server/vouchers.js` dan `client/src/utils/order.js`, dan ongkir (`SHIPPING_FEE`) ada di `server/vouchers.js` dan `client/src/data/vouchers.js`. Kalau diubah, ubah dua-duanya. `npm test` gagal kalau hasilnya berbeda.
- Voucher hanya berlaku sampai tanggal "Berlaku sampai" (jam Jakarta), dicek di client dan server. Voucher bawaan berakhir 31 Desember 2026. Perpanjang lewat tab Voucher kalau promonya masih jalan.
- Pesanan online yang tidak dibayar dalam 24 jam sejak dibuat, atau yang pembayarannya gagal, otomatis dibatalkan. Batasnya diatur di `PAYMENT_DEADLINE_HOURS` (`server/config.js`). Pengecekannya berjalan saat server menyala, setiap 10 menit, dan saat daftar pesanan atau halaman bayar dibuka. Pesanan COD tidak ikut dibatalkan.
- Stok produk diisi admin di form produk. Kosong artinya tidak dibatasi, 0 artinya habis. Stok berkurang saat pesanan dibuat (dicek lagi di server, jadi dua pembeli tidak bisa membeli stok terakhir yang sama), dan kembali saat pesanan yang belum dikirim dibatalkan, lewat trigger `orders_return_stock` di database. Pesanan yang sudah dikirim atau selesai lalu dibatalkan tidak mengembalikan stok.
- Pesanan online baru bisa diubah ke Diproses, Dikirim, atau Selesai setelah lunas. COD bisa langsung diproses.
- "Pendapatan" di dashboard hanya menghitung pesanan online yang lunas dan COD yang sudah Selesai.
- Jumlah request dibatasi per IP: masuk dan daftar 3 kali per 10 detik (Better Auth), membuat pesanan 20 kali per 15 menit, perubahan lain 200 kali per 15 menit. Dua angka terakhir bisa diubah lewat `ORDER_RATE_LIMIT` dan `WRITE_RATE_LIMIT` di `.env` (tes otomatis menaikkannya). Hitungannya disimpan di database (tabel `rate_limits` dan `"rateLimit"`), jadi tidak ulang dari nol saat server di-restart.
- IP pengunjung dibaca dari koneksi langsung, dan header `X-Forwarded-For` dari browser diabaikan. Kalau server dipasang di belakang proxy (Nginx, hosting), isi `TRUST_PROXY` di `.env` dengan jumlah proxy-nya (biasanya `1`). Jangan isi `TRUST_PROXY` kalau server bisa diakses langsung dari internet, karena header itu bisa dipalsukan untuk mengakali batas request.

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
| 11 | Pembayaran (simulasi) | `/bayar/:paymentId` |
| 12 | Lupa Password | `/lupa-password` |
| 13 | Buat Password Baru (dari link email) | `/reset-password` |

Bonus: halaman 404 untuk route yang tidak ada.

Kalau client di-deploy (Vercel/Netlify), atur rewrite semua route ke `index.html` supaya refresh di `/promo` dan lainnya tidak 404.
