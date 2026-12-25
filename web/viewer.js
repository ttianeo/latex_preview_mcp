import * as pdfjsLib from '/assets/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/pdfjs/pdf.worker.min.mjs';

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const memoryStorage = new Map();
function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryStorage.get(key) ?? null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryStorage.set(key, value);
  }
}

function extractProjectId() {
  const match = /^\/p\/([a-z0-9-]+)$/.exec(window.location.pathname);
  return match ? match[1] : null;
}

const projectId = extractProjectId();

const els = {
  projectSelect: document.getElementById('projectSelect'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pageInput: document.getElementById('pageInput'),
  pageCount: document.getElementById('pageCount'),
  zoomOutBtn: document.getElementById('zoomOutBtn'),
  zoomInBtn: document.getElementById('zoomInBtn'),
  zoomSelect: document.getElementById('zoomSelect'),
  statusBadge: document.getElementById('statusBadge'),
  statusSpinner: document.getElementById('statusSpinner'),
  statusText: document.getElementById('statusText'),
  statusErrCount: document.getElementById('statusErrCount'),
  statusWarnCount: document.getElementById('statusWarnCount'),
  splitActionsWrap: document.getElementById('splitActionsWrap'),
  recompileBtn: document.getElementById('recompileBtn'),
  actionsMenuBtn: document.getElementById('actionsMenuBtn'),
  actionsMenu: document.getElementById('actionsMenu'),
  watchBtn: document.getElementById('watchBtn'),
  watchSwitch: document.getElementById('watchSwitch'),
  downloadBtn: document.getElementById('downloadBtn'),
  diagMenuBtn: document.getElementById('diagMenuBtn'),
  diagMenuBadge: document.getElementById('diagMenuBadge'),
  themeBtn: document.getElementById('themeBtn'),
  themeSwitch: document.getElementById('themeSwitch'),
  connectionBanner: document.getElementById('connectionBanner'),
  viewport: document.getElementById('viewport'),
  pagesContainer: document.getElementById('pagesContainer'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyMessage: document.getElementById('emptyMessage'),
  diagDrawer: document.getElementById('diagDrawer'),
  diagSummary: document.getElementById('diagSummary'),
  diagMeta: document.getElementById('diagMeta'),
  diagBody: document.getElementById('diagBody'),
  copyDiagBtn: document.getElementById('copyDiagBtn'),
  closeDiagBtn: document.getElementById('closeDiagBtn'),
};

const state = {
  project: null,
  pdfDoc: null,
  loadedBuildId: null,
  loadSeq: 0,
  numPages: 0,
  currentPage: 1,
  zoomMode: storageGet('latex-preview-zoom') || 'fit-width',
  effectiveScale: 1,
  pageSlots: [],
  renderTasks: new Map(),
  renderedScaleByPage: new Map(),
  observer: null,
  diagnostics: [],
  notices: [],
  watchState: 'running',
  eventSource: null,
  isUpdatingZoom: false,
};

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  storageSet('latex-preview-theme', theme);
  const isDark = theme === 'dark';
  if (els.themeBtn) {
    els.themeBtn.setAttribute('aria-checked', String(isDark));
  }
  if (els.themeSwitch) {
    els.themeSwitch.classList.toggle('is-on', isDark);
  }
}

function setActionsMenuOpen(open) {
  if (!els.actionsMenu || !els.actionsMenuBtn || !els.splitActionsWrap) return;
  els.actionsMenu.classList.toggle('hidden', !open);
  els.actionsMenuBtn.setAttribute('aria-expanded', String(open));
  els.splitActionsWrap.classList.toggle('menu-open', open);
}

{
  const savedTheme = storageGet('latex-preview-theme');
  const prefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));
  if ([...els.zoomSelect.options].some((o) => o.value === state.zoomMode)) {
    els.zoomSelect.value = state.zoomMode;
  } else {
    state.zoomMode = 'fit-width';
    els.zoomSelect.value = 'fit-width';
  }
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatusBadge(kind, options = {}) {
  const {
    text = '',
    spinning = false,
    detail = '',
    errCount = 0,
    warnCount = 0,
  } = options;

  els.statusBadge.classList.remove('status-ok', 'status-err', 'status-err-text', 'status-busy', 'status-idle');
  if (kind) {
    els.statusBadge.classList.add(kind);
  }

  els.statusSpinner.classList.toggle('hidden', !spinning);

  els.statusText.textContent = text;
  els.statusText.classList.toggle('hidden', !text);

  if (errCount > 0) {
    els.statusErrCount.textContent = String(errCount);
    els.statusErrCount.classList.remove('hidden');
  } else {
    els.statusErrCount.textContent = '';
    els.statusErrCount.classList.add('hidden');
  }

  if (warnCount > 0) {
    els.statusWarnCount.textContent = String(warnCount);
    els.statusWarnCount.classList.remove('hidden');
  } else {
    els.statusWarnCount.textContent = '';
    els.statusWarnCount.classList.add('hidden');
  }

  const hasContent = Boolean(spinning || text || errCount > 0 || warnCount > 0);
  els.statusBadge.classList.toggle('hidden', !hasContent);

  els.statusBadge.title = detail
    ? `${detail} — Click to toggle diagnostics`
    : 'Toggle Diagnostics Drawer';
}

