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

Server hanya bisa dibuka dari VPS itu sendiri (`127.0.0.1:3001`). Kalau nanti memakai Cloudflare, lihat langkah 4: Caddyfile-nya diganti. Caddy menerima pengunjung dari internet, membuat sertifikat HTTPS otomatis, lalu meneruskannya ke server.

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

## 4. Cloudflare (opsional, disarankan)

Cloudflare berdiri di depan VPS: menahan serangan DDoS, menyembunyikan IP VPS, dan menyimpan file website di dekat pengunjung. Paket **Free** sudah cukup. Tidak ada kode yang perlu diubah.

1. Daftar di https://dash.cloudflare.com, pilih **Add a site**, masukkan domain, pilih paket **Free**.
2. Cloudflare memberi dua nameserver. Ganti nameserver domain di tempat kamu membelinya dengan dua nameserver itu, lalu tunggu sampai Cloudflare menulis domainnya **Active** (biasanya beberapa jam).
3. Di **DNS > Records**, buat record `A`: nama `@`, isi IP VPS, Proxy status **Proxied** (awan oranye).
4. Di **SSL/TLS > Overview**, pilih **Full (strict)**.
5. Di **SSL/TLS > Origin Server**, klik **Create Certificate** (biarkan pilihan bawaannya, berlaku 15 tahun). Simpan dua isinya di VPS sebagai `/etc/caddy/origin.pem` (certificate) dan `/etc/caddy/origin-key.pem` (private key):

   ```bash
   sudo nano /etc/caddy/origin.pem
   sudo nano /etc/caddy/origin-key.pem
   sudo chown caddy:caddy /etc/caddy/origin*.pem && sudo chmod 600 /etc/caddy/origin-key.pem
   ```

6. Ganti Caddyfile supaya memakai sertifikat itu, dan supaya Caddy meneruskan IP asli pengunjung yang dikirim Cloudflare. Daftar IP Cloudflare diambil langsung dari situs Cloudflare:

   ```bash
   CF_IPS="$(curl -s https://www.cloudflare.com/ips-v4; echo; curl -s https://www.cloudflare.com/ips-v6)"
   sudo tee /etc/caddy/Caddyfile > /dev/null <<CADDY
   {
     servers {
       trusted_proxies static $(echo $CF_IPS)
     }
   }
   madudonut.example.com {
     tls /etc/caddy/origin.pem /etc/caddy/origin-key.pem
     reverse_proxy 127.0.0.1:3001
   }
   CADDY
   sudo systemctl reload caddy
   ```

7. Di `.env.production`, ganti `TRUST_PROXY=1` menjadi `TRUST_PROXY=2` (Cloudflare dan Caddy), lalu `docker compose --env-file .env.production up -d`. Tanpa ini, batas percobaan masuk dan batas pesanan menghitung semua pengunjung sebagai satu IP Cloudflare.
8. **Tutup jalan pintas ke VPS.** Kalau IP VPS diketahui orang, Cloudflare bisa dilewati. Izinkan port 80 dan 443 hanya dari IP Cloudflare:

   ```bash
   sudo ufw default deny incoming
   sudo ufw allow OpenSSH
   for ip in $(curl -s https://www.cloudflare.com/ips-v4) $(curl -s https://www.cloudflare.com/ips-v6); do
     sudo ufw allow proto tcp from "$ip" to any port 80,443
   done
   sudo ufw enable
   ```

   Pastikan `OpenSSH` sudah diizinkan sebelum `ufw enable`, supaya koneksi SSH kamu tidak ikut terputus.

Cek: buka website, lalu di tab Network browser, header jawabannya berisi `cf-ray`. Daftar IP Cloudflare jarang berubah, tapi cek https://www.cloudflare.com/ips beberapa bulan sekali dan ulangi langkah 6 dan 8 kalau berubah.

## 5. Update setelah ada perubahan kode

```bash
git pull
docker compose --env-file .env.production up -d --build
```

## 6. Cadangan database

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
