# Deploy Madu Donut

Panduan menaruh website di server sendiri (VPS) supaya bisa dibuka dari internet dengan domain dan HTTPS.
Website dan API berjalan di satu alamat: server Express juga mengirim file website hasil build.

## Yang dibutuhkan

- VPS Linux (Ubuntu 24.04, RAM minimal 1 GB) dengan Docker dan Docker Compose. Cara pasang Docker: https://docs.docker.com/engine/install/ubuntu/
- Domain, contoh `madudonut.example.com`. Buat record DNS `A` yang menunjuk ke IP VPS.

## 1. Ambil kode dan isi pengaturan

```bash
git clone https://github.com/AZZAMAF/donat-madu.git
cd donat-madu
cp .env.production.example .env.production
nano .env.production
```

Ganti semua nilai `GANTI_...` dan alamat `madudonut.example.com` dengan domain kamu. `CLIENT_URL` dan `BETTER_AUTH_URL` harus sama persis, memakai `https://`, tanpa garis miring di akhir.
`.env.production` berisi password, jadi jangan dimasukkan ke git (sudah diabaikan lewat `.gitignore`).

## 2. Nyalakan

```bash
docker compose --env-file .env.production up -d --build
docker compose --env-file .env.production logs -f app
```

Saat menyala, `node migrate.js` menyiapkan database lebih dulu: database kosong diisi semua tabel, menu awal, dan voucher bawaan. Database lama hanya ditambah yang belum ada, jadi aman diulang setiap deploy.
Tunggu sampai log menulis `Server jalan di http://localhost:3001`.

Buat akun admin, cukup sekali:

```bash
docker compose --env-file .env.production exec app node seed-admin.js
```

## 3. HTTPS dengan Caddy

Server hanya bisa dibuka dari VPS itu sendiri (`127.0.0.1:3001`). Caddy menerima pengunjung dari internet, membuat sertifikat HTTPS otomatis, lalu meneruskannya ke server.

```bash
sudo apt install -y caddy
sudo tee /etc/caddy/Caddyfile > /dev/null <<'CADDY'
madudonut.example.com {
  reverse_proxy 127.0.0.1:3001
}
CADDY
sudo systemctl reload caddy
```

Buka `https://madudonut.example.com`. Karena ada satu proxy di depan server, `.env.production` memakai `TRUST_PROXY=1`.

## 4. Update setelah ada perubahan kode

```bash
git pull
docker compose --env-file .env.production up -d --build
```

## Cadangan database

```bash
# Simpan
docker compose --env-file .env.production exec db pg_dump -U donat_user donat_madu > cadangan-$(date +%F).sql
# Kembalikan ke database kosong
docker compose --env-file .env.production exec -T db psql -U donat_user donat_madu < cadangan-2026-12-19.sql
```

Data database ada di volume Docker `db-data`, jadi tidak hilang saat container dibuat ulang. Perintah `docker compose down -v` **menghapus** volume itu beserta semua pesanan.

## Sebelum menerima pembeli sungguhan

- Pembayaran: `PAYMENT_GATEWAY=midtrans` dan `MIDTRANS_SERVER_KEY` wajib diisi. Di Docker (production) server menolak menyala dengan pembayaran simulasi, kecuali `ALLOW_PAYMENT_SIMULATION=true`, karena di simulasi pembeli bisa menandai pesanan lunas tanpa membayar. Di dashboard Midtrans, isi Payment Notification URL dengan `https://DOMAIN_KAMU/api/payments/callback`.
- Email: isi `SMTP_*` dan `MAIL_FROM`, supaya email lupa password dan kabar pesanan benar-benar terkirim.
- Login Google (opsional): isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET`, dan daftarkan `https://DOMAIN_KAMU/api/auth/callback/google` di Google Cloud Console.

## Tanpa Docker

```bash
cd client && VITE_API_URL= npm run build
cd ../server && npm ci --omit=dev
node migrate.js
CLIENT_DIST=../client/dist node server.js
```

`VITE_API_URL=` (kosong) membuat website memanggil API di alamat yang sama. `CLIENT_DIST` membuat server ikut mengirim website.