function formatSuccessTooltip({ durationMs, pageCount, totalWarnings, buildId }) {
  const parts = ['Compiled'];
  if (buildId != null) parts.push(`#${buildId}`);
  if (durationMs != null) parts.push(`${(durationMs / 1000).toFixed(1)}s`);
  if (pageCount != null) parts.push(`${pageCount}p`);
  if (totalWarnings > 0) {
    parts.push(`${totalWarnings} warning${totalWarnings === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

function formatFailedTooltip({ totalErrors, totalWarnings, buildId }) {
  const parts = [buildId != null ? `Build #${buildId} failed` : 'Compilation failed'];
  const errCount = totalErrors || 1;
  parts.push(`${errCount} error${errCount === 1 ? '' : 's'}`);
  if (totalWarnings > 0) {
    parts.push(`${totalWarnings} warning${totalWarnings === 1 ? '' : 's'}`);
  }
  return parts.join(' · ');
}

function updateWatchButton(watchState) {
  state.watchState = watchState;
  const active = watchState === 'running';
  els.watchBtn.setAttribute('aria-checked', String(active));
  if (els.watchSwitch) {
    els.watchSwitch.classList.toggle('is-on', active);
  }
  els.watchBtn.title = active
    ? 'Auto-compile is on (click to pause)'
    : 'Auto-compile is off (click to enable)';
}

function updateDownloadLink(buildId) {
  if (buildId != null && projectId) {
    els.downloadBtn.href = `/api/projects/${encodeURIComponent(projectId)}/pdf?v=${encodeURIComponent(
      String(buildId),
    )}&download=1`;
    els.downloadBtn.classList.remove('disabled');
    els.downloadBtn.removeAttribute('aria-disabled');
  } else {
    els.downloadBtn.href = '#';
    els.downloadBtn.classList.add('disabled');
    els.downloadBtn.setAttribute('aria-disabled', 'true');
  }
}

function renderDiagnostics(diagnostics, notices, metaText = '') {
  state.diagnostics = Array.isArray(diagnostics) ? diagnostics : [];
  state.notices = Array.isArray(notices) ? notices : [];

  const errCount = state.diagnostics.filter((d) => d.severity === 'error').length;
  const warnCount = state.diagnostics.filter((d) => d.severity === 'warning').length;
  els.diagSummary.textContent = `Diagnostics (${errCount} errors, ${warnCount} warnings)`;
  els.diagMeta.textContent = metaText;

  if (els.diagMenuBadge) {
    els.diagMenuBadge.classList.remove('hidden', 'badge-err', 'badge-warn');
    if (errCount > 0) {
      els.diagMenuBadge.textContent = String(errCount);
      els.diagMenuBadge.classList.add('badge-err');
    } else if (warnCount > 0) {
      els.diagMenuBadge.textContent = String(warnCount);
      els.diagMenuBadge.classList.add('badge-warn');
    } else {
      els.diagMenuBadge.textContent = '';
      els.diagMenuBadge.classList.add('hidden');
    }
  }

  if (state.diagnostics.length === 0 && state.notices.length === 0) {
    els.diagBody.innerHTML = '<div class="muted">No errors or warnings.</div>';
    return;
  }

  const parts = [];
  for (const notice of state.notices) {
    parts.push(`
      <div class="diag-item diag-notice">
        <div class="diag-title"><span>Notice</span></div>
        <div class="diag-msg">${escapeHtml(notice)}</div>
      </div>
    `);
  }

  for (const d of state.diagnostics) {
    const cls = d.severity === 'error' ? 'diag-error' : 'diag-warning';
    const loc = d.line != null ? `${d.file}:${d.line}` : d.file || 'unknown';
    const snippetHtml = d.sourceSnippet
      ? `<pre class="diag-snippet">${escapeHtml(d.sourceSnippet)}</pre>`
      : '';
    parts.push(`
      <div class="diag-item ${cls}">
        <div class="diag-title">
          <span>${escapeHtml(d.severity.toUpperCase())}</span>
          <span class="diag-loc">${escapeHtml(loc)}</span>
        </div>
        <div class="diag-msg">${escapeHtml(d.message)}</div>
        ${snippetHtml}
      </div>
    `);
  }

  els.diagBody.innerHTML = parts.join('');
}

function setDrawerOpen(open) {
  els.diagDrawer.classList.toggle('collapsed', !open);
}

function captureScrollAnchor() {
  if (!state.pageSlots.length) {
    return { page: state.currentPage || 1, offsetRatio: 0 };
  }
  const scrollTop = els.viewport.scrollTop;
  let anchorPage = 1;
  let offsetRatio = 0;

  for (let i = 0; i < state.pageSlots.length; i += 1) {
    const slot = state.pageSlots[i];
    const slotTop = slot.offsetTop;
    const slotBottom = slotTop + slot.offsetHeight;
    if (slotBottom > scrollTop + 16 || i === state.pageSlots.length - 1) {
      anchorPage = i + 1;
      const height = Math.max(slot.offsetHeight, 1);
      offsetRatio = Math.max(0, Math.min(1, (scrollTop - slotTop) / height));
      break;
    }
  }
  return { page: anchorPage, offsetRatio };
}

function restoreScrollAnchor(anchor) {
  if (!state.pageSlots.length) return;
  const clampedPage = Math.max(1, Math.min(state.pageSlots.length, anchor.page));
  const slot = state.pageSlots[clampedPage - 1];
  if (!slot) return;
  const targetTop = slot.offsetTop + Math.round(slot.offsetHeight * anchor.offsetRatio);
  els.viewport.scrollTop = Math.max(0, targetTop);
  updateCurrentPageDisplay(clampedPage);
}

function updateCurrentPageDisplay(page) {
  state.currentPage = page;
  els.pageInput.value = String(page);
  els.prevPageBtn.disabled = page <= 1;
  els.nextPageBtn.disabled = page >= state.numPages;
  if (projectId) {
    storageSet(`latex-preview-page-${projectId}`, String(page));
  }
}

function computeScaleForPage(baseViewport) {
  const padX = 48;
  const padY = 40;
  const availWidth = Math.max(240, els.viewport.clientWidth - padX);
  const availHeight = Math.max(240, els.viewport.clientHeight - padY);

  if (state.zoomMode === 'fit-width') {
    return Math.max(0.25, Math.min(4, availWidth / baseViewport.width));
  }
  if (state.zoomMode === 'fit-page') {
    const scaleW = availWidth / baseViewport.width;
    const scaleH = availHeight / baseViewport.height;
    return Math.max(0.25, Math.min(4, Math.min(scaleW, scaleH)));
  }
  const numeric = Number.parseFloat(state.zoomMode);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 1;
}

function cancelAllRenderTasks() {
  for (const task of state.renderTasks.values()) {
    try {
      task.cancel();
    } catch {
      // Ignore cancellation error.
    }
  }
  state.renderTasks.clear();
}

async function renderPageIntoSlot(pdfDoc, pageNum, slot, scale, seq) {
  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  const prevRenderedScale = state.renderedScaleByPage.get(pageNum);
  if (prevRenderedScale === scale && slot.dataset.buildId === String(state.loadedBuildId)) {
    return;
  }

  const existingTask = state.renderTasks.get(pageNum);
  if (existingTask) {
    try {
      existingTask.cancel();
    } catch {
      // Ignore cancel error.
    }
    state.renderTasks.delete(pageNum);
  }

  let page;
  try {
    page = await pdfDoc.getPage(pageNum);
  } catch {
    return;
  }
  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  const viewport = page.getViewport({ scale });
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.max(1, Math.floor(viewport.width * dpr));
  offscreen.height = Math.max(1, Math.floor(viewport.height * dpr));
  offscreen.style.width = `${Math.floor(viewport.width)}px`;
  offscreen.style.height = `${Math.floor(viewport.height)}px`;

  const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
  const renderTask = page.render({ canvas: offscreen, viewport, transform });
  state.renderTasks.set(pageNum, renderTask);

  try {
    await renderTask.promise;
  } catch (err) {
    if (err && err.name === 'RenderingCancelledException') {
      return;
    }
    return;
  } finally {
    if (state.renderTasks.get(pageNum) === renderTask) {
      state.renderTasks.delete(pageNum);
    }
  }

  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  slot.style.width = `${Math.floor(viewport.width)}px`;
  slot.style.height = `${Math.floor(viewport.height)}px`;
  slot.dataset.buildId = String(state.loadedBuildId);

  const oldCanvas = slot.querySelector('canvas');
  if (oldCanvas) {
    oldCanvas.replaceWith(offscreen);
  } else {
    slot.appendChild(offscreen);
  }

  const placeholder = slot.querySelector('.page-placeholder');
  if (placeholder) {
    placeholder.remove();
  }

  state.renderedScaleByPage.set(pageNum, scale);
}

function setupIntersectionObserver(pdfDoc, scale, seq) {
  if (state.observer) {
    state.observer.disconnect();
    state.observer = null;
  }

  state.observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const pageNum = Number.parseInt(entry.target.dataset.page || '0', 10);
        if (pageNum >= 1) {
          void renderPageIntoSlot(pdfDoc, pageNum, entry.target, scale, seq);
        }
      }
    },
    {
      root: els.viewport,
      rootMargin: '400px 0px',
    },
  );

  for (const slot of state.pageSlots) {
    state.observer.observe(slot);
  }
}

