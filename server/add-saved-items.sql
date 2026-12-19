-- Keranjang dan wishlist yang tersimpan di akun, supaya tetap ada saat ganti HP atau browser.
-- Pengunjung yang belum masuk tetap memakai localStorage di browser. Saat masuk, isinya digabung ke sini.
-- Aman dijalankan berkali-kali:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-saved-items.sql

BEGIN;

-- Satu baris = satu jenis donat di keranjang satu akun.
CREATE TABLE IF NOT EXISTS cart_items (
  user_id      INTEGER NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items (id),
  quantity     INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  PRIMARY KEY (user_id, menu_item_id)
);

-- Satu baris = satu donat yang diberi tanda hati oleh satu akun.
CREATE TABLE IF NOT EXISTS wishlist_items (
  user_id      INTEGER NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items (id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, menu_item_id)
);

COMMIT;
