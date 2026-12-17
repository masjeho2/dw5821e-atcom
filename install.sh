#!/usr/bin/env bash
# Pemasangan pertama AT Terminal (Debian / Ubuntu / Pop!_OS). Aman dijalankan ulang.
# Pemakaian: sudo ./install.sh
set -euo pipefail

APP_DIR="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
LPAC_DIR="${LPAC_DIR:-/root/lpac}"
CMAKE_VENV="${CMAKE_VENV:-/root/cmake-venv}"
SERVICE=at-terminal

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m[x] %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Jalankan sebagai root: sudo ./install.sh"
command -v apt-get >/dev/null || die "Hanya untuk Debian/Ubuntu/Pop!_OS"
[ -f "$APP_DIR/server.js" ] || die "server.js tidak ada di $APP_DIR"

say "Memasang paket sistem"
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y build-essential git curl ca-certificates \
  python3-venv pkg-config modemmanager libmbim-glib-dev libmbim-utils \
  libcurl4-openssl-dev libpcsclite-dev libcriterion-dev

say "Memeriksa Node.js (minimal 18)"
node_ok() { command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ]; }
if ! node_ok; then
  warn "Node.js 18+ belum ada. Akan dipasang Node.js 22 dari repo NodeSource."
  read -r -p "Lanjut? [y/N] " jawab || jawab=""
  [[ "$jawab" =~ ^[Yy]$ ]] || die "Pasang Node.js 18+ dulu, lalu jalankan lagi"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs
  node_ok || die "Node.js masih di bawah versi 18"
fi
command -v npm >/dev/null || DEBIAN_FRONTEND=noninteractive apt-get install -y npm

say "Memasang dependensi aplikasi"
(cd "$APP_DIR" && npm ci --omit=dev)

say "Membangun at_exec"
gcc -O2 -o /usr/local/bin/at_exec "$APP_DIR/tools/at_exec.c"

say "Membangun lpac (untuk eSIM)"
if [ -x "$LPAC_DIR/build/src/lpac" ] && LPAC_APDU=stdio "$LPAC_DIR/build/src/lpac" driver list 2>/dev/null | grep -q '"mbim"'; then
  echo "lpac dengan MBIM sudah ada, dilewati"
else
  [ -d "$LPAC_DIR/.git" ] || git clone --depth=1 https://github.com/estkme-group/lpac "$LPAC_DIR"
  # cmake bawaan distro lama (3.22) tidak cukup, pakai versi terpisah
  [ -x "$CMAKE_VENV/bin/cmake" ] || { python3 -m venv "$CMAKE_VENV"; "$CMAKE_VENV/bin/pip" install -q cmake; }
  rm -rf "$LPAC_DIR/build"
  "$CMAKE_VENV/bin/cmake" -S "$LPAC_DIR" -B "$LPAC_DIR/build" -DLPAC_WITH_APDU_MBIM=ON -DLPAC_WITH_APDU_AT=ON
  "$CMAKE_VENV/bin/cmake" --build "$LPAC_DIR/build" -j"$(nproc)"
fi

say "Konfigurasi (.env)"
ENV_FILE="$APP_DIR/.env"
if [ -f "$ENV_FILE" ]; then
  echo ".env sudah ada, isinya tidak diubah"
  grep -q '^LPAC_BIN=' "$ENV_FILE" || printf '\nLPAC_BIN=%s\n' "$LPAC_DIR/build/src/lpac" >> "$ENV_FILE"
else
  pass=""
  if [ -t 0 ]; then
    read -r -s -p "Password web (kosongkan untuk dibuat otomatis): " pass; echo
  fi
  [[ "$pass" != *\'* ]] || die "Password tidak boleh mengandung tanda petik satu (')"
  if [ -z "$pass" ]; then
    pass="$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
    warn "Password web dibuat otomatis: $pass"
  fi
  (umask 077
   grep -v -e '^AUTH_PASSWORD=' -e '^LPAC_BIN=' "$APP_DIR/.env.example" > "$ENV_FILE"
   printf "AUTH_PASSWORD='%s'\nLPAC_BIN=%s\n" "$pass" "$LPAC_DIR/build/src/lpac" >> "$ENV_FILE")
fi

say "Menyiapkan service"
if command -v pm2 >/dev/null && pm2 describe "$SERVICE" >/dev/null 2>&1; then
  pm2 restart "$SERVICE"
  echo "Sudah dikelola pm2, service systemd tidak dibuat"
elif [ -d /run/systemd/system ]; then
  cat > "/etc/systemd/system/$SERVICE.service" <<UNIT
[Unit]
Description=AT Terminal DW5821e
After=network.target ModemManager.service

[Service]
WorkingDirectory=$APP_DIR
ExecStart=$(command -v node) server.js
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
  systemctl enable --now ModemManager
  systemctl daemon-reload
  systemctl enable "$SERVICE"
  systemctl restart "$SERVICE"
  sleep 2
  systemctl is-active --quiet "$SERVICE" || die "Service gagal jalan. Cek: journalctl -u $SERVICE -n 50"
else
  warn "systemd tidak ada. Jalankan manual: cd $APP_DIR && node server.js"
fi

PORT="$(sed -n 's/^PORT=//p' "$ENV_FILE" | head -n1)"
say "Selesai. Buka http://$(hostname -I 2>/dev/null | awk '{print $1}'):${PORT:-3100}"
[ -e /dev/ttyUSB1 ] || warn "/dev/ttyUSB1 tidak ada. Cek modem dan AT_PORT di .env"
[ -e /dev/cdc-wdm0 ] || warn "/dev/cdc-wdm0 tidak ada. Tab eSIM tidak akan muncul"
