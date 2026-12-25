const memoryStore = new Map();
function storageGet(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memoryStore.get(key) ?? null;
  }
}

function storageSet(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    memoryStore.set(key, value);
  }
}

const els = {
  projectCount: document.getElementById('projectCount'),
  searchInput: document.getElementById('searchInput'),
  refreshBtn: document.getElementById('refreshBtn'),
  refreshIcon: document.getElementById('refreshIcon'),
  themeBtn: document.getElementById('themeBtn'),
  themeIconSun: document.getElementById('themeIconSun'),
  themeIconMoon: document.getElementById('themeIconMoon'),
  hubGrid: document.getElementById('hubGrid'),
  hubEmpty: document.getElementById('hubEmpty'),
  hubEmptyTitle: document.getElementById('hubEmptyTitle'),
  hubEmptyMessage: document.getElementById('hubEmptyMessage'),
  emptyRefreshBtn: document.getElementById('emptyRefreshBtn'),
  hubNoMatch: document.getElementById('hubNoMatch'),
  clearFilterBtn: document.getElementById('clearFilterBtn'),
  toaster: document.getElementById('toaster'),
};

const state = {
  projects: [],
  filter: '',
  compilingIds: new Set(),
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
  els.themeIconSun.classList.toggle('hidden', !isDark);
  els.themeIconMoon.classList.toggle('hidden', isDark);
}