function getVisiblePageRange() {
  const top = els.viewport.scrollTop;
  const bottom = top + els.viewport.clientHeight;
  const visible = [];
  for (let i = 0; i < state.pageSlots.length; i += 1) {
    const slot = state.pageSlots[i];
    const sTop = slot.offsetTop;
    const sBot = sTop + slot.offsetHeight;
    if (sBot >= top - 300 && sTop <= bottom + 300) {
      visible.push(i + 1);
    }
  }
  return visible.length > 0 ? visible : [1];
}

async function layoutAndRenderDocument(pdfDoc, buildId, anchor, seq) {
  const firstPage = await pdfDoc.getPage(1);
  if (seq !== state.loadSeq) {
    return;
  }

  const baseViewport = firstPage.getViewport({ scale: 1 });
  const scale = computeScaleForPage(baseViewport);
  state.effectiveScale = scale;
  state.numPages = pdfDoc.numPages;
  els.pageCount.textContent = String(pdfDoc.numPages);
  els.pageInput.max = String(pdfDoc.numPages);
  els.emptyState.classList.add('hidden');

  const defaultW = Math.floor(baseViewport.width * scale);
  const defaultH = Math.floor(baseViewport.height * scale);

  // Double-buffered slot reuse: keep existing canvases visible until replaced
  const existingSlots = state.pageSlots;
  const newSlots = [];

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
    let slot = existingSlots[pageNum - 1];
    if (!slot) {
      slot = document.createElement('div');
      slot.className = 'page-slot';
      slot.dataset.page = String(pageNum);
      slot.style.width = `${defaultW}px`;
      slot.style.height = `${defaultH}px`;
      const ph = document.createElement('div');
      ph.className = 'page-placeholder';
      ph.textContent = `Page ${pageNum}`;
      slot.appendChild(ph);
      els.pagesContainer.appendChild(slot);
    } else {
      slot.dataset.page = String(pageNum);
      if (state.renderedScaleByPage.get(pageNum) !== scale) {
        slot.style.width = `${defaultW}px`;
        slot.style.height = `${defaultH}px`;
      }
    }
    newSlots.push(slot);
  }

  // Remove excess page slots if new PDF has fewer pages
  for (let i = pdfDoc.numPages; i < existingSlots.length; i += 1) {
    existingSlots[i].remove();
  }

  state.pageSlots = newSlots;
  state.renderedScaleByPage.clear();
  state.loadedBuildId = buildId;
  updateDownloadLink(buildId);

  restoreScrollAnchor(anchor);

  const visiblePages = getVisiblePageRange();
  await Promise.all(
    visiblePages.map((p) => {
      const slot = state.pageSlots[p - 1];
      return slot ? renderPageIntoSlot(pdfDoc, p, slot, scale, seq) : Promise.resolve();
    }),
  );

  if (seq !== state.loadSeq) {
    return;
  }
  setupIntersectionObserver(pdfDoc, scale, seq);
}

