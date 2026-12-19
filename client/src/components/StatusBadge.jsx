const COLORS = {
  'Menunggu Konfirmasi': 'bg-primary/20 text-accent-dark',
  Diproses: 'bg-[#5C7181]/15 text-[#3F5363]',
  Dikirim: 'bg-[#2F6FB0]/15 text-[#245A90]',
  Selesai: 'bg-[#4E7A3A]/15 text-[#3D6230]',
  Dibatalkan: 'bg-accent-red/10 text-accent-red',
  // Status pembayaran memakai warna yang sama dengan status di atas.
  'Menunggu Pembayaran': 'bg-primary/20 text-accent-dark',
  Lunas: 'bg-[#4E7A3A]/15 text-[#3D6230]',
  Kedaluwarsa: 'bg-accent-red/10 text-accent-red',
  Gagal: 'bg-accent-red/10 text-accent-red',
  // Catatan refund pesanan batal yang uangnya sudah diterima.
  'Menunggu Refund': 'bg-primary/20 text-accent-dark',
  'Dana Dikembalikan': 'bg-[#4E7A3A]/15 text-[#3D6230]',
  // Dipakai di daftar pesanan admin untuk pesanan bayar di tempat.
  COD: 'bg-neutral-dark/10 text-neutral-dark',
}

export default function StatusBadge({ status }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold ${COLORS[status] ?? 'bg-neutral-dark/10'}`}>
      {status}
    </span>
  )
}
