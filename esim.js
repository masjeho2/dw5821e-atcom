/**
 * eSIM (eUICC) via lpac: deteksi kartu, daftar profil, pindah profil.
 * Setelah enable, radio di-cycle (CFUN=0 -> CFUN=1) supaya modem membaca ulang kartu.
 */
const { execFile, exec } = require('child_process');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = function createEsim(execAT, opts = {}) {
  const bin = process.env.LPAC_BIN || '/root/lpac/build/src/lpac';
  const env = {
    ...process.env,
    LPAC_APDU: process.env.LPAC_APDU || 'mbim',
    LPAC_APDU_MBIM_DEVICE: process.env.LPAC_APDU_MBIM_DEVICE || '/dev/cdc-wdm0',
    LPAC_APDU_MBIM_USE_PROXY: process.env.LPAC_APDU_MBIM_USE_PROXY || '1'
  };
  const afterCmd = process.env.ESIM_AFTER_SWITCH || '';
  const delay = opts.delay ?? 3000;

  let chain = Promise.resolve(); // satu proses lpac dalam satu waktu
  let job = { running: false, log: [], ok: null };

  function lpac(args, timeout = 60000) {
    const run = () => new Promise((resolve) => {
      execFile(bin, args, { env, timeout }, (err, stdout) => {
        // ambil baris hasil "lpa" terakhir (baris progress diabaikan)
        const lines = String(stdout || '').trim().split('\n').reverse();
        for (const line of lines) {
          try {
            const j = JSON.parse(line);
            if (j.type === 'lpa') return resolve(j.payload);
          } catch (_) {}
        }
        resolve({ code: -1, message: err ? (err.code === 'ENOENT' ? `lpac tidak ditemukan: ${bin}` : err.message) : 'Output lpac tidak dikenali' });
      });
    });
    const result = chain.then(run);
    chain = result.catch(() => {});
    return result;
  }

  async function list() {
    // saat radio sedang di-cycle, kartu tidak bisa dibaca
    if (job.running) return { success: true, detected: true, profiles: [], job };
    const r = await lpac(['profile', 'list']);
    if (r.code !== 0 || !Array.isArray(r.data)) {
      return { success: true, detected: false, error: `${r.message || 'gagal'} ${typeof r.data === 'string' ? r.data : ''}`.trim(), profiles: [], job };
    }
    const profiles = r.data.map((p) => ({
      iccid: p.iccid,
      name: p.profileNickname || p.profileName || p.serviceProviderName || '-',
      provider: p.serviceProviderName || '',
      enabled: p.profileState === 'enabled'
    }));
    return { success: true, detected: true, profiles, job };
  }

  function log(msg) {
    job.log.push(`[${new Date().toLocaleTimeString('id-ID')}] ${msg}`);
    console.log('[ESIM]', msg);
  }

  const atOk = (res) => /\bOK\b/.test(res) && !/ERROR/.test(res);

  async function radioCycle() {
    log('Matikan radio (AT+CFUN=0)...');
    if (!atOk(await execAT('AT+CFUN=0', 8000))) log('CFUN=0 tidak menjawab OK, lanjut nyalakan radio');
    await sleep(delay);
    // radio wajib menyala lagi, coba beberapa kali
    for (let i = 1; i <= 5; i++) {
      log(`Nyalakan radio (AT+CFUN=1), percobaan ${i}...`);
      if (atOk(await execAT('AT+CFUN=1', 8000))) return true;
      await sleep(delay);
    }
    return false;
  }

  async function waitNetwork() {
    for (let i = 0; i < 20; i++) {
      await sleep(delay);
      const m = String(await execAT('AT+COPS?', 4000)).match(/\+COPS:\s*\d+,\d+,"([^"]+)"/);
      if (m) return m[1];
    }
    return null;
  }

  function runAfter() {
    return new Promise((resolve) => {
      exec(afterCmd, { timeout: 90000 }, (err, stdout, stderr) => {
        log(err ? `ESIM_AFTER_SWITCH gagal: ${(stderr || err.message).trim()}` : 'ESIM_AFTER_SWITCH selesai');
        resolve(!err);
      });
    });
  }

  async function doSwitch(iccid, name) {
    log(`Mengaktifkan profil "${name}"...`);
    const r = await lpac(['profile', 'enable', iccid]);
    if (r.code !== 0) {
      log(`Gagal enable: ${r.message} ${typeof r.data === 'string' ? r.data : ''}`);
      return false;
    }
    if (!(await radioCycle())) {
      log('Radio gagal menyala. Kirim AT+CFUN=1 dari tab Terminal.');
      return false;
    }
    log('Menunggu jaringan...');
    const operator = await waitNetwork();
    log(operator ? `Terdaftar di ${operator}` : 'Belum terdaftar di jaringan. Cek sinyal / profil.');
    if (afterCmd && !(await runAfter())) return false;
    return !!operator;
  }

  // Lapor ke server operator (wajib menurut GSMA). Gagal tidak apa-apa, tetap tersimpan di kartu.
  async function sendNotifications() {
    const r = await lpac(['notification', 'process', '-a', '-r'], 120000);
    if (r.code !== 0) log('Notifikasi ke operator belum terkirim (tersimpan di kartu)');
  }

  const errText = (r) => `${r.message} ${typeof r.data === 'string' ? r.data : ''}`.trim();

  // Berjalan di background: tetap selesai walau koneksi browser putus
  function startJob(fn) {
    job = { running: true, log: [], ok: null };
    const current = job;
    fn()
      .then((ok) => { current.ok = ok; })
      .catch((e) => { log(`Error: ${e.message}`); current.ok = false; })
      .finally(() => { current.running = false; });
    return { success: true };
  }

  async function findProfile(iccid) {
    if (!/^\d{18,20}$/.test(String(iccid))) return { error: 'ICCID tidak valid' };
    const r = await lpac(['profile', 'list']);
    if (r.code !== 0) return { error: errText(r) };
    const p = r.data.find((x) => x.iccid === iccid);
    if (!p) return { error: 'Profil tidak ditemukan' };
    return { profile: p, name: p.profileNickname || p.profileName || p.serviceProviderName || '-' };
  }

  const BUSY = { success: false, error: 'Masih ada proses eSIM yang berjalan' };

  async function switchTo(iccid) {
    if (job.running) return BUSY;
    const { profile, name, error } = await findProfile(iccid);
    if (error) return { success: false, error };
    if (profile.profileState === 'enabled') return { success: false, error: 'Profil sudah aktif' };
    if (job.running) return BUSY;
    return startJob(async () => {
      const ok = await doSwitch(iccid, name);
      if (ok) await sendNotifications();
      return ok;
    });
  }

  async function remove(iccid, confirmName, confirmYes) {
    if (job.running) return BUSY;
    if (String(confirmYes).trim().toLowerCase() !== 'yes') return { success: false, error: 'Hapus dibatalkan: harus mengetik yes' };
    const { profile, name, error } = await findProfile(iccid);
    if (error) return { success: false, error };
    if (profile.profileState === 'enabled') return { success: false, error: 'Profil aktif tidak boleh dihapus' };
    if (String(confirmName).trim() !== name.trim()) return { success: false, error: 'Nama konfirmasi tidak cocok' };
    if (job.running) return BUSY;
    return startJob(async () => {
      log(`Menghapus profil "${name}"...`);
      const r = await lpac(['profile', 'delete', iccid]);
      if (r.code !== 0) { log(`Gagal hapus: ${errText(r)}`); return false; }
      log('Profil terhapus');
      await sendNotifications();
      return true;
    });
  }

  // code: "LPA:1$smdp$matchingId[$oid[$1]]" (dari QR), atau isi smdp + matchingId manual
  function add({ code, smdp, matchingId, confirmationCode } = {}) {
    if (job.running) return BUSY;
    let host = String(smdp || '').trim();
    let mid = String(matchingId || '').trim();
    const cc = String(confirmationCode || '').trim();
    const full = String(code || '').trim();
    if (full) {
      const part = full.replace(/^LPA:/i, '').split('$');
      if (part[0] !== '1' || !part[1]) return { success: false, error: 'Format kode aktivasi salah (harus LPA:1$...)' };
      host = part[1];
      mid = part[2] || '';
      if (part[4] === '1' && !cc) return { success: false, error: 'Profil ini butuh kode konfirmasi' };
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9.-]*(:\d{1,5})?$/.test(host)) return { success: false, error: 'Alamat SM-DP+ tidak valid' };
    if (!/^[A-Za-z0-9._-]{0,255}$/.test(mid)) return { success: false, error: 'Matching ID tidak valid' };
    if (cc.length > 64) return { success: false, error: 'Kode konfirmasi terlalu panjang' };

    const args = ['profile', 'download', '-s', host];
    if (mid) args.push('-m', mid);
    if (cc) args.push('-c', cc);
    return startJob(async () => {
      log(`Mengunduh profil dari ${host}... jangan cabut modem`);
      const r = await lpac(args, 300000);
      if (r.code !== 0) { log(`Gagal unduh: ${errText(r)}`); return false; }
      log('Profil terpasang (belum aktif)');
      await sendNotifications();
      return true;
    });
  }

  return { list, switchTo, add, remove, status: () => job };
};