async function loadPdfBuild(buildId, explicitPage = null) {
  if (!projectId || buildId == null) {
    return;
  }

  const seq = ++state.loadSeq;
  const anchor =
    explicitPage != null
      ? { page: explicitPage, offsetRatio: 0 }
      : state.pdfDoc
        ? captureScrollAnchor()
        : {
            page: Number.parseInt(storageGet(`latex-preview-page-${projectId}`) || '1', 10) || 1,
            offsetRatio: 0,
          };

  const url = `/api/projects/${encodeURIComponent(projectId)}/pdf?v=${encodeURIComponent(
    String(buildId),
  )}`;

  try {
    const loadingTask = pdfjsLib.getDocument({
      url,
      cMapUrl: '/assets/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/assets/pdfjs/standard_fonts/',
      wasmUrl: '/assets/pdfjs/wasm/',
      iccUrl: '/assets/pdfjs/iccs/',
    });

    const newDoc = await loadingTask.promise;
    if (seq !== state.loadSeq) {
      await newDoc.destroy().catch(() => {});
      return;
    }

    const oldDoc = state.pdfDoc;
    cancelAllRenderTasks();
    state.pdfDoc = newDoc;

    await layoutAndRenderDocument(newDoc, buildId, anchor, seq);

    if (oldDoc && oldDoc !== newDoc) {
      await oldDoc.destroy().catch(() => {});
    }
  } catch (err) {
    if (seq !== state.loadSeq) {
      return;
    }
    const status = err && typeof err.status === 'number' ? err.status : null;
    if (status === 404) {
      // Evicted buildId: resync from /status and load latest
      await syncFromStatus();
      return;
    }
    if (!state.pdfDoc) {
      els.emptyState.classList.remove('hidden');
      els.emptyTitle.textContent = 'Failed to Render PDF';
      els.emptyMessage.textContent = err instanceof Error ? err.message : String(err);
    }
  }
}

