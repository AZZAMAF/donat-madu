// Pengirim email toko: link reset password, verifikasi email, dan kabar pesanan ke pembeli.
//
// Dua mode, dipilih dari .env:
// - SMTP_HOST diisi: email dikirim sungguhan lewat SMTP (contoh: Gmail dengan App Password, atau Brevo).
// - SMTP_HOST kosong (mode dev): email TIDAK dikirim, tapi dicetak di terminal server dalam satu baris
//   yang diawali [EMAIL], supaya link-nya bisa disalin saat mencoba di laptop, dan bisa dibaca oleh tes.
import nodemailer from 'nodemailer'

const FROM = process.env.MAIL_FROM || 'Madu Donut <no-reply@madudonut.local>'

// Dibuat sekali saja. null artinya mode dev.
const transporter = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT) || 587,
      // Port 465 memakai TLS sejak awal. Port lain (587) memakai STARTTLS.
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
    })
  : null

// Mengirim satu email teks biasa. Error dilempar ke pemanggil.
export async function sendEmail({ to, subject, text }) {
  if (!transporter) {
    // Di production isi email tidak dicetak, karena berisi link reset password yang bisa dipakai siapa saja
    // yang membaca log server. Yang dicetak hanya tujuan dan judulnya, supaya ketahuan SMTP belum diisi.
    if (process.env.NODE_ENV === 'production') {
      console.warn('[EMAIL TIDAK TERKIRIM: SMTP_HOST belum diisi] ' + JSON.stringify({ to, subject }))
      return
    }
    console.log('[EMAIL] ' + JSON.stringify({ to, subject, text }))
    return
  }
  await transporter.sendMail({ from: FROM, to, subject, text })
}

// Sama dengan sendEmail, tapi error hanya dicatat. Dipakai untuk kabar pesanan, supaya email yang gagal
// tidak membatalkan perubahan status pesanan yang sudah tersimpan.
export function sendEmailInBackground(message) {
  sendEmail(message).catch((error) => console.error('Gagal mengirim email ke', message.to, error))
}
