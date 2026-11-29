const $ = (id) => document.getElementById(id);
const els = {
  dropzone: $('dropzone'), folderLabel: $('folderLabel'), folderPath: $('folderPath'),
  browseBtn: $('browseBtn'), startBtn: $('startBtn'), cancelBtn: $('cancelBtn'), openBtn: $('openBtn'),
  dryRun: $('dryRun'), phase: $('phase'), counts: $('counts'), percent: $('percent'),
  bar: document.querySelector('.bar'), barFill: $('barFill'), currentPath: $('currentPath'),
  statMoved: $('statMoved'), statTotal: $('statTotal'), statSpeed: $('statSpeed'), statEta: $('statEta'),
  years: $('years'), toast: $('toast'),
};

const modeButtons = [...document.querySelectorAll('.seg[data-mode]')];
const MODE_HINTS = {
  year: 'Folders like 2023, 2024 based on capture / creation date.',
  type: 'Folders like Images, Videos, Documents, Audio, Archives, Others.',
};
let mode = 'year';
try { if (localStorage.getItem('sortMode') === 'type') mode = 'type'; } catch {}

function setMode(m) {
  mode = m;
  modeButtons.forEach((b) => {
    const on = b.dataset.mode === m;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
  $('modeHint').textContent = MODE_HINTS[m];
  try { localStorage.setItem('sortMode', m); } catch {}
  if (!running) resetProgress();
}

let folder = null;
let running = false;
let processStart = 0;

const fmt = (n) => n.toLocaleString();
const fmtTime = (s) => {
  if (!isFinite(s) || s < 0) return '—';
  if (s < 60) return `${Math.ceil(s)}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${Math.round(s % 60)}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.remove('hidden');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => els.toast.classList.add('hidden'), 3500);
}

function setFolder(p) {
  folder = p;
  els.folderLabel.textContent = p ? p.split(/[\\/]/).filter(Boolean).pop() || p : 'Drop a folder here or browse';
  els.folderPath.textContent = p || 'No folder selected';
  els.folderPath.title = p || '';
  els.startBtn.disabled = !p || running;
  els.openBtn.classList.toggle('hidden', !p);
  resetProgress();
}

function setPercent(pct) {
  const v = Math.max(0, Math.min(100, pct));
  els.percent.innerHTML = `${Math.floor(v)}<span>%</span>`;
  els.barFill.style.width = `${v}%`;
}

function resetProgress() {
  els.phase.textContent = folder ? 'Ready' : 'Idle';
  els.counts.textContent = folder ? 'Press Start to sort this folder.' : 'Select a folder to begin.';
  setPercent(0);
  els.barFill.classList.remove('done', 'active');
  els.bar.classList.remove('indeterminate');
  els.currentPath.textContent = '—';
  els.statMoved.textContent = '0';
  els.statTotal.textContent = '0';
  els.statSpeed.textContent = '—';
  els.statEta.textContent = '—';
  els.years.innerHTML = '';
}

function renderYears(years) {
  const entries = Object.entries(years || {}).sort(([a, ca], [b, cb]) =>
    mode === 'type' ? cb - ca : a.localeCompare(b));
  els.years.innerHTML = entries
    .map(([y, c]) => `<span class="year-chip"><b>${y}</b>${fmt(c)}</span>`)
    .join('');
}

function setRunning(r) {
  running = r;
  els.startBtn.disabled = r || !folder;
  els.browseBtn.disabled = r;
  els.dryRun.disabled = r;
  modeButtons.forEach((b) => (b.disabled = r));
  els.cancelBtn.classList.toggle('hidden', !r);
  els.startBtn.textContent = r ? 'Sorting…' : 'Start Sorting';
}

window.api.onProgress((p) => {
  if (p.phase === 'scanning') {
    els.phase.textContent = 'Scanning folder…';
    els.counts.textContent = `${fmt(p.found)} files found`;
    els.bar.classList.add('indeterminate');
    els.currentPath.textContent = p.current;
    els.currentPath.title = p.current;
    els.statTotal.textContent = fmt(p.found);
    return;
  }

  els.bar.classList.remove('indeterminate');
  els.barFill.classList.add('active');
  if (!processStart) processStart = performance.now();

  const pct = p.total ? (p.processed / p.total) * 100 : 0;
  setPercent(pct);
  els.phase.textContent = els.dryRun.checked ? 'Previewing…' : 'Sorting files…';
  els.counts.textContent = `${fmt(p.processed)} of ${fmt(p.total)} files` + (p.errorCount ? ` · ${p.errorCount} errors` : '');
  els.currentPath.textContent = p.current || '—';
  els.currentPath.title = p.current || '';
  els.statMoved.textContent = fmt(p.moved);
  els.statTotal.textContent = fmt(p.total);

  const elapsed = (performance.now() - processStart) / 1000;
  if (elapsed > 0.5 && p.processed > 0) {
    const rate = p.processed / elapsed;
    els.statSpeed.textContent = rate >= 10 ? Math.round(rate) : rate.toFixed(1);
    els.statEta.textContent = fmtTime((p.total - p.processed) / rate);
  }
  renderYears(p.years);
});

async function start() {
  if (!folder || running) return;
  resetProgress();
  processStart = 0;
  setRunning(true);
  const dryRun = els.dryRun.checked;
  try {
    const r = await window.api.start(folder, dryRun, mode);
    els.barFill.classList.remove('active');
    renderYears(r.years);
    els.statMoved.textContent = fmt(r.moved);
    els.statTotal.textContent = fmt(r.total);
    els.statEta.textContent = r.status === 'done' ? '0s' : '—';
    els.currentPath.textContent = '—';

    if (r.status === 'cancelled') {
      els.phase.textContent = 'Cancelled';
      els.counts.textContent = `Stopped after ${fmt(r.moved)} of ${fmt(r.total)} files.`;
    } else if (r.total === 0) {
      els.phase.textContent = 'Nothing to do';
      els.counts.textContent = 'No files found to organize.';
      setPercent(0);
    } else {
      setPercent(100);
      els.barFill.classList.add('done');
      const verb = r.dryRun ? 'would be sorted' : 'sorted';
      els.phase.textContent = r.dryRun ? 'Preview complete' : 'Done!';
      els.counts.textContent = `${fmt(r.moved)} files ${verb} into ${Object.keys(r.years).length} ${r.mode === 'type' ? 'type' : 'year'} folders in ${fmtTime(r.elapsedMs / 1000)}` +
        (r.errors.length ? ` · ${r.errors.length} failed` : '');
      if (r.errors.length) console.warn('Errors:', r.errors);
    }
  } catch (err) {
    els.phase.textContent = 'Error';
    els.counts.textContent = err.message;
    els.bar.classList.remove('indeterminate');
  } finally {
    setRunning(false);
  }
}

els.browseBtn.addEventListener('click', async () => {
  const p = await window.api.selectFolder();
  if (p) setFolder(p);
});
modeButtons.forEach((b) => b.addEventListener('click', () => !running && setMode(b.dataset.mode)));
els.startBtn.addEventListener('click', start);
els.cancelBtn.addEventListener('click', () => {
  window.api.cancel();
  els.phase.textContent = 'Cancelling…';
});
els.openBtn.addEventListener('click', () => folder && window.api.openFolder(folder));

// Drag & drop a folder
['dragenter', 'dragover'].forEach((ev) =>
  document.addEventListener(ev, (e) => {
    e.preventDefault();
    if (!running) els.dropzone.classList.add('over');
  })
);
['dragleave', 'drop'].forEach((ev) =>
  document.addEventListener(ev, (e) => {
    e.preventDefault();
    if (ev === 'dragleave' && e.relatedTarget) return;
    els.dropzone.classList.remove('over');
  })
);
document.addEventListener('drop', async (e) => {
  if (running) return;
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const p = window.api.pathForFile(file);
  if (await window.api.validateFolder(p)) setFolder(p);
  else toast('Please drop a folder, not a file.');
});

setMode(mode);
