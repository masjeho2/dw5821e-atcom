// Tab eSIM — hanya muncul kalau kartu eUICC terdeteksi
const Esim = (() => {
  let timer = null;

  const $ = (id) => document.getElementById(id);

  function showTab(show) {
    const btn = $('tab-btn-esim');
    if (btn) btn.hidden = !show;
  }

  function showJob(job) {
    const el = $('esim-log');
    if (!el) return;
    el.textContent = (job?.log || []).join('\n') || 'Belum ada aktivitas.';
    el.scrollTop = el.scrollHeight;
  }

  function render(profiles, busy) {
    const list = $('esim-list');
    list.textContent = '';
    for (const p of profiles) {
      const row = document.createElement('div');
      row.className = 'inbox-item esim-item';

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'inbox-from';
      name.textContent = p.name;
      const sub = document.createElement('div');
      sub.className = 'inbox-time';
      sub.textContent = `${p.provider} ···${String(p.iccid).slice(-4)}`;
      info.append(name, sub);

      const btn = document.createElement('button');
      btn.className = p.enabled ? 'btn btn-ok' : 'btn btn-primary';
      btn.textContent = p.enabled ? 'AKTIF' : 'Aktifkan';
      btn.disabled = p.enabled || busy;
      btn.onclick = () => switchTo(p);

      const actions = document.createElement('div');
      actions.className = 'actions';
      actions.append(btn);
      if (!p.enabled) {
        const del = document.createElement('button');
        del.className = 'btn btn-danger';
        del.textContent = 'Hapus';
        del.disabled = busy;
        del.onclick = () => remove(p);
        actions.append(del);
      }

      row.append(info, actions);
      list.append(row);
    }
  }

  async function load() {
    try {
      const data = await apiGet('/api/esim');
      showTab(data.detected);
      showJob(data.job);
      $('esim-add-btn').disabled = !!data.job?.running;
      if (data.job?.running) {
        $('esim-status').textContent = 'Sedang diproses...';
        lock();
        poll();
        return;
      }
      render(data.profiles, false);
      $('esim-status').textContent = data.detected
        ? `${data.profiles.length} profil`
        : `eSIM tidak terdeteksi: ${data.error || ''}`;
    } catch (err) {
      $('esim-status').textContent = `Error: ${err.message}`;
      // koneksi bisa putus saat radio di-cycle, coba lagi
      if (timer) poll();
    }
  }

  function poll() {
    clearTimeout(timer);
    timer = setTimeout(load, 3000);
  }

  async function switchTo(p) {
    if (!confirm(`Pindah ke profil "${p.name}"?\n\nInternet modem akan putus sekitar 1 menit.`)) return;
    await run('/api/esim/switch', { iccid: p.iccid });
  }

  function lock() {
    document.querySelectorAll('#esim-list button, #esim-add-btn').forEach((b) => (b.disabled = true));
  }

  function qrStatus(msg, type = 'info') {
    const el = $('esim-qr-status');
    if (!el) return;
    el.textContent = msg || '';
    el.className = 'form-status' + (type === 'info' ? '' : ' ' + type);
  }

  async function run(url, body) {
    lock();
    $('esim-status').textContent = 'Memulai...';
    let ok = false;
    try {
      const data = await apiPost(url, body);
      ok = data.success;
      if (!ok) alert(data.error || 'Gagal');
    } catch (err) {
      alert(err.message);
    }
    clearTimeout(timer);
    timer = setTimeout(load, 1000);
    return ok;
  }

  async function remove(p) {
    const typed = prompt(`Hapus PERMANEN profil "${p.name}"?\nKode aktivasinya belum tentu bisa dipakai lagi.\n\nKetik nama profil untuk konfirmasi:`);
    if (typed === null) return;
    const yes = prompt(`Yakin hapus "${p.name}"? Ketik yes untuk menghapus:`);
    if (yes === null) return;
    await run('/api/esim/delete', { iccid: p.iccid, confirmName: typed, confirmYes: yes });
  }

  async function add() {
    const val = (id) => $(id).value.trim();
    const body = {
      code: val('esim-code'),
      smdp: val('esim-smdp'),
      matchingId: val('esim-mid'),
      confirmationCode: val('esim-cc')
    };
    if (!body.code && !body.smdp) {
      alert('Upload QR, tempel kode aktivasi, atau isi alamat SM-DP+');
      return;
    }
    if (!confirm('Unduh dan pasang profil ini?')) return;
    if (await run('/api/esim/add', body)) {
      ['esim-code', 'esim-smdp', 'esim-mid', 'esim-cc'].forEach((id) => ($(id).value = ''));
      const file = $('esim-qr');
      if (file) file.value = '';
      qrStatus('Profil ditambahkan — cek daftar di atas.', 'ok');
    }
  }

  // QR dibaca di browser, gambarnya tidak dikirim ke server
  async function readQr(file) {
    $('esim-code').value = '';
    qrStatus('Membaca QR...', 'info');
    try {
      const img = await createImageBitmap(file);
      let found = null;
      // coba beberapa ukuran: foto besar sering gagal di resolusi asli
      for (const max of [1000, 1600, 600]) {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        found = jsQR(data.data, data.width, data.height);
        if (found) break;
      }
      if (!found) qrStatus('QR tidak terbaca. Potong gambar di sekitar QR atau isi manual.', 'err');
      else if (!/^(LPA:)?1\$/i.test(found.data)) qrStatus('QR terbaca, tapi bukan kode eSIM.', 'err');
      else {
        $('esim-code').value = found.data;
        qrStatus('QR terbaca. Klik "Unduh Profil".', 'ok');
      }
    } catch (err) {
      qrStatus(`Gambar tidak bisa dibuka: ${err.message}`, 'err');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('esim-qr').addEventListener('change', (e) => e.target.files[0] && readQr(e.target.files[0]));
  });

  return { load, add };
})();
