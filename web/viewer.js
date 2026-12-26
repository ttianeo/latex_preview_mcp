import * as pdfjsLib from '/assets/pdfjs/pdf.min.mjs';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/assets/pdfjs/pdf.worker.min.mjs';

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const ZOOM_LABELS = {
  'fit-width': 'Fit Width',
  'fit-page': 'Fit Page',
  '0.5': '50%',
  '0.75': '75%',
  '1': '100%',
  '1.25': '125%',
  '1.5': '150%',
  '2': '200%',
};

const ICON_SPINNER = `<svg class="animate-spin" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>`;
const ICON_FILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>`;
const ICON_ALERT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>`;
const ICON_CHECK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>`;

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
  projectSelectListbox: document.getElementById('projectSelect-listbox'),
  projectSelectInput: document.getElementById('projectSelect-input'),
  projectSelectLabel: document.getElementById('projectSelect-label'),
  outlineToggleBtn: document.getElementById('outlineToggleBtn'),
  outlineMenuBtn: document.getElementById('outlineMenuBtn'),
  outlineSidebar: document.getElementById('outlineSidebar'),
  outlineCount: document.getElementById('outlineCount'),
  outlineExpandAllBtn: document.getElementById('outlineExpandAllBtn'),
  closeOutlineBtn: document.getElementById('closeOutlineBtn'),
  outlineBody: document.getElementById('outlineBody'),
  outlineTree: document.getElementById('outlineTree'),
  outlineEmpty: document.getElementById('outlineEmpty'),
  outlineEmptyTitle: document.getElementById('outlineEmptyTitle'),
  outlineEmptyHint: document.getElementById('outlineEmptyHint'),
  outlineResizer: document.getElementById('outlineResizer'),
  searchToggleBtn: document.getElementById('searchToggleBtn'),
  findMenuBtn: document.getElementById('findMenuBtn'),
  findBar: document.getElementById('findBar'),
  findInput: document.getElementById('findInput'),
  findCount: document.getElementById('findCount'),
  findCaseBtn: document.getElementById('findCaseBtn'),
  findPrevBtn: document.getElementById('findPrevBtn'),
  findNextBtn: document.getElementById('findNextBtn'),
  findCloseBtn: document.getElementById('findCloseBtn'),
  prevPageBtn: document.getElementById('prevPageBtn'),
  nextPageBtn: document.getElementById('nextPageBtn'),
  pageInput: document.getElementById('pageInput'),
  pageCount: document.getElementById('pageCount'),
  zoomOutBtn: document.getElementById('zoomOutBtn'),
  zoomInBtn: document.getElementById('zoomInBtn'),
  zoomSelect: document.getElementById('zoomSelect'),
  zoomSelectInput: document.getElementById('zoomSelect-input'),
  statusBadge: document.getElementById('statusBadge'),
  statusSpinner: document.getElementById('statusSpinner'),
  statusCheck: document.getElementById('statusCheck'),
  statusText: document.getElementById('statusText'),
  statusErrCount: document.getElementById('statusErrCount'),
  statusWarnCount: document.getElementById('statusWarnCount'),
  actionsDropdown: document.getElementById('actionsDropdown'),
  recompileBtn: document.getElementById('recompileBtn'),
  recompileIcon: document.getElementById('recompileIcon'),
  actionsMenuBtn: document.getElementById('actionsMenuBtn'),
  watchBtn: document.getElementById('watchBtn'),
  downloadBtn: document.getElementById('downloadBtn'),
  diagMenuBtn: document.getElementById('diagMenuBtn'),
  diagMenuBadge: document.getElementById('diagMenuBadge'),
  shortcutsMenuBtn: document.getElementById('shortcutsMenuBtn'),
  themeBtn: document.getElementById('themeBtn'),
  connectionBanner: document.getElementById('connectionBanner'),
  connectionBannerText: document.getElementById('connectionBannerText'),
  viewport: document.getElementById('viewport'),
  pagesContainer: document.getElementById('pagesContainer'),
  emptyState: document.getElementById('emptyState'),
  emptyIcon: document.getElementById('emptyIcon'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyMessage: document.getElementById('emptyMessage'),
  emptyActions: document.getElementById('emptyActions'),
  emptyRecompileBtn: document.getElementById('emptyRecompileBtn'),
  diagDrawer: document.getElementById('diagDrawer'),
  diagResizer: document.getElementById('diagResizer'),
  diagTabs: document.getElementById('diagTabs'),
  tabAll: document.getElementById('tabAll'),
  tabErrors: document.getElementById('tabErrors'),
  tabWarnings: document.getElementById('tabWarnings'),
  tabNotices: document.getElementById('tabNotices'),
  tabAllCount: document.getElementById('tabAllCount'),
  tabErrCount: document.getElementById('tabErrCount'),
  tabWarnCount: document.getElementById('tabWarnCount'),
  tabNoticeCount: document.getElementById('tabNoticeCount'),
  panelAll: document.getElementById('panelAll'),
  panelErrors: document.getElementById('panelErrors'),
  panelWarnings: document.getElementById('panelWarnings'),
  panelNotices: document.getElementById('panelNotices'),
  diagMeta: document.getElementById('diagMeta'),
  copyDiagBtn: document.getElementById('copyDiagBtn'),
  copyDiagLabel: document.getElementById('copyDiagLabel'),
  closeDiagBtn: document.getElementById('closeDiagBtn'),
  shortcutsDialog: document.getElementById('shortcutsDialog'),
  toaster: document.getElementById('toaster'),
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
  textLayerTasks: new Map(),
  textLayerPromises: new Map(),
  textLayerDataByPage: new Map(),
  textContentCache: new Map(),
  renderedScaleByPage: new Map(),
  observer: null,
  diagnostics: [],
  notices: [],
  watchState: 'running',
  eventSource: null,
  suppressZoomEvent: false,
  manualCompilePending: false,
  outline: {
    open: storageGet('latex-preview-outline-open') === '1',
    nodes: [],
    flatEntries: [],
    collapsedKeys: new Set(),
    hasAny: false,
    hasExpandable: false,
    loadSeq: 0,
    activeRow: null,
  },
  search: {
    open: false,
    query: '',
    caseSensitive: storageGet('latex-preview-find-case') === '1',
    matches: [],
    matchesByPage: new Map(),
    currentIndex: -1,
    seq: 0,
    searching: false,
    debounceTimer: null,
  },
};

function notify(category, title, description = '', duration = 2600) {
  if (els.toaster && typeof els.toaster.toast === 'function') {
    els.toaster.toast({ category, title, description, duration });
  }
}

function getCurrentTheme() {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function applyTheme(theme) {
  const isDark = theme === 'dark';
  if (window.basecoat?.theme) {
    window.basecoat.theme.set(isDark ? 'dark' : 'light');
  } else {
    document.documentElement.classList.toggle('dark', isDark);
  }
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  storageSet('latex-preview-theme', isDark ? 'dark' : 'light');
  storageSet('themeMode', isDark ? 'dark' : 'light');
  if (els.themeBtn) {
    els.themeBtn.setAttribute('aria-checked', String(isDark));
  }
}

function setZoomSelectValue(value, silent = true) {
  const normalized = ZOOM_LABELS[value] ? value : 'fit-width';
  state.zoomMode = normalized;
  els.zoomSelectInput.value = normalized;

  const options = els.zoomSelect.querySelectorAll('[role="option"]');
  options.forEach((opt) => {
    if (opt.dataset.value === normalized) {
      opt.setAttribute('aria-selected', 'true');
    } else {
      opt.removeAttribute('aria-selected');
    }
  });

  const labelEl = els.zoomSelect.querySelector(':scope > button > span');
  if (labelEl) {
    labelEl.textContent = ZOOM_LABELS[normalized];
  }

  if (els.zoomSelect.dataset.selectInitialized) {
    state.suppressZoomEvent = silent;
    try {
      if (typeof els.zoomSelect.refresh === 'function') {
        els.zoomSelect.refresh();
      }
    } finally {
      state.suppressZoomEvent = false;
    }
  }
}

// Initial theme & zoom restoration
{
  const savedTheme = storageGet('latex-preview-theme') || storageGet('themeMode');
  const prefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));
  setZoomSelectValue(state.zoomMode, true);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setEmptyState({ icon = ICON_FILE, title, message, showAction = false }) {
  els.emptyState.classList.remove('hidden');
  els.emptyIcon.innerHTML = icon;
  els.emptyTitle.textContent = title;
  els.emptyMessage.textContent = message;
  els.emptyActions.classList.toggle('hidden', !showAction);
}

function setStatusBadge(kind, options = {}) {
  const {
    text = '',
    spinning = false,
    check = false,
    detail = '',
    errCount = 0,
    warnCount = 0,
  } = options;

  els.statusBadge.classList.remove(
    'status-ok-clean',
    'status-err',
    'status-err-text',
    'status-busy',
    'status-idle',
  );
  if (kind) {
    els.statusBadge.classList.add(kind);
  }

  els.statusSpinner.classList.toggle('hidden', !spinning);
  els.statusCheck.classList.toggle('hidden', !check);

  els.statusText.textContent = text;
  els.statusText.classList.toggle('hidden', !text);

  if (errCount > 0) {
    els.statusErrCount.textContent = `${errCount} err`;
    els.statusErrCount.classList.remove('hidden');
  } else {
    els.statusErrCount.textContent = '';
    els.statusErrCount.classList.add('hidden');
  }

  if (warnCount > 0) {
    els.statusWarnCount.textContent = `${warnCount} warn`;
    els.statusWarnCount.classList.remove('hidden');
  } else {
    els.statusWarnCount.textContent = '';
    els.statusWarnCount.classList.add('hidden');
  }

  const hasContent = Boolean(spinning || check || text || errCount > 0 || warnCount > 0);
  els.statusBadge.classList.toggle('hidden', !hasContent);

  els.statusBadge.setAttribute(
    'data-tooltip',
    detail ? `${detail} · Diagnostics (D)` : 'Toggle diagnostics (D)',
  );
}

function formatDuration(durationMs) {
  if (durationMs == null) return '';
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`;
  return `${(durationMs / 1000).toFixed(1)}s`;
}

