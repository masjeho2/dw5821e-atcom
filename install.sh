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
# libmbim-proxy ikut terpasang sebagai dependensi modemmanager;
# libcriterion-dev tidak dipakai karena build test lpac dimatikan di bawah.
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y build-essential git curl ca-certificates \
  python3-venv pkg-config modemmanager libmbim-glib-dev libmbim-utils \
  libcurl4-openssl-dev libpcsclite-dev

say "Memeriksa versi libmbim"
# lpac butuh mbim-glib >= 1.26.0 (Ubuntu 20.04 hanya punya 1.24).
MBIM_VER="$(pkg-config --modversion mbim-glib 2>/dev/null || true)"
[ -n "$MBIM_VER" ] || die "Header mbim-glib tidak ditemukan. Pastikan libmbim-glib-dev terpasang."
if [ "$(printf '%s\n1.26.0\n' "$MBIM_VER" | sort -V | head -n1)" != "1.26.0" ]; then
  die "libmbim $MBIM_VER terlalu lama (butuh >= 1.26). Pakai distro yang lebih baru atau tambah repo libmbim yang lebih baru."
fi
echo "libmbim $MBIM_VER OK"

say "Memeriksa driver kernel modem"
# Modul serial-multiport untuk port AT (/dev/ttyUSB*) dan MBIM untuk eSIM (/dev/cdc-wdm0).
for m in option usb_wwan cdc_mbim cdc_wdm; do
  modprobe "$m" 2>/dev/null || true
done
MODEM_USB_ID="${MODEM_USB_ID:-413c:81d7}"   # Dell DW5821e Snapdragon X20 LTE
USB_VID="${MODEM_USB_ID%%:*}"
USB_PID="${MODEM_USB_ID##*:}"
if modinfo option 2>/dev/null | grep -qi "usb:v${USB_VID}p${USB_PID}d"; then
  echo "driver option sudah mengenal $MODEM_USB_ID"
else
  warn "driver option di kernel ini tidak punya ID $MODEM_USB_ID."
  warn "Modem ini tidak akan membuat /dev/ttyUSB* sehingga AT command tidak bisa jalan."
  warn "Perbaiki manual (kernel mainline terbaru sudah berisi ID ini), lalu jalankan ulang:"
  warn "  echo '$USB_VID $USB_PID' > /sys/bus/usb-serial/drivers/option1/new_id"
  warn "  # untuk permanen, tambahkan udev rule yang menulis new_id di atas saat modem dicolok"
fi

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
  # cmake bawaan distro lama (3.22) tidak cukup (lpac butuh >= 3.23), pakai versi terpisah
  [ -x "$CMAKE_VENV/bin/cmake" ] || { python3 -m venv "$CMAKE_VENV"; "$CMAKE_VENV/bin/pip" install -q cmake; }
  rm -rf "$LPAC_DIR/build"
  # BUILD_TESTING=OFF: test lpac butuh libcriterion yang tidak berguna untuk aplikasi ini
  "$CMAKE_VENV/bin/cmake" -S "$LPAC_DIR" -B "$LPAC_DIR/build" \
    -DLPAC_WITH_APDU_MBIM=ON -DLPAC_WITH_APDU_AT=ON -DBUILD_TESTING=OFF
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
APP_PORT="$(sed -n 's/^AT_PORT=//p' "$ENV_FILE" | head -n1)"
say "Selesai. Buka http://$(hostname -I 2>/dev/null | awk '{print $1}'):${PORT:-3100}"

say "Memeriksa perangkat modem"
if [ -e "${APP_PORT:-/dev/ttyUSB1}" ]; then
  echo "port AT ${APP_PORT:-/dev/ttyUSB1} OK"
else
  warn "port AT ${APP_PORT:-/dev/ttyUSB1} tidak ada. Cek kabel/modem, lalu:"
  warn "  dmesg | grep -iE 'option|ttyUSB'    # apakah driver membuat port serial"
  warn "  ls /dev/ttyUSB*                    # daftar port yang ada"
  warn "  sesuaikan AT_PORT di $ENV_FILE bila nomornya berbeda (mis. /dev/ttyUSB2)"
fi
if [ -e /dev/cdc-wdm0 ]; then
  echo "/dev/cdc-wdm0 OK (eSIM siap)"
  pgrep -f mbim-proxy >/dev/null || warn "mbim-proxy belum jalan. Umumnya otomatis saat ModemManager aktif; cek: systemctl status ModemManager"
else
  warn "/dev/cdc-wdm0 tidak ada. Tab eSIM tidak akan muncul — modem kemungkinan belum dalam mode MBIM."
fi
