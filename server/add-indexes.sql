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
