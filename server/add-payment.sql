-- Menambah kolom pembayaran ke tabel orders, dan membuat tabel fake_payments.
-- Hanya untuk database LAMA yang dibuat sebelum ada fitur pembayaran. Jalankan SEKALI:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-payment.sql
-- Database baru tidak perlu ini, karena schema.sql sudah berisi kolom dan tabel yang sama.
-- Pesanan lama tidak berubah: kolom barunya kosong (NULL).

BEGIN;

-- Nomor pembayaran dari payment gateway, dipakai untuk menanyakan statusnya.
ALTER TABLE orders ADD COLUMN payment_id TEXT;
-- Alamat halaman pembayaran yang dibuka pembeli.
ALTER TABLE orders ADD COLUMN payment_url TEXT;
-- Cara bayar yang akhirnya dipakai, contoh: transfer atau qris.
ALTER TABLE orders ADD COLUMN payment_type TEXT;
-- Waktu pembayaran berhasil.
ALTER TABLE orders ADD COLUMN paid_at TIMESTAMPTZ;

-- Database menolak status lain, misalnya kalau ada salah ketik di kode.
ALTER TABLE orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled'));

-- Data milik payment gateway SIMULASI. Sengaja terpisah dari orders,
-- karena pada gateway asli data ini ada di server milik gateway.
CREATE TABLE fake_payments (
  -- Id acak, sama dengan orders.payment_id.
  id         TEXT PRIMARY KEY,
  -- Tanpa REFERENCES, karena gateway asli juga tidak terhubung ke database toko.
  order_code TEXT NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount >= 0),
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Batas waktu membayar: 24 jam setelah dibuat.
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '24 hours'
);

COMMIT;
