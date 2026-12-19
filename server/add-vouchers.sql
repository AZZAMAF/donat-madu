-- Tabel voucher, supaya voucher bisa ditambah, diubah, dan diperpanjang admin dari dashboard.
-- Aman dijalankan berkali-kali: voucher yang sudah ada tidak ditimpa.
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-vouchers.sql

BEGIN;

CREATE TABLE IF NOT EXISTS vouchers (
  -- Kode yang diketik pembeli, selalu huruf besar. Contoh: HONEY15.
  code         TEXT PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{3,20}$'),
  title        TEXT NOT NULL,
  description  TEXT NOT NULL DEFAULT '',
  -- percent: potongan persen (paling banyak max_discount). fixed: potongan rupiah. shipping: gratis ongkir.
  type         TEXT NOT NULL CHECK (type IN ('percent', 'fixed', 'shipping')),
  -- Persen untuk percent, rupiah untuk fixed, NULL untuk shipping.
  value        INTEGER CHECK (value > 0),
  max_discount INTEGER CHECK (max_discount > 0),
  min_spend    INTEGER NOT NULL DEFAULT 0 CHECK (min_spend >= 0),
  -- Warna kartu voucher di halaman Promo.
  color        TEXT NOT NULL DEFAULT '#F2A81D' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  -- Hari terakhir voucher bisa dipakai, dihitung dengan jam Jakarta.
  valid_until  DATE NOT NULL,
  -- Label "Flash" di halaman Promo.
  is_flash     BOOLEAN NOT NULL DEFAULT false,
  -- false artinya dihapus admin. Barisnya tetap ada, karena pesanan lama menyimpan kodenya.
  is_active    BOOLEAN NOT NULL DEFAULT true,
  CHECK (
    (type = 'percent' AND value BETWEEN 1 AND 100 AND max_discount IS NOT NULL)
    OR (type = 'fixed' AND value IS NOT NULL)
    OR (type = 'shipping' AND value IS NULL)
  )
);

-- Voucher bawaan, sama dengan isi client/src/data/vouchers.js sebelum voucher pindah ke database.
INSERT INTO vouchers (code, title, description, type, value, max_discount, min_spend, color, valid_until, is_flash) VALUES
  ('HONEY15', 'Diskon 15% Semua Donat', 'Potongan 15% untuk belanja minimal Rp 100.000, maksimal potongan Rp 30.000.', 'percent', 15, 30000, 100000, '#F2A81D', '2026-12-31', false),
  ('MADUBARU', 'Potongan Rp 10.000 Pelanggan Baru', 'Hemat Rp 10.000 untuk pesanan pertamamu, minimal belanja Rp 50.000.', 'fixed', 10000, NULL, 50000, '#BD4A42', '2026-12-31', false),
  ('ONGKIRGRATIS', 'Gratis Ongkir Se-Jakarta', 'Ongkos kirim Rp 10.000 jadi gratis untuk belanja minimal Rp 75.000.', 'shipping', NULL, NULL, 75000, '#718D62', '2026-12-31', false),
  ('BOXHEMAT', 'Hemat 20% Box Sharing', 'Potongan 20% untuk belanja minimal Rp 250.000, cocok untuk acara kantor. Maksimal Rp 60.000.', 'percent', 20, 60000, 250000, '#5C7181', '2026-12-31', false),
  ('MEMBER10', 'Diskon Member 10%', 'Khusus pelanggan yang punya akun: potongan 10% minimal belanja Rp 60.000, maksimal Rp 20.000.', 'percent', 10, 20000, 60000, '#805600', '2026-12-31', false),
  ('HAPPYHOUR', 'Happy Hour Hemat Rp 5.000', 'Ngemil sore lebih hemat Rp 5.000 untuk belanja minimal Rp 40.000.', 'fixed', 5000, NULL, 40000, '#C97F0D', '2026-12-31', false),
  ('FLASHMADU', 'Flash Voucher 25%', 'Diskon 25% minimal belanja Rp 80.000, maksimal Rp 25.000. Hanya berlaku hari ini!', 'percent', 25, 25000, 80000, '#B3261E', '2026-12-31', true)
ON CONFLICT (code) DO NOTHING;

COMMIT;
