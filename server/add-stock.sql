-- Menambah stok produk ke database yang sudah ada. Aman dijalankan berkali-kali:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f add-stock.sql
-- Database baru tidak perlu file ini, karena isinya sudah ada di schema.sql.

BEGIN;

-- NULL: stok tidak dibatasi (bawaan, sama seperti sebelum ada stok). 0: habis.
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS stock INTEGER CHECK (stock >= 0);

-- Stok dikembalikan saat pesanan dibatalkan, oleh siapa pun dan dari jalur mana pun
-- (pembeli, admin, kedaluwarsa, pembayaran gagal). Ditaruh di database supaya tidak ada jalur yang terlupa.
-- Hanya pesanan yang belum dikirim (menunggu atau diproses): donat yang sudah dikirim atau selesai
-- sudah sampai ke pembeli, jadi tidak kembali ke stok.
CREATE OR REPLACE FUNCTION return_stock_on_cancel() RETURNS trigger AS $$
BEGIN
  UPDATE menu_items
  SET stock = menu_items.stock + returned.quantity
  FROM (
    SELECT menu_item_id, SUM(quantity) AS quantity
    FROM order_items WHERE order_id = NEW.id
    GROUP BY menu_item_id
  ) AS returned
  WHERE menu_items.id = returned.menu_item_id AND menu_items.stock IS NOT NULL;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_return_stock ON orders;
CREATE TRIGGER orders_return_stock
  AFTER UPDATE OF fulfillment_status ON orders
  FOR EACH ROW
  WHEN (NEW.fulfillment_status = 'dibatalkan' AND OLD.fulfillment_status IN ('menunggu', 'diproses'))
  EXECUTE FUNCTION return_stock_on_cancel();

COMMIT;
