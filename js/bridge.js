/* 原生安卓外壳桥接层（预留口子）
 * - 当前在电脑浏览器运行：走模拟通知回调，方便零成本调试
 * - 将来打成 Android APK：在 Kotlin 里通过 addJavascriptInterface 注入 window.AndroidBridge
 *   并将通知监听服务收到的数据转发到 window.Toolbox.Bridge.onNativeNotification(json)
 */
(function () {
  window.Toolbox = window.Toolbox || {};

  const listeners = [];
  const adSkipListeners = [];
  const enrichListeners = [];
  const shellUpdateListeners = [];

  function isAndroidShell() {
    return typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;
  }

  function onPaymentNotification(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  function emitNotification(rawText, channelHint) {
    const payload = { rawText, channelHint: channelHint || 'wechat', ts: Date.now() };
    listeners.forEach((fn) => fn(payload));
  }

  // 新外壳按 ID 重投付款事件。只有已持久化，或明确忽略的消息才可以出队。
  function receivePayment(event) { return receive(event, false); }
  function receiveEnrich(event) { return receive(event, true); }
  function receive(event, enrich) {
    const app = window.Toolbox.App;
    const storage = window.Toolbox.Storage;
    if (!app || !(enrich ? enrichListeners : listeners).length || storage.hasReadError() || app.restoring ||
        !event || typeof event.id !== 'string' || !event.id || (enrich ? (!(Number(event.amount)>0) && event.source !== 'checkout_invalidate') : !event.rawText)) return false;
    const state = app.state;
    const previous = Array.isArray(state.handledPaymentIds) ? state.handledPaymentIds : [];
    const before = app.trace;
    const origin=Number(event.originalAt || event.ts)||Date.now();
    app.trace = {trace:event.id, origin};
    if (event.enqueuedAt && event.dequeuedAt) app.recordStage?.('事件时钟 · 原 '+origin+' · 采 '+Number(event.capturedAt||origin)+' · 入 '+Number(event.enqueuedAt)+' · 出 '+Number(event.dequeuedAt||Date.now()),app.trace,true);
    app._savedInTrace = false;
    let mutated = false;
    let prevTransactions = null;
    const rollback = (stageText) => {
      if (stageText) app.recordStage?.(stageText);
      if (mutated) {
        state.handledPaymentIds = previous;
        state.transactions = prevTransactions;
        app.unsaved = storage.save(state) === false;
      }
    };
    try {
      if (!previous.includes(event.id)) {
        prevTransactions = JSON.parse(JSON.stringify(state.transactions || []));
        state.handledPaymentIds = previous.slice(-199).concat(event.id);
        mutated = true;
        try {
          if (enrich) app.handleEnrichTransaction(event);
          else app.handleIncomingNotification({rawText:event.rawText,channelHint:event.channel,ts:origin,checkoutId:event.checkoutId,sourceKind:event.sourceKind,attemptId:event.attemptId,verifiedGoods:event.verifiedGoods===true,verifiedItem:event.verifiedItem});
        } catch (_) {
          rollback('处理异常，恢复账单并等待重投');
          return false;
        }
        if (app.unsaved) {
          rollback('保存失败，恢复账单并等待重投');
          return false;
        }
      }
      const saved = app._savedInTrace ? true : storage.save(state);
      app.unsaved = !saved;
      if (!saved) {
        rollback('保存失败，恢复账单并等待重试');
        return false;
      }
      app.recordStage?.('处理状态已持久化');
      return true;
    } finally { app._savedInTrace = false; app.trace = before; app.pruneTrace?.(); }
  }

  /* ===== 预留：无障碍服务 & 开屏广告自动跳过桥接 ===== */
  function isAccessibilityEnabled() {
    if (isAndroidShell() && typeof window.AndroidBridge.isAccessibilityEnabled === 'function') {
      return Boolean(window.AndroidBridge.isAccessibilityEnabled());
    }
    return false;
  }

  function openAccessibilitySettings() {
    if (isAndroidShell() && typeof window.AndroidBridge.openAccessibilitySettings === 'function') {
      window.AndroidBridge.openAccessibilitySettings();
      return true;
    }
    return false;
  }

  function syncAdSkipConfig(config) {
    if (isAndroidShell() && typeof window.AndroidBridge.syncAdSkipConfig === 'function') {
      window.AndroidBridge.syncAdSkipConfig(JSON.stringify(config || {}));
      return true;
    }
    return false;
  }

  function onAdSkipped(fn) {
    if (typeof fn === 'function') adSkipListeners.push(fn);
  }

  function onTransactionEnrich(fn) {
    if (typeof fn === 'function') enrichListeners.push(fn);
  }

  function emitTransactionEnrich(jsonOrObj) {
    try {
      const payload = typeof jsonOrObj === 'string' ? JSON.parse(jsonOrObj) : jsonOrObj;
      if (!payload || typeof payload !== 'object') return;
      enrichListeners.forEach((fn) => fn(payload));
    } catch (e) {}
  }

  function getOrderPoolSummary() {
    if (isAndroidShell() && typeof window.AndroidBridge.getOrderPoolSummary === 'function') {
      try {
        return JSON.parse(window.AndroidBridge.getOrderPoolSummary());
      } catch (e) {}
    }
    return { total: 0, pending: 0, retentionDays: 21, isPreview: !isAndroidShell() };
  }

  function clearOrderPool() {
    if (isAndroidShell() && typeof window.AndroidBridge.clearOrderPool === 'function') {
      window.AndroidBridge.clearOrderPool();
      return true;
    }
    return false;
  }

  function refreshNativeRules() {
    if (isAndroidShell() && typeof window.AndroidBridge.refreshNativeRules === 'function') {
      window.AndroidBridge.refreshNativeRules();
      return true;
    }
    return false;
  }

  function onShellUpdate(cb) {
    if (typeof cb === 'function') shellUpdateListeners.push(cb);
  }

  function emitShellUpdate(rawJson) {
    let payload = null;
    try {
      payload = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch (_) {
      return;
    }
    shellUpdateListeners.forEach((fn) => {
      try { fn(payload); } catch (_) {}
    });
  }

  function checkShellUpdate(repo, token) {
    if (isAndroidShell() && typeof window.AndroidBridge.checkShellUpdate === 'function') {
      window.AndroidBridge.checkShellUpdate(String(repo || ''), String(token || ''));
      return true;
    }
    return false;
  }

  function downloadAndInstallShellUpdate(repo, token, assetId) {
    if (isAndroidShell() && typeof window.AndroidBridge.downloadAndInstallShellUpdate === 'function') {
      window.AndroidBridge.downloadAndInstallShellUpdate(String(repo || ''), String(token || ''), Number(assetId || 0));
      return true;
    }
    return false;
  }

  // Old shells return null. A supported bridge that fails to provide valid status must
  // not silently fall back to the older backup-credential path.
  function isolatedUpdateState() {
    if(!isAndroidShell() || typeof window.AndroidBridge.isolatedUpdateState !== 'function') return null;
    try {
      const v=JSON.parse(window.AndroidBridge.isolatedUpdateState());
      if(v && typeof v.enabled==='boolean' && typeof v.configured==='boolean' &&
          ['LEGACY','READY','MISSING','UNAVAILABLE'].includes(v.state) &&
          v.enabled===(v.state!=='LEGACY') && v.configured===(v.state==='READY')) {
        return {enabled:v.enabled,configured:v.configured,state:v.state};
      }
    }catch(_){}
    return {enabled:true,configured:false,state:'UNAVAILABLE'};
  }
  function configureIsolatedUpdate(){
    if(!isAndroidShell()||typeof window.AndroidBridge.configureIsolatedUpdate!=='function')return false;
    window.AndroidBridge.configureIsolatedUpdate();
    return true;
  }
  function checkIsolatedShellUpdate(){
    if(!isAndroidShell()||typeof window.AndroidBridge.checkIsolatedShellUpdate!=='function')return false;
    window.AndroidBridge.checkIsolatedShellUpdate();
    return true;
  }
  function downloadAndInstallIsolatedShellUpdate(assetId){
    if(!isAndroidShell()||typeof window.AndroidBridge.downloadAndInstallIsolatedShellUpdate!=='function'||!Number.isSafeInteger(assetId)||assetId<=0)return false;
    window.AndroidBridge.downloadAndInstallIsolatedShellUpdate(assetId);
    return true;
  }

  function getDiagLogs() {
    if (isAndroidShell() && typeof window.AndroidBridge.getDiagLogs === 'function') {
      try {
        return JSON.parse(window.AndroidBridge.getDiagLogs());
      } catch (e) {}
    }
    return [];
  }

  function clearDiagLogs() {
    if (isAndroidShell() && typeof window.AndroidBridge.clearDiagLogs === 'function') {
      window.AndroidBridge.clearDiagLogs();
      return true;
    }
    return false;
  }

  function pickOcrImage() {
    if (isAndroidShell() && typeof window.AndroidBridge.pickOcrImage === 'function') {
      window.AndroidBridge.pickOcrImage();
      return true;
    }
    return false;
  }

  function triggerScreenOcr() {
    if (isAndroidShell() && typeof window.AndroidBridge.triggerScreenOcr === 'function') {
      window.AndroidBridge.triggerScreenOcr();
      return true;
    }
    return false;
  }

  function setSmsListenEnabled(enabled) {
    if (isAndroidShell() && typeof window.AndroidBridge.setSmsListenEnabled === 'function') {
      window.AndroidBridge.setSmsListenEnabled(Boolean(enabled));
      return true;
    }
    return false;
  }

  function setScreenshotAutoOcrEnabled(enabled) {
    if (isAndroidShell() && typeof window.AndroidBridge.setScreenshotAutoOcrEnabled === 'function') {
      window.AndroidBridge.setScreenshotAutoOcrEnabled(Boolean(enabled));
      return true;
    }
    return false;
  }

  function emitAdSkipped(appName, matchedText, simulated) {
    const payload = {
      appName: appName || '未知应用',
      matchedText: matchedText || '跳过',
      simulated: Boolean(simulated),
      ts: Date.now()
    };
    adSkipListeners.forEach((fn) => fn(payload));
  }

  /* ===== 预留：一加 13 / ColorOS 15 权限检测与一键引导跳转 ===== */
  const MOCK_PERM_KEY = 'pocket_toolbox_mock_perms_v1';

  function loadMockPerms() {
    try {
      const raw = localStorage.getItem(MOCK_PERM_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) {}
    return {
      notifications: false,
      notificationListener: false,
      accessibility: false,
      batteryUnrestricted: false,
      autoStart: false
    };
  }

  function saveMockPerms(perms) {
    try {
      localStorage.setItem(MOCK_PERM_KEY, JSON.stringify(perms));
    } catch (e) {}
  }

  function getDeviceProfile() {
    if (isAndroidShell() && typeof window.AndroidBridge.getDeviceInfo === 'function') {
      try {
        return JSON.parse(window.AndroidBridge.getDeviceInfo());
      } catch (e) {}
    }
    return {
      model: 'OnePlus 13',
      displayName: '一加 13（ColorOS 15 适配档案）',
      os: 'Android 15 / ColorOS 15',
      isPreview: true
    };
  }

  function getPermissionStatus() {
    if (isAndroidShell() && typeof window.AndroidBridge.getPermissionStatus === 'function') {
      try {
        return JSON.parse(window.AndroidBridge.getPermissionStatus());
      } catch (e) {}
    }
    return loadMockPerms();
  }

  function openPermissionPage(key) {
    if (isAndroidShell() && typeof window.AndroidBridge.openPermissionPage === 'function') {
      window.AndroidBridge.openPermissionPage(key);
      return { native: true };
    }
    // 浏览器预览模式：模拟已授权，方便提前体验“一键依次授权”的引导节奏
    const mock = loadMockPerms();
    if (Object.prototype.hasOwnProperty.call(mock, key)) {
      mock[key] = true;
      saveMockPerms(mock);
    }
    return { native: false, simulated: true };
  }

  function requestRuntimePermissions() {
    if (isAndroidShell() && typeof window.AndroidBridge.requestRuntimePermissions === 'function') {
      window.AndroidBridge.requestRuntimePermissions();
      return { native: true };
    }
    const mock = loadMockPerms();
    mock.notifications = true;
    saveMockPerms(mock);
    return { native: false, simulated: true };
  }

  function resetMockPermissions() {
    try {
      localStorage.removeItem(MOCK_PERM_KEY);
    } catch (e) {}
  }

  function launchApp(packageName) {
    if (isAndroidShell() && typeof window.AndroidBridge.launchApp === 'function') {
      return Boolean(window.AndroidBridge.launchApp(packageName));
    }
    return false;
  }

  /* ===== 热更新源管理（GitHub Pages 永久 HTTPS / 自定义地址 / 内置离线兜底） ===== */
  const DEFAULT_HOT_UPDATE_URL = 'https://laccant2026.github.io/pocket-toolbox-web/';

  function getAppUrl() {
    if (isAndroidShell() && typeof window.AndroidBridge.getAppUrl === 'function') {
      try {
        return String(window.AndroidBridge.getAppUrl() || DEFAULT_HOT_UPDATE_URL);
      } catch (e) {}
    }
    return location.href;
  }

  function setAppUrl(url) {
    if (isAndroidShell() && typeof window.AndroidBridge.setAppUrl === 'function') {
      window.AndroidBridge.setAppUrl(String(url || '').trim());
      return true;
    }
    return false;
  }

  function reloadApp() {
    const doReload = () => {
      if (isAndroidShell() && typeof window.AndroidBridge.reloadApp === 'function') {
        window.AndroidBridge.reloadApp();
        return;
      }
      location.reload();
    };
    // 保留上一版离线缓存，等新版成功激活后由自己的 Service Worker 清理。
    doReload();
    return true;
  }

  function showBookedNotification(title, body) {
    if (isAndroidShell() && typeof window.AndroidBridge.showBookedNotification === 'function') {
      try {
        window.AndroidBridge.showBookedNotification(String(title || '已自动记账'), String(body || ''));
        return true;
      } catch (e) {}
    }
    return false;
  }

  function vibrate(ms) {
    if (isAndroidShell() && typeof window.AndroidBridge.vibrate === 'function') {
      window.AndroidBridge.vibrate(ms || 25);
    } else if (navigator.vibrate) {
      navigator.vibrate(ms || 25);
    }
  }

  async function checkForUpdates() {
    const current = window.Toolbox.MODULE_VERSION;
    if (!/^https?:$/.test(location.protocol)) throw new Error('当前为内置离线版，请先切换至网络更新源');
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 10000);
    const base = new URL('./', location.href);
    async function read(file) {
      const url = new URL(file, base);
      url.searchParams.set('pt_check', Date.now());
      const result = await fetch(url, { cache:'no-store', redirect:'error', signal:ctrl.signal });
      if (!result.ok) throw new Error('前端检查失败（HTTP ' + result.status + '）');
      return result.text();
    }
    try {
      // 不执行远程脚本，同时核对入口与实际版本源，避免发布期间混用新旧资源。
      const [html, source] = await Promise.all([read('index.html'), read('js/storage.js')]);
      const remote = source.match(/window\.Toolbox\.MODULE_VERSION\s*=\s*['"](\d+\.\d+\.\d+)['"]/);
      const versions = Array.from(html.matchAll(/\?v=(\d+\.\d+\.\d+)/g), m => m[1]);
      if (!remote || !versions.length || !html.includes('js/storage.js?v=') || versions.some(v => v !== remote[1])) {
        throw new Error('前端资源版本不一致，请稍后重试');
      }
      const local = current.split('.').map(Number);
      const delta = remote[1].split('.').map((n,i) => Number(n)-local[i]).find(n => n !== 0) || 0;
      return {moduleVersion:current, remoteVersion:remote[1], hasUpdate:delta > 0, ahead:delta < 0};
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('前端检查超时，请检查网络');
      if (err instanceof TypeError) throw new Error('前端检查失败，请检查网络或更新源');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  window.Toolbox.Bridge = {
    isAndroidShell,
    onPaymentNotification,
    emitNotification,
    /* 给未来 Android Kotlin 代码直接调用的全局入口 */
    onNativeNotification: emitNotification,
    receivePayment, receiveEnrich,
    isAccessibilityEnabled,
    openAccessibilitySettings,
    syncAdSkipConfig,
    onAdSkipped,
    /* 给未来 Android AccessibilityService 成功跳过广告后回调 */
    onNativeAdSkipped: (appName, matchedText) => emitAdSkipped(appName, matchedText, false),
    simulateAdSkip: (appName, matchedText) => emitAdSkipped(appName, matchedText, true),
    onTransactionEnrich,
    onNativeEnrich: emitTransactionEnrich,
    getOrderPoolSummary,
    clearOrderPool,
    refreshNativeRules,
    onShellUpdate,
    onNativeShellUpdate: emitShellUpdate,
    checkShellUpdate,
    downloadAndInstallShellUpdate,
    isolatedUpdateState,
    configureIsolatedUpdate,
    checkIsolatedShellUpdate,
    downloadAndInstallIsolatedShellUpdate,
    testSampling() {
      try {
        if(typeof window.AndroidBridge?.testSamplingState!=='function')return null;
        const v=JSON.parse(window.AndroidBridge.testSamplingState());
        return v && typeof v.active==='boolean' && Array.isArray(v.rows)?v:null;
      }catch(_){return null;}
    },
    setTestSampling(enabled) {
      try {return window.AndroidBridge?.setTestSampling(!!enabled)===true;}catch(_){return false;}
    },
    recognitionMode() {
      try {
        const state = JSON.parse(window.AndroidBridge.recognitionModeState());
        if (typeof state.enabled !== 'boolean' || !Number.isSafeInteger(state.epoch) || state.epoch < 0) return null;
        return state;
      } catch (_) { return null; }
    },
    setRecognitionMode(enabled) {
      try {
        if (window.AndroidBridge.setRecognitionMode(!!enabled) !== true) return false;
        return this.recognitionMode()?.enabled === !!enabled;
      } catch (_) { return false; }
    },
    flashOcrSince() {
      const mode = this.recognitionMode();
      return mode?.enabled ? mode.epoch : 0;
    },
    diagnosisUntil() {
      try { return Number(window.AndroidBridge.diagnosisUntil()); } catch (_) { return null; }
    },
    setDiagnosis(enabled) {
      if (this.recognitionMode()?.enabled) return false;
      try { window.AndroidBridge.setDiagnosis(!!enabled); return true; } catch (_) { return false; }
    },
    getDiagLogs,
    clearDiagLogs,
    pickOcrImage,
    triggerScreenOcr,
    setSmsListenEnabled,
    setScreenshotAutoOcrEnabled,
    getDeviceProfile,
    getPermissionStatus,
    openPermissionPage,
    requestRuntimePermissions,
    resetMockPermissions,
    launchApp,
    DEFAULT_HOT_UPDATE_URL,
    getAppUrl,
    setAppUrl,
    reloadApp,
    showBookedNotification,
    vibrate,
    checkForUpdates
  };
})();
