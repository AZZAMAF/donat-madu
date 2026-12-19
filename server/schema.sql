-- Membuat semua tabel untuk toko Donat Madu.
-- Jalankan SEKALI, setelah auth-schema.sql (tabel orders butuh tabel user):
--   psql "ISI_DATABASE_URL" -v ON_ERROR_STOP=1 -f schema.sql
-- File ini sengaja tidak menghapus tabel lama, supaya data pesanan aman
-- kalau tidak sengaja dijalankan dua kali (yang muncul hanya error).

BEGIN;

-- Kategori menu. 'All' ikut disimpan karena dipakai tombol filter "semua" di frontend.
CREATE TABLE categories (
  id   SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

-- Daftar donat yang dijual.
CREATE TABLE menu_items (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  -- Harga dalam rupiah. Pakai INTEGER karena harga di toko ini tidak punya angka desimal.
  price       INTEGER NOT NULL CHECK (price >= 0),
  category_id INTEGER NOT NULL REFERENCES categories (id),
  image       TEXT NOT NULL,
  -- Urutan tampil di halaman. Tidak memakai id karena urutan menu tidak sama dengan urutan id.
  sort_order  INTEGER NOT NULL,
  -- false artinya produk sudah dihapus admin. Barisnya tidak dihapus sungguhan,
  -- karena order_items pesanan lama masih menunjuk ke produk ini.
  is_active   BOOLEAN NOT NULL DEFAULT true,
  -- Sisa stok. NULL artinya tidak dibatasi, 0 artinya habis. Stok kembali saat pesanan dibatalkan
  -- (trigger orders_return_stock di add-stock.sql).
  stock       INTEGER CHECK (stock >= 0)
);

-- Satu baris = satu kali checkout.
CREATE TABLE orders (
  id               SERIAL PRIMARY KEY,
  -- Nomor pesanan yang dilihat pelanggan, contoh: MD-123456AB12.
  order_code       TEXT NOT NULL UNIQUE,
  -- Pemilik pesanan, diisi dari session login. REFERENCES membuat database menolak id user yang tidak ada.
  -- Boleh NULL karena pesanan lama dibuat sebelum ada login.
  user_id          INTEGER REFERENCES "user" (id),
  customer_name    TEXT NOT NULL,
  customer_phone   TEXT NOT NULL,
  -- Boleh kosong ('') kalau pelanggan memilih ambil di toko.
  customer_address TEXT NOT NULL DEFAULT '',
  note             TEXT NOT NULL DEFAULT '',
  delivery_method  TEXT NOT NULL CHECK (delivery_method IN ('antar', 'ambil')),
  payment_method   TEXT NOT NULL CHECK (payment_method IN ('cod', 'transfer', 'qris')),
  subtotal         INTEGER NOT NULL CHECK (subtotal >= 0),
  shipping_fee     INTEGER NOT NULL CHECK (shipping_fee >= 0),
  discount         INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
  -- NULL kalau pelanggan tidak memakai voucher.
  voucher_code     TEXT,
  total            INTEGER NOT NULL CHECK (total >= 0),
  -- Status pembayaran: pending (belum dibayar), paid (lunas), expired (waktu habis), failed (gagal),
  -- cancelled (dibatalkan pembeli atau admin sebelum dibayar).
  -- Pesanan baru selalu 'pending'. Pesanan COD tetap 'pending' karena dibayar langsung ke kurir atau toko.
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  -- Status pesanan yang diatur admin: menunggu (konfirmasi), diproses, dikirim, selesai, dibatalkan.
  -- Terpisah dari status di atas, karena status di atas adalah status pembayaran.
  fulfillment_status TEXT NOT NULL DEFAULT 'menunggu'
                   CHECK (fulfillment_status IN ('menunggu', 'diproses', 'dikirim', 'selesai', 'dibatalkan')),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Empat kolom ini NULL sampai pembeli membuka pembayaran online. Untuk COD selalu NULL.
  -- Nomor pembayaran dari payment gateway, dipakai untuk menanyakan statusnya.
  payment_id       TEXT,
  -- Alamat halaman pembayaran yang dibuka pembeli.
  payment_url      TEXT,
  -- Cara bayar yang akhirnya dipakai, contoh: transfer atau qris.
  payment_type     TEXT,
  -- Waktu pembayaran berhasil.
  paid_at          TIMESTAMPTZ,
  -- Pengembalian uang untuk pesanan yang dibatalkan admin setelah uangnya diterima.
  -- NULL: tidak perlu refund. 'perlu': uang belum dikembalikan. 'selesai': admin sudah mengembalikannya.
  refund_status    TEXT CHECK (refund_status IN ('perlu', 'selesai')),
  -- Waktu admin menandai refund selesai.
  refunded_at      TIMESTAMPTZ
);

-- Isi pesanan: satu baris = satu jenis donat di dalam satu pesanan.
CREATE TABLE order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders (id),
  menu_item_id INTEGER NOT NULL REFERENCES menu_items (id),
  -- Nama dan harga disalin dari menu_items, supaya pesanan lama tidak ikut berubah
  -- kalau suatu hari harga atau nama donat diganti.
  item_name    TEXT NOT NULL,
  price        INTEGER NOT NULL CHECK (price >= 0),
  quantity     INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99)
);

-- Alamat tersimpan: satu baris = satu alamat milik satu akun. Satu akun boleh punya banyak alamat.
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

-- Data milik payment gateway SIMULASI. Sengaja terpisah dari orders,
-- karena pada gateway asli data ini ada di server milik gateway.
CREATE TABLE fake_payments (
  -- Id acak, sama dengan orders.payment_id.
  id         TEXT PRIMARY KEY,
  -- Tanpa REFERENCES, karena gateway asli juga tidak terhubung ke database toko.
  order_code TEXT NOT NULL,
  amount     INTEGER NOT NULL CHECK (amount >= 0),
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Batas waktu membayar: 24 jam setelah dibuat.
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '24 hours'
);

-- Hitungan pembatas pesanan dan perubahan data (express-rate-limit, lihat rate-limit-store.js).
-- key berisi nama pembatas dan IP, contoh 'pesanan:::1'.
CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  hits     INTEGER NOT NULL,
  -- Waktu hitungan mulai dari 0 lagi.
  reset_at TIMESTAMPTZ NOT NULL
);

-- Hitungan percobaan masuk dan daftar milik Better Auth (rateLimit.storage = 'database' di auth.js).
-- Nama tabel dan kolom mengikuti Better Auth, jadi memakai tanda kutip seperti tabel di auth-schema.sql.
CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" integer GENERATED BY DEFAULT AS IDENTITY NOT NULL PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "count" integer NOT NULL,
  -- Waktu percobaan terakhir, dalam milidetik sejak 1970 (Date.now()).
  "lastRequest" bigint NOT NULL
);

COMMIT;

-- Voucher: lihat add-vouchers.sql (tabel dan voucher bawaan). Jalankan file itu setelah schema.sql.
