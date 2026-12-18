-- Index supaya query yang sering dipakai tetap cepat walaupun pesanan sudah banyak.
-- Aman dijalankan berkali-kali (IF NOT EXISTS), juga untuk database baru setelah schema.sql:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-indexes.sql
-- Tanpa index, PostgreSQL membaca seluruh tabel setiap kali query ini dijalankan.

-- Riwayat pesanan satu akun (GET /api/my-orders).
CREATE INDEX IF NOT EXISTS orders_user_id ON orders (user_id);

-- Isi pesanan, dipakai setiap kali daftar pesanan dibaca (JOIN order_items).
CREATE INDEX IF NOT EXISTS order_items_order_id ON order_items (order_id);

-- Pencarian pesanan online yang belum dibayar dan sudah lewat batas waktu (expireOldOrders di server.js).
-- WHERE membuat index ini hanya berisi pesanan online yang masih pending, jadi ukurannya tetap kecil.
CREATE INDEX IF NOT EXISTS orders_pending_online_created_at ON orders (created_at)
  WHERE status = 'pending' AND payment_method <> 'cod';

-- Index untuk pencarian di tab Pesanan admin (ILIKE '%teks%'). Index biasa tidak bisa dipakai untuk
-- pencarian di tengah teks, jadi dipakai index trigram dari extension pg_trgm.
-- pg_trgm ada di paket postgresql-contrib. Kalau paket itu belum terpasang, atau akun database tidak boleh
-- membuat extension, bagian ini dilewati dengan NOTICE. Pencarian tetap berjalan, hanya lebih lambat
-- saat pesanannya sudah sangat banyak.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_trgm') THEN
    RAISE NOTICE 'pg_trgm tidak tersedia (pasang postgresql-contrib). Index pencarian dilewati.';
    RETURN;
  END IF;
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
  EXECUTE 'CREATE INDEX IF NOT EXISTS orders_search_code ON orders USING gin (order_code gin_trgm_ops)';
  EXECUTE 'CREATE INDEX IF NOT EXISTS orders_search_name ON orders USING gin (customer_name gin_trgm_ops)';
  -- Nomor HP dalam bentuk angka saja dengan awalan 0, sama persis dengan normalPhoneSql di server.js.
  EXECUTE $sql$CREATE INDEX IF NOT EXISTS orders_search_phone ON orders USING gin (
    (regexp_replace(regexp_replace(customer_phone, '[^0-9]', '', 'g'), '^62', '0')) gin_trgm_ops)$sql$;
  EXECUTE 'CREATE INDEX IF NOT EXISTS user_search_email ON "user" USING gin (email gin_trgm_ops)';
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Akun database tidak boleh membuat extension pg_trgm. Index pencarian dilewati.';
END
$$;
