// Penyimpan hitungan express-rate-limit di PostgreSQL (tabel rate_limits), bukan di memori server.
// Dengan ini hitungan tidak hilang saat server di-restart, dan tetap sama kalau nanti server dijalankan lebih dari satu.
// Bentuk class-nya mengikuti "Store" dari express-rate-limit: init, get, increment, decrement, resetKey.

export class PostgresStore {
  // prefix membedakan pembatas yang berbeda (contoh: 'pesanan' dan 'tulis'), supaya IP yang sama
  // dihitung terpisah untuk setiap pembatas.
  constructor(db, prefix) {
    this.db = db
    this.prefix = prefix
    // false: hitungannya dipakai bersama oleh semua server yang memakai database ini.
    this.localKeys = false
  }

  // Dipanggil express-rate-limit sekali, membawa lama jendela waktu (windowMs).
  init(options) {
    this.windowMs = options.windowMs
  }

  // Kunci di database, contoh 'pesanan:::1'.
  fullKey(key) {
    return this.prefix + ':' + key
  }

  // Hitungan sekarang, atau undefined kalau belum ada atau waktunya sudah habis.
  async get(key) {
    const result = await this.db.query(
      'SELECT hits, reset_at FROM rate_limits WHERE key = $1 AND reset_at > now()',
      [this.fullKey(key)]
    )
    const row = result.rows[0]
    return row ? { totalHits: row.hits, resetTime: row.reset_at } : undefined
  }

  // Menambah satu hitungan dalam satu query, jadi dua request bersamaan tetap terhitung dua.
  // Kalau waktunya sudah habis, hitungan mulai dari 1 lagi dengan jendela waktu baru.
  async increment(key) {
    const result = await this.db.query(
      `INSERT INTO rate_limits (key, hits, reset_at)
       VALUES ($1, 1, now() + $2 * interval '1 millisecond')
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.hits + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now() THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
       RETURNING hits, reset_at`,
      [this.fullKey(key), this.windowMs]
    )
    return { totalHits: result.rows[0].hits, resetTime: result.rows[0].reset_at }
  }

  // Mengurangi satu hitungan. Dipakai express-rate-limit untuk request yang tidak perlu dihitung.
  async decrement(key) {
    await this.db.query(
      'UPDATE rate_limits SET hits = greatest(hits - 1, 0) WHERE key = $1 AND reset_at > now()',
      [this.fullKey(key)]
    )
  }

  // Menghapus hitungan satu IP.
  async resetKey(key) {
    await this.db.query('DELETE FROM rate_limits WHERE key = $1', [this.fullKey(key)])
  }
}

// Menghapus hitungan yang waktunya sudah habis, supaya tabelnya tidak terus membesar.
// Baris "rateLimit" milik Better Auth ikut dihapus kalau percobaan terakhirnya lebih dari 1 hari lalu.
export async function deleteOldRateLimits(db) {
  await db.query('DELETE FROM rate_limits WHERE reset_at <= now()')
  await db.query(`DELETE FROM "rateLimit" WHERE "lastRequest" < $1`, [Date.now() - 24 * 60 * 60 * 1000])
}
