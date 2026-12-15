-- Menambah kolom pembayaran ke tabel orders.
-- Hanya untuk database LAMA yang dibuat sebelum ada fitur pembayaran. Jalankan SEKALI:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-payment.sql
-- Database baru tidak perlu ini, karena schema.sql sudah berisi kolom yang sama.
-- Pesanan lama tidak berubah: kolom barunya kosong (NULL).

BEGIN;

-- Nomor pembayaran dari payment gateway, dipakai untuk menanyakan statusnya.
ALTER TABLE orders ADD COLUMN payment_id TEXT;
-- Alamat halaman pembayaran yang dibuka pembeli.
ALTER TABLE orders ADD COLUMN payment_url TEXT;
-- Cara bayar yang akhirnya dipakai, contoh: BCA atau QRIS.
ALTER TABLE orders ADD COLUMN payment_type TEXT;
-- Waktu pembayaran berhasil.
ALTER TABLE orders ADD COLUMN paid_at TIMESTAMPTZ;

-- Database menolak status lain, misalnya kalau ada salah ketik di kode.
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending', 'paid', 'expired', 'failed'));

COMMIT;