function jumpToPage(page) {
  if (!state.numPages) return;
  const target = Math.max(1, Math.min(state.numPages, Number.parseInt(String(page), 10) || 1));
  const slot = state.pageSlots[target - 1];
  if (slot) {
    els.viewport.scrollTo({ top: slot.offsetTop, behavior: 'smooth' });
  }
  updateCurrentPageDisplay(target);
}

async function applyZoomChange() {
  if (!state.pdfDoc || state.loadedBuildId == null) return;
  const anchor = captureScrollAnchor();
  const seq = ++state.loadSeq;
  cancelAllRenderTasks();
  await layoutAndRenderDocument(state.pdfDoc, state.loadedBuildId, anchor, seq);
}

async function loadProjectList() {
  try {
    const resp = await fetch('/api/projects', { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json();
    const projects = Array.isArray(data.projects) ? data.projects : [];
    els.projectSelect.innerHTML = projects
      .map(
        (p) =>
          `<option value="${escapeHtml(p.projectId)}"${
            p.projectId === projectId ? ' selected' : ''
          }>${escapeHtml(p.name)}</option>`,
      )
      .join('');
    if (projects.length === 0 && projectId) {
      els.projectSelect.innerHTML = `<option value="${escapeHtml(projectId)}">${escapeHtml(
        projectId,
      )}</option>`;
    }
  } catch {
    // Non-fatal.
  }
}

function applyProjectSnapshot(snapshot) {
  state.project = snapshot;
  document.title = `${snapshot.name} - LaTeX Preview`;
  updateWatchButton(snapshot.watchState);
  renderDiagnostics(
    snapshot.diagnostics,
    snapshot.notices,
    snapshot.engine ? `Engine: ${snapshot.engine}` : '',
  );

  if (snapshot.status === 'compiling') {
    setStatusBadge('status-busy', {
      text: 'Compiling',
      spinning: true,
      detail: 'Compiling LaTeX',
    });
  } else if (snapshot.status === 'succeeded') {
    const warnCount = snapshot.totalWarnings || 0;
    setStatusBadge('status-ok', {
      warnCount,
      detail: formatSuccessTooltip({
        durationMs: snapshot.lastBuildDurationMs,
        pageCount: snapshot.pageCount,
        totalWarnings: warnCount,
      }),
    });
    if (snapshot.totalErrors === 0) {
      setDrawerOpen(false);
    }
  } else if (snapshot.status === 'failed') {
    const errCount = snapshot.totalErrors || 1;
    const warnCount = snapshot.totalWarnings || 0;
    setStatusBadge('status-err', {
      errCount,
      warnCount,
      detail: formatFailedTooltip({
        totalErrors: errCount,
        totalWarnings: warnCount,
      }),
    });
    setDrawerOpen(true);
  } else {
    setStatusBadge('status-idle', { detail: 'Idle' });
  }

  if (snapshot.lastGoodBuildId != null) {
    if (snapshot.lastGoodBuildId !== state.loadedBuildId) {
      void loadPdfBuild(snapshot.lastGoodBuildId);
    }
  } else if (!state.pdfDoc) {
    els.emptyState.classList.remove('hidden');
    if (snapshot.status === 'failed') {
      els.emptyTitle.textContent = 'Compilation Failed';
      els.emptyMessage.textContent =
        'See the diagnostics drawer below to fix LaTeX errors and recompile.';
    } else if (snapshot.status === 'compiling') {
      els.emptyTitle.textContent = 'Compiling LaTeX...';
      els.emptyMessage.textContent = 'The preview will appear automatically once compilation completes.';
    } else {
      els.emptyTitle.textContent = 'No PDF Compiled Yet';
      els.emptyMessage.textContent = 'Click Recompile or trigger latex_preview from your AI client.';
    }
  }
}

async function syncFromStatus() {
  if (!projectId) return;
  try {
    const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/status`, {
      cache: 'no-store',
    });
    if (resp.status === 404) {
      setStatusBadge('status-err-text', { text: 'Not Found', detail: 'Project not found' });
      els.emptyState.classList.remove('hidden');
      els.emptyTitle.textContent = 'Project Not Found';
      els.emptyMessage.textContent = `No active project with ID "${projectId}". Open the Hub to see active projects.`;
      return;
    }
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const snapshot = await resp.json();
    applyProjectSnapshot(snapshot);
  } catch (err) {
    setStatusBadge('status-err-text', {
      text: 'Offline',
      detail: 'Unable to connect to preview server',
    });
    if (!state.pdfDoc) {
      els.emptyState.classList.remove('hidden');
      els.emptyTitle.textContent = 'Unable to Connect';
      els.emptyMessage.textContent = err instanceof Error ? err.message : String(err);
    }
  }
}

function connectSse() {
  if (!projectId) return;
  if (state.eventSource) {
    state.eventSource.close();
  }

  const es = new EventSource(`/api/projects/${encodeURIComponent(projectId)}/events`);
  state.eventSource = es;

  es.addEventListener('open', () => {
    els.connectionBanner.classList.add('hidden');
  });

  es.addEventListener('error', () => {
    els.connectionBanner.classList.remove('hidden');
  });

  es.addEventListener('state', (ev) => {
    els.connectionBanner.classList.add('hidden');
    try {
      const data = JSON.parse(ev.data);
      applyProjectSnapshot(data);
    } catch {
      // Ignore malformed SSE payload.
    }
  });

  es.addEventListener('build_started', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      setStatusBadge('status-busy', {
        text: 'Compiling',
        spinning: true,
        detail: data.buildId != null ? `Compiling build #${data.buildId}` : 'Compiling LaTeX',
      });
    } catch {
      setStatusBadge('status-busy', {
        text: 'Compiling',
        spinning: true,
        detail: 'Compiling LaTeX',
      });
    }
  });

  es.addEventListener('build_succeeded', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      const warnCount = data.totalWarnings || 0;
      setStatusBadge('status-ok', {
        warnCount,
        detail: formatSuccessTooltip({
          durationMs: data.durationMs,
          pageCount: data.pageCount,
          totalWarnings: warnCount,
          buildId: data.buildId,
        }),
      });
      renderDiagnostics(data.diagnostics, data.notices, `Build #${data.buildId} · ${data.engine}`);
      if ((data.totalErrors || 0) === 0) {
        setDrawerOpen(false);
      }
      if (data.buildId != null) {
        void loadPdfBuild(data.buildId);
      }
    } catch {
      void syncFromStatus();
    }
  });

  es.addEventListener('build_failed', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      const errCount = data.totalErrors || 1;
      const warnCount = data.totalWarnings || 0;
      setStatusBadge('status-err', {
        errCount,
        warnCount,
        detail: formatFailedTooltip({
          totalErrors: errCount,
          totalWarnings: warnCount,
          buildId: data.buildId,
        }),
      });
      const meta = data.keptPreviousPdf
        ? `Build #${data.buildId} failed · Showing previous PDF (build #${data.lastGoodBuildId})`
        : `Build #${data.buildId} failed`;
      renderDiagnostics(data.diagnostics, data.notices, meta);
      setDrawerOpen(true);
      if (!state.pdfDoc) {
        els.emptyState.classList.remove('hidden');
        els.emptyTitle.textContent = 'Compilation Failed';
        els.emptyMessage.textContent =
          'Review errors in the diagnostics drawer below. The preview will refresh automatically once fixed.';
      }
    } catch {
      void syncFromStatus();
    }
  });

  es.addEventListener('watch_changed', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      updateWatchButton(data.watchState);
    } catch {
      // Ignore.
    }
  });

  es.addEventListener('jump', (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.page) {
        jumpToPage(data.page);
      }
    } catch {
      // Ignore.
    }
  });

  es.addEventListener('shutdown', () => {
    els.connectionBanner.textContent = 'Preview server shut down.';
    els.connectionBanner.classList.remove('hidden');
    es.close();
  });
}

