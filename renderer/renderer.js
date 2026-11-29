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

// ---------- Nerd mode ----------
const nerdEls = {
  toggle: $('nerdToggle'), panel: $('nerdPanel'), exportBtn: $('exportBtn'),
  tabs: [...document.querySelectorAll('.tab[data-tab]')],
  filesCount: $('filesCount'), logCount: $('logCount'),
  summaryList: $('summaryList'), bdGroup: $('bdGroup'), bdType: $('bdType'), bdExt: $('bdExt'), bdSource: $('bdSource'),
  fileSearch: $('fileSearch'), statusFilter: $('statusFilter'), filesBody: $('filesBody'), filesNote: $('filesNote'),
  logBox: $('logBox'), logErrorsOnly: $('logErrorsOnly'), logFollow: $('logFollow'),
};
const MAX_ROWS = 500;   // rows rendered in the files table (filter to narrow down)
const MAX_LOG = 2000;   // log lines rendered
let nerd = { files: [], log: [], meta: null };
let nerdTab = 'summary';
let nerdTimer = null;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtBytes = (b) => {
  if (b == null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${i ? b.toFixed(1) : b} ${u[i]}`;
};
const fmtClock = (t) => new Date(t).toLocaleTimeString([], { hour12: false }) + '.' + String(t % 1000).padStart(3, '0');
const fmtDate = (d) => {
  if (!d) return '—';
  const x = new Date(String(d).replace(' +0000', 'Z').replace(' ', 'T'));
  if (isNaN(x)) return d;
  const p2 = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())} ${p2(x.getHours())}:${p2(x.getMinutes())}`;
};

function countBy(arr, key) {
  const m = {};
  for (const f of arr) if (f[key] != null) m[f[key]] = (m[f[key]] || 0) + 1;
  return Object.entries(m).sort((a, b) => b[1] - a[1]);
}
const chips = (entries) =>
  entries.length ? entries.map(([k, c]) => `<span class="year-chip"><b>${esc(k)}</b>${fmt(c)}</span>`).join('') : '<span class="empty">—</span>';

function renderSummary() {
  const m = nerd.meta;
  const f = nerd.files;
  const bytes = f.reduce((a, x) => a + (x.size || 0), 0);
  const errs = f.filter((x) => x.status === 'error').length;
  const avgMs = f.length ? (f.reduce((a, x) => a + (x.ms || 0), 0) / f.length).toFixed(1) : '—';
  const r = m && m.result;
  const rows = m ? [
    ['Folder', m.folder],
    ['Mode', m.mode === 'type' ? 'By type (file extension)' : 'By year (EXIF → Spotlight → modified date)'],
    ['Preview only', m.dryRun ? 'Yes' : 'No'],
    ['Platform', window.api.platform],
    ['Started', new Date(m.startedAt).toLocaleString()],
    ['Status', r ? r.status : running ? 'running' : '—'],
    ['Elapsed', r ? fmtTime(r.elapsedMs / 1000) : '—'],
    ['Files found', r ? fmt(r.total) : els.statTotal.textContent],
    ['Files processed', fmt(f.length)],
    ['Errors', fmt(errs)],
    ['Total size', fmtBytes(bytes)],
    ['Avg time per file', `${avgMs} ms`],
  ] : [['Status', 'No run yet. Press Start to collect details.']];
  nerdEls.summaryList.innerHTML = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  nerdEls.bdGroup.innerHTML = chips(countBy(f, 'group'));
  nerdEls.bdType.innerHTML = chips(countBy(f, 'type'));
  nerdEls.bdExt.innerHTML = chips(countBy(f, 'ext').slice(0, 30));
  nerdEls.bdSource.innerHTML = chips(countBy(f, 'source'));
}

const shortSource = (src) => !src ? '—'
  : src.startsWith('Spotlight') ? 'Spotlight'
  : src === 'File modified date' ? 'Modified date'
  : src.replace('DateTimeOriginal', 'taken').replace('CreateDate', 'created').replace('ModifyDate', 'modified').replace('Extension ', 'ext ');

function renderFiles() {
  const q = nerdEls.fileSearch.value.trim().toLowerCase();
  const st = nerdEls.statusFilter.value;
  const match = nerd.files.filter((f) =>
    (!st || f.status === st) &&
    (!q || [f.name, f.type, f.ext, f.group, f.source, f.status, f.src, f.error].some((v) => v && String(v).toLowerCase().includes(q)))
  );
  const shown = match.slice(-MAX_ROWS).reverse(); // newest first
  nerdEls.filesBody.innerHTML = shown.map((f) => `<tr title="${esc(f.src)}${f.dest ? '\n→ ' + esc(f.dest) : ''}${f.error ? '\n' + esc(f.error) : ''}">
      <td class="name">${esc(f.name)}</td>
      <td><span class="status ${esc(f.status)}">${esc(f.status)}</span></td>
      <td>${esc(f.type)} <span class="note">${esc(f.ext)}</span></td>
      <td class="num">${fmtBytes(f.size)}</td>
      <td>${esc(f.group ?? '—')}</td>
      <td title="${esc(f.source || '')}">${esc(shortSource(f.source))}</td>
      <td title="${esc(f.date || '')}">${esc(f.date ? fmtDate(f.date) : '—')}</td>
    </tr>`).join('');
  nerdEls.filesNote.textContent = !nerd.files.length ? 'No files processed yet.'
    : match.length > MAX_ROWS ? `Showing newest ${fmt(MAX_ROWS)} of ${fmt(match.length)} matching files. Use the filter or Export for the full list.`
    : `${fmt(match.length)} of ${fmt(nerd.files.length)} files. Hover a row to see full paths.`;
}

function renderLog() {
  const lines = nerdEls.logErrorsOnly.checked ? nerd.log.filter((l) => l.level !== 'info') : nerd.log;
  const shown = lines.slice(-MAX_LOG);
  nerdEls.logBox.innerHTML = (lines.length > MAX_LOG ? `<span class="ts">… ${fmt(lines.length - MAX_LOG)} earlier lines (use Export for the full log)</span>\n` : '') +
    (shown.length ? shown.map((l) => `<span class="ts">${fmtClock(l.t)}</span> <span class="lv-${l.level}">[${l.level.toUpperCase().padEnd(5)}] ${esc(l.msg)}</span>`).join('\n') : '<span class="ts">No log yet.</span>');
  if (nerdEls.logFollow.checked) nerdEls.logBox.scrollTop = nerdEls.logBox.scrollHeight;
}

function renderNerd() {
  nerdTimer = null;
  nerdEls.filesCount.textContent = fmt(nerd.files.length);
  nerdEls.logCount.textContent = fmt(nerd.log.length);
  nerdEls.exportBtn.disabled = !nerd.meta || running;
  if (!nerdEls.toggle.checked) return;
  if (nerdTab === 'summary') renderSummary();
  else if (nerdTab === 'files') renderFiles();
  else renderLog();
}
const scheduleNerd = () => { if (!nerdTimer) nerdTimer = setTimeout(renderNerd, 200); };

function setNerdTab(t) {
  nerdTab = t;
  nerdEls.tabs.forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
  ['summary', 'files', 'log'].forEach((k) => $(`tab-${k}`).classList.toggle('hidden', k !== t));
  renderNerd();
}

function setNerdVisible(on) {
  nerdEls.toggle.checked = on;
  nerdEls.panel.classList.toggle('hidden', !on);
  document.body.classList.toggle('nerd-on', on);
  window.api.setNerdLayout(on);
  try { localStorage.setItem('nerdMode', on ? '1' : '0'); } catch {}
  renderNerd();
}

window.api.onNerd((b) => {
  if (b.files.length) nerd.files.push(...b.files);
  if (b.log.length) nerd.log.push(...b.log);
  scheduleNerd();
});

nerdEls.toggle.addEventListener('change', () => setNerdVisible(nerdEls.toggle.checked));
nerdEls.tabs.forEach((b) => b.addEventListener('click', () => setNerdTab(b.dataset.tab)));
nerdEls.fileSearch.addEventListener('input', scheduleNerd);
nerdEls.statusFilter.addEventListener('change', renderNerd);
nerdEls.logErrorsOnly.addEventListener('change', renderNerd);
nerdEls.exportBtn.addEventListener('click', async () => {
  try {
    const p = await window.api.exportReport();
    if (p) toast(`Saved ${p.split(/[\\/]/).pop()}`);
  } catch (err) {
    toast(`Export failed: ${err.message}`);
  }
});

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
  nerd = { files: [], log: [], meta: { folder, mode, dryRun, startedAt: new Date().toISOString(), result: null } };
  renderNerd();
  try {
    const r = await window.api.start(folder, dryRun, mode);
    nerd.meta.result = r;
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
    scheduleNerd();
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
let nerdSaved = false;
try { nerdSaved = localStorage.getItem('nerdMode') === '1'; } catch {}
setNerdVisible(nerdSaved);