function formatSuccessTooltip({ durationMs, pageCount, totalWarnings, buildId }) {
  const parts = ['Compiled'];
  if (buildId != null) parts.push(`#${buildId}`);
  if (durationMs != null) parts.push(formatDuration(durationMs));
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
}

function updateDownloadLink(buildId) {
  if (buildId != null && projectId) {
    els.downloadBtn.href = `/api/projects/${encodeURIComponent(projectId)}/pdf?v=${encodeURIComponent(
      String(buildId),
    )}&download=1`;
    els.downloadBtn.removeAttribute('aria-disabled');
  } else {
    els.downloadBtn.href = '#';
    els.downloadBtn.setAttribute('aria-disabled', 'true');
  }
}

function renderDiagnosticCard(item) {
  if (item.kind === 'notice') {
    return `
      <article class="diag-card diag-notice">
        <div class="diag-card-head">
          <span class="badge badge-status-busy">Notice</span>
        </div>
        <div class="diag-msg">${escapeHtml(item.message)}</div>
      </article>
    `;
  }

  const isErr = item.severity === 'error';
  const cardCls = isErr ? 'diag-error' : 'diag-warning';
  const badgeCls = isErr ? 'badge-status-err' : 'badge-status-warn';
  const label = isErr ? 'Error' : 'Warning';
  const loc = item.line != null ? `${item.file}:${item.line}` : item.file || 'unknown';
  const snippetHtml = item.sourceSnippet
    ? `<div class="code-block diag-snippet-block" data-size="sm"><pre><code>${escapeHtml(
        item.sourceSnippet,
      )}</code></pre></div>`
    : '';

  return `
    <article class="diag-card ${cardCls}">
      <div class="diag-card-head">
        <span class="badge ${badgeCls}">${label}</span>
        <span class="diag-loc">${escapeHtml(loc)}</span>
        ${item.source ? `<span class="badge" data-variant="outline">${escapeHtml(item.source)}</span>` : ''}
      </div>
      <div class="diag-msg">${escapeHtml(item.message)}</div>
      ${snippetHtml}
    </article>
  `;
}

function renderEmptyPanel(text) {
  return `
    <div class="empty py-5 px-4 border-0">
      <figure aria-hidden="true">${ICON_CHECK}</figure>
      <header>
        <p>${escapeHtml(text)}</p>
      </header>
    </div>
  `;
}

function renderPanel(panelEl, items, emptyText) {
  if (!items.length) {
    panelEl.innerHTML = renderEmptyPanel(emptyText);
    return;
  }
  panelEl.innerHTML = `<div class="diag-list">${items.map(renderDiagnosticCard).join('')}</div>`;
}

function renderDiagnostics(diagnostics, notices, metaText = '') {
  state.diagnostics = Array.isArray(diagnostics) ? diagnostics : [];
  state.notices = Array.isArray(notices) ? notices : [];

  const errorItems = state.diagnostics.filter((d) => d.severity === 'error');
  const warningItems = state.diagnostics.filter((d) => d.severity === 'warning');
  const noticeItems = state.notices.map((message) => ({ kind: 'notice', message }));
  const allItems = [...errorItems, ...warningItems, ...noticeItems];

  const errCount = errorItems.length;
  const warnCount = warningItems.length;
  const noticeCount = noticeItems.length;

  els.tabAllCount.textContent = String(allItems.length);

  els.tabErrCount.textContent = String(errCount);
  els.tabErrCount.classList.toggle('hidden', errCount === 0);

  els.tabWarnCount.textContent = String(warnCount);
  els.tabWarnCount.classList.toggle('hidden', warnCount === 0);

  els.tabNoticeCount.textContent = String(noticeCount);
  els.tabNoticeCount.classList.toggle('hidden', noticeCount === 0);

  if (metaText) {
    els.diagMeta.textContent = metaText;
    els.diagMeta.classList.remove('hidden');
  } else {
    els.diagMeta.textContent = '';
    els.diagMeta.classList.add('hidden');
  }

  if (els.diagMenuBadge) {
    els.diagMenuBadge.classList.remove('hidden', 'badge-status-err', 'badge-status-warn');
    if (errCount > 0) {
      els.diagMenuBadge.textContent = String(errCount);
      els.diagMenuBadge.classList.add('badge-status-err');
    } else if (warnCount > 0) {
      els.diagMenuBadge.textContent = String(warnCount);
      els.diagMenuBadge.classList.add('badge-status-warn');
    } else {
      els.diagMenuBadge.textContent = '';
      els.diagMenuBadge.classList.add('hidden');
    }
  }

  renderPanel(els.panelAll, allItems, 'No errors, warnings, or notices.');
  renderPanel(els.panelErrors, errorItems, 'No compilation errors.');
  renderPanel(els.panelWarnings, warningItems, 'No warnings reported.');
  renderPanel(els.panelNotices, noticeItems, 'No build notices.');
}

function selectDiagTab(tabEl) {
  if (!tabEl) return;
  if (typeof els.diagTabs?.select === 'function') {
    els.diagTabs.select(tabEl);
  } else {
    tabEl.click();
  }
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
  updateActiveOutlineItem(page);
}

// ============================================================
// Outline Sidebar (Table of Contents)
// ============================================================
const ICON_CHEVRON_DOWN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const ICON_EXTERNAL_LINK = `<svg class="outline-external-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/></svg>`;

function isSafeOutlineUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

let layoutRefitTimer = null;
function scheduleViewportRefit() {
  if (state.zoomMode !== 'fit-width' && state.zoomMode !== 'fit-page') return;
  if (!state.pdfDoc || state.loadedBuildId == null) return;
  if (layoutRefitTimer) clearTimeout(layoutRefitTimer);
  layoutRefitTimer = setTimeout(() => {
    void applyZoomChange();
  }, 120);
}

