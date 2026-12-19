-- Ulasan dan rating donat dari pembeli. Hanya pembeli yang punya pesanan selesai berisi donat itu
-- yang boleh menulis ulasan (dicek di server.js). Satu akun satu ulasan per donat, bisa diubah.
-- Aman dijalankan berkali-kali:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-reviews.sql

BEGIN;

CREATE TABLE IF NOT EXISTS reviews (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  menu_item_id INTEGER NOT NULL REFERENCES menu_items (id),
  rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  -- Boleh kosong: pembeli bisa memberi bintang saja.
  comment      TEXT NOT NULL DEFAULT '' CHECK (char_length(comment) <= 500),
  -- true kalau admin menyembunyikan ulasan ini (misalnya kata kasar). Rating-nya juga tidak dihitung.
  is_hidden    BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, menu_item_id)
);

CREATE INDEX IF NOT EXISTS reviews_menu_item ON reviews (menu_item_id) WHERE NOT is_hidden;

COMMIT;
