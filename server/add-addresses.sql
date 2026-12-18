-- Membuat tabel alamat tersimpan di database yang sudah ada.
-- Jalankan SEKALI kalau database kamu dibuat sebelum alamat disimpan di database:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-addresses.sql
-- Database baru tidak perlu file ini, karena tabelnya sudah ada di schema.sql.

BEGIN;

-- Satu baris = satu alamat milik satu akun. Satu akun boleh punya banyak alamat.
CREATE TABLE addresses (
  id         SERIAL PRIMARY KEY,
  -- ON DELETE CASCADE: kalau akunnya dihapus, alamatnya ikut terhapus.
  user_id    INTEGER NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  label      TEXT NOT NULL CHECK (label IN ('Rumah', 'Kantor', 'Kos', 'Lainnya')),
  recipient  TEXT NOT NULL,
  phone      TEXT NOT NULL DEFAULT '',
  address    TEXT NOT NULL,
  -- Alamat utama dipakai untuk mengisi form checkout otomatis.
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Database menolak kalau satu akun punya dua alamat utama.
-- WHERE is_default artinya aturan UNIQUE hanya berlaku untuk baris alamat utama.
CREATE UNIQUE INDEX addresses_one_default ON addresses (user_id) WHERE is_default;

COMMIT;