function setOutlineOpen(open, { refit = true } = {}) {
  const next = Boolean(open);
  state.outline.open = next;
  els.outlineSidebar.classList.toggle('collapsed', !next);
  els.outlineToggleBtn.setAttribute('aria-pressed', String(next));
  storageSet('latex-preview-outline-open', next ? '1' : '0');
  if (next) {
    updateActiveOutlineItem(state.currentPage);
  }
  if (refit) {
    scheduleViewportRefit();
  }
}

function updateOutlineExpandAllButton() {
  const btn = els.outlineExpandAllBtn;
  if (!btn) return;
  if (!state.outline.hasExpandable) {
    btn.classList.add('hidden');
    return;
  }
  btn.classList.remove('hidden');
  const nodeEls = els.outlineTree.querySelectorAll('.outline-node[data-has-children="1"]');
  const anyCollapsed = Array.from(nodeEls).some((el) => el.classList.contains('is-collapsed'));
  btn.setAttribute('data-tooltip', anyCollapsed ? 'Expand all' : 'Collapse all');
  btn.setAttribute('aria-label', anyCollapsed ? 'Expand all sections' : 'Collapse all sections');
}

function updateActiveOutlineItem(currentPage) {
  const entries = state.outline.flatEntries;
  let best = null;
  for (const entry of entries) {
    if (entry.pageNum != null && entry.pageNum <= currentPage) {
      best = entry;
    }
  }
  const prevRow = state.outline.activeRow;
  const nextRow = best ? best.rowEl : null;
  if (prevRow === nextRow) return;
  if (prevRow) {
    prevRow.classList.remove('is-active');
  }
  state.outline.activeRow = nextRow;
  if (!nextRow) return;
  nextRow.classList.add('is-active');

  if (!state.outline.open) return;
  // Reveal inside outlineBody only if scrolled out of view and not collapsed away
  const rect = nextRow.getBoundingClientRect();
  if (rect.height === 0) return;
  const bodyRect = els.outlineBody.getBoundingClientRect();
  if (rect.top < bodyRect.top + 8 || rect.bottom > bodyRect.bottom - 8) {
    els.outlineBody.scrollTop += rect.top - bodyRect.top - bodyRect.height / 3;
  }
}

async function resolveOutlineDestination(pdfDoc, dest) {
  if (!dest) return null;
  try {
    let explicitDest = dest;
    if (typeof dest === 'string') {
      explicitDest = await pdfDoc.getDestination(dest);
    }
    if (!Array.isArray(explicitDest) || explicitDest.length === 0) {
      return null;
    }
    const ref = explicitDest[0];
    let pageIndex;
    if (Number.isInteger(ref)) {
      pageIndex = ref;
    } else if (ref && typeof ref === 'object') {
      pageIndex = await pdfDoc.getPageIndex(ref);
    } else {
      return null;
    }
    const pageNum = pageIndex + 1;
    if (pageNum < 1 || pageNum > pdfDoc.numPages) {
      return null;
    }
    const fitType = explicitDest[1]?.name;
    let destTop = null;
    if (fitType === 'XYZ' && typeof explicitDest[3] === 'number' && Number.isFinite(explicitDest[3])) {
      destTop = explicitDest[3];
    } else if (
      (fitType === 'FitH' || fitType === 'FitBH') &&
      typeof explicitDest[2] === 'number' &&
      Number.isFinite(explicitDest[2])
    ) {
      destTop = explicitDest[2];
    }
    return { pageNum, destTop };
  } catch {
    return null;
  }
}

async function jumpToOutlineDestination(resolved) {
  if (!resolved || !state.pdfDoc) return;
  const { pageNum, destTop } = resolved;
  const slot = state.pageSlots[pageNum - 1];
  if (!slot) return;

  if (destTop == null) {
    jumpToPage(pageNum);
    return;
  }

  try {
    const page = await state.pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: state.effectiveScale });
    const [, vy] = viewport.convertToViewportPoint(0, destTop);
    const clampedY = Math.max(0, Math.min(slot.offsetHeight, vy));
    els.viewport.scrollTo({
      top: Math.max(0, slot.offsetTop + clampedY - 24),
      behavior: 'smooth',
    });
    updateCurrentPageDisplay(pageNum);
  } catch {
    jumpToPage(pageNum);
  }
}

function buildOutlineTreeDom(items, parentKey, depth, hadPrevOutline, nextCollapsedKeys, flatEntries) {
  const ul = document.createElement('ul');
  ul.className = 'outline-list';
  ul.setAttribute('role', depth === 0 ? 'tree' : 'group');

  let count = 0;
  let hasExpandable = false;

  items.forEach((item, idx) => {
    count += 1;
    const key = `${parentKey}/${idx}:${item.title || ''}`;
    const children = Array.isArray(item.items) ? item.items : [];
    const hasChildren = children.length > 0;
    if (hasChildren) hasExpandable = true;

    const isCollapsed = hasChildren
      ? hadPrevOutline
        ? state.outline.collapsedKeys.has(key)
        : typeof item.count === 'number' && item.count < 0
      : false;
    if (isCollapsed) {
      nextCollapsedKeys.add(key);
    }

    const li = document.createElement('li');
    li.className = `outline-node${isCollapsed ? ' is-collapsed' : ''}`;
    li.setAttribute('role', 'treeitem');
    li.dataset.outlineKey = key;
    if (hasChildren) {
      li.dataset.hasChildren = '1';
      li.setAttribute('aria-expanded', String(!isCollapsed));
    }

    const row = document.createElement('div');
    row.className = 'outline-row';
    row.style.setProperty('--outline-depth', String(depth));

    if (hasChildren) {
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'outline-chevron';
      toggleBtn.setAttribute('aria-label', `Toggle ${item.title || 'section'}`);
      toggleBtn.innerHTML = ICON_CHEVRON_DOWN;
      toggleBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const collapsedNow = li.classList.toggle('is-collapsed');
        li.setAttribute('aria-expanded', String(!collapsedNow));
        if (collapsedNow) {
          state.outline.collapsedKeys.add(key);
        } else {
          state.outline.collapsedKeys.delete(key);
        }
        updateOutlineExpandAllButton();
      });
      row.appendChild(toggleBtn);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'outline-chevron-spacer';
      spacer.setAttribute('aria-hidden', 'true');
      row.appendChild(spacer);
    }

    const titleText = (item.title || '').trim() || 'Untitled';
    const hasSafeUrl = !item.dest && isSafeOutlineUrl(item.url);

    const link = document.createElement(hasSafeUrl ? 'a' : 'button');
    link.className = `outline-link${item.bold ? ' is-bold' : ''}${item.italic ? ' is-italic' : ''}`;
    link.title = titleText;

    const titleSpan = document.createElement('span');
    titleSpan.className = 'outline-link-title';
    titleSpan.textContent = titleText;
    link.appendChild(titleSpan);

    let pageSpan = null;
    if (hasSafeUrl) {
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.insertAdjacentHTML('beforeend', ICON_EXTERNAL_LINK);
    } else {
      link.type = 'button';
      pageSpan = document.createElement('span');
      pageSpan.className = 'outline-page';
      pageSpan.textContent = '';
      link.appendChild(pageSpan);

      const entry = {
        key,
        item,
        rowEl: row,
        pageSpan,
        pageNum: null,
        resolved: null,
      };
      flatEntries.push(entry);

      link.addEventListener('click', async () => {
        if (!state.pdfDoc) return;
        let resolved = entry.resolved;
        if (!resolved && entry.item.dest) {
          resolved = await resolveOutlineDestination(state.pdfDoc, entry.item.dest);
          entry.resolved = resolved;
          if (resolved) {
            entry.pageNum = resolved.pageNum;
            pageSpan.textContent = String(resolved.pageNum);
          }
        }
        if (resolved) {
          await jumpToOutlineDestination(resolved);
          if (window.innerWidth <= 720) {
            setOutlineOpen(false, { refit: false });
          }
        }
      });
    }

    row.appendChild(link);
    li.appendChild(row);

    if (hasChildren) {
      const childResult = buildOutlineTreeDom(
        children,
        key,
        depth + 1,
        hadPrevOutline,
        nextCollapsedKeys,
        flatEntries,
      );
      count += childResult.count;
      hasExpandable = hasExpandable || childResult.hasExpandable;
      li.appendChild(childResult.el);
    }

    ul.appendChild(li);
  });

  return { el: ul, count, hasExpandable };
}

