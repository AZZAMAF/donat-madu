// Tes login Google. Google sungguhan tidak dipanggil: tes hanya memeriksa bahwa server membuat link
// ke halaman login Google dengan client id dan alamat kembali yang benar.
// Jalankan fitur ini saja: scripts/cek.sh google
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { BASE_URL, cleanup, request, startServer } from './helpers.js'

before(async () => {
  await startServer({ GOOGLE_CLIENT_ID: 'client-id-tes.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'rahasia-tes' })
})
after(cleanup)

test('GET /api/config memberi tahu website bahwa login Google aktif', async () => {
  const response = await request('GET', '/api/config')
  assert.equal(response.status, 200)
  assert.equal(response.body.googleLogin, true)
})

test('masuk dengan Google mengarahkan ke halaman login Google dengan client id dan alamat kembali yang benar', async () => {
  const response = await request('POST', '/api/auth/sign-in/social', {
    body: { provider: 'google', callbackURL: 'http://localhost:5173/profil' },
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  const url = new URL(response.body.url)
  assert.equal(url.hostname, 'accounts.google.com')
  assert.equal(url.searchParams.get('client_id'), 'client-id-tes.apps.googleusercontent.com')
  assert.equal(url.searchParams.get('redirect_uri'), BASE_URL + '/api/auth/callback/google')
})

test('alamat kembali ke situs lain ditolak', async () => {
  const response = await request('POST', '/api/auth/sign-in/social', {
    body: { provider: 'google', callbackURL: 'https://situs-jahat.example/curi' },
  })
  assert.equal(response.status, 403)
})
