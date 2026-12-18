#!/usr/bin/env bash
# Mengecek project dengan output singkat: hanya ringkasan dan tes yang gagal.
# Log lengkap disimpan di file, jadi tidak perlu membaca semua output kalau semuanya lolos.
#
# Pemakaian (dari folder mana pun):
#   scripts/cek.sh                 semua tes server + build client
#   scripts/cek.sh kedaluwarsa     hanya server/test/kedaluwarsa.test.js
#   scripts/cek.sh api vouchers    beberapa file tes sekaligus
#   scripts/cek.sh --list          daftar nama tes yang ada
#
# Kode keluar 0 kalau semua lolos, 1 kalau ada yang gagal.
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TEST_DIR="$ROOT/server/test"
LOG_DIR="${TMPDIR:-/tmp}/madu-donut-cek"
mkdir -p "$LOG_DIR"

if [[ "${1:-}" == "--list" ]]; then
  for file in "$TEST_DIR"/*.test.js; do basename "$file" .test.js; done
  exit 0
fi

# Nama tes menjadi path file. Tanpa nama: semua tes, ditambah build client.
files=()
run_build=0
if [[ $# -eq 0 ]]; then
  files=("$TEST_DIR"/*.test.js)
  run_build=1
else
  for name in "$@"; do
    file="$TEST_DIR/$name.test.js"
    if [[ ! -f "$file" ]]; then
      echo "Tes '$name' tidak ada. Pilihan: $(cd "$TEST_DIR" && ls *.test.js | sed 's/\.test\.js//' | tr '\n' ' ')"
      exit 1
    fi
    files+=("$file")
  done
fi

status=0

# --- Tes server ---
log="$LOG_DIR/tes.log"
(cd "$ROOT/server" && node --test --test-concurrency=1 --test-reporter=spec "${files[@]}") > "$log" 2>&1
test_exit=$?
# Ringkasan dari reporter spec: baris "ℹ tests N", "ℹ pass N", "ℹ fail N".
summary=$(grep -E '^ℹ (tests|pass|fail) ' "$log" | sed 's/^ℹ //' | tr '\n' ' ')
if [[ $test_exit -eq 0 ]]; then
  echo "TES LOLOS: $summary"
else
  status=1
  echo "TES GAGAL: $summary"
  # Bagian "failing tests" berisi nama tes dan pesan assert-nya. Dibatasi 60 baris supaya tetap singkat.
  failing=$(sed -n '/^✖ failing tests:/,$p' "$log" | grep -v '^\s*at ' | head -60)
  if [[ -n "$failing" ]]; then
    echo "$failing"
  else
    # Gagal sebelum tes berjalan (misalnya server tidak menyala): tampilkan akhir log.
    tail -20 "$log"
  fi
  echo "Log lengkap: $log"
fi

# --- Build client ---
if [[ $run_build -eq 1 ]]; then
  build_log="$LOG_DIR/build.log"
  if (cd "$ROOT/client" && npx vite build) > "$build_log" 2>&1; then
    echo "BUILD LOLOS"
  else
    status=1
    echo "BUILD GAGAL:"
    grep -iE 'error|failed' "$build_log" | head -20
    echo "Log lengkap: $build_log"
  fi
fi

exit $status