async function loadDocumentOutline(pdfDoc) {
  const seq = ++state.outline.loadSeq;
  const hadPrevOutline = state.outline.hasAny;
  let outline = null;
  try {
    outline = await pdfDoc.getOutline();
  } catch {
    outline = null;
  }
  if (seq !== state.outline.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  state.outline.activeRow = null;
  els.outlineTree.innerHTML = '';

  if (!Array.isArray(outline) || outline.length === 0) {
    state.outline.nodes = [];
    state.outline.flatEntries = [];
    state.outline.hasAny = false;
    state.outline.hasExpandable = false;
    els.outlineCount.classList.add('hidden');
    els.outlineExpandAllBtn.classList.add('hidden');
    els.outlineEmpty.classList.remove('hidden');
    els.outlineEmptyTitle.textContent = 'No outline in this PDF';
    els.outlineEmptyHint.innerHTML =
      'Add bookmarks with <code>hyperref</code> in LaTeX to populate the outline.';
    return;
  }

  const nextCollapsedKeys = new Set();
  const flatEntries = [];
  const built = buildOutlineTreeDom(outline, '', 0, hadPrevOutline, nextCollapsedKeys, flatEntries);

  state.outline.nodes = outline;
  state.outline.flatEntries = flatEntries;
  state.outline.collapsedKeys = nextCollapsedKeys;
  state.outline.hasAny = true;
  state.outline.hasExpandable = built.hasExpandable;

  els.outlineTree.appendChild(built.el);
  els.outlineEmpty.classList.add('hidden');
  els.outlineCount.textContent = String(built.count);
  els.outlineCount.classList.remove('hidden');
  updateOutlineExpandAllButton();

  // Lazily resolve page numbers for outline entries without blocking rendering
  for (let i = 0; i < flatEntries.length; i += 1) {
    if (seq !== state.outline.loadSeq || pdfDoc !== state.pdfDoc) {
      return;
    }
    const entry = flatEntries[i];
    if (!entry.item.dest) continue;
    const resolved = await resolveOutlineDestination(pdfDoc, entry.item.dest);
    if (seq !== state.outline.loadSeq || pdfDoc !== state.pdfDoc) {
      return;
    }
    if (resolved) {
      entry.resolved = resolved;
      entry.pageNum = resolved.pageNum;
      if (entry.pageSpan) {
        entry.pageSpan.textContent = String(resolved.pageNum);
      }
    }
  }
  updateActiveOutlineItem(state.currentPage);
}

// ============================================================
// Text Content Extraction & In-Page Search
// ============================================================
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getPageTextData(pdfDoc, pageNum) {
  const existing = state.textContentCache.get(pageNum);
  if (existing) {
    return existing;
  }
  const promise = (async () => {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent({ includeMarkedContent: false });
    const itemsStr = [];
    const spans = [];
    let fullText = '';
    let prevItem = null;
    let itemIdx = 0;

    for (const item of textContent.items) {
      if (item.str === undefined) continue;
      if (
        prevItem &&
        prevItem.hasEOL &&
        item.str.length > 0 &&
        !/\s$/.test(prevItem.str) &&
        !/^\s/.test(item.str)
      ) {
        fullText += ' ';
      }
      const start = fullText.length;
      const str = item.str;
      fullText += str;
      const end = fullText.length;
      itemsStr.push(str);
      if (str.length > 0) {
        spans.push({ itemIdx, start, end, str });
      }
      prevItem = item;
      itemIdx += 1;
    }

    return { textContent, itemsStr, fullText, spans };
  })().catch((err) => {
    if (state.textContentCache.get(pageNum) === promise) {
      state.textContentCache.delete(pageNum);
    }
    throw err;
  });

  state.textContentCache.set(pageNum, promise);
  return promise;
}

function findMatchesInPage(textData, pageNum, regex) {
  const { fullText, spans } = textData;
  if (!fullText || !spans.length) return [];

  const matches = [];
  regex.lastIndex = 0;
  let spanCursor = 0;
  let m;

  while ((m = regex.exec(fullText)) !== null) {
    const matchText = m[0];
    if (matchText.length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    const mStart = m.index;
    const mEnd = mStart + matchText.length;

    while (spanCursor < spans.length && spans[spanCursor].end <= mStart) {
      spanCursor += 1;
    }

    const segments = [];
    for (let i = spanCursor; i < spans.length; i += 1) {
      const sp = spans[i];
      if (sp.start >= mEnd) break;
      const overlapStart = Math.max(mStart, sp.start);
      const overlapEnd = Math.min(mEnd, sp.end);
      if (overlapEnd > overlapStart) {
        segments.push({
          itemIdx: sp.itemIdx,
          startOffset: overlapStart - sp.start,
          endOffset: overlapEnd - sp.start,
        });
      }
    }

    if (segments.length > 0) {
      matches.push({ pageNum, start: mStart, end: mEnd, segments });
    }
  }

  return matches;
}

function applySearchHighlightsToPage(pageNum) {
  const layerData = state.textLayerDataByPage.get(pageNum);
  if (!layerData || layerData.buildId !== state.loadedBuildId) return;

  // Restore only previously mutated spans for fast idempotent updates
  if (layerData.highlightedItemIdxs && layerData.highlightedItemIdxs.size > 0) {
    for (const itemIdx of layerData.highlightedItemIdxs) {
      const span = layerData.textDivs[itemIdx];
      if (span) {
        span.textContent = layerData.itemsStr[itemIdx] ?? '';
      }
    }
    layerData.highlightedItemIdxs.clear();
  }

  if (!state.search.open || !state.search.query) return;
  const pageMatchIndices = state.search.matchesByPage.get(pageNum);
  if (!pageMatchIndices || pageMatchIndices.length === 0) return;

  const segmentsByItem = new Map();
  for (const matchIdx of pageMatchIndices) {
    const match = state.search.matches[matchIdx];
    if (!match) continue;
    const isSelected = matchIdx === state.search.currentIndex;
    const segCount = match.segments.length;
    for (let s = 0; s < segCount; s += 1) {
      const seg = match.segments[s];
      let list = segmentsByItem.get(seg.itemIdx);
      if (!list) {
        list = [];
        segmentsByItem.set(seg.itemIdx, list);
      }
      list.push({
        startOffset: seg.startOffset,
        endOffset: seg.endOffset,
        matchIdx,
        isSelected,
        isBegin: s === 0 && segCount > 1,
        isEnd: s === segCount - 1 && segCount > 1,
        isMiddle: s > 0 && s < segCount - 1,
      });
    }
  }

  if (!layerData.highlightedItemIdxs) {
    layerData.highlightedItemIdxs = new Set();
  }

  for (const [itemIdx, segs] of segmentsByItem.entries()) {
    const span = layerData.textDivs[itemIdx];
    const originalStr = layerData.itemsStr[itemIdx];
    if (!span || typeof originalStr !== 'string' || originalStr.length === 0) continue;

    segs.sort((a, b) => a.startOffset - b.startOffset);
    const frag = document.createDocumentFragment();
    let cursor = 0;

    for (const seg of segs) {
      const start = Math.max(cursor, Math.min(originalStr.length, seg.startOffset));
      const end = Math.max(start, Math.min(originalStr.length, seg.endOffset));
      if (start > cursor) {
        frag.appendChild(document.createTextNode(originalStr.slice(cursor, start)));
      }
      if (end > start) {
        const mark = document.createElement('mark');
        mark.className = 'search-highlight';
        if (seg.isBegin) mark.classList.add('begin');
        if (seg.isEnd) mark.classList.add('end');
        if (seg.isMiddle) mark.classList.add('middle');
        if (seg.isSelected) mark.classList.add('selected');
        mark.dataset.matchIdx = String(seg.matchIdx);
        mark.textContent = originalStr.slice(start, end);
        frag.appendChild(mark);
      }
      cursor = end;
    }

    if (cursor < originalStr.length) {
      frag.appendChild(document.createTextNode(originalStr.slice(cursor)));
    }

    span.replaceChildren(frag);
    layerData.highlightedItemIdxs.add(itemIdx);
  }
}

function clearAllSearchHighlights() {
  for (const pageNum of state.textLayerDataByPage.keys()) {
    applySearchHighlightsToPage(pageNum);
  }
}

function updateFindUi() {
  const { query, matches, currentIndex, searching } = state.search;
  const hasMatches = matches.length > 0;
  els.findPrevBtn.disabled = !hasMatches;
  els.findNextBtn.disabled = !hasMatches;
  els.findCount.classList.remove('is-empty');

  if (!query) {
    els.findCount.textContent = '';
    return;
  }
  if (hasMatches) {
    const pos = currentIndex >= 0 ? currentIndex + 1 : 0;
    els.findCount.textContent = searching
      ? `${pos} / ${matches.length}…`
      : `${pos} / ${matches.length}`;
  } else if (searching) {
    els.findCount.textContent = '…';
  } else {
    els.findCount.textContent = '0 / 0';
    els.findCount.classList.add('is-empty');
  }
}

async function ensurePageRendered(pageNum) {
  const slot = state.pageSlots[pageNum - 1];
  if (!slot || !state.pdfDoc) return;
  const seq = state.loadSeq;
  await renderPageIntoSlot(state.pdfDoc, pageNum, slot, state.effectiveScale, seq);
  const textPromise = state.textLayerPromises.get(pageNum);
  if (textPromise) {
    await textPromise.catch(() => {});
  }
}

async function focusSearchMatch(matchIndex, { scroll = true } = {}) {
  const total = state.search.matches.length;
  if (total === 0 || matchIndex < 0 || matchIndex >= total) {
    state.search.currentIndex = -1;
    updateFindUi();
    return;
  }

  const prevIdx = state.search.currentIndex;
  const prevMatch = prevIdx >= 0 ? state.search.matches[prevIdx] : null;
  state.search.currentIndex = matchIndex;
  const match = state.search.matches[matchIndex];
  updateFindUi();

  if (prevMatch && prevMatch.pageNum !== match.pageNum) {
    applySearchHighlightsToPage(prevMatch.pageNum);
  }

  const slot = state.pageSlots[match.pageNum - 1];
  if (!slot) return;

  if (scroll) {
    const layerData = state.textLayerDataByPage.get(match.pageNum);
    if (!layerData || layerData.buildId !== state.loadedBuildId) {
      els.viewport.scrollTop = Math.max(0, slot.offsetTop - 24);
      await ensurePageRendered(match.pageNum);
    }
  }

  applySearchHighlightsToPage(match.pageNum);

  if (!scroll) return;
  const mark = slot.querySelector(`mark.search-highlight[data-match-idx="${matchIndex}"]`);
  if (mark) {
    const vpRect = els.viewport.getBoundingClientRect();
    const markRect = mark.getBoundingClientRect();
    const pad = 56;
    if (markRect.top < vpRect.top + pad || markRect.bottom > vpRect.bottom - pad) {
      const targetTop =
        els.viewport.scrollTop + (markRect.top - vpRect.top) - vpRect.height / 2 + markRect.height / 2;
      els.viewport.scrollTo({ top: Math.max(0, targetTop), behavior: 'smooth' });
    }
    const leftPad = 24;
    if (markRect.left < vpRect.left + leftPad || markRect.right > vpRect.right - leftPad) {
      const targetLeft =
        els.viewport.scrollLeft + (markRect.left - vpRect.left) - vpRect.width / 2 + markRect.width / 2;
      els.viewport.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
    }
  } else {
    jumpToPage(match.pageNum);
  }
  updateCurrentPageDisplay(match.pageNum);
}

function stepSearchMatch(delta) {
  const total = state.search.matches.length;
  if (total === 0) {
    if (state.search.query && !state.search.searching) {
      void runSearch(state.search.query, { jump: true });
    }
    return;
  }
  const base = state.search.currentIndex >= 0 ? state.search.currentIndex : 0;
  const next = (base + delta + total) % total;
  void focusSearchMatch(next, { scroll: true });
}

async function runSearch(query, { jump = true } = {}) {
  const seq = ++state.search.seq;
  state.search.query = query;
  state.search.matches = [];
  state.search.matchesByPage = new Map();
  state.search.currentIndex = -1;
  state.search.searching = false;

  clearAllSearchHighlights();

  if (!query || !state.pdfDoc || !state.search.open) {
    updateFindUi();
    return;
  }

  const pdfDoc = state.pdfDoc;
  const flags = state.search.caseSensitive ? 'g' : 'gi';
  const regex = new RegExp(escapeRegExp(query), flags);

  state.search.searching = true;
  updateFindUi();

  const startPage = state.currentPage || 1;
  let initialJumpDone = false;

  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum += 1) {
    if (seq !== state.search.seq || pdfDoc !== state.pdfDoc || !state.search.open) {
      return;
    }

    let textData;
    try {
      textData = await getPageTextData(pdfDoc, pageNum);
    } catch {
      continue;
    }
    if (seq !== state.search.seq || pdfDoc !== state.pdfDoc || !state.search.open) {
      return;
    }

    const pageMatches = findMatchesInPage(textData, pageNum, regex);
    if (pageMatches.length > 0) {
      const indices = [];
      for (const m of pageMatches) {
        const idx = state.search.matches.length;
        state.search.matches.push(m);
        indices.push(idx);
      }
      state.search.matchesByPage.set(pageNum, indices);
      applySearchHighlightsToPage(pageNum);

      if (jump && !initialJumpDone && pageNum >= startPage) {
        initialJumpDone = true;
        void focusSearchMatch(indices[0], { scroll: true });
      }
    }
    updateFindUi();
  }

  if (seq !== state.search.seq || pdfDoc !== state.pdfDoc || !state.search.open) {
    return;
  }

  state.search.searching = false;
  if (jump && !initialJumpDone && state.search.matches.length > 0) {
    void focusSearchMatch(0, { scroll: true });
  } else {
    updateFindUi();
  }
}

function openFindBar(selectAll = true) {
  state.search.open = true;
  els.findBar.classList.remove('hidden');
  els.searchToggleBtn.setAttribute('aria-pressed', 'true');
  els.findCaseBtn.setAttribute('aria-pressed', String(state.search.caseSensitive));
  els.findInput.focus();
  if (selectAll && els.findInput.value) {
    els.findInput.select();
  }
  const currentQuery = els.findInput.value;
  if (currentQuery) {
    void runSearch(currentQuery, { jump: false });
  } else {
    updateFindUi();
  }
}

function closeFindBar() {
  state.search.open = false;
  state.search.seq += 1;
  state.search.searching = false;
  if (state.search.debounceTimer) {
    clearTimeout(state.search.debounceTimer);
    state.search.debounceTimer = null;
  }
  els.findBar.classList.add('hidden');
  els.searchToggleBtn.setAttribute('aria-pressed', 'false');
  clearAllSearchHighlights();
  els.viewport.focus({ preventScroll: true });
}

function computeScaleForPage(baseViewport) {
  const padX = 48;
  const padY = 44;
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

  for (const textTask of state.textLayerTasks.values()) {
    try {
      textTask.cancel();
    } catch {
      // Ignore cancellation error.
    }
  }
  state.textLayerTasks.clear();
  state.textLayerPromises.clear();
}

async function renderTextLayerIntoSlot(pdfDoc, pageNum, slot, viewport, seq, buildId) {
  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  const existingTextTask = state.textLayerTasks.get(pageNum);
  if (existingTextTask) {
    try {
      existingTextTask.cancel();
    } catch {
      // Ignore cancellation error.
    }
    state.textLayerTasks.delete(pageNum);
  }

  let textData;
  try {
    textData = await getPageTextData(pdfDoc, pageNum);
  } catch {
    return;
  }
  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  const layerDiv = document.createElement('div');
  layerDiv.className = 'textLayer';
  layerDiv.dataset.page = String(pageNum);
  layerDiv.style.setProperty('--total-scale-factor', String(viewport.scale));

  const textLayer = new pdfjsLib.TextLayer({
    textContentSource: textData.textContent,
    container: layerDiv,
    viewport,
  });

  // Lock dimensions to canvas pixel box across all browsers
  layerDiv.style.width = `${Math.floor(viewport.width)}px`;
  layerDiv.style.height = `${Math.floor(viewport.height)}px`;

  state.textLayerTasks.set(pageNum, textLayer);

  try {
    await textLayer.render();
  } catch {
    return;
  } finally {
    if (state.textLayerTasks.get(pageNum) === textLayer) {
      state.textLayerTasks.delete(pageNum);
    }
  }

  if (seq !== state.loadSeq || pdfDoc !== state.pdfDoc) {
    return;
  }

  const endOfContent = document.createElement('div');
  endOfContent.className = 'endOfContent';
  layerDiv.appendChild(endOfContent);

  layerDiv.addEventListener('pointerdown', () => {
    layerDiv.classList.add('selecting');
    window.addEventListener(
      'pointerup',
      () => {
        layerDiv.classList.remove('selecting');
      },
      { once: true },
    );
  });

  const oldTextLayer = slot.querySelector('.textLayer');
  if (oldTextLayer) {
    oldTextLayer.replaceWith(layerDiv);
  } else {
    slot.appendChild(layerDiv);
  }

  state.textLayerDataByPage.set(pageNum, {
    container: layerDiv,
    textDivs: textLayer.textDivs,
    itemsStr: textLayer.textContentItemsStr,
    scale: viewport.scale,
    buildId,
    highlightedItemIdxs: new Set(),
  });

  applySearchHighlightsToPage(pageNum);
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

  const textLayerPromise = renderTextLayerIntoSlot(
    pdfDoc,
    pageNum,
    slot,
    viewport,
    seq,
    state.loadedBuildId,
  );
  state.textLayerPromises.set(pageNum, textLayerPromise);
  void textLayerPromise.finally(() => {
    if (state.textLayerPromises.get(pageNum) === textLayerPromise) {
      state.textLayerPromises.delete(pageNum);
    }
  });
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
      ph.innerHTML = `<div class="skeleton w-16 h-3"></div><span>Page ${pageNum}</span>`;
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

  for (let i = pdfDoc.numPages; i < existingSlots.length; i += 1) {
    existingSlots[i].remove();
  }

  state.pageSlots = newSlots;
  state.renderedScaleByPage.clear();
  state.textLayerDataByPage.clear();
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
    state.textContentCache.clear();
    state.textLayerDataByPage.clear();
    state.pdfDoc = newDoc;

    await layoutAndRenderDocument(newDoc, buildId, anchor, seq);

    if (seq === state.loadSeq && state.pdfDoc === newDoc) {
      void loadDocumentOutline(newDoc);
      if (state.search.open && state.search.query) {
        void runSearch(state.search.query, { jump: false });
      }
    }

    if (oldDoc && oldDoc !== newDoc) {
      await oldDoc.destroy().catch(() => {});
    }
  } catch (err) {
    if (seq !== state.loadSeq) {
      return;
    }
    const status = err && typeof err.status === 'number' ? err.status : null;
    if (status === 404) {
      await syncFromStatus();
      return;
    }
    if (!state.pdfDoc) {
      setEmptyState({
        icon: ICON_ALERT,
        title: 'Failed to Render PDF',
        message: err instanceof Error ? err.message : String(err),
        showAction: true,
      });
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
  // Remove old-scale text layers immediately so selection stays aligned while re-rendering
  for (const slot of state.pageSlots) {
    const tl = slot.querySelector('.textLayer');
    if (tl) tl.remove();
  }
  await layoutAndRenderDocument(state.pdfDoc, state.loadedBuildId, anchor, seq);
}

function stepZoom(direction) {
  const current = state.effectiveScale || 1;
  let next;
  if (direction > 0) {
    next = ZOOM_STEPS.find((s) => s > current + 0.02) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  } else {
    const reversed = [...ZOOM_STEPS].reverse();
    next = reversed.find((s) => s < current - 0.02) ?? ZOOM_STEPS[0];
  }
  const nextVal = String(next);
  setZoomSelectValue(nextVal, true);
  storageSet('latex-preview-zoom', nextVal);
  void applyZoomChange();
}

async function loadProjectList() {
  try {
    const resp = await fetch('/api/projects', { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json();
    const projects = Array.isArray(data.projects) ? data.projects : [];

    const list =
      projects.length > 0
        ? projects
        : projectId
          ? [{ projectId, name: projectId }]
          : [];

    const activeProj = list.find((p) => p.projectId === projectId);
    els.projectSelectInput.value = projectId || '';
    if (activeProj) {
      els.projectSelectLabel.textContent = activeProj.name;
    }

    els.projectSelectListbox.innerHTML = list
      .map((p) => {
        const isSelected = p.projectId === projectId;
        return `<div role="option" data-value="${escapeHtml(p.projectId)}" data-label="${escapeHtml(
          p.name,
        )}"${isSelected ? ' aria-selected="true"' : ''}>
          <svg class="size-3.5 text-muted-foreground shrink-0" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>
          <span class="truncate">${escapeHtml(p.name)}</span>
        </div>`;
      })
      .join('');

    if (window.basecoat?.refresh) {
      window.basecoat.refresh(els.projectSelect);
    }
  } catch {
    // Non-fatal.
  }
}

function applyProjectSnapshot(snapshot) {
  state.project = snapshot;
  document.title = `${snapshot.name} - LaTeX Preview`;
  if (els.projectSelectLabel && (!els.projectSelectLabel.textContent || els.projectSelectLabel.textContent === 'Loading…')) {
    els.projectSelectLabel.textContent = snapshot.name;
  }
  updateWatchButton(snapshot.watchState);
  renderDiagnostics(
    snapshot.diagnostics,
    snapshot.notices,
    snapshot.engine ? `${snapshot.engine}` : '',
  );

  if (snapshot.status === 'compiling') {
    setStatusBadge('status-busy', {
      text: 'Compiling',
      spinning: true,
      detail: 'Compiling LaTeX',
    });
  } else if (snapshot.status === 'succeeded') {
    const warnCount = snapshot.totalWarnings || 0;
    setStatusBadge(warnCount === 0 ? 'status-ok-clean' : 'status-idle', {
      check: warnCount === 0,
      text: warnCount === 0 ? formatDuration(snapshot.lastBuildDurationMs) || 'Ready' : '',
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
    selectDiagTab(els.tabErrors);
  } else {
    setStatusBadge('status-idle', { text: 'Idle', detail: 'Idle' });
  }

  if (snapshot.lastGoodBuildId != null) {
    if (snapshot.lastGoodBuildId !== state.loadedBuildId) {
      void loadPdfBuild(snapshot.lastGoodBuildId);
    }
  } else if (!state.pdfDoc) {
    if (snapshot.status === 'failed') {
      setEmptyState({
        icon: ICON_ALERT,
        title: 'Compilation Failed',
        message: 'Review errors in the diagnostics drawer below and recompile once fixed.',
        showAction: true,
      });
    } else if (snapshot.status === 'compiling') {
      setEmptyState({
        icon: ICON_SPINNER,
        title: 'Compiling LaTeX…',
        message: 'The preview will appear automatically once compilation completes.',
        showAction: false,
      });
    } else {
      setEmptyState({
        icon: ICON_FILE,
        title: 'No PDF Compiled Yet',
        message: 'Click Recompile or trigger latex_preview from your MCP client.',
        showAction: true,
      });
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
      setEmptyState({
        icon: ICON_ALERT,
        title: 'Project Not Found',
        message: `No active project with ID "${projectId}". Open the Hub to see active projects.`,
        showAction: false,
      });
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
      setEmptyState({
        icon: ICON_ALERT,
        title: 'Unable to Connect',
        message: err instanceof Error ? err.message : String(err),
        showAction: false,
      });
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
    els.connectionBannerText.textContent = 'Connection to preview server lost. Reconnecting…';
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
      const durText = formatDuration(data.durationMs);
      setStatusBadge(warnCount === 0 ? 'status-ok-clean' : 'status-idle', {
        check: warnCount === 0,
        text: warnCount === 0 ? durText || 'Ready' : '',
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
      if (state.manualCompilePending) {
        state.manualCompilePending = false;
        notify(
          'success',
          'Compiled successfully',
          [
            data.buildId != null ? `Build #${data.buildId}` : null,
            durText || null,
            data.pageCount != null ? `${data.pageCount} pages` : null,
          ]
            .filter(Boolean)
            .join(' · '),
        );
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
        ? `Build #${data.buildId} failed · Previous PDF (#${data.lastGoodBuildId})`
        : `Build #${data.buildId} failed`;
      renderDiagnostics(data.diagnostics, data.notices, meta);
      setDrawerOpen(true);
      selectDiagTab(els.tabErrors);

      if (state.manualCompilePending) {
        state.manualCompilePending = false;
        notify(
          'error',
          'Compilation failed',
          `${errCount} error${errCount === 1 ? '' : 's'} reported in diagnostics.`,
          4500,
        );
      }

      if (!state.pdfDoc) {
        setEmptyState({
          icon: ICON_ALERT,
          title: 'Compilation Failed',
          message:
            'Review errors in the diagnostics drawer below. The preview will refresh automatically once fixed.',
          showAction: true,
        });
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
        notify('info', `Jumped to page ${data.page}`, '', 2000);
      }
    } catch {
      // Ignore.
    }
  });

  es.addEventListener('shutdown', () => {
    els.connectionBannerText.textContent = 'Preview server shut down.';
    els.connectionBanner.classList.remove('hidden');
    es.close();
  });
}

async function triggerRecompile() {
  if (!projectId) return;
  if (typeof els.actionsDropdown?.close === 'function') {
    els.actionsDropdown.close(false);
  }
  state.manualCompilePending = true;
  els.recompileBtn.disabled = true;
  els.recompileIcon.classList.add('animate-spin');
  try {
    const resp = await fetch(`/api/projects/${encodeURIComponent(projectId)}/compile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'latex-preview',
      },
      body: JSON.stringify({ force: true }),
    });
    if (!resp.ok) {
      state.manualCompilePending = false;
      notify('error', 'Recompile request failed', `Server returned HTTP ${resp.status}`, 4000);
    }
  } catch (err) {
    state.manualCompilePending = false;
    notify('error', 'Recompile request failed', err instanceof Error ? err.message : String(err), 4000);
  } finally {
    els.recompileBtn.disabled = false;
    els.recompileIcon.classList.remove('animate-spin');
  }
}

// ============================================================
// Event bindings
// ============================================================
els.projectSelect.addEventListener('change', (ev) => {
  const nextId = ev.detail?.value || els.projectSelect.value;
  if (nextId && nextId !== projectId) {
    window.location.href = `/p/${encodeURIComponent(nextId)}`;
  }
});

els.prevPageBtn.addEventListener('click', () => jumpToPage(state.currentPage - 1));
els.nextPageBtn.addEventListener('click', () => jumpToPage(state.currentPage + 1));
els.pageInput.addEventListener('change', () => jumpToPage(els.pageInput.value));

els.zoomSelect.addEventListener('change', (ev) => {
  if (state.suppressZoomEvent) return;
  const val = ev.detail?.value || els.zoomSelect.value;
  if (!val) return;
  state.zoomMode = val;
  storageSet('latex-preview-zoom', state.zoomMode);
  void applyZoomChange();
});

els.zoomInBtn.addEventListener('click', () => stepZoom(1));
els.zoomOutBtn.addEventListener('click', () => stepZoom(-1));

// Ctrl/Meta + scroll wheel zoom inside PDF viewport
els.viewport.addEventListener(
  'wheel',
  (ev) => {
    if (!ev.ctrlKey && !ev.metaKey) return;
    ev.preventDefault();
    stepZoom(ev.deltaY < 0 ? 1 : -1);
  },
  { passive: false },
);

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
    els.copyDiagLabel.textContent = 'Copied';
    notify('success', 'Diagnostics copied', 'Copied to clipboard.', 2000);
    setTimeout(() => {
      els.copyDiagLabel.textContent = 'Copy';
    }, 1500);
  } catch {
    notify('error', 'Copy failed', 'Clipboard access was denied.', 3000);
  }
});

els.recompileBtn.addEventListener('click', () => {
  void triggerRecompile();
});

els.emptyRecompileBtn.addEventListener('click', () => {
  void triggerRecompile();
});

els.diagMenuBtn.addEventListener('click', () => {
  setDrawerOpen(els.diagDrawer.classList.contains('collapsed'));
});

// Outline Sidebar controls
els.outlineToggleBtn.addEventListener('click', () => {
  setOutlineOpen(!state.outline.open);
});

els.outlineMenuBtn.addEventListener('click', () => {
  setOutlineOpen(!state.outline.open);
});

els.closeOutlineBtn.addEventListener('click', () => {
  setOutlineOpen(false);
});

els.outlineExpandAllBtn.addEventListener('click', () => {
  const nodeEls = Array.from(
    els.outlineTree.querySelectorAll('.outline-node[data-has-children="1"]'),
  );
  if (nodeEls.length === 0) return;
  const shouldExpand = nodeEls.some((el) => el.classList.contains('is-collapsed'));
  for (const el of nodeEls) {
    el.classList.toggle('is-collapsed', !shouldExpand);
    el.setAttribute('aria-expanded', String(shouldExpand));
    const key = el.dataset.outlineKey;
    if (!key) continue;
    if (shouldExpand) {
      state.outline.collapsedKeys.delete(key);
    } else {
      state.outline.collapsedKeys.add(key);
    }
  }
  updateOutlineExpandAllButton();
});

// Resizable outline sidebar drag handle
{
  const savedWidth = Number.parseInt(storageGet('latex-preview-outline-width') || '', 10);
  if (Number.isFinite(savedWidth) && savedWidth >= 176 && savedWidth <= 448) {
    document.documentElement.style.setProperty('--outline-width', `${savedWidth}px`);
  }
  if (state.outline.open) {
    setOutlineOpen(true, { refit: false });
  }

  let dragStartX = 0;
  let dragStartWidth = 0;

  const onPointerMove = (ev) => {
    const delta = ev.clientX - dragStartX;
    const maxW = Math.min(448, Math.round(window.innerWidth * 0.48));
    const nextW = Math.max(176, Math.min(maxW, dragStartWidth + delta));
    document.documentElement.style.setProperty('--outline-width', `${nextW}px`);
  };

  const onPointerUp = (ev) => {
    els.outlineResizer.classList.remove('is-dragging');
    if (els.outlineResizer.hasPointerCapture(ev.pointerId)) {
      els.outlineResizer.releasePointerCapture(ev.pointerId);
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    const finalW = Math.round(els.outlineSidebar.getBoundingClientRect().width);
    if (finalW >= 176) {
      storageSet('latex-preview-outline-width', String(finalW));
    }
    scheduleViewportRefit();
  };

  els.outlineResizer.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    ev.preventDefault();
    dragStartX = ev.clientX;
    dragStartWidth = els.outlineSidebar.getBoundingClientRect().width;
    els.outlineResizer.classList.add('is-dragging');
    els.outlineResizer.setPointerCapture(ev.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  });

  els.outlineResizer.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    ev.preventDefault();
    const cur = els.outlineSidebar.getBoundingClientRect().width;
    const maxW = Math.min(448, Math.round(window.innerWidth * 0.48));
    const nextW = Math.max(176, Math.min(maxW, cur + (ev.key === 'ArrowRight' ? 24 : -24)));
    document.documentElement.style.setProperty('--outline-width', `${nextW}px`);
    storageSet('latex-preview-outline-width', String(Math.round(nextW)));
    scheduleViewportRefit();
  });
}

// In-Page Search controls
els.searchToggleBtn.addEventListener('click', () => {
  if (state.search.open) {
    closeFindBar();
  } else {
    openFindBar(true);
  }
});

els.findMenuBtn.addEventListener('click', () => {
  openFindBar(true);
});

els.findCloseBtn.addEventListener('click', () => {
  closeFindBar();
});

els.findPrevBtn.addEventListener('click', () => {
  stepSearchMatch(-1);
});

els.findNextBtn.addEventListener('click', () => {
  stepSearchMatch(1);
});

els.findCaseBtn.setAttribute('aria-pressed', String(state.search.caseSensitive));
els.findCaseBtn.addEventListener('click', () => {
  state.search.caseSensitive = !state.search.caseSensitive;
  els.findCaseBtn.setAttribute('aria-pressed', String(state.search.caseSensitive));
  storageSet('latex-preview-find-case', state.search.caseSensitive ? '1' : '0');
  if (els.findInput.value) {
    void runSearch(els.findInput.value, { jump: true });
  }
});

els.findInput.addEventListener('input', () => {
  if (state.search.debounceTimer) {
    clearTimeout(state.search.debounceTimer);
  }
  const query = els.findInput.value;
  if (!query) {
    void runSearch('', { jump: false });
    return;
  }
  state.search.debounceTimer = setTimeout(() => {
    state.search.debounceTimer = null;
    void runSearch(query, { jump: true });
  }, 120);
});

els.findInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    if (state.search.debounceTimer) {
      clearTimeout(state.search.debounceTimer);
      state.search.debounceTimer = null;
      void runSearch(els.findInput.value, { jump: true });
      return;
    }
    if (els.findInput.value !== state.search.query) {
      void runSearch(els.findInput.value, { jump: true });
      return;
    }
    stepSearchMatch(ev.shiftKey ? -1 : 1);
  } else if (ev.key === 'Escape') {
    ev.preventDefault();
    closeFindBar();
  }
});

els.shortcutsMenuBtn.addEventListener('click', () => {
  if (els.shortcutsDialog && !els.shortcutsDialog.open) {
    els.shortcutsDialog.showModal();
  }
});

els.shortcutsDialog.addEventListener('click', (ev) => {
  if (ev.target === els.shortcutsDialog) {
    els.shortcutsDialog.close();
  }
});

// Handle checkbox menu items on the dropdown root (parent of [role="menu"]) so
// our listener always runs AFTER Basecoat's dropdown-menu handler toggles aria-checked.
els.actionsDropdown.addEventListener('click', async (ev) => {
  const target = ev.target instanceof Element ? ev.target : null;
  if (!target) return;

  if (target.closest('#themeBtn')) {
    const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    return;
  }

  if (target.closest('#watchBtn')) {
    if (!projectId) return;
    const nextState = state.watchState === 'running' ? 'paused' : 'running';
    els.watchBtn.setAttribute('aria-checked', String(nextState === 'running'));
    els.watchBtn.setAttribute('aria-disabled', 'true');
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
        notify(
          'info',
          updated.watchState === 'running' ? 'Auto-compile enabled' : 'Auto-compile paused',
          '',
          2000,
        );
      } else {
        updateWatchButton(state.watchState);
        notify('error', 'Failed to toggle auto-compile', `HTTP ${resp.status}`, 3500);
      }
    } catch (err) {
      updateWatchButton(state.watchState);
      notify(
        'error',
        'Failed to toggle auto-compile',
        err instanceof Error ? err.message : String(err),
        3500,
      );
    } finally {
      els.watchBtn.removeAttribute('aria-disabled');
    }
  }
});

// Resizable diagnostics drawer drag handle
{
  const savedHeight = Number.parseInt(storageGet('latex-preview-diag-height') || '', 10);
  if (Number.isFinite(savedHeight) && savedHeight >= 136 && savedHeight <= 600) {
    document.documentElement.style.setProperty('--diag-height', `${savedHeight}px`);
  }

  let dragStartY = 0;
  let dragStartHeight = 0;

  const onPointerMove = (ev) => {
    const delta = dragStartY - ev.clientY;
    const maxH = Math.round(window.innerHeight * 0.65);
    const nextH = Math.max(136, Math.min(maxH, dragStartHeight + delta));
    document.documentElement.style.setProperty('--diag-height', `${nextH}px`);
  };

  const onPointerUp = (ev) => {
    els.diagResizer.classList.remove('is-dragging');
    if (els.diagResizer.hasPointerCapture(ev.pointerId)) {
      els.diagResizer.releasePointerCapture(ev.pointerId);
    }
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    const finalH = Math.round(els.diagDrawer.getBoundingClientRect().height);
    if (finalH >= 136) {
      storageSet('latex-preview-diag-height', String(finalH));
    }
  };

  els.diagResizer.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    ev.preventDefault();
    dragStartY = ev.clientY;
    dragStartHeight = els.diagDrawer.getBoundingClientRect().height;
    els.diagResizer.classList.add('is-dragging');
    els.diagResizer.setPointerCapture(ev.pointerId);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
  });

  els.diagResizer.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
    ev.preventDefault();
    const cur = els.diagDrawer.getBoundingClientRect().height;
    const maxH = Math.round(window.innerHeight * 0.65);
    const nextH = Math.max(136, Math.min(maxH, cur + (ev.key === 'ArrowUp' ? 28 : -28)));
    document.documentElement.style.setProperty('--diag-height', `${nextH}px`);
    storageSet('latex-preview-diag-height', String(Math.round(nextH)));
  });
}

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
  if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (ev.key === 'f' || ev.key === 'F')) {
    ev.preventDefault();
    openFindBar(true);
    return;
  }

  if (ev.key === 'Escape') {
    if (els.shortcutsDialog.open) {
      els.shortcutsDialog.close();
      return;
    }
    if (state.search.open) {
      closeFindBar();
      return;
    }
    if (!els.diagDrawer.classList.contains('collapsed') && document.activeElement?.closest('#diagDrawer')) {
      setDrawerOpen(false);
      return;
    }
  }

  const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || ev.target?.isContentEditable) {
    return;
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

  if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') {
    jumpToPage(state.currentPage - 1);
  } else if (ev.key === 'ArrowRight' || ev.key === 'PageDown') {
    jumpToPage(state.currentPage + 1);
  } else if (ev.key === 'r' || ev.key === 'R') {
    void triggerRecompile();
  } else if (ev.key === 'o' || ev.key === 'O') {
    setOutlineOpen(!state.outline.open);
  } else if (ev.key === 'd' || ev.key === 'D') {
    setDrawerOpen(els.diagDrawer.classList.contains('collapsed'));
  } else if (ev.key === '+' || ev.key === '=') {
    stepZoom(1);
  } else if (ev.key === '-') {
    stepZoom(-1);
  } else if (ev.key === '0') {
    setZoomSelectValue('fit-width', true);
    storageSet('latex-preview-zoom', 'fit-width');
    void applyZoomChange();
  } else if (ev.key === '?') {
    if (els.shortcutsDialog.open) {
      els.shortcutsDialog.close();
    } else {
      els.shortcutsDialog.showModal();
    }
  }
});

// Ensure Basecoat select reflects stored zoom after deferred init completes
document.addEventListener('DOMContentLoaded', () => {
  setZoomSelectValue(state.zoomMode, true);
  applyTheme(getCurrentTheme());
});

if (!projectId) {
  setEmptyState({
    icon: ICON_ALERT,
    title: 'Invalid Preview URL',
    message: 'Open the Hub to select an active LaTeX project.',
    showAction: false,
  });
} else {
  void loadProjectList();
  void syncFromStatus();
  connectSse();
  setInterval(() => {
    void loadProjectList();
  }, 8000);
}
