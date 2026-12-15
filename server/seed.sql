-- Mengisi data awal menu. Isinya sama persis dengan menu.json versi lama.
-- Jalankan SEKALI setelah schema.sql:
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f seed.sql

BEGIN;

INSERT INTO categories (id, name) VALUES
  (1, 'All'),
  (2, 'Classic Glazed'),
  (3, 'Chocolate & Honey'),
  (4, 'Fruity Infusions'),
  (5, 'Box Sets & Bundles');

-- category_id menunjuk ke id di tabel categories di atas.
INSERT INTO menu_items (id, name, description, price, category_id, image, sort_order) VALUES
  (1, 'Smoked Honey & Sea Salt', 'Glaze madu bunga liar dengan taburan garam laut asap dan siraman brown butter.', 25000, 2, '/images/menu-1.jpg', 1),
  (2, 'Golden Honey Crunch', 'Glaze karamel madu dengan taburan kacang panggang yang renyah.', 26000, 2, '/images/menu-2.jpg', 2),
  (3, 'Classic Wildflower Glaze', 'Glaze madu bunga liar lembut di atas brioche hangat, ditutup taburan garam laut tipis.', 22000, 2, '/images/menu-3.jpg', 3),
  (10, 'Honey Cinnamon Sugar', 'Brioche hangat digulung gula kayu manis, lalu disiram madu murni tipis.', 23000, 2, '/images/menu-1.jpg', 4),
  (11, 'Honey Butter Milk', 'Glaze susu mentega yang lembut dengan sentuhan madu dan taburan gula halus.', 24000, 2, '/images/menu-5.jpg', 5),
  (4, 'Choco Honeycomb', 'Glaze krim lembut bertabur bubuk kakao, dengan sentuhan madu murni.', 28000, 3, '/images/menu-4.jpg', 6),
  (5, 'Honeycomb Creme Brulee', 'Glaze vanila madu yang lumer dengan taburan gula halus di atasnya.', 30000, 3, '/images/menu-5.jpg', 7),
  (12, 'Matcha Honey Drizzle', 'Glaze matcha lembut dengan siraman madu murni dan taburan bubuk matcha.', 28000, 3, '/images/menu-10.jpg', 8),
  (13, 'White Choco Honey Almond', 'Glaze cokelat putih dengan irisan almond panggang dan siraman madu.', 29000, 3, '/images/menu-8.jpg', 9),
  (14, 'Honey Peanut Butter', 'Glaze selai kacang madu dengan taburan kacang panggang yang renyah.', 27000, 3, '/images/menu-2.jpg', 10),
  (15, 'Honey Tiramisu', 'Krim mascarpone madu bertabur bubuk kakao, rasa tiramisu dalam satu donat.', 30000, 3, '/images/menu-4.jpg', 11),
  (6, 'Berry Honey Glaze', 'Selai campuran beri dalam glaze madu ringan, ditabur raspberry kering.', 27000, 4, '/images/menu-6.jpg', 12),
  (7, 'Passionfruit Honey Burst', 'Glaze madu lemon yang segar dengan parutan kulit lemon dan gula kristal.', 29000, 4, '/images/menu-7.jpg', 13),
  (16, 'Lemon Honey Ginger', 'Glaze madu lemon segar dengan parutan kulit lemon dan sedikit jahe.', 27000, 4, '/images/menu-7.jpg', 14),
  (17, 'Mango Honey Lime', 'Glaze mangga madu dengan parutan kulit jeruk nipis yang segar.', 28000, 4, '/images/menu-11.jpg', 15),
  (18, 'Strawberry Honey Cheesecake', 'Glaze stroberi madu dengan remah biskuit cheesecake dan stroberi kering.', 29000, 4, '/images/menu-6.jpg', 16),
  (8, '6-Box Honey Assortment', 'Isi 6 donat glaze madu terlaris, sudah dikemas dan siap dibagi.', 145000, 5, '/images/menu-8.jpg', 17),
  (9, '12-Box Office Sharing', 'Isi 12 donat dengan glaze beragam, pas untuk rapat, acara dan kumpul-kumpul.', 270000, 5, '/images/menu-9.jpg', 18);

-- Id di atas diisi manual, jadi penghitung id otomatis (SERIAL) harus dimajukan.
-- Tanpa ini, INSERT berikutnya mencoba id 1 lagi dan gagal karena sudah dipakai.
SELECT setval('categories_id_seq', (SELECT MAX(id) FROM categories));
SELECT setval('menu_items_id_seq', (SELECT MAX(id) FROM menu_items));

COMMIT;
