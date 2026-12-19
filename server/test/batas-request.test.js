// Tes hitungan batas request yang disimpan di database (rate-limit-store.js dan Better Auth),
// supaya hitungannya tidak hilang saat server di-restart. Jalankan fitur ini saja: scripts/cek.sh batas-request
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { BASE_URL, cleanup, ORIGIN, pool, request, startServer } from './helpers.js'

const { PostgresStore } = await import('../rate-limit-store.js')

// Kunci unik per tes, supaya hitungan dari tes lain atau dari server dev tidak tercampur.
const KEY = 'tes-' + Date.now()

before(startServer)
after(async () => {
  await pool.query('DELETE FROM rate_limits WHERE key LIKE $1', ['%' + KEY + '%'])
  await cleanup()
})

test('hitungan tetap ada walaupun store dibuat ulang (seperti server restart)', async () => {
  const first = new PostgresStore(pool, 'tes')
  first.init({ windowMs: 60 * 1000 })
  assert.equal((await first.increment(KEY)).totalHits, 1)
  assert.equal((await first.increment(KEY)).totalHits, 2)

  const restarted = new PostgresStore(pool, 'tes')
  restarted.init({ windowMs: 60 * 1000 })
  const third = await restarted.increment(KEY)
  assert.equal(third.totalHits, 3)
  assert.ok(third.resetTime instanceof Date && third.resetTime > new Date())
})

test('hitungan mulai dari 1 lagi setelah waktunya habis', async () => {
  const store = new PostgresStore(pool, 'tes-habis')
  store.init({ windowMs: 60 * 1000 })
  await store.increment(KEY)
  await pool.query("UPDATE rate_limits SET reset_at = now() - interval '1 second' WHERE key = $1", ['tes-habis:' + KEY])
  assert.equal((await store.increment(KEY)).totalHits, 1)
})

test('decrement dan resetKey mengurangi dan menghapus hitungan', async () => {
  const store = new PostgresStore(pool, 'tes-kurang')
  store.init({ windowMs: 60 * 1000 })
  await store.increment(KEY)
  await store.increment(KEY)
  await store.decrement(KEY)
  assert.equal((await store.get(KEY)).totalHits, 1)
  await store.resetKey(KEY)
  assert.equal(await store.get(KEY), undefined)
})

test('dua prefix tidak saling menghitung', async () => {
  const orders = new PostgresStore(pool, 'tes-pesanan')
  const writes = new PostgresStore(pool, 'tes-tulis')
  orders.init({ windowMs: 60 * 1000 })
  writes.init({ windowMs: 60 * 1000 })
  await orders.increment(KEY)
  assert.equal((await writes.increment(KEY)).totalHits, 1)
})

test('percobaan masuk Better Auth dihitung di tabel rateLimit', async () => {
  await request('POST', '/api/auth/sign-in/email', { body: { email: 'tidak-ada@example.test', password: 'password-salah-123' } })
  const result = await pool.query(`SELECT count FROM "rateLimit" WHERE key LIKE '%/sign-in/email'`)
  assert.ok(result.rowCount >= 1)
})

test('Better Auth menghitung per IP asli, dan header X-Forwarded-For palsu dari browser diabaikan', async () => {
  await pool.query('DELETE FROM "rateLimit"')
  // Empat percobaan dengan IP palsu yang berbeda-beda tetap dihitung sebagai satu IP (IP koneksi sungguhan).
  const statuses = []
  for (let i = 0; i < 4; i++) {
    const response = await fetch(BASE_URL + '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Forwarded-For': `10.0.0.${i + 1}` },
      body: JSON.stringify({ email: 'tidak-ada@example.test', password: 'password-salah-123' }),
    })
    statuses.push(response.status)
  }
  assert.deepEqual(statuses, [401, 401, 401, 429])
  const keys = await pool.query(`SELECT key FROM "rateLimit" WHERE key LIKE '%/sign-in/email'`)
  assert.equal(keys.rowCount, 1)
  assert.ok(!keys.rows[0].key.startsWith('no-trusted-ip'), keys.rows[0].key)
})
