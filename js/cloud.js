/* GitHub 私有仓库自动云备份模块
 * - 所有 Token 仅保存在用户本机 localStorage，绝不写入公开前端源码或上传到云端 JSON 中
 * - 使用 GitHub REST Contents API：自动获取现有 sha，安全覆盖并保留 git 历史版本
 */
(function () {
  window.Toolbox = window.Toolbox || {};

  let autoTimer = null;
  let uploading = false;
  let pendingRetry = false;

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  }

  function sanitizeStateForBackup(state) {
    const cloned = JSON.parse(JSON.stringify(state));
    // 绝不把 GitHub Token 或 AI API Key 写入备份文件中
    if (cloned.settings) {
      cloned.settings.cloudBackupToken = '';
      cloned.settings.aiApiKey = '';
      cloned.settings.quotaGistToken = '';
    }
    return cloned;
  }

  function maskSensitive(val) {
    return String(val == null ? '' : val)
      .replace(/1[3-9]\d{9}/g, '1**********')
      .replace(/\b\d{12,}\b/g, '[单号已脱敏]')
      .replace(/(送至|收货地址|地址)[:：\s]*[^\n，,]{4,40}/g, '$1：[地址已脱敏]')
      .slice(0, 260);
  }

  function getFeedbackApiUrl(settings) {
    const repo = String(settings.cloudBackupRepo || 'laccant2026/pocket-toolbox-android').trim().replace(/^\/+|\/+$/g, '');
    if (!repo || !repo.includes('/')) throw new Error('仓库格式应为 用户名/仓库名');
    return `https://api.github.com/repos/${repo}/contents/backups/feedback-logs.json`;
  }

  /**
   * 将单笔或多笔脱敏后的识别反馈直接上传到私有仓库 backups/feedback-logs.json（绝不污染正常备份）
   */
  async function uploadFeedbackToGitHub(app, entry) {
    const s = app.state.settings;
    const token = String(s.cloudBackupToken || '').trim();
    if (!token) {
      throw new Error('请先在「设置 → 私有云自动备份」填写 GitHub Token');
    }
    const apiUrl = getFeedbackApiUrl(s);
    const headers = {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json'
    };

    let existingSha = null;
    let existingList = [];
    const getRes = await fetch(apiUrl, { method: 'GET', headers });
    if (getRes.status === 200) {
      const meta = await getRes.json();
      existingSha = meta.sha || null;
      try {
        const raw = meta.content ? base64ToUtf8(meta.content) : '';
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) existingList = parsed;
      } catch (e) {
        existingList = [];
      }
    } else if (getRes.status === 401 || getRes.status === 403) {
      throw new Error('Token 无效或缺少该仓库 Contents 读写权限');
    } else if (getRes.status !== 404) {
      throw new Error(`读取反馈库失败（HTTP ${getRes.status}）`);
    }

    const nextList = [entry, ...existingList].slice(0, 50);
    const body = {
      message: `Add recognition feedback ${window.Toolbox.Rules.nowDateTime()}`,
      content: utf8ToBase64(JSON.stringify(nextList, null, 2))
    };
    if (existingSha) body.sha = existingSha;

    const putRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
      body: JSON.stringify(body)
    });
    if (!putRes.ok) {
      throw new Error(`上传反馈失败（HTTP ${putRes.status}）`);
    }
    return { ok: true, total: nextList.length, path: 'backups/feedback-logs.json' };
  }

  async function buildBackupPayload(state) {
    if (window.Toolbox.Storage.hasReadError()) throw new Error('本地读取异常，已阻止生成空备份');
    const images = {};
    const photoIds = (state.assets || []).filter(a => a.hasImage).map(a => a.id);
    if (photoIds.length) {
      const all = await window.Toolbox.Images.getAll();
      for (const id of photoIds) {
        if (!all[id]) throw new Error('物品照片不完整，已暂停备份，请检查照片');
        images[id] = all[id];
      }
    }
    return {
      app: 'pocket-toolbox',
      exportedAt: window.Toolbox.Rules.nowDateTime(),
      state: sanitizeStateForBackup(state),
      images
    };
  }

  async function applyBackupPayload(parsed, app) {
    const incomingState = parsed && parsed.state && typeof parsed.state === 'object'
      ? parsed.state
      : parsed;
    const record = v => v && typeof v === 'object' && !Array.isArray(v);
    const validList = list => Array.isArray(list) && list.every(v => record(v) && typeof v.id === 'string' && v.id) &&
      new Set(list.map(v => v.id)).size === list.length;
    if (!record(incomingState) || (parsed.app && parsed.app !== 'pocket-toolbox') ||
        !record(incomingState.settings) || !validList(incomingState.transactions) || !validList(incomingState.assets) ||
        incomingState.transactions.some(t => !Number.isFinite(Number(t.amount)) || Number(t.amount) <= 0 || !['expense','income','refund','ignore'].includes(t.type)) ||
        incomingState.assets.some(a => !a.name || !Number.isFinite(Number(a.price))) ||
        (parsed.images != null && !record(parsed.images)) ||
        (incomingState.adSkip != null && !record(incomingState.adSkip))) {
      throw new Error('备份格式不完整，未覆盖原数据');
    }
    for (const key of ['rules','templates','ledgers','recurringBills','customCategories']) {
      const list = incomingState[key];
      if (list != null && (!Array.isArray(list) || !list.every(record))) throw new Error('备份列表无效');
    }
    if (incomingState.version > window.Toolbox.Storage.createDefaultData(false).version) throw new Error('请先更新轻匣，再恢复新版备份');
    if (uploading) throw new Error('备份上传中，请稍后恢复');
    if (app.restoring) throw new Error('已有恢复操作正在执行');
    const localToken = app.state.settings.cloudBackupToken || '';
    const localEnabled = Boolean(app.state.settings.cloudBackupEnabled);
    const localRepo = app.state.settings.cloudBackupRepo || 'laccant2026/pocket-toolbox-android';
    const localPath = app.state.settings.cloudBackupPath || 'backups/cloud-backup.json';
    const localAiKey = app.state.settings.aiApiKey || '';
    const localAiEnabled = Boolean(app.state.settings.aiParserEnabled);
    const localAiAuto = app.state.settings.aiAutoFallback !== false;
    const localAiProvider = app.state.settings.aiProvider || 'deepseek';
    const localAiBaseUrl = app.state.settings.aiBaseUrl || '';
    const localAiModel = app.state.settings.aiModel || '';

    const defaults = window.Toolbox.Storage.createDefaultData(false);
    const next = Object.assign({}, defaults, incomingState, {
      version: defaults.version,
      moduleVersion: window.Toolbox.MODULE_VERSION,
      adSkip: Object.assign({}, defaults.adSkip, incomingState.adSkip || {}),
      settings: Object.assign(defaults.settings, incomingState.settings || {}, {
        cloudBackupToken: localToken,
        cloudBackupEnabled: localEnabled,
        cloudBackupRepo: localRepo,
        cloudBackupPath: localPath,
        aiApiKey: localAiKey,
        aiParserEnabled: localAiEnabled,
        aiAutoFallback: localAiAuto,
        aiProvider: localAiProvider,
        aiBaseUrl: localAiBaseUrl,
        aiModel: localAiModel
      })
    });
    const pictures = Object.create(null);
    for (const asset of next.assets) {
      if (!asset.hasImage) continue;
      const value = (parsed.images || {})[asset.id];
      if (typeof value !== 'string' || !/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(value)) throw new Error('备份缺少物品照片，未覆盖原数据');
      pictures[asset.id] = value;
    }
    for (const key of ['keywords','whitelistApps','targetApps','appRules','logs']) {
      if (!Array.isArray(next.adSkip[key])) throw new Error('净屏备份格式不正确');
    }
    if (!next.adSkip.appRules.every(record) || !next.adSkip.logs.every(record)) throw new Error('净屏规则或日志格式不正确');
    cancelAutoBackup();
    const storage = window.Toolbox.Storage;
    const raw = localStorage.getItem(storage.STORAGE_KEY);
    if (!storage.save(next, true)) {
      storage.syncActiveCategories(app.state);
      throw new Error('恢复失败，请检查存储空间后重试');
    }
    let imgCount = 0;
    app.restoring = true;
    try {
      if (Object.keys(pictures).length) imgCount = await window.Toolbox.Images.importMap(pictures);
    } catch (err) {
      if (raw == null) localStorage.removeItem(storage.STORAGE_KEY);
      else localStorage.setItem(storage.STORAGE_KEY, raw);
      storage.syncActiveCategories(app.state);
      throw err;
    } finally {
      app.restoring = false;
    }
    app.state = next;
    app.unsaved = false;
    app.updateBadges();
    app.renderCurrent();
    try { window.Toolbox.Bridge.syncAdSkipConfig(next.adSkip); } catch (_) { app.toast('净屏设置将在重启后同步'); }
    return imgCount;
  }

  function getApiUrl(settings) {
    const repo = String(settings.cloudBackupRepo || '').trim().replace(/^\/+|\/+$/g, '');
    const path = String(settings.cloudBackupPath || 'backups/cloud-backup.json').trim().replace(/^\/+/, '');
    if (!repo || !repo.includes('/')) throw new Error('仓库格式应为 用户名/仓库名');
    const encodedPath = path.split('/').map(encodeURIComponent).join('/');
    return `https://api.github.com/repos/${repo}/contents/${encodedPath}`;
  }

  async function uploadToGitHub(app, silent) {
    const s = app.state.settings;
    const token = String(s.cloudBackupToken || '').trim();
    if (!token) {
      if (!silent) throw new Error('请先填写 GitHub 私有仓库 Token');
      return { skipped: true };
    }
    if (uploading) {
      pendingRetry = true;
      return { skipped: true };
    }
    uploading = true;
    try {
      const apiUrl = getApiUrl(s);
      const headers = {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json'
      };

      // 先查询现有文件 sha（存在则更新，404 则新建）
      let existingSha = null;
      const getRes = await fetch(apiUrl, { method: 'GET', headers });
      if (getRes.status === 200) {
        const meta = await getRes.json();
        existingSha = meta.sha || null;
      } else if (getRes.status === 401 || getRes.status === 403) {
        throw new Error('Token 无效或缺少该仓库 Contents 读写权限');
      } else if (getRes.status !== 404) {
        throw new Error(`检查远端备份失败（HTTP ${getRes.status}）`);
      }

      const payload = await buildBackupPayload(app.state);
      const content = utf8ToBase64(JSON.stringify(payload));
      const body = {
        message: `Auto backup ${window.Toolbox.Rules.nowDateTime()}`,
        content
      };
      if (existingSha) body.sha = existingSha;

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers),
        body: JSON.stringify(body)
      });
      if (!putRes.ok) {
        throw new Error(`上传失败（HTTP ${putRes.status}）`);
      }

      const nowStr = window.Toolbox.Rules.nowDateTime();
      app.state.settings.cloudBackupLastAt = nowStr;
      app.state.settings.lastBackupAt = nowStr;
      window.Toolbox.Storage.save(app.state);
      return { ok: true, time: nowStr, imgCount: Object.keys(payload.images || {}).length };
    } finally {
      uploading = false;
      if (pendingRetry) {
        pendingRetry = false;
        scheduleAutoBackup(app);
      }
    }
  }

  async function downloadFromGitHub(app) {
    const s = app.state.settings;
    const token = String(s.cloudBackupToken || '').trim();
    if (!token) throw new Error('请先填写 GitHub 私有仓库 Token');
    const apiUrl = getApiUrl(s);
    const res = await fetch(apiUrl, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json'
      }
    });
    if (res.status === 404) throw new Error('云端还没有备份文件');
    if (res.status === 401 || res.status === 403) throw new Error('Token 无效或无权限');
    if (!res.ok) throw new Error(`读取失败（HTTP ${res.status}）`);
    const meta = await res.json();
    let rawText = '';
    if (meta.content) {
      rawText = base64ToUtf8(meta.content);
    } else if (meta.download_url) {
      // 大文件超过 1MB 时 GitHub API 不直接内联 content，改用 download_url 拉取
      const rawRes = await fetch(meta.download_url, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!rawRes.ok) throw new Error('备份下载失败（HTTP ' + rawRes.status + '）');
      rawText = await rawRes.text();
    } else {
      throw new Error('远端文件内容为空');
    }
    const parsed = JSON.parse(rawText);
    const imgCount = await applyBackupPayload(parsed, app);
    return { imgCount, exportedAt: parsed.exportedAt || '' };
  }

  function cancelAutoBackup() {
    clearTimeout(autoTimer);
    pendingRetry = false;
  }

  function scheduleAutoBackup(app) {
    const s = app && app.state && app.state.settings;
    if (!s || !s.cloudBackupEnabled || !s.cloudBackupToken || !s.cloudBackupRepo) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (app.unsaved || !app.state.settings.cloudBackupEnabled) return;
      uploadToGitHub(app, true).catch((err) => {
        console.warn('自动云备份失败：', err.message);
      });
    }, 8000);
  }

  window.Toolbox.Cloud = {
    cancelAutoBackup,
    buildBackupPayload,
    applyBackupPayload,
    uploadToGitHub,
    downloadFromGitHub,
    uploadFeedbackToGitHub,
    maskSensitive,
    scheduleAutoBackup
  };
})();