{
  const savedTheme = storageGet('latex-preview-theme') || storageGet('themeMode');
  const prefersDark =
    window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDuration(ms) {
  if (ms == null) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function renderStatusBadge(status) {
  if (status === 'succeeded') {
    return `<span class="badge badge-status-ok">Succeeded</span>`;
  }
  if (status === 'failed') {
    return `<span class="badge badge-status-err">Failed</span>`;
  }
  if (status === 'compiling') {
    return `<span class="badge badge-status-busy">
      <svg class="size-3 animate-spin" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
      Compiling
    </span>`;
  }
  return `<span class="badge badge-status-idle">${escapeHtml(status || 'Idle')}</span>`;
}

function renderProjects() {
  const total = state.projects.length;
  els.projectCount.textContent = total === 1 ? '1 project' : `${total} projects`;

  if (total === 0) {
    els.hubGrid.innerHTML = '';
    els.hubNoMatch.classList.add('hidden');
    els.hubEmpty.classList.remove('hidden');
    return;
  }

  els.hubEmpty.classList.add('hidden');

  const query = state.filter.trim().toLowerCase();
  const visible = query
    ? state.projects.filter(
        (p) =>
          String(p.name ?? '').toLowerCase().includes(query) ||
          String(p.rootTexPath ?? '').toLowerCase().includes(query) ||
          String(p.engine ?? '').toLowerCase().includes(query) ||
          String(p.status ?? '').toLowerCase().includes(query),
      )
    : state.projects;

  if (visible.length === 0) {
    els.hubGrid.innerHTML = '';
    els.hubNoMatch.classList.remove('hidden');
    return;
  }

  els.hubNoMatch.classList.add('hidden');

  els.hubGrid.innerHTML = visible
    .map((p) => {
      const encodedId = encodeURIComponent(p.projectId);
      const pagesLabel =
        p.pageCount != null ? `${p.pageCount} ${p.pageCount === 1 ? 'page' : 'pages'}` : 'No PDF';
      const durLabel = formatDuration(p.lastBuildDurationMs);
      const isWatching = p.watchState === 'running';
      const watchLabel = isWatching ? 'Watching' : p.watchState === 'paused' ? 'Paused' : 'Stopped';
      const viewers = p.activeViewerCount || 0;
      const isBusy = state.compilingIds.has(p.projectId) || p.status === 'compiling';

      const diagBadges = [];
      if (p.totalErrors > 0) {
        diagBadges.push(
          `<span class="badge badge-status-err">${p.totalErrors} err</span>`,
        );
      }
      if (p.totalWarnings > 0) {
        diagBadges.push(
          `<span class="badge badge-status-warn">${p.totalWarnings} warn</span>`,
        );
      }
      if (diagBadges.length === 0 && p.status === 'succeeded') {
        diagBadges.push(`<span class="badge" data-variant="outline">0 issues</span>`);
      }

      const downloadHtml =
        p.lastGoodBuildId != null
          ? `<a
              class="btn"
              data-variant="ghost"
              data-size="icon-sm"
              href="/api/projects/${encodedId}/pdf?v=${encodeURIComponent(String(p.lastGoodBuildId))}&download=1"
              aria-label="Download PDF for ${escapeHtml(p.name)}"
              data-tooltip="Download PDF"
              data-side="top"
              data-align="end"
            >
              <svg class="size-3.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" x2="12" y1="15" y2="3" />
              </svg>
            </a>`
          : '';

      return `
        <article class="card hub-card" data-size="sm">
          <header>
            <h3 class="truncate">
              <a class="hover:underline focus-visible:outline-none focus-visible:underline" href="/p/${encodedId}">
                ${escapeHtml(p.name)}
              </a>
            </h3>
            <p class="hub-card-path" title="${escapeHtml(p.rootTexPath)}">${escapeHtml(p.rootTexPath)}</p>
            <div class="card-action">${renderStatusBadge(p.status)}</div>
          </header>

          <section class="flex flex-wrap items-center gap-1.5">
            <span class="badge" data-variant="secondary">${escapeHtml(p.engine)}</span>
            <span class="badge" data-variant="outline">${escapeHtml(pagesLabel)}</span>
            ${diagBadges.join('')}
            <span class="badge" data-variant="outline">
              <span class="watch-dot ${isWatching ? 'watch-dot-live' : 'watch-dot-paused'}" aria-hidden="true"></span>
              ${escapeHtml(watchLabel)}
            </span>
            ${durLabel ? `<span class="badge" data-variant="ghost">${escapeHtml(durLabel)}</span>` : ''}
            <span class="badge" data-variant="ghost">${viewers} viewer${viewers === 1 ? '' : 's'}</span>
          </section>

          <footer class="justify-between gap-2">
            <a class="btn" data-variant="primary" data-size="sm" href="/p/${encodedId}">
              <span>Open Preview</span>
              <svg class="size-3.5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </a>

            <div class="flex items-center gap-1">
              <button
                type="button"
                class="btn"
                data-variant="outline"
                data-size="sm"
                data-recompile-id="${escapeHtml(p.projectId)}"
                data-project-name="${escapeHtml(p.name)}"
                ${isBusy ? 'disabled' : ''}
              >
                <svg class="size-3.5 ${isBusy ? 'animate-spin' : ''}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                  <polyline points="21 3 21 9 15 9" />
                </svg>
                <span>${isBusy ? 'Compiling' : 'Recompile'}</span>
              </button>
              ${downloadHtml}
            </div>
          </footer>
        </article>
      `;
    })
    .join('');
}

async function loadProjects(showSpinner = false) {
  if (showSpinner) {
    els.refreshIcon.classList.add('animate-spin');
  }
  try {
    const resp = await fetch('/api/projects', { cache: 'no-store' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const data = await resp.json();
    state.projects = Array.isArray(data.projects) ? data.projects : [];
    els.hubEmptyTitle.textContent = 'No Active LaTeX Projects';
    els.hubEmptyMessage.innerHTML =
      'Run <code class="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">latex_preview</code> from your AI client or MCP tool to compile a <code class="font-mono text-xs bg-muted px-1.5 py-0.5 rounded">.tex</code> file and start live previewing.';
    renderProjects();
  } catch (err) {
    els.projectCount.textContent = 'Connection error';
    state.projects = [];
    els.hubGrid.innerHTML = '';
    els.hubNoMatch.classList.add('hidden');
    els.hubEmpty.classList.remove('hidden');
    els.hubEmptyTitle.textContent = 'Unable to Reach Preview Server';
    els.hubEmptyMessage.textContent = err instanceof Error ? err.message : String(err);
  } finally {
    if (showSpinner) {
      setTimeout(() => els.refreshIcon.classList.remove('animate-spin'), 250);
    }
  }
}

async function recompileProject(id, name) {
  if (state.compilingIds.has(id)) return;
  state.compilingIds.add(id);
  renderProjects();
  try {
    const resp = await fetch(`/api/projects/${encodeURIComponent(id)}/compile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'latex-preview',
      },
      body: JSON.stringify({ force: true }),
    });
    if (resp.ok) {
      const result = await resp.json();
      if (result.status === 'succeeded') {
        notify('success', `Compiled ${name}`, formatDuration(result.durationMs) || '');
      } else {
        notify(
          'error',
          `Compilation failed for ${name}`,
          `${result.totalErrors || 1} error(s) found.`,
          4000,
        );
      }
    } else {
      notify('error', `Failed to recompile ${name}`, `HTTP ${resp.status}`, 3500);
    }
  } catch (err) {
    notify(
      'error',
      `Failed to recompile ${name}`,
      err instanceof Error ? err.message : String(err),
      3500,
    );
  } finally {
    state.compilingIds.delete(id);
    await loadProjects(false);
  }
}

els.themeBtn.addEventListener('click', () => {
  const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
  applyTheme(next);
});

els.searchInput.addEventListener('input', () => {
  state.filter = els.searchInput.value;
  renderProjects();
});

els.clearFilterBtn.addEventListener('click', () => {
  state.filter = '';
  els.searchInput.value = '';
  renderProjects();
  els.searchInput.focus();
});

els.refreshBtn.addEventListener('click', () => {
  void loadProjects(true);
});

els.emptyRefreshBtn.addEventListener('click', () => {
  void loadProjects(true);
});

els.hubGrid.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-recompile-id]');
  if (!btn) return;
  const id = btn.dataset.recompileId;
  const name = btn.dataset.projectName || id;
  if (id) {
    void recompileProject(id, name);
  }
});

void loadProjects(false);
setInterval(() => {
  void loadProjects(false);
}, 4000);
