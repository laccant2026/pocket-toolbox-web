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
    let images = {};
    if (window.Toolbox.Images) {
      try {
        images = await window.Toolbox.Images.getAll();
      } catch (e) {
        images = {};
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
    if (!incomingState || typeof incomingState !== 'object') {
      throw new Error('格式无效');
    }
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
    app.state = Object.assign(defaults, incomingState, {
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
    let imgCount = 0;
    if (parsed && parsed.images && window.Toolbox.Images) {
      imgCount = await window.Toolbox.Images.importMap(parsed.images);
    }
    app.saveAndRefresh(true, true);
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
      rawText = await rawRes.text();
    } else {
      throw new Error('远端文件内容为空');
    }
    const parsed = JSON.parse(rawText);
    const imgCount = await applyBackupPayload(parsed, app);
    return { imgCount, exportedAt: parsed.exportedAt || '' };
  }

  function scheduleAutoBackup(app) {
    const s = app && app.state && app.state.settings;
    if (!s || !s.cloudBackupEnabled || !s.cloudBackupToken || !s.cloudBackupRepo) return;
    clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      uploadToGitHub(app, true).catch((err) => {
        console.warn('自动云备份失败：', err.message);
      });
    }, 8000);
  }

  window.Toolbox.Cloud = {
    buildBackupPayload,
    applyBackupPayload,
    uploadToGitHub,
    downloadFromGitHub,
    uploadFeedbackToGitHub,
    maskSensitive,
    scheduleAutoBackup
  };
})();
