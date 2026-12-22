// App bootstrap / UI shell

function switchTab(name) {
  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === name);
  });
  document.querySelectorAll('.tab-panel').forEach(p => {
    p.classList.toggle('active', p.id === `tab-${name}`);
  });

  if (name === 'terminal' && window.matchMedia('(min-width: 720px)').matches) {
    document.getElementById('at-input')?.focus();
  }
  if (name === 'imei') {
    Imei.checkPending();
  }
  if (name === 'esim') {
    Esim.load();
  }
  if (name === 'inbox') {
    if (typeof Inbox !== 'undefined') Inbox.onShow();
  } else if (typeof Inbox !== 'undefined') {
    Inbox.stopAuto();
  }
}

function setPortUI(port, ok, label) {
  const portStatus = document.getElementById('port-status');
  const portDot = document.getElementById('port-dot');
  const portSelect = document.getElementById('port-select');
  const portName = document.getElementById('port-name');

  if (portStatus) {
    portStatus.textContent = label || (ok ? 'ONLINE' : 'OFFLINE');
    portStatus.className = 'badge ' + (ok ? 'badge-green' : 'badge-red');
  }
  if (portDot) portDot.classList.toggle('ok', !!ok);
  if (portName) portName.textContent = port || (portSelect && portSelect.value) || '--';

  if (portSelect && port) {
    if (![...portSelect.options].some(o => o.value === port)) {
      const o = document.createElement('option');
      o.value = port;
      o.textContent = port;
      portSelect.append(o);
    }
    portSelect.value = port;
  }
}

async function checkStatus() {
  try {
    const data = await apiGet('/api/status');
    if (data.availablePorts && Array.isArray(data.availablePorts) && data.availablePorts.length >= 2) {
      const sel = document.getElementById('port-select');
      if (sel) {
        const cur = sel.value;
        sel.innerHTML = '';
        for (const p of data.availablePorts) {
          const o = document.createElement('option');
          o.value = p;
          o.textContent = p;
          sel.append(o);
        }
        if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
      }
    }
    setPortUI(data.port, data.portOk);
  } catch {
    setPortUI(null, false, 'ERROR');
  }
}

async function switchPort(port) {
  try {
    const data = await apiPost('/api/port', { port });
    if (data.success) {
      Terminal.addLine(`[PORT] Switched to ${data.port}`, 'info');
      await checkStatus();
    } else {
      Terminal.addLine(`[PORT ERROR] ${data.error}`, 'err');
    }
  } catch (err) {
    Terminal.addLine(`[PORT ERROR] ${err.message}`, 'err');
  }
}

async function doLogout() {
  if (!confirm('Logout?')) return;
  try {
    await apiPost('/api/logout');
  } catch (_) {}
  window.location.href = '/login.html';
}

// Global wrappers used by HTML onclick
function sendCommand() { return Terminal.send(); }
function quick(cmd) { return Terminal.quick(cmd); }
function confirmQuick(cmd, msg) { return Terminal.confirmQuick(cmd, msg); }
function clearTerminal() { return Terminal.clear(); }

function readIMEI() { return Imei.read(); }
function backupIMEI() { return Imei.backup(); }
function listBackup() { return Imei.listBackup(); }
function prepareIMEI() { return Imei.prepare(); }
function previewIMEI() { return Imei.preview(); }
function checkPending() { return Imei.checkPending(); }
function cancelPending() { return Imei.cancelPending(); }
function applyImeiStep(step) { return Imei.applyStep(step); }

// Init
document.addEventListener('DOMContentLoaded', () => {
  Terminal.bind();
  checkStatus();
  setInterval(checkStatus, 30000);
  setTimeout(() => Imei.read(), 1500);
  Imei.checkPending();
  Esim.load();
});
