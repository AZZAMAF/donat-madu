-- Menambah dua kolom yang dipakai dashboard admin ke database yang sudah ada.
-- Jalankan SEKALI kalau database kamu dibuat sebelum dashboard admin tersambung ke database:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-admin.sql
-- Database baru tidak perlu file ini, karena kolomnya sudah ada di schema.sql.

BEGIN;

-- Status pesanan yang diatur admin: menunggu (konfirmasi), diproses, dikirim, selesai, dibatalkan.
-- Terpisah dari kolom status, karena kolom status adalah status pembayaran.
ALTER TABLE orders
  ADD COLUMN fulfillment_status TEXT NOT NULL DEFAULT 'menunggu'
  CHECK (fulfillment_status IN ('menunggu', 'diproses', 'dikirim', 'selesai', 'dibatalkan'));

-- Pesanan yang sudah dibatalkan pembeli ikut tercatat dibatalkan di kolom baru.
UPDATE orders SET fulfillment_status = 'dibatalkan' WHERE status = 'cancelled';

-- false artinya produk sudah dihapus admin. Barisnya tidak dihapus sungguhan,
-- karena order_items pesanan lama masih menunjuk ke produk ini.
ALTER TABLE menu_items ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;

COMMIT;
