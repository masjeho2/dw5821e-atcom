# DW5821e ATCOM

Web-based AT command terminal for **Dell DW5821e** (Qualcomm Snapdragon X20 LTE) modems.

## Preview

**Terminal** — free AT input + quick chips
![Terminal tab](doc/image3.png)

**Presets** — grouped AT shortcuts (band lock, carrier aggregation, CA, GPS, …)
![Presets tab](doc/image2.png)

**Inbox** — SMS read / send / delete
![Inbox tab](doc/image4.png)

**eSIM** — profile list / switch / add (QR or manual)
![eSIM tab](doc/image1.png)

## Features

- AT terminal with quick chips + history
- Preset commands with **detailed execution log**
- Port selector (`/dev/ttyUSB0`, `/dev/ttyUSB1`)
- Login password protection (session file, survives restart)
- **SMS Inbox** (read / send / delete)
  - ModemManager (`mmcli`) primary
  - AT secondary
  - Local history so more than live MM list can be shown
  - Refresh auto-runs OpenWrt-style CNMI/CPMS setup
  - Auto-detects ModemManager index (`Modem/1` → `Modem/2` → …)
- IMEI backup / NV550 prepare & step-by-step apply
- **eSIM** profile list / switch / add (QR upload or manual) / delete
- Qualcomm NV550 encoding compatible with OpenWrt DW5821e manager

> ⚠️ Changing IMEI may be restricted by local law. Use only on devices you own and only where permitted.

## Requirements

- Debian / Ubuntu / Pop!_OS with root access
- Dell DW5821e with serial ports (`/dev/ttyUSB*`)
- For eSIM: a removable eUICC card in the SIM slot and the modem in MBIM mode (`/dev/cdc-wdm0`)
- Internet access during installation

## Install (first time)

```bash
git clone https://github.com/masjeho2/dw5821e-atcom.git
cd dw5821e-atcom
sudo ./install.sh
```

The script:

1. installs system packages (ModemManager, libmbim, build tools)
2. checks Node.js 18+ (asks before adding the NodeSource repo)
3. installs npm dependencies and builds `at_exec`
4. builds [lpac](https://github.com/estkme-group/lpac) with MBIM in `/root/lpac` (override with `LPAC_DIR=...`)
5. creates `.env` and asks for a web password (an existing `.env` is kept)
6. installs and starts the `at-terminal` systemd service (or restarts it in pm2 if already there)

Open `http://<server-ip>:3100`.

> The server runs as root and listens on `0.0.0.0` by default. Use a strong password and do not expose it directly to the internet.

## Service

```bash
systemctl status at-terminal
systemctl restart at-terminal
journalctl -u at-terminal -f
```

## Update

```bash
git pull
sudo ./install.sh
```

## Configuration (`.env`)

| Key | Default | Description |
|-----|---------|-------------|
| `PORT` | `3100` | Web port |
| `HOST` | `0.0.0.0` | Listen address |
| `AT_PORT` | `/dev/ttyUSB1` | AT serial port |
| `AUTH_PASSWORD` | set by installer | Web password |
| `LPAC_BIN` | `/root/lpac/build/src/lpac` | lpac binary |
| `LPAC_APDU` | `mbim` | lpac APDU backend |
| `LPAC_APDU_MBIM_DEVICE` | `/dev/cdc-wdm0` | MBIM device |
| `LPAC_APDU_MBIM_USE_PROXY` | `1` | Share the device with ModemManager |
| `ESIM_AFTER_SWITCH` | empty | Command run after switching, e.g. `nmcli connection up NAME` |

Restart the service after editing.

## Troubleshooting

| Problem | Check |
|---------|-------|
| eSIM tab missing | `sudo LPAC_APDU=mbim LPAC_APDU_MBIM_USE_PROXY=1 /root/lpac/build/src/lpac profile list`, then reload the page |
| Status OFFLINE | `ls /dev/ttyUSB*`, adjust `AT_PORT` |
| No internet after switching | APN / connection profile; see `ESIM_AFTER_SWITCH` |
| Radio stays off | send `AT+CFUN=1` from the Terminal tab |

## UI tabs

| Tab | Function |
|-----|----------|
| **Terminal** | Free AT input + quick chips (`quick()` → terminal log) |
| **Presets** | Grouped AT shortcuts (`runPreset()` → detailed preset log) |
| **Inbox** | SMS list / send / delete, Refresh = setup + load |
| **IMEI** | Backup / prepare NV550 / apply per-step with confirm |
| **eSIM** | Shown only when an eUICC card is detected |

## Project structure

```text
install.sh                # First-time installer
server.js                 # Express API + auth + routes
esim.js                   # eSIM via lpac
sms.js                    # Thin entry → ./sms/*
sms/
  mmcli.js                # ModemManager SMS list/read/send/delete
  at.js                   # AT CMGF/CPMS/CNMI/CMGL
  history.js              # Local SMS history (data/sms/history.json)
  index.js                # Facade used by server routes
tools/at_exec.c           # Serial AT helper
public/
  index.html              # Dashboard UI
  login.html              # Login page
  css/
  js/
    api.js                # Fetch helpers
    terminal.js           # Terminal tab
    presets.js            # Preset detailed log
    inbox.js              # Inbox tab
    imei.js               # IMEI tab
    app.js                # App bootstrap / tabs
    esim.js               # eSIM tab
    vendor/jsQR.js        # QR decoder (Apache-2.0)
```

## API (auth required)

### Auth / modem
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/login` | Login |
| POST | `/api/logout` | Logout |
| GET | `/api/status` | Port status |
| POST | `/api/port` | Switch AT port |
| POST | `/api/at` | Send AT command |
| POST | `/api/at/batch` | Send multiple AT commands |

### SMS Inbox
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/sms/inbox` | List SMS (mmcli + AT + local history) |
| GET | `/api/sms` | Same list as array |
| GET | `/api/sms/storage` | AT `CPMS?` storage info |
| POST | `/api/sms/setup` | OpenWrt-style CMGF/CPMS/CNMI setup |
| POST | `/api/sms/send` | Send SMS via mmcli |
| DELETE | `/api/sms/:id` | Delete one SMS |
| DELETE | `/api/sms` | Delete all SMS + clear history |
| GET | `/api/sms/history` | Local history only |
| DELETE | `/api/sms/history` | Clear local history |

### IMEI
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/imei` | Read IMEI via `ATI` |
| POST | `/api/imei/backup` | Backup IMEI to `data/imei/` |
| POST | `/api/imei/preview` | Preview NV550 hex |
| POST | `/api/imei/restore` | Prepare IMEI steps (no auto-apply) |
| POST | `/api/imei/step` | Apply one IMEI step (`confirm=true` for dangerous steps) |

### eSIM
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/esim` | Detection, profiles, job log |
| POST | `/api/esim/switch` | `{iccid}` |
| POST | `/api/esim/add` | `{code}` or `{smdp, matchingId}`, optional `confirmationCode` |
| POST | `/api/esim/delete` | `{iccid, confirmName, confirmYes: "yes"}` |

## SMS notes (DW5821e)

OpenWrt manager style:

```text
AT+CMGF=1
AT+CPMS="ME","ME","ME"
AT+CNMI=2,1,0,0,0
```

- Received SMS is primarily read via **ModemManager** (`mmcli`)
- AT storage may stay empty even when MM has messages
- ModemManager index is **auto-detected** each call (`mmcli -L`)
- Local history keeps previously seen SMS after MM list shrinks

Inbox **Refresh** automatically runs setup then loads messages.

## IMEI NV550 format

Same algorithm as OpenWrt DW5821e manager:

1. Prepend `80A` to IMEI
2. Split into byte pairs
3. Swap nibbles
4. Join with commas

Example:
```text
IMEI: 490154203237518
NV550: 08,4A,09,51,24,30,32,57,81
AT^NV=550,9,"08,4A,09,51,24,30,32,57,81"
```

Recommended flow:
1. Backup current IMEI
2. Prepare new IMEI
3. Step 1 read `AT^NV=550`
4. Step 2 clear `AT^NV=550,"0"`
5. Step 3 write `AT^NV=550,9,"..."`
6. Step 4 restart `AT+CFUN=1,1`
7. Step 5 verify `ATI`

Dangerous steps require explicit confirmation.

## Notes

- `.env`, `data/`, and session files are gitignored
- ModemManager may cache IMEI until modem/service restart
- AT port may need manual switch if `ttyUSB*` mapping changes
- Prefer not running many concurrent AT commands (serial port is exclusive)

## License

Use at your own risk.

## eSIM (eUICC)

Tab **eSIM** muncul otomatis kalau `lpac profile list` berhasil membaca kartu.

- Butuh [lpac](https://github.com/estkme-group/lpac) dengan backend MBIM, dan server dijalankan sebagai root (akses `/dev/cdc-wdm0`).
- Pindah profil: `lpac profile enable` lalu `AT+CFUN=0` dan `AT+CFUN=1`. Internet modem putus sementara.
- **Tambah profil:** upload QR (dibaca di browser dengan jsQR), tempel `LPA:1$...`, atau isi SM-DP+ dan matching ID manual. Butuh internet.
- **Hapus profil:** hanya yang tidak aktif, konfirmasi dengan mengetik nama profil, lalu mengetik `yes`. Permanen.
- Konfigurasi ada di tabel `.env` di atas.