// Event bindings
els.projectSelect.addEventListener('change', () => {
  const nextId = els.projectSelect.value;
  if (nextId && nextId !== projectId) {
    window.location.href = `/p/${encodeURIComponent(nextId)}`;
  }
});

els.prevPageBtn.addEventListener('click', () => jumpToPage(state.currentPage - 1));
els.nextPageBtn.addEventListener('click', () => jumpToPage(state.currentPage + 1));
els.pageInput.addEventListener('change', () => jumpToPage(els.pageInput.value));

els.zoomSelect.addEventListener('change', () => {
  state.zoomMode = els.zoomSelect.value;
  storageSet('latex-preview-zoom', state.zoomMode);
  void applyZoomChange();
});

els.zoomInBtn.addEventListener('click', () => {
  const current = state.effectiveScale || 1;
  const next = ZOOM_STEPS.find((s) => s > current + 0.02) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  state.zoomMode = String(next);
  els.zoomSelect.value = state.zoomMode;
  storageSet('latex-preview-zoom', state.zoomMode);
  void applyZoomChange();
});

els.zoomOutBtn.addEventListener('click', () => {
  const current = state.effectiveScale || 1;
  const reversed = [...ZOOM_STEPS].reverse();
  const next = reversed.find((s) => s < current - 0.02) ?? ZOOM_STEPS[0];
  state.zoomMode = String(next);
  els.zoomSelect.value = state.zoomMode;
  storageSet('latex-preview-zoom', state.zoomMode);
  void applyZoomChange();
});

