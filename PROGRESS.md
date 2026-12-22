# PROGRESS — at-terminal

Log kemajuan. Ditulis dari yang terbaru ke yang lama.

---

## 2026-12-22 — Rework UI mobile & polish visual

**Masalah (hasil audit):** tampilan berantakan saat dibuka di HP (lebar 375px).
Diukur dengan Chrome headless + mock API (screenshot sebelum/sesudah).

| # | Masalah sebelum | Akar masalah | Perbaikan |
|---|-----------------|--------------|-----------|
| 1 | Tab bar: tombol **eSIM menyembul keluar layar** (right: 394px > 375px), terpotong & susah ditekan | `.tabs` tanpa overflow, `.tab` tak bisa menyusut (`flex: 1` + padding besar) | `.tabs` dibuat `overflow-x: auto` (scroll horizontal, scrollbar disembunyikan); di ≤600px tiap tab `flex: 1 1 0` + `min-width: 0` + padding/font dipengecil — 5 tab muat penuh, label tak terpotong |
| 2 | Topbar: 3 baris vertikal acak, dropdown port value tak terbaca, Logout sendirian | `.topbar` flex-column di mobile tanpa struktur | Di ≤600px topbar jadi grid: baris 1 = brand + status, baris 2 = port (full-width, value terbaca) + Logout |
| 3 | Status ONLINE/OFFLINE hanya teks, tak ada indikator cepat | — | Ditambah **dot port** (hijau/merah, pulse) di control port + status di-footer; `checkStatus()` di- refactor (`setPortUI`) dan **populated ulang opsi port dari `availablePorts`** (dulu hanya 2 opsi hardcoded di HTML) |
| 4 | File input native eSIM ("Choose File / No file chosen") — jelek & kecil di HP | input `<input type=file>` native | Disembunyikan (`.file-hidden`, off-canvas + `clip`); diganti `<label class="file-btn">` "📷 Pilih gambar QR" (tap-target 44px). Status QR kini berwarna (ok/err) via `form-status` |
| 5 | Head kartu "💬 SMS Inbox": judul 2 baris, tombol Refresh/Delete menumpuk tidak rata | `.card-head` `flex-wrap: nowrap` + tombol `.btn-grid` di dalam head | `.card-head` jadi `flex-wrap: wrap`; di mobile tombol full-width rata |
| 6 | Baris profil eSIM: nama terpotong, tombol "Aktifkan/Hapus" menumpuk vertikal | `.esim-item` tanpa wrap, `.btn-grid` tak dirancang untuk context ini | `.esim-item` `flex-wrap: wrap`; `.actions` baru (di eSIM) di mobile jadi full-width, tombol `flex: 1` rata |
| 7 | Baris SMS: meta (badge+time) menumpuk aneh di atas text, tombol Hapus kecil | `.inbox-item-top` tanpa wrap | wrap + di mobile `flex-direction: column`; `.inbox-actions` di mobile tombol full-width |
| 8 | Baris step IMEI: tombol "Jalankan" terdampar sendirian | grid 3 kolom kaku | di mobile jadi 2 kolom: nomor span 2 baris, tombol full-width di bawah |
| 9 | Input AT di mobile: prompt "AT>" + input + tombol Kirim 3 baris acak | `.input-row` column tanpa styling | `display: none` prompt (input sudah cukup jelas), input & tombol full-width berurutan rapi; `autofocus` pada pindah-tab **dimatikan di mobile** (keyboard tak lagi muncul tiba-tiba) |
| 10 | Halaman login: desain dasar (hitam-hijau "matrix") tak senada dengan app | `login.css` berdiri sendiri | Login ditulis ulang memakai token warna yang sama (`style.css` dimuat duluan di `login.html`): card gradien, icon, input mono, tombol gradien. Teks error 429 (rate-limit) kini ramah. `autocomplete` password diperbaiki |
| 11 | Detail polish: status text IMEI/Inbox pakai inline `style.color` (tak konsisten) | — | Kelas `.form-status` + `.ok/.err` menggantikan inline style (`imei.js`, `inbox.js`) |
| 12 | Detail polish: log eSIM inline style; log preset inline style; font tak ada fallback untuk layar kecil; tak ada `theme-color`; tak ada safe-area; tak ada `prefers-reduced-motion` | — | Semua inline style di HTML dipindah ke CSS; `meta theme-color`, `viewport-fit=cover` + `env(safe-area-inset-*)`; tap-target minimal 44px (`--tap`); reduced-motion; tab switch fade-in halus; scrollbar gutter stabil |

**Berkas yang diubah:**

- `public/index.html` — viewport/theme-color, cache-bust `style.css?v=5`, port-control baru (dot + label), file-input eSIM → label, kelas log
- `public/login.html` — struktur + markup login baru
- `public/css/style.css` — ditulis ulang: token warna lebih konsisten, topbar/tabs responsive benar, tap-targets, `.form-status`, `.file-btn`, safe-area, reduced-motion
- `public/css/login.css` — ditulis ulang, memakai token `style.css`
- `public/js/app.js` — `setPortUI()` + populate opsi port dari API; guard `focus()` mobile
- `public/js/imei.js`, `public/js/inbox.js` — status via kelas (bukan inline style)
- `public/js/esim.js` — `qrStatus()` berwarna, reset file input benar, kelas `.actions`
- `server.js` — `/css/style.css` ditambahkan ke daftar asset publik (login.html memakainya)

**Verifikasi:** Chrome headless 375px / 768px / 1440px + mock API.
- Sebelum: 5 elemen overflow (tab eSIM keluar layar).
- Sesudah: **0 elemen overflow di semua lebar**, semua label tab muat penuh (`clientWidth == scrollWidth`), login & desktop rapi.
- `node --check` lulus untuk semua `public/js/*.js`.

Catatan: perubahan **UI murni + 1 baris** allowlist auth di `server.js` — tidak ada perubahan logika AT/eSIM/IMEI.

---

## Sebelumnya

- `b0199b7` — README + screenshot dokumentasi (4 gambar tab)
- `0f1f0e3` — install.sh: cek versi libmbim & driver kernel, buang test build lpac
- `38a6175` — Rilis awal: AT web terminal DW5821e + eSIM + SMS inbox
