/* 时额模块：实时查看 Antigravity 与 OpenAI Codex 5小时 / 周额度及秒级重置倒计时
 * - 通过私有 GitHub Gist（qingxia-ai-quota.json）与电脑端 D:\QuotaMonitor 同步
 * - 仅在前台停留「时额」主界面时开启 30s 自动轮询与 1s 本地倒计时，离开或切后台立即暂停，零后台耗电
 * - Token 仅保存在本机 localStorage，绝不写入公开源码或云端备份 JSON
 */
(function () {
  window.Toolbox = window.Toolbox || {};
  window.Toolbox.Modules = window.Toolbox.Modules || {};

  const GIST_FILE = 'qingxia-ai-quota.json';
  const CACHE_KEY = 'pt_quota_cache_v1';

  const ui = {
    settingsOpen: false,
    loading: false,
    inFlightPromise: null,
    lastHomeFetchAt: 0,
    error: '',
    snapshot: loadCache(),
    pollTimer: null,
    tickTimer: null,
    homeTickTimer: null,
    visibilityBound: false,
    activeApp: null
  };

  function loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && Array.isArray(parsed.cards) ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function saveCache(snap) {
    try {
      if (snap) localStorage.setItem(CACHE_KEY, JSON.stringify(snap));
      else localStorage.removeItem(CACHE_KEY);
    } catch (_) {}
  }

  function resolveToken(settings) {
    const dedicated = String(settings && settings.quotaGistToken || '').trim();
    if (dedicated) return dedicated;
    return String(settings && settings.cloudBackupToken || '').trim();
  }

  function formatCountdown(win, nowMs) {
    if (!win || !win.available) return '暂无数据';
    if (win.isIdleFull) return '满额未触发计时';
    const resetMs = Number(win.resetsAt);
    if (!Number.isFinite(resetMs) || resetMs <= 0) return '重置时间未知';
    const diffSec = Math.floor((resetMs - nowMs) / 1000);
    if (diffSec <= 0) return '预计已重置，待电脑同步';
    const days = Math.floor(diffSec / 86400);
    const hours = Math.floor((diffSec % 86400) / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    const pad = (n) => String(n).padStart(2, '0');
    if (days >= 1) return `${days}天 ${pad(hours)}小时 ${pad(mins)}分`;
    return `${pad(hours)}小时 ${pad(mins)}分 ${pad(secs)}秒`;
  }

  function formatResetClock(win, nowMs) {
    if (!win || !win.available) return '';
    if (win.isIdleFull) return '首次调用后开启窗口';
    const resetMs = Number(win.resetsAt);
    if (!Number.isFinite(resetMs) || resetMs <= 0) return '';
    const resetDate = new Date(resetMs);
    const nowDate = new Date(nowMs);
    const pad = (n) => String(n).padStart(2, '0');
    const hm = `${pad(resetDate.getHours())}:${pad(resetDate.getMinutes())}`;
    if (resetMs <= nowMs) return `原定 ${hm} 重置`;
    const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    const tomorrow = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);
    if (sameDay(resetDate, nowDate)) return `今日 ${hm} 重置`;
    if (sameDay(resetDate, tomorrow)) return `明日 ${hm} 重置`;
    return `${pad(resetDate.getMonth() + 1)}-${pad(resetDate.getDate())} ${hm} 重置`;
  }

  function formatAgo(tsMs, nowMs) {
    const t = Number(tsMs);
    if (!Number.isFinite(t) || t <= 0) return '尚未同步';
    const sec = Math.max(0, Math.floor((nowMs - t) / 1000));
    if (sec < 5) return '刚刚同步';
    if (sec < 60) return `${sec} 秒前`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min} 分钟前`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} 小时前`;
    return `${Math.floor(hr / 24)} 天前`;
  }

  function pctTone(pct, warnPct) {
    const n = Number(pct);
    const warn = Math.max(5, Math.min(50, Number(warnPct || 20)));
    if (!Number.isFinite(n) || n <= 10) return 'danger';
    if (n <= warn) return 'warn';
    return 'ok';
  }

  function parseGistSnapshot(gistObj) {
    const files = gistObj && gistObj.files;
    const entry = files && (files[GIST_FILE] || Object.values(files).find((f) => f && f.filename === GIST_FILE));
    if (!entry || typeof entry.content !== 'string' || !entry.content.trim()) {
      throw new Error(`私有 Gist 中未找到 ${GIST_FILE}`);
    }
    const parsed = JSON.parse(entry.content);
    if (!parsed || !Array.isArray(parsed.cards)) {
      throw new Error('额度快照格式异常');
    }
    return parsed;
  }

  async function discoverGistId(token) {
    const res = await fetch('https://api.github.com/gists?per_page=30', {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json'
      }
    });
    if (res.status === 401) throw new Error('Token 无效或已过期（HTTP 401）');
    if (res.status === 403) throw new Error('Token 缺少 gist 权限，请使用勾选了 gist 的 Classic Token');
    if (!res.ok) throw new Error(`查找 Gist 失败（HTTP ${res.status}）`);
    const list = await res.json();
    if (!Array.isArray(list)) return '';
    const hit = list.find((g) => g && g.files && g.files[GIST_FILE]);
    return hit && hit.id ? String(hit.id).trim() : '';
  }

  async function fetchSnapshot(app, opts) {
    const silent = Boolean(opts && opts.silent);
    const forceDiscover = Boolean(opts && opts.forceDiscover);
    const s = app.state.settings || {};
    const token = resolveToken(s);
    if (!token) {
      ui.error = '尚未配置带 gist 权限的 GitHub Token';
      if (!silent && app.route === 'quota' && !ui.settingsOpen) app.renderCurrent();
      return { ok: false, reason: 'no_token' };
    }
    if (ui.inFlightPromise) return ui.inFlightPromise;
    ui.loading = true;
    if (!silent) ui.error = '';

    const run = (async () => {
    try {
      let gistId = String(s.quotaGistId || '').trim();
      if (!gistId || forceDiscover) {
        gistId = await discoverGistId(token);
        if (!gistId) {
          throw new Error(`未找到 ${GIST_FILE}，请先在电脑端 QuotaMonitor 点一次「保存配置并立即同步」`);
        }
        if (s.quotaGistId !== gistId) {
          s.quotaGistId = gistId;
          window.Toolbox.Storage.save(app.state);
        }
      }

      const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json'
        }
      });
      if (res.status === 401) throw new Error('Token 无效或已过期（HTTP 401）');
      if (res.status === 403) throw new Error('Token 权限不足或触发限流（HTTP 403）');
      if (res.status === 404) throw new Error('Gist ID 不存在，请清空 Gist ID 后点「自动连接」');
      if (!res.ok) throw new Error(`拉取额度失败（HTTP ${res.status}）`);

      const gistObj = await res.json();
      const snap = parseGistSnapshot(gistObj);
      ui.snapshot = snap;
      ui.error = '';
      saveCache(snap);
      if (app.route === 'quota' && !ui.settingsOpen) {
        renderMain(document.getElementById('appMain'), app);
      } else if (app.route === 'home') {
        const homeSlot = document.getElementById('homeQuotaSummary');
        if (homeSlot) homeSlot.innerHTML = renderHomeSummaryHtml(app);
      }
      return { ok: true, snapshot: snap };
    } catch (err) {
      ui.error = err && err.message ? err.message : '网络请求失败';
      if (!silent && app.route === 'quota' && !ui.settingsOpen) {
        renderMain(document.getElementById('appMain'), app);
      }
      return { ok: false, error: ui.error };
    } finally {
      ui.loading = false;
      ui.inFlightPromise = null;
    }
    })();
    ui.inFlightPromise = run;
    return run;
  }

  function stopHomeTicker() {
    if (ui.homeTickTimer) { clearInterval(ui.homeTickTimer); ui.homeTickTimer = null; }
  }

  function stopTimers() {
    if (ui.pollTimer) { clearInterval(ui.pollTimer); ui.pollTimer = null; }
    if (ui.tickTimer) { clearInterval(ui.tickTimer); ui.tickTimer = null; }
  }

  function updateLiveCountdowns() {
    const snap = ui.snapshot;
    if (!snap) return;
    const now = Date.now();
    const agoEl = document.getElementById('quotaAgoText');
    const dotEl = document.getElementById('quotaOnlineDot');
    if (agoEl) {
      const stale = now - Number(snap.updatedAt || 0) > 6 * 60 * 1000;
      agoEl.textContent = stale
        ? `上次同步 ${formatAgo(snap.updatedAt, now)} · 电脑可能已休眠`
        : `电脑同步于 ${formatAgo(snap.updatedAt, now)}`;
      if (dotEl) {
        dotEl.classList.toggle('offline', stale);
        dotEl.classList.toggle('online', !stale);
      }
    }
    const cards = Array.isArray(snap.cards) ? snap.cards : [];
    cards.forEach((c, idx) => {
      ['fiveHour', 'weekly'].forEach((key) => {
        const win = c && c[key];
        const cdEl = document.querySelector(`[data-q-cd="${idx}:${key}"]`);
        const ckEl = document.querySelector(`[data-q-clock="${idx}:${key}"]`);
        if (cdEl) cdEl.textContent = formatCountdown(win, now);
        if (ckEl) ckEl.textContent = formatResetClock(win, now);
      });
    });
  }

  function ensureVisibilityHook() {
    if (ui.visibilityBound || typeof document === 'undefined' || !document.addEventListener) return;
    ui.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stopTimers();
        stopHomeTicker();
      } else if (ui.activeApp && ui.activeApp.route === 'quota' && !ui.settingsOpen) {
        startTimers(ui.activeApp);
        void fetchSnapshot(ui.activeApp, { silent: true });
      } else if (ui.activeApp && ui.activeApp.route === 'home') {
        startHomeTicker(ui.activeApp);
        refreshHomeIfStale(ui.activeApp);
      }
    });
  }

  function startTimers(app) {
    stopTimers();
    ui.activeApp = app;
    ensureVisibilityHook();
    if (typeof document !== 'undefined' && document.hidden) return;
    if (app.route !== 'quota' || ui.settingsOpen) return;

    ui.tickTimer = setInterval(updateLiveCountdowns, 1000);
    const intervalSec = Number(app.state.settings.quotaRefreshSec ?? 30);
    if (intervalSec >= 15 && resolveToken(app.state.settings)) {
      ui.pollTimer = setInterval(() => {
        if (app.route !== 'quota' || ui.settingsOpen || (typeof document !== 'undefined' && document.hidden)) {
          stopTimers();
          return;
        }
        void fetchSnapshot(app, { silent: true });
      }, intervalSec * 1000);
    }
  }

  function openSettings(app) {
    stopTimers();
    ui.settingsOpen = true;
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        window.history.pushState({ ptRoute: 'quota', ptQuotaSet: true, ptModal: false }, '', '#quota/settings');
      } catch (_) {}
    }
    app.renderCurrent();
  }

  function closeSettings(app, fromPop) {
    if (!ui.settingsOpen) return false;
    ui.settingsOpen = false;
    if (!fromPop && window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState({ ptRoute: 'quota', ptModal: false }, '', '#quota');
      } catch (_) {}
    }
    app.renderCurrent();
    return true;
  }

  function isSettingsOpen() {
    return ui.settingsOpen;
  }

  function resetSettings() {
    ui.settingsOpen = false;
    stopTimers();
  }

  function onLeave() {
    stopTimers();
    ui.activeApp = null;
  }

  function handleBack(app) {
    if (app.route === 'quota' && ui.settingsOpen) {
      return closeSettings(app, true);
    }
    return false;
  }

  function renderWindowTile(win, idx, key, warnPct, now, app) {
    const avail = Boolean(win && win.available);
    const pct = avail ? Math.max(0, Math.min(100, Number(win.remainingPercent || 0))) : 0;
    const tone = avail ? pctTone(pct, warnPct) : 'muted';
    const label = (win && win.label) || (key === 'fiveHour' ? '5小时额度' : '周额度');
    return `
      <div class="quota-win-tile">
        <div class="quota-win-top">
          <span class="quota-win-label">${app.esc(label)}</span>
          <span class="quota-win-pct ${tone}">${avail ? `${pct.toFixed(pct % 1 === 0 ? 0 : 1)}%` : '--'}</span>
        </div>
        <div class="quota-bar-track">
          <div class="quota-bar-fill ${tone}" style="width:${avail ? pct : 0}%"></div>
        </div>
        <div class="quota-win-cd" data-q-cd="${idx}:${key}">${app.esc(formatCountdown(win, now))}</div>
        <div class="quota-win-clock" data-q-clock="${idx}:${key}">${app.esc(formatResetClock(win, now))}</div>
      </div>
    `;
  }

  function renderMain(container, app) {
    if (!container) return;
    const s = app.state.settings || {};
    const token = resolveToken(s);
    const warnPct = Number(s.quotaWarnPct || 20);
    const refreshSec = Number(s.quotaRefreshSec ?? 30);
    const now = Date.now();
    const snap = ui.snapshot;

    app.setHeader('时额', `
      <button class="icon-btn" id="quotaRefreshBtn" type="button" title="立即刷新额度">
        ${window.Toolbox.icon('refresh', 17)}
      </button>
    `);

    if (!token && !snap) {
      container.innerHTML = `
        <div class="card quota-empty-card">
          <div class="quota-empty-icon">${window.Toolbox.icon('gauge', 28)}</div>
          <div class="quota-empty-title">连接电脑端 QuotaMonitor</div>
          <div class="quota-empty-desc">
            通过私有 GitHub Gist 同步电脑端实时采集的 Antigravity 与 OpenAI Codex 5小时 / 周额度，支持 30 秒自动刷新与秒级重置倒计时。
          </div>
          <button class="btn btn-primary btn-block" type="button" id="quotaGoSetupBtn">去配置私有 Gist 同步</button>
        </div>
      `;
      container.querySelector('#quotaGoSetupBtn').addEventListener('click', () => openSettings(app));
      const rf = document.getElementById('quotaRefreshBtn');
      if (rf) rf.addEventListener('click', () => openSettings(app));
      stopTimers();
      return;
    }

    const stale = snap ? (now - Number(snap.updatedAt || 0) > 6 * 60 * 1000) : true;
    const cards = snap && Array.isArray(snap.cards) ? snap.cards : [];

    const cardsHtml = cards.length === 0
      ? `<div class="card" style="text-align:center;color:var(--text-faint);font-size:13px;padding:24px 14px;">
           ${ui.loading ? '正在从私有 Gist 拉取最新额度…' : '暂无额度卡片，请先在电脑端 QuotaMonitor 点击「保存配置并立即同步」。'}
         </div>`
      : cards.map((c, idx) => {
          const isCodex = c.providerKey === 'codex';
          const accentClass = isCodex ? 'codex' : 'agy';
          const statusBadge = !c.isOnline
            ? '<span class="tag tag-ignore">离线</span>'
            : c.isStaleCache
              ? '<span class="tag tag-pending">缓存保底</span>'
              : (c.badge ? `<span class="tag tag-auto">${app.esc(c.badge)}</span>` : '');
          return `
            <div class="card quota-card ${accentClass}">
              <div class="quota-card-head">
                <div class="quota-card-title-wrap">
                  <span class="quota-brand-dot ${accentClass}"></span>
                  <span class="quota-card-title">${app.esc(c.title || (isCodex ? 'OpenAI Codex' : 'Antigravity'))}</span>
                </div>
                ${statusBadge}
              </div>
              <div class="quota-win-grid">
                ${renderWindowTile(c.fiveHour, idx, 'fiveHour', warnPct, now, app)}
                ${renderWindowTile(c.weekly, idx, 'weekly', warnPct, now, app)}
              </div>
            </div>
          `;
        }).join('');

    container.innerHTML = `
      <div class="quota-status-bar">
        <div class="quota-status-left">
          <span class="quota-dot ${snap && !stale ? 'online' : 'offline'}" id="quotaOnlineDot"></span>
          <span id="quotaAgoText">${snap
            ? (stale ? `上次同步 ${formatAgo(snap.updatedAt, now)} · 电脑可能已休眠` : `电脑同步于 ${formatAgo(snap.updatedAt, now)}`)
            : '等待首次同步'}</span>
        </div>
        <span class="quota-interval-pill">${refreshSec > 0 ? `${refreshSec}s 自动刷新` : '仅手动刷新'}</span>
      </div>

      ${ui.error ? `<div class="quota-err-banner">${app.esc(ui.error)}</div>` : ''}

      ${cardsHtml}
    `;

    const rf = document.getElementById('quotaRefreshBtn');
    if (rf) {
      rf.addEventListener('click', async () => {
        app.toast('正在刷新最新额度…');
        const res = await fetchSnapshot(app, { silent: false });
        if (res.ok) app.toast('额度已更新');
      });
    }

    startTimers(app);
  }

  function renderSettings(container, app) {
    stopTimers();
    const s = app.state.settings || {};
    const hasDedicated = Boolean(String(s.quotaGistToken || '').trim());
    const hasCloud = Boolean(String(s.cloudBackupToken || '').trim());
    const refreshSec = Number(s.quotaRefreshSec ?? 30);
    const warnPct = Number(s.quotaWarnPct || 20);

    app.setHeader('时额设置', `
      <button class="settings-back-btn" type="button" id="quotaSetBackBtn">‹ 返回</button>
    `);

    container.innerHTML = `
      <div class="card">
        <div class="section-head" style="margin-top:0;">
          <span class="section-title">私有 GitHub Gist 同步</span>
        </div>
        <div class="form-group">
          <label class="form-label">GitHub Classic Token（需勾选 <code>gist</code> 权限）</label>
          <input class="form-input" id="qGistToken" type="password" value="${app.esc(s.quotaGistToken || '')}" placeholder="${hasCloud ? '留空则尝试复用云备份 Token（需 Classic 且含 gist）' : '粘贴 ghp_... Classic Token（仅存本机）'}">
          <div style="font-size:11px;color:var(--text-faint);margin-top:4px;">
            ${hasDedicated ? '已配置专用 Gist Token（绝不写入云备份）' : (hasCloud ? '当前留空：将尝试复用私有云备份 Token；若为 Fine-grained Token 请单独填一个勾选 gist 的 Classic Token。' : '仅保存在手机本地，绝不上传至任何公开仓库。')}
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">私有 Gist ID（选填，留空自动查找）</label>
          <input class="form-input" id="qGistId" type="text" value="${app.esc(s.quotaGistId || '')}" placeholder="留空将自动查找电脑端创建的 ${GIST_FILE}">
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-primary" style="flex:1;" type="button" id="qSaveConnectBtn">保存并自动连接</button>
          <button class="btn" type="button" id="qClearCacheBtn">清缓存</button>
        </div>
      </div>

      <div class="card">
        <div class="section-head" style="margin-top:0;">
          <span class="section-title">刷新与提醒</span>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">前台自动刷新间隔</div>
            <div class="setting-desc">仅停留在「时额」页面且亮屏时轮询，切页立刻停止</div>
          </div>
          <select class="form-select" id="qRefreshSelect" style="width:104px;">
            <option value="30" ${refreshSec === 30 ? 'selected' : ''}>30 秒</option>
            <option value="60" ${refreshSec === 60 ? 'selected' : ''}>1 分钟</option>
            <option value="300" ${refreshSec === 300 ? 'selected' : ''}>5 分钟</option>
            <option value="0" ${refreshSec === 0 ? 'selected' : ''}>仅手动</option>
          </select>
        </div>
        <div class="setting-item" style="padding-bottom:0;border-bottom:none;">
          <div>
            <div class="setting-title">低额度变橙阈值</div>
            <div class="setting-desc">剩余百分比低于此值时以橙色高亮提示</div>
          </div>
          <select class="form-select" id="qWarnSelect" style="width:104px;">
            <option value="10" ${warnPct === 10 ? 'selected' : ''}>≤ 10%</option>
            <option value="20" ${warnPct === 20 ? 'selected' : ''}>≤ 20%</option>
            <option value="30" ${warnPct === 30 ? 'selected' : ''}>≤ 30%</option>
          </select>
        </div>
      </div>

      <div class="card">
        <div class="section-head" style="margin-top:0;">
          <span class="section-title">电脑端联动步骤（D:\\QuotaMonitor）</span>
        </div>
        <div style="font-size:12px;color:var(--text-sub);line-height:1.7;">
          1. 在电脑打开 <strong>QuotaMonitor</strong> 设置抽屉，勾选「同步到轻匣『时额』」，粘贴同一个带 <code>gist</code> 权限的 Classic Token，点「保存配置并立即同步」。<br>
          2. 电脑端会自动创建私密 Gist（<code>${GIST_FILE}</code>）；回到手机本页点「保存并自动连接」即可自动发现并实时同步。
        </div>
      </div>
    `;

    document.getElementById('quotaSetBackBtn').addEventListener('click', () => closeSettings(app, false));

    container.querySelector('#qRefreshSelect').addEventListener('change', (e) => {
      app.state.settings.quotaRefreshSec = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(Number(e.target.value) > 0 ? `已设为每 ${e.target.value} 秒前台刷新` : '已改为仅手动刷新');
    });

    container.querySelector('#qWarnSelect').addEventListener('change', (e) => {
      app.state.settings.quotaWarnPct = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(`低额度提示阈值已设为 ≤ ${e.target.value}%`);
    });

    container.querySelector('#qClearCacheBtn').addEventListener('click', () => {
      ui.snapshot = null;
      ui.error = '';
      saveCache(null);
      app.toast('已清除本地额度缓存');
    });

    container.querySelector('#qSaveConnectBtn').addEventListener('click', async () => {
      const btn = container.querySelector('#qSaveConnectBtn');
      const tokenVal = String(container.querySelector('#qGistToken').value || '').trim();
      const idVal = String(container.querySelector('#qGistId').value || '').trim();
      app.state.settings.quotaGistToken = tokenVal;
      app.state.settings.quotaGistId = idVal;
      app.saveAndRefresh(false, true);

      if (!resolveToken(app.state.settings)) {
        app.toast('请先填写带 gist 权限的 GitHub Classic Token');
        return;
      }
      btn.disabled = true;
      btn.textContent = '连接中…';
      const res = await fetchSnapshot(app, { silent: false, forceDiscover: !idVal });
      btn.disabled = false;
      btn.textContent = '保存并自动连接';
      if (res.ok) {
        const idInput = container.querySelector('#qGistId');
        if (idInput) idInput.value = app.state.settings.quotaGistId || '';
        app.toast('已连接私有 Gist 并同步最新额度');
        closeSettings(app, false);
      } else {
        app.toast(res.error || '连接失败，请检查 Token 权限');
      }
    });
  }

  function render(container, app) {
    if (ui.settingsOpen) {
      renderSettings(container, app);
      return;
    }
    renderMain(container, app);
    if (resolveToken(app.state.settings)) {
      void fetchSnapshot(app, { silent: Boolean(ui.snapshot) });
    }
  }

  function formatHomeCountdown(win, nowMs) {
    if (!win || !win.available) return '--';
    if (win.isIdleFull) return '满额';
    const resetMs = Number(win.resetsAt);
    if (!Number.isFinite(resetMs) || resetMs <= 0) return '--';
    const diffSec = Math.floor((resetMs - nowMs) / 1000);
    if (diffSec <= 0) return '已重置';
    const pad = (n) => String(n).padStart(2, '0');
    const hrs = Math.floor(diffSec / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    if (hrs >= 1) return `${hrs}h${pad(mins)}m`;
    if (mins >= 1) return `${mins}m${pad(secs)}s`;
    return `${secs}s`;
  }

  function pickHomeFiveHour(providerKey) {
    const snap = ui.snapshot;
    const cards = snap && Array.isArray(snap.cards) ? snap.cards : [];
    const matched = cards.filter((c) => c && c.providerKey === providerKey && c.fiveHour && c.fiveHour.available);
    if (!matched.length) return null;
    const primary = matched.find((c) => /gemini|codex/i.test(String(c.cardId || c.title || ''))) || matched[0];
    const pct = Math.max(0, Math.min(100, Number(primary.fiveHour.remainingPercent || 0)));
    return {
      pct,
      win: primary.fiveHour,
      online: Boolean(primary.isOnline)
    };
  }

  function updateHomeCountdowns() {
    const now = Date.now();
    [['agy', 'antigravity'], ['codex', 'codex']].forEach(([key, providerKey]) => {
      const el = document.querySelector(`[data-home-q-cd="${key}"]`);
      if (!el) return;
      const d = pickHomeFiveHour(providerKey);
      el.textContent = d ? formatHomeCountdown(d.win, now) : '--';
    });
  }

  function startHomeTicker(app) {
    stopHomeTicker();
    ui.activeApp = app;
    ensureVisibilityHook();
    if (typeof document !== 'undefined' && document.hidden) return;
    if (!app || app.route !== 'home') return;
    ui.homeTickTimer = setInterval(() => {
      if (!ui.activeApp || ui.activeApp.route !== 'home' || (typeof document !== 'undefined' && document.hidden)) {
        stopHomeTicker();
        return;
      }
      updateHomeCountdowns();
    }, 1000);
  }

  function renderHomeSummaryHtml(app) {
    const warnPct = Number(app && app.state && app.state.settings && app.state.settings.quotaWarnPct || 20);
    const now = Date.now();
    const rows = [
      { key: 'agy', label: 'AGY', data: pickHomeFiveHour('antigravity') },
      { key: 'codex', label: 'Codex', data: pickHomeFiveHour('codex') }
    ];
    return `<div class="home-quota-list">${rows.map((r) => {
      const has = Boolean(r.data);
      const pct = has ? r.data.pct : 0;
      const tone = has ? pctTone(pct, warnPct) : 'muted';
      const fillClass = tone === 'ok' ? r.key : tone;
      const cdText = has ? formatHomeCountdown(r.data.win, now) : '--';
      return `
        <div class="home-quota-row">
          <span class="home-quota-name"><span class="home-quota-dot ${r.key}"></span>${r.label}</span>
          <span class="home-quota-bar"><span class="home-quota-fill ${fillClass}" style="width:${pct}%"></span></span>
          <span class="home-quota-pct ${tone}" data-home-q-cd="${r.key}">${cdText}</span>
        </div>
      `;
    }).join('')}</div>`;
  }

  function refreshHomeIfStale(app) {
    startHomeTicker(app);
    if (!app || !resolveToken(app.state && app.state.settings)) return;
    const now = Date.now();
    if (now - ui.lastHomeFetchAt < 30000) return;
    ui.lastHomeFetchAt = now;
    void fetchSnapshot(app, { silent: true });
  }

  window.Toolbox.Modules.quota = {
    render,
    openSettings,
    closeSettings,
    isSettingsOpen,
    resetSettings,
    onLeave,
    stopHomeTicker,
    handleBack,
    fetchSnapshot,
    renderHomeSummaryHtml,
    refreshHomeIfStale,
    formatCountdown,
    formatHomeCountdown,
    formatResetClock,
    parseGistSnapshot
  };
})();
