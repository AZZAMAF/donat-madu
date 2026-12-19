-- Menambah kolom catatan refund ke database yang sudah ada.
-- Jalankan SEKALI kalau database kamu dibuat sebelum ada catatan refund:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-refund.sql
-- Database baru tidak perlu file ini, karena kolomnya sudah ada di schema.sql.

BEGIN;

-- NULL: tidak perlu refund. 'perlu': uang belum dikembalikan. 'selesai': admin sudah mengembalikannya.
ALTER TABLE orders
  ADD COLUMN refund_status TEXT CHECK (refund_status IN ('perlu', 'selesai')),
  ADD COLUMN refunded_at TIMESTAMPTZ;

-- Pesanan online lunas yang sudah dibatalkan sebelum kolom ini ada dianggap belum direfund,
-- supaya admin mengeceknya. COD tidak ikut, karena status sebelum batalnya tidak tercatat.
UPDATE orders SET refund_status = 'perlu'
WHERE fulfillment_status = 'dibatalkan' AND status = 'paid';

COMMIT;
