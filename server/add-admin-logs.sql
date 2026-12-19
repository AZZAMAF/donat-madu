-- Catatan aktivitas admin: siapa mengubah apa dan kapan. Ditampilkan di tab Aktivitas dashboard admin.
-- Tidak ada alamat API untuk mengubah atau menghapus catatan, supaya jejaknya tidak bisa dihilangkan dari website.
-- Aman dijalankan berkali-kali:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-admin-logs.sql

BEGIN;

CREATE TABLE IF NOT EXISTS admin_logs (
  id          SERIAL PRIMARY KEY,
  -- NULL kalau akun adminnya sudah dihapus. Email disalin, supaya catatannya tetap terbaca.
  admin_id    INTEGER REFERENCES "user" (id) ON DELETE SET NULL,
  admin_email TEXT NOT NULL,
  -- Contoh: 'pesanan.status', 'pesanan.refund', 'produk.ubah', 'voucher.hapus', 'ulasan.sembunyikan'.
  action      TEXT NOT NULL,
  -- Yang diubah, contoh: kode pesanan 'MD-123', id produk '5', atau kode voucher 'HONEY15'.
  target      TEXT NOT NULL,
  -- Rincian, contoh: { "dari": "diproses", "ke": "dikirim" }, atau isi sebelum dan sesudah diubah.
  detail      JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_logs_created_at ON admin_logs (created_at DESC);

COMMIT;