els.statusBadge.addEventListener('click', () => {
  setDrawerOpen(els.diagDrawer.classList.contains('collapsed'));
});

els.closeDiagBtn.addEventListener('click', () => setDrawerOpen(false));

els.copyDiagBtn.addEventListener('click', async () => {
  const lines = [
    ...state.notices.map((n) => `[NOTICE] ${n}`),
    ...state.diagnostics.map((d) => {
      const loc = d.line != null ? `${d.file}:${d.line}` : d.file;
      return `[${d.severity.toUpperCase()}] ${loc}: ${d.message}${
        d.sourceSnippet ? `\n${d.sourceSnippet}` : ''
      }`;
    }),
  ];
  const text = lines.join('\n\n') || 'No diagnostics.';
  try {
    await navigator.clipboard.writeText(text);
    els.copyDiagBtn.textContent = 'Copied';
    setTimeout(() => {
      els.copyDiagBtn.textContent = 'Copy Diagnostics';
    }, 1500);
  } catch {
    els.copyDiagBtn.textContent = 'Copy Failed';
    setTimeout(() => {
      els.copyDiagBtn.textContent = 'Copy Diagnostics';
    }, 1500);
  }
});

els.recompileBtn.addEventListener('click', async () => {
  setActionsMenuOpen(false);
  if (!projectId) return;
  els.recompileBtn.disabled = true;
  try {
    await fetch(`/api/projects/${encodeURIComponent(projectId)}/compile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'latex-preview',
      },
      body: JSON.stringify({ force: true }),
    });
  } finally {
    els.recompileBtn.disabled = false;
  }
});

els.actionsMenuBtn.addEventListener('click', (ev) => {
  ev.stopPropagation();
  setActionsMenuOpen(els.actionsMenu.classList.contains('hidden'));
});

document.addEventListener('click', (ev) => {
  if (!els.actionsMenu.classList.contains('hidden') && !els.splitActionsWrap.contains(ev.target)) {
    setActionsMenuOpen(false);
  }
});

els.downloadBtn.addEventListener('click', () => {
  setActionsMenuOpen(false);
});

els.diagMenuBtn.addEventListener('click', () => {
  setDrawerOpen(els.diagDrawer.classList.contains('collapsed'));
  setActionsMenuOpen(false);
});

els.watchBtn.addEventListener('click', async () => {
  if (!projectId) return;
  const nextState = state.watchState === 'running' ? 'paused' : 'running';
  els.watchBtn.disabled = true;
  try {
    const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/watch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'latex-preview',
      },
      body: JSON.stringify({ state: nextState }),
    });
    if (resp.ok) {
      const updated = await resp.json();
      updateWatchButton(updated.watchState);
    }
  } finally {
    els.watchBtn.disabled = false;
  }
});

els.themeBtn.addEventListener('click', () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
});

let scrollRaf = 0;
els.viewport.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = window.requestAnimationFrame(() => {
    scrollRaf = 0;
    const anchor = captureScrollAnchor();
    if (anchor.page !== state.currentPage) {
      updateCurrentPageDisplay(anchor.page);
    }
  });
});

let resizeTimer = null;
window.addEventListener('resize', () => {
  if (state.zoomMode !== 'fit-width' && state.zoomMode !== 'fit-page') {
    return;
  }
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    void applyZoomChange();
  }, 150);
});

window.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !els.actionsMenu.classList.contains('hidden')) {
    setActionsMenuOpen(false);
    els.actionsMenuBtn.focus();
    return;
  }
  const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
  if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') {
    jumpToPage(state.currentPage - 1);
  } else if (ev.key === 'ArrowRight' || ev.key === 'PageDown') {
    jumpToPage(state.currentPage + 1);
  } else if ((ev.key === 'r' || ev.key === 'R') && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    els.recompileBtn.click();
  }
});

if (!projectId) {
  els.emptyTitle.textContent = 'Invalid Preview URL';
  els.emptyMessage.textContent = 'Open the Hub to select an active LaTeX project.';
} else {
  void loadProjectList();
  void syncFromStatus();
  connectSse();
  setInterval(() => {
    void loadProjectList();
  }, 8000);
}
