/* 设置与热更新规则中心（一级首页 + 5 个二级子菜单，支持右滑返回上一层） */
(function () {
  window.Toolbox = window.Toolbox || {};
  window.Toolbox.Modules = window.Toolbox.Modules || {};

  const ui = {
    subPage: '', // 全局设置子页：'' | 'backup' | 'about'
    ledgerOpen: false, // 是否在轻账/惜物内打开了「轻账与惜物设置」
    ledgerSub: '', // '' | 'autobook' | 'ledger'
    aiExpanded: false, // AI 兜底配置输入框默认折叠
    updateAdvExpanded: false, // 独立安装包凭据和自定义更新源默认合并折叠
    shellUpdate: { stage: 'idle', message: '', progress: 0, hasUpdate: false, remoteCode: 0, remoteName: '', sizeBytes: 0, assetId: 0, notes: '' },
    webCheck: { busy:false, message:'', next:'', rules:'' },
    shellUpdateBound: false
  };

  const SUB_META = {
    backup: { title: '备份与数据' },
    about: { title: '更新与关于' }
  };

  const LEDGER_SUB_META = {
    autobook: { title: '自动记账与识别' },
    ledger: { title: '账本与分类' }
  };

  function buildBackupPayload(state) {
    return window.Toolbox.Cloud.buildBackupPayload(state);
  }

  function applyBackupPayload(parsed, app) {
    return window.Toolbox.Cloud.applyBackupPayload(parsed, app);
  }

  const ONEPLUS_PERMS = [
    {
      key: 'notifications',
      title: '发送通知权限',
      desc: '用于显示“待确认 / 大额纳入惜物”等轻提示',
      colorOsTip: '弹系统授权框直接点「允许」即可。'
    },
    {
      key: 'notificationListener',
      title: '通知使用权（自动记账核心）',
      desc: '读取微信 / 支付宝付款成功通知，实现无感记账',
      colorOsTip: '一加 13 侧载 APK 若开关发灰：先到「应用详情 → 右上角 ⋮ → 允许受限设置」，再回来开启。'
    },
    {
      key: 'accessibility',
      title: '无障碍服务（跳广告 + 读屏兜底）',
      desc: '与净屏共用同一权限，不用重复申请',
      colorOsTip: '在 ColorOS 15「设置 → 其他设置 → 无障碍 → 已下载的应用」里开启轻匣。'
    },
    {
      key: 'batteryUnrestricted',
      title: '电池无限制（防杀后台）',
      desc: '避免锁屏后系统自动休眠导致漏记微信/支付宝付款',
      colorOsTip: '在「耗电管理」中选择「允许完全后台行为」或「不优化」。'
    },
    {
      key: 'autoStart',
      title: '自启动与后台锁定',
      desc: '重启手机后自动恢复监听，防止一键清理关掉',
      colorOsTip: '开启「允许自启动」后，记得在最近任务界面把轻匣卡片下拉「锁定」。'
    }
  ];

  function openSubPage(page, app) {
    if (page === 'about') ui.updateAdvExpanded = false;
    ui.subPage = page;
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        window.history.pushState({ ptRoute: 'settings', ptSub: page, ptModal: false }, '', `#settings/${page}`);
      } catch (_) {}
    }
    app.renderCurrent();
    const main = document.getElementById('appMain');
    if (main) main.scrollTop = 0;
  }

  function backToRoot(app, fromPop) {
    if (!ui.subPage) return false;
    if (ui.subPage === 'about') ui.updateAdvExpanded = false;
    ui.subPage = '';
    if (!fromPop && window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState({ ptRoute: 'settings', ptModal: false }, '', '#settings');
      } catch (_) {}
    }
    app.renderCurrent();
    return true;
  }

  function openLedgerSettings(app) {
    ui.ledgerOpen = true;
    ui.ledgerSub = '';
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        window.history.pushState({ ptRoute: app.route, ptLedgerSet: true, ptModal: false }, '', `#${app.route}/settings`);
      } catch (_) {}
    }
    const container = document.getElementById('appMain');
    if (container) {
      renderLedgerSettingsRoot(container, app);
      container.scrollTop = 0;
    }
    app.updateBadges();
  }

  function openLedgerSubPage(sub, app) {
    ui.ledgerOpen = true;
    ui.ledgerSub = sub;
    if (window.history && typeof window.history.pushState === 'function') {
      try {
        window.history.pushState({ ptRoute: app.route, ptLedgerSet: true, ptLedgerSub: sub, ptModal: false }, '', `#${app.route}/settings/${sub}`);
      } catch (_) {}
    }
    const container = document.getElementById('appMain');
    if (container) {
      renderLedgerSettingsSub(container, app, sub);
      container.scrollTop = 0;
    }
    app.updateBadges();
  }

  function closeLedgerSettings(app, fromPop) {
    ui.ledgerOpen = false;
    ui.ledgerSub = '';
    if (!fromPop && window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState({ ptRoute: app.route, ptModal: false }, '', `#${app.route}`);
      } catch (_) {}
    }
    app.renderCurrent();
  }

  function handleBack(app) {
    if ((app.route === 'ledger' || app.route === 'assets') && ui.ledgerOpen) {
      if (ui.ledgerSub) {
        ui.ledgerSub = '';
        const container = document.getElementById('appMain');
        if (container) renderLedgerSettingsRoot(container, app);
        return true;
      }
      closeLedgerSettings(app, true);
      return true;
    }
    if (app.route === 'settings') {
      return backToRoot(app, true);
    }
    return false;
  }

  function openPermissionWizard(app) {
    const renderWizard = () => {
      const status = window.Toolbox.Bridge.getPermissionStatus();
      const isAndroid = window.Toolbox.Bridge.isAndroidShell();
      const doneCount = ONEPLUS_PERMS.filter((p) => Boolean(status[p.key])).length;
      const nextMissing = ONEPLUS_PERMS.find((p) => !status[p.key]);

      const rowsHtml = ONEPLUS_PERMS.map((p, idx) => {
        const granted = Boolean(status[p.key]);
        const isCurrent = nextMissing && nextMissing.key === p.key;
        return `
          <div class="perm-row ${granted ? 'done' : (isCurrent ? 'current' : '')}">
            <div class="perm-left">
              <div class="perm-title-row">
                <span class="perm-step">${granted ? '✓' : idx + 1}</span>
                <span class="perm-title">${app.esc(p.title)}</span>
              </div>
              <div class="perm-desc">${app.esc(p.desc)}</div>
              <div class="perm-tip">ColorOS 15：${app.esc(p.colorOsTip)}</div>
            </div>
            <button class="btn btn-sm ${granted ? 'btn-soft' : 'btn-primary'}" type="button" data-grant-perm="${p.key}" ${granted ? 'disabled' : ''}>
              ${granted ? '已就绪' : '去开启'}
            </button>
          </div>
        `;
      }).join('');

      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">一加 13 一键权限向导</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <div class="perm-notice">
          ${isAndroid
            ? '受 Android 15 系统安全限制，敏感权限无法在后台静默自动开启；点下方按钮会依次直达对应系统页，点完返回自动推进下一项。'
            : '当前为电脑浏览器预览模式：受限敏感权限需在打包安装到一加 13 后才能真实生效。现在点按钮可先模拟完整的一键授权流程。'}
        </div>
        <div class="perm-progress-row">
          <span>当前进度：<strong>${doneCount} / ${ONEPLUS_PERMS.length}</strong> 项已就绪</span>
          ${!isAndroid && doneCount > 0 ? '<button class="btn btn-sm btn-ghost" type="button" id="permResetMockBtn" style="height:24px;padding:0 6px;">重置预览</button>' : ''}
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;">
          ${rowsHtml}
        </div>
        <div style="margin-top:12px;padding:10px 11px;border-radius:12px;background:var(--bg-app);border:1px solid var(--border);font-size:11.5px;line-height:1.55;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
            <strong>无障碍掉线自动拉回守护（可选）</strong>
            <span class="tag ${status.secureSettings ? 'tag-auto' : 'tag-ignore'}">${status.secureSettings ? '已就绪' : '未赋权'}</span>
          </div>
          <div style="color:var(--text-faint);">
            若 ColorOS 15 通话后偶发回收无障碍，连一次电脑执行 ADB 授权即可启用自动拉回：
          </div>
          <div style="display:flex;gap:6px;margin-top:7px;">
            <code style="flex:1;font-size:10px;padding:5px 7px;border-radius:7px;background:var(--bg-muted);overflow-x:auto;white-space:nowrap;">adb shell pm grant com.pockettoolbox.app android.permission.WRITE_SECURE_SETTINGS</code>
            <button class="btn btn-sm btn-soft" style="height:26px;padding:0 8px;flex-shrink:0;" type="button" id="copyAdbCmdBtn">复制</button>
          </div>
        </div>
        <div class="modal-footer">
          ${isAndroid ? '<button class="btn" type="button" id="permOpenRestrictedBtn">允许受限设置</button>' : '<button class="btn" type="button" data-close-modal>关闭</button>'}
          ${nextMissing
            ? `<button class="btn btn-primary" type="button" id="permNextStepBtn">一键去开启第 ${ONEPLUS_PERMS.findIndex((x) => x.key === nextMissing.key) + 1} 项</button>`
            : `<button class="btn btn-primary" type="button" data-close-modal>全部已就绪！</button>`}
        </div>
      `);

      const sheet = document.getElementById('modalSheet');
      const runGrant = (key) => {
        const res = key === 'notifications'
          ? window.Toolbox.Bridge.requestRuntimePermissions()
          : window.Toolbox.Bridge.openPermissionPage(key);
        if (res.native) {
          app.toast('已跳转系统设置，开启后返回自动检测状态');
        } else {
          app.toast('预览模拟：已标记此项为已开启');
        }
        renderWizard();
        app.renderCurrent();
      };

      sheet.querySelectorAll('[data-grant-perm]').forEach((btn) => {
        btn.addEventListener('click', () => runGrant(btn.getAttribute('data-grant-perm')));
      });

      const nextBtn = sheet.querySelector('#permNextStepBtn');
      if (nextBtn && nextMissing) {
        nextBtn.addEventListener('click', () => runGrant(nextMissing.key));
      }

      const restrictedBtn = sheet.querySelector('#permOpenRestrictedBtn');
      if (restrictedBtn) {
        restrictedBtn.addEventListener('click', () => {
          window.Toolbox.Bridge.openPermissionPage('restrictedSettings');
          app.toast('请点右上角 ⋮ → 允许受限设置');
        });
      }

      const copyAdbBtn = sheet.querySelector('#copyAdbCmdBtn');
      if (copyAdbBtn) {
        copyAdbBtn.addEventListener('click', () => {
          const cmd = 'adb shell appops set com.pockettoolbox.app ACCESS_RESTRICTED_SETTINGS allow\nadb shell pm grant com.pockettoolbox.app android.permission.WRITE_SECURE_SETTINGS';
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(cmd).then(() => app.toast('已复制 2 行 ADB 命令')).catch(() => app.toast('复制失败，请手动选中复制'));
          } else {
            app.toast('当前环境不支持自动复制，请长按手动复制');
          }
        });
      }

      const resetBtn = sheet.querySelector('#permResetMockBtn');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          window.Toolbox.Bridge.resetMockPermissions();
          renderWizard();
          app.renderCurrent();
        });
      }
    };

    renderWizard();
  }

  async function openSupportedAppsModal(app) {
    const profileLabels = {
      ecommerce: '综合与垂直电商',
      fresh_delivery: '生鲜商超与外卖',
      cafe: '咖啡茶饮与快餐',
      travel: '出行与票务'
    };
    let apps = [];
    let rulesVer = 1;
    let isFallback = false;
    try {
      const res = await fetch(`./native-rules.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        apps = Array.isArray(data.apps) ? data.apps : [];
        rulesVer = data.version || 1;
      }
    } catch (_) {}
    if (apps.length === 0 && window.Toolbox.AppRules && Array.isArray(window.Toolbox.AppRules.MODULES)) {
      isFallback = true;
      window.Toolbox.AppRules.MODULES.forEach((m) => {
        (m.packages || []).forEach((pkg) => {
          apps.push({ name: m.appName, pkg, profile: 'ecommerce' });
        });
      });
    }

    let query = '';
    const renderModal = () => {
      const q = query.trim().toLowerCase();
      const filtered = q
        ? apps.filter((a) => `${a.name} ${a.pkg} ${profileLabels[a.profile] || ''}`.toLowerCase().includes(q))
        : apps;
      const groups = {};
      filtered.forEach((a) => {
        const k = a.profile || 'ecommerce';
        if (!groups[k]) groups[k] = [];
        groups[k].push(a);
      });
      const bodyHtml = filtered.length === 0
        ? '<div style="text-align:center;color:var(--text-faint);padding:20px 0;font-size:12.5px;">未找到匹配的 App</div>'
        : Object.keys(groups).map((k) => `
          <div style="margin-bottom:10px;">
            <div style="font-size:11.5px;font-weight:700;color:var(--text-faint);margin-bottom:5px;">
              ${app.esc(profileLabels[k] || k)}（${groups[k].length}）
            </div>
            <div class="rule-chip-list" style="margin-top:0;">
              ${groups[k].map((a) => `<span class="rule-chip" title="${app.esc(a.pkg)}"><span>${app.esc(a.name)}</span></span>`).join('')}
            </div>
          </div>
        `).join('');

      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">已适配 App 清单（v${rulesVer} · ${apps.length} 项）</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <input class="search-input" style="width:100%;margin-bottom:10px;" id="supportedAppsSearch" type="search" value="${app.esc(query)}" placeholder="搜索 App 名称或包名，如：盒马 / 山姆 / 瑞幸…">
        <div style="max-height:320px;overflow-y:auto;">${bodyHtml}</div>
        <div style="font-size:11px;color:var(--text-faint);margin-top:8px;">
          以上列表随远程 <code>native-rules.json</code> 热更新，后续新增 App 无需重装 APK。
        </div>
        <div class="modal-footer">
          <button class="btn btn-primary" type="button" data-close-modal>知道了</button>
        </div>
      `);
      const input = document.querySelector('#supportedAppsSearch');
      if (input) {
        input.addEventListener('input', (e) => {
          query = e.target.value;
          const pos = e.target.selectionStart;
          renderModal();
          const nxt = document.querySelector('#supportedAppsSearch');
          if (nxt) { nxt.focus(); nxt.setSelectionRange(pos, pos); }
        });
      }
    };
    renderModal();
  }

  function openDiagLogModal(app) {
    const dev = window.Toolbox.Bridge.getDeviceProfile();
    const perms = window.Toolbox.Bridge.getPermissionStatus();
    const until = window.Toolbox.Bridge.diagnosisUntil();
    const active = until !== null && until > Date.now();
    const forced = !!window.Toolbox.Bridge.recognitionMode()?.enabled;
    const isPermanent = active && until >= 4000000000000;
    app.pruneTrace();
    const native = window.Toolbox.Bridge.getDiagLogs();
    const logs = [...native.filter(l => l.safe === true), ...(app.recognitionEvents || [])]
      .sort((a,b) => b.ts - a.ts).slice(0,30);
    const checks = ['微信读屏','支付宝读屏'].map(tag => {
      const hit = native.find(l => l.safe && l.tag === tag);
      const status = !perms.accessibility ? '请开启无障碍服务' : !hit ? '暂无样本，请打开支付页后返回' :
        hit.detail === '页面无可读文字' ? '上次未读到文字，请换页面复测' : '上次检测到文字';
      return tag + ' · ' + status + (hit ? '（' + new Date(hit.ts).toLocaleString('zh-CN') + '）' : '');
    });
    const hasNativeDiag = window.Toolbox.Bridge.isAndroidShell()
      && typeof window.AndroidBridge.getDiagLogs === 'function';
    const fmtTime = (ts) => {
      try {
        return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch (_) {
        return '';
      }
    };
    const logText = logs.map((l) => `[${fmtTime(l.ts)}] [${l.mode === 'experiment' ? '实验' : l.mode === 'stable' ? '稳定' : '旧记录'}] [${l.tag}] ${l.detail}`).join('\n');
    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">本地识别诊断日志</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-sub);line-height:1.6;margin-bottom:10px;background:var(--bg-muted);padding:9px 10px;border-radius:10px;">
        外壳版本：<strong>${app.esc(dev.shellVersion || (window.Toolbox.Bridge.isAndroidShell() ? '未知（请更新轻匣外壳 APK）' : '浏览器预览'))}</strong><br>
        通知读取：<strong>${perms.notificationListener ? '已开启' : '未开启'}</strong> · 无障碍服务：<strong>${perms.accessibility ? '已开启' : '未开启'}</strong><br>
        ${checks.map(v => app.esc(v)).join('<br>')}<br>时间线按最新在前显示 30 条。可通过账单或时间段反馈查找更早的记录。页面有文字不代表已识别交易，旧版外壳可能无读屏样本。
      </div>
      <div style="background:var(--bg-muted);padding:10px;border-radius:12px;margin-bottom:10px;font-size:12px;line-height:1.6;">
        <strong>增强诊断 · ${active ? '已开启' : '已关闭'}</strong><br>
        ${until === null ? '请安装支持增强诊断的新版外壳。' : `记录筛选过的候选商品、金额、可读条目数及过滤结果。开启后持续生效。普通记录最多 7 天，增强明细最多 14 天（旧外壳最多 7 天），容量不足可能提前淘汰，手动关闭即清除增强记录；仅手动勾选后随反馈发送。<br>
          <button id="diagModeBtn" ${forced ? 'disabled aria-disabled="true"' : ''} type="button" class="btn btn-sm" style="margin-top:6px">${forced ? '实验模式中必须开启增强诊断' : active ? '关闭并清除增强记录' : '开启增强诊断'}</button>
          ${active ? (isPermanent ? '常开（手动关闭前持续生效）' : app.esc(new Date(until).toLocaleString('zh-CN')) + ' 到期') : ''}`}
      </div>
      ${!hasNativeDiag && window.Toolbox.Bridge.isAndroidShell() ? `
        <div style="font-size:12px;color:var(--warning);margin-bottom:10px;">
          当前手机安装的仍是旧版 APK，不包含最新节点读取修复，请先安装新版 APK。
        </div>
      ` : ''}
      <div style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px;font-size:11.5px;line-height:1.5;background:var(--bg-app);">
        ${logs.length === 0
          ? '<div style="color:var(--text-faint);text-align:center;padding:18px 0;">暂无记录。切到微信支付卡片或拼多多/盒马订单页停 1 秒后再回来看。</div>'
          : logs.map((l) => `
            <div style="padding:5px 0;border-bottom:1px dashed var(--border);word-break:break-all;">
              <span style="color:var(--text-faint);">${app.esc(fmtTime(l.ts))}</span>
              <strong style="color:var(--brand-dark);margin:0 4px;">[${app.esc(l.tag)}]</strong>
              <span>${app.esc(l.detail)}</span>
            </div>
          `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn btn-danger" type="button" id="diagClearBtn">清空</button>
        <button class="btn btn-primary" type="button" id="diagCopyBtn">复制日志</button>
      </div>
    `);
    document.querySelector('#diagModeBtn')?.addEventListener('click', () => {
      if (forced) return;
      if (!window.Toolbox.Bridge.setDiagnosis(!active)) { app.toast('切换失败，请检查外壳版本'); return; }
      app.pruneTrace(!active);
      openDiagLogModal(app);
    });
    const copyBtn = document.querySelector('#diagCopyBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const header = `Shell: ${dev.shellVersion || 'old'} | Notif: ${perms.notificationListener} | A11y: ${perms.accessibility}\n`;
        const full = header + (logText || '(empty)');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(full).then(() => app.toast('已复制诊断日志')).catch(() => app.toast('复制失败，可直接截图'));
        } else {
          app.toast('当前环境不支持自动复制，可直接截图');
        }
      });
    }
    const clrBtn = document.querySelector('#diagClearBtn');
    if (clrBtn) {
      clrBtn.addEventListener('click', () => {
        app.clearRecognitionEvents();
        window.Toolbox.Bridge.clearDiagLogs();
        app.closeModal();
        app.toast('已清空诊断日志');
      });
    }
  }

  function renderRoot(container, app) {
    const s = app.state.settings;
    const isAndroid = window.Toolbox.Bridge.isAndroidShell();
    const device = window.Toolbox.Bridge.getDeviceProfile();
    const permStatus = window.Toolbox.Bridge.getPermissionStatus();
    const permDone = ONEPLUS_PERMS.filter((p) => Boolean(permStatus[p.key])).length;
    const allReady = permDone === ONEPLUS_PERMS.length;
    const shellText = isAndroid && device.shellVersion ? `Shell ${device.shellVersion} · ` : '';

    app.setHeader('设置', '');

    container.innerHTML = `
      <div class="settings-meta-row">
        <span>${app.esc(device.displayName || '轻匣')}</span>
        <span>${app.esc(shellText)}v${app.esc(window.Toolbox.MODULE_VERSION)}</span>
      </div>

      <div class="card settings-menu-card" style="margin-bottom:12px;">
        <button class="settings-menu-item" type="button" id="oneClickPermBtn">
          <span class="settings-menu-icon brand">🛡️</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">一加 13 权限状态</span>
            <span class="settings-menu-desc" style="display:block;">${allReady ? '通知与无障碍等已全部就绪' : `已就绪 ${permDone}/${ONEPLUS_PERMS.length} 项，点击一键引导开启`}</span>
          </span>
          <span class="settings-menu-right">
            <span class="settings-status-dot ${allReady ? '' : 'warn'}"></span>
            <span>›</span>
          </span>
        </button>
      </div>

      <div class="card" style="margin-bottom:12px;">
        <div style="font-size:13.5px;font-weight:700;margin-bottom:8px;">外观主题</div>
        <div class="segmented" style="margin-bottom:0;">
          <button class="seg-btn ${(s.themeMode || 'auto') === 'auto' ? 'active' : ''}" type="button" data-theme-mode="auto">跟随系统</button>
          <button class="seg-btn ${s.themeMode === 'light' ? 'active' : ''}" type="button" data-theme-mode="light">浅色</button>
          <button class="seg-btn ${s.themeMode === 'dark' ? 'active' : ''}" type="button" data-theme-mode="dark">深色</button>
        </div>
      </div>

      <div class="card settings-menu-card">
        <button class="settings-menu-item" type="button" data-open-sub="backup">
          <span class="settings-menu-icon amber">☁️</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">备份与数据</span>
            <span class="settings-menu-desc" style="display:block;">${s.cloudBackupEnabled ? '私有云自动备份已开启' : '私有云备份 · 导入导出 JSON'}</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>

        <button class="settings-menu-item" type="button" data-open-sub="about">
          <span class="settings-menu-icon slate">ℹ️</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">更新与关于</span>
            <span class="settings-menu-desc" style="display:block;">热更新源 · 版本信息 · 存储说明</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>
      </div>
      <div style="font-size:11.5px;color:var(--text-faint);text-align:center;margin-top:14px;line-height:1.5;">
        轻账、惜物与净屏的专属设置<br>请进入对应功能后点底栏右下角「设置」
      </div>
    `;

    container.querySelector('#oneClickPermBtn').addEventListener('click', () => openPermissionWizard(app));
    container.querySelectorAll('[data-theme-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        app.state.settings.themeMode = btn.getAttribute('data-theme-mode');
        app.applyTheme();
        app.saveAndRefresh();
      });
    });
    container.querySelectorAll('[data-open-sub]').forEach((btn) => {
      btn.addEventListener('click', () => openSubPage(btn.getAttribute('data-open-sub'), app));
    });
  }

  function renderAutoBook(container, app) {
    const s = app.state.settings;
    const permStatus = window.Toolbox.Bridge.getPermissionStatus();
    const memoryKeys = Object.keys(app.state.merchantMemory || {});
    const groups = [...window.Toolbox.Rules.learningGroups(app.state).values()];
    const pausedLearning = new Set(Array.isArray(app.state.settings.pausedLearning) ? app.state.settings.pausedLearning : []);
    const learningRows = groups.filter(group => group.item || !window.Toolbox.Rules.platformOnly(group.merchant));
    const ledgerName = id => (app.state.ledgers || []).find(ledger => ledger.id === id)?.name || (id === 'default' ? '默认账本' : '其他账本');
    const channelName = { wechat: '微信', alipay: '支付宝', bank: '银行', unionpay: '云闪付', jd: '京东', ecny: '数字人民币' };
    const rules = app.state.rules || [];
    const ignoreKeywords = app.state.ignoreKeywords || [];

    container.innerHTML = `
      <div class="settings-group-label">自动记账</div>
      <div class="card">
        <div class="setting-item" style="padding-top:0;">
          <div>
            <div class="setting-title">静默自动入账</div>
            <div class="setting-desc">金额和状态明确、识别置信度达标且分类已匹配时直接入账</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optSilent" ${s.silentAutoRecord ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">自动记账顶部小弹窗</div>
            <div class="setting-desc">付款后在屏幕顶部弹静音横幅，确认金额与商户已记上</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optNotifyAuto" ${s.notifyOnAutoRecord !== false ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item" style="${s.promptAssetEnabled ? '' : 'padding-bottom:0;border-bottom:none;'}">
          <div>
            <div class="setting-title">大额提示「纳入惜物」</div>
            <div class="setting-desc">只对大件消费轻提示，买瓶水不打扰</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optPromptAsset" ${s.promptAssetEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        ${s.promptAssetEnabled ? `
          <div class="setting-item" style="padding-bottom:0;border-bottom:none;">
            <div>
              <div class="setting-title">大额提示阈值（元）</div>
              <div class="setting-desc">单笔支出 ≥ 此金额时出现「纳入惜物」按钮</div>
            </div>
            <select class="sort-select" id="optThreshold">
              ${[50, 100, 200, 300, 500, 1000].map((v) => `
                <option value="${v}" ${Number(s.assetThreshold) === v ? 'selected' : ''}>¥${v}</option>
              `).join('')}
            </select>
          </div>
        ` : ''}
      </div>

      <div class="settings-group-label">防重与识别来源</div>
      <div class="card">
        <div class="setting-item" style="padding-top:0;">
          <div>
            <div class="setting-title">实时通知防重窗口</div>
            <div class="setting-desc">${(s.dupAction || 'confirm') === 'skip'
              ? '仅凭同额不跳过，缺少编号时仍需核对'
              : '此时间内同金额同商户的重复推送将标为「疑似重复」'}</div>
          </div>
          <select class="sort-select" id="optDedupWindow">
            <option value="15" ${Number(s.dedupWindowSec || 30) === 15 ? 'selected' : ''}>15 秒</option>
            <option value="30" ${Number(s.dedupWindowSec || 30) === 30 ? 'selected' : ''}>30 秒</option>
            <option value="60" ${Number(s.dedupWindowSec || 30) === 60 ? 'selected' : ''}>60 秒</option>
            <option value="120" ${Number(s.dedupWindowSec || 30) === 120 ? 'selected' : ''}>120 秒</option>
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">同秒连扣自动合并</div>
            <div class="setting-desc">仅合并同账本、同渠道、同商户且订单号一致的明确拆分扣款（如运费）</div>
          </div>
          <select class="sort-select" id="optAutoMergeBurst">
            <option value="0" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 0) === 0 ? 'selected' : ''}>关闭</option>
            <option value="5" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 0) === 5 ? 'selected' : ''}>5 秒</option>
            <option value="10" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 0) === 10 ? 'selected' : ''}>10 秒</option>
            <option value="30" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 0) === 30 ? 'selected' : ''}>30 秒</option>
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">同渠道同订单号通知</div>
            <div class="setting-desc">流水号一致时去重，不同流水号分别保留。仅订单号一致时按此设置处理。</div>
          </div>
          <select class="sort-select" id="optDupAction">
            <option value="confirm" ${(s.dupAction || 'confirm') === 'confirm' ? 'selected' : ''}>让我选择</option>
            <option value="skip" ${s.dupAction === 'skip' ? 'selected' : ''}>直接跳过</option>
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">银行动账短信监听</div>
            <div class="setting-desc">中行/招行/工行/建行/花呗/白条（跳过验证码）${window.Toolbox.Bridge.isAndroidShell() ? (permStatus.sms ? ' · 已授权' : ' · 开启时申请') : ''}</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optSmsListen" ${s.smsListenEnabled !== false ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">三指截屏自动 OCR 识别</div>
            <div class="setting-desc">${window.Toolbox.Bridge.isAndroidShell() && s.screenshotAutoOcr !== false && !permStatus.mediaImages
              ? '<span style="color:var(--warn);">仅允许部分照片时无法保证读到新截图，可分享或手动选图</span>'
              : `仅检查新截图并离线识别，真发现账单才轻提示${window.Toolbox.Bridge.isAndroidShell() ? (permStatus.mediaImages ? ' · 已授权' : ' · 开启时申请') : ''}`}</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
            ${window.Toolbox.Bridge.isAndroidShell() && s.screenshotAutoOcr !== false && !permStatus.mediaImages
              ? '<button class="btn btn-sm btn-primary" type="button" id="optGrantMediaPermBtn">去授权</button>'
              : ''}
            <label class="switch">
              <input type="checkbox" id="optAutoScreenshotOcr" ${s.screenshotAutoOcr !== false ? 'checked' : ''}>
              <span class="slider"></span>
            </label>
          </div>
        </div>
        <div class="setting-item" style="padding-bottom:0;border-bottom:none;">
          <div>
            <div class="setting-title">先用后付 · 商品记忆池</div>
            <div class="setting-desc">${(() => {
              const info = window.Toolbox.Bridge.getOrderPoolSummary();
              const extra = info.supportedApps ? ` · 规则 v${info.rulesVersion || 1}（已适配 ${info.supportedApps} 个 App）` : '';
              return `本地暂存 ${info.pending || 0} 条待配对订单（保留 ${info.retentionDays || 21} 天）${extra}`;
            })()}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="btn btn-sm btn-soft" type="button" id="optSupportedAppsBtn">清单</button>
            <button class="btn btn-sm btn-soft" type="button" id="optRefreshRulesBtn">更新规则</button>
            <button class="btn btn-sm" type="button" id="optClearOrderPoolBtn">清空</button>
          </div>
        </div>
      </div>

      <div class="settings-group-label">双引擎增强 · AI 文本兜底（可选）</div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:14px;font-weight:700;">AI 文本兜底</div>
            <div class="setting-desc">仅发脱敏文本，Key 仅存本机 · 本地规则（${window.Toolbox.AppRules ? window.Toolbox.AppRules.MODULES.length : 15} 个）优先</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;">
            <button class="btn btn-sm" style="height:26px;padding:0 8px;font-size:11px;" type="button" id="aiToggleExpandBtn">${ui.aiExpanded || s.aiParserEnabled ? '收起 ▴' : '配置 ▾'}</button>
            <label class="switch" title="仅在本地置信度低或手动点 AI 精修时调用">
              <input type="checkbox" id="aiParserEnabled" ${s.aiParserEnabled ? 'checked' : ''}>
              <span class="slider"></span>
            </label>
          </div>
        </div>
        <div id="aiConfigBody" class="${ui.aiExpanded || s.aiParserEnabled ? '' : 'hidden'}" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);">
          <div class="setting-item" style="padding-top:0;margin-bottom:8px;">
            <div>
              <div class="setting-title">低置信度自动 AI 精修</div>
              <div class="setting-desc">仅当只识别出「微信支付/支付宝支出」等模糊名时静默触发</div>
            </div>
            <label class="switch">
              <input type="checkbox" id="aiAutoFallback" ${s.aiAutoFallback !== false ? 'checked' : ''}>
              <span class="slider"></span>
            </label>
          </div>
          <div class="form-group" style="margin-bottom:8px;">
            <select class="sort-select" style="width:100%;margin-bottom:6px;" id="aiProviderSelect">
              <option value="deepseek" ${(s.aiProvider || 'deepseek') === 'deepseek' ? 'selected' : ''}>DeepSeek（推荐，便宜快速）</option>
              <option value="qwen" ${s.aiProvider === 'qwen' ? 'selected' : ''}>通义千问 Qwen（国内直连）</option>
              <option value="gemini" ${s.aiProvider === 'gemini' ? 'selected' : ''}>Google Gemini（flash）</option>
              <option value="openai" ${s.aiProvider === 'openai' ? 'selected' : ''}>自定义 OpenAI 兼容接口</option>
            </select>
            <input class="search-input" style="width:100%;margin-bottom:6px;" id="aiApiKeyInput" type="password" value="${app.esc(s.aiApiKey || '')}" placeholder="粘贴你的 API Key（仅存本机）">
            <input class="search-input" style="width:100%;margin-bottom:6px;" id="aiBaseUrlInput" type="url" value="${app.esc(s.aiBaseUrl || '')}" placeholder="接口地址（留空使用服务商默认地址）">
            <input class="search-input" style="width:100%;" id="aiModelInput" type="text" value="${app.esc(s.aiModel || '')}" placeholder="模型名（留空使用默认，如 deepseek-chat）">
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
            <button class="btn btn-primary" type="button" id="aiSaveBtn">保存 AI 配置</button>
            <button class="btn" type="button" id="aiTestBtn">测试连通性</button>
          </div>
        </div>
      </div>

      <div class="settings-group-label">记忆与本地规则</div>
      <div class="card">
        <div style="font-size:14px;font-weight:700;">自学习商户记忆（${memoryKeys.length}）</div>
        <div class="setting-desc">现有商户记忆按完整商户名匹配，可逐条删除</div>
        <div class="rule-chip-list">
          ${memoryKeys.length === 0 ? '<span style="font-size:12px;color:var(--text-faint);">暂无记录</span>' : memoryKeys.map((k) => {
            const cat = window.Toolbox.Storage.getExpenseCategory(app.state.merchantMemory[k]);
            return `
              <span class="rule-chip">
                <span>${app.esc(k)} → ${cat.emoji}${cat.name}</span>
                <button type="button" data-del-mem="${app.esc(k)}" title="删除">✕</button>
              </span>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <label><input type="checkbox" id="autoLearnEnabled" ${app.state.settings.autoLearn !== false ? 'checked' : ''}> 自动应用已学分类</label>
        <div class="setting-title">已确认的分类学习（${learningRows.length}）</div>
        <div class="setting-desc">同账本内至少两笔独立交易一致后生效，支持跨渠道与门店/规格归一化；历史冲突时若近期连续一致可自动恢复，撤销或暂停会立即生效。</div>
        <div class="rule-chip-list">
          ${learningRows.length ? learningRows.map((group, index) => {
            const evidence = window.Toolbox.Rules.evaluateLearningEvidence(group.entries, app.state.settings.defaultCategory);
            const categoryName = evidence?.category && window.Toolbox.Storage.getExpenseCategory(evidence.category).name;
            const status = pausedLearning.has(group.key) ? '已暂停' : !evidence ? '证据不足' :
              evidence.status === 'conflict' ? '分类冲突' : evidence.status === 'recent_majority' ? '近期偏好 · ' + categoryName : categoryName;
            return `<span class="rule-chip">
              <span>${app.esc(ledgerName(group.ledger))} · ${app.esc(channelName[group.channel] || group.channel)} · ${app.esc(group.merchant)}${group.item ? ' · ' + app.esc(group.item) : ''} → ${app.esc(status)}（${group.distinct.size} 笔）</span>
              <button type="button" data-pause-learning="${index}">${pausedLearning.has(group.key) ? '恢复' : '暂停'}</button>
              <button type="button" data-forget-learning="${index}" title="撤销这组学习">✕</button>
            </span>`;
          }).join('') : '<span class="setting-desc">暂无逐笔确认的学习记录</span>'}
        </div>
        ${learningRows.length ? '<button class="btn btn-sm btn-soft" type="button" id="forgetAllLearning">清除分类学习</button>' : ''}
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;">关键词自动归类规则（${rules.length}）</div>
        <div class="setting-desc">支持热更新维护，无需重装 APK</div>
        <form id="addRuleForm" style="display:flex;gap:6px;margin-top:10px;">
          <input class="search-input" name="keyword" type="text" required placeholder="关键词，如：库迪">
          <select class="sort-select" name="category">
            ${window.Toolbox.Storage.EXPENSE_CATEGORIES.map((c) => `
              <option value="${c.id}">${c.emoji} ${c.name}</option>
            `).join('')}
          </select>
          <button class="btn btn-sm btn-primary" style="height:34px;" type="submit">添加</button>
        </form>
        <div class="rule-chip-list">
          ${rules.map((r) => {
            const cat = window.Toolbox.Storage.getExpenseCategory(r.category);
            return `
              <span class="rule-chip">
                <span>${app.esc(r.keyword)} → ${cat.emoji}${cat.name}</span>
                <button type="button" data-del-rule="${app.esc(r.id)}" title="删除">✕</button>
              </span>
            `;
          }).join('')}
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;">通知忽略词（${ignoreKeywords.length}）</div>
        <div class="setting-desc">命中这些词的微信/支付宝通知直接丢弃</div>
        <form id="addIgnoreForm" style="display:flex;gap:6px;margin-top:10px;">
          <input class="search-input" name="keyword" type="text" required placeholder="输入要忽略的词，如：营销">
          <button class="btn btn-sm btn-primary" style="height:34px;" type="submit">添加</button>
        </form>
        <div class="rule-chip-list">
          ${ignoreKeywords.map((kw) => `
            <span class="rule-chip">
              <span>${app.esc(kw)}</span>
              <button type="button" data-del-ignore="${app.esc(kw)}" title="删除">✕</button>
            </span>
          `).join('')}
        </div>
      </div>
    `;

    container.querySelector('#optSilent').addEventListener('change', (e) => {
      app.state.settings.silentAutoRecord = e.target.checked;
      app.saveAndRefresh(false);
      app.toast(e.target.checked ? '已开启静默自动入账' : '已改为全部先进入待确认');
    });
    container.querySelector('#optNotifyAuto').addEventListener('change', (e) => {
      app.state.settings.notifyOnAutoRecord = e.target.checked;
      app.saveAndRefresh(false);
      app.toast(e.target.checked ? '已开启自动记账顶部小横幅' : '已关闭顶部小横幅');
    });
    container.querySelector('#optPromptAsset').addEventListener('change', (e) => {
      app.state.settings.promptAssetEnabled = e.target.checked;
      app.saveAndRefresh(true);
    });
    const thresholdSel = container.querySelector('#optThreshold');
    if (thresholdSel) {
      thresholdSel.addEventListener('change', (e) => {
        app.state.settings.assetThreshold = Number(e.target.value);
        app.saveAndRefresh(false);
        app.toast(`大额提示阈值已设为 ¥${e.target.value}`);
      });
    }
    container.querySelector('#optDedupWindow').addEventListener('change', (e) => {
      app.state.settings.dedupWindowSec = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(`防重窗口已设为 ${e.target.value} 秒`);
    });
    container.querySelector('#optAutoMergeBurst').addEventListener('change', (e) => {
      app.state.settings.autoMergeBurstSec = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(Number(e.target.value) > 0 ? `已设为 ${e.target.value} 秒内连扣自动合并` : '已关闭连扣自动合并');
    });
    container.querySelector('#optDupAction').addEventListener('change', (e) => {
      app.state.settings.dupAction = e.target.value;
      app.saveAndRefresh(true);
      app.toast(e.target.value === 'confirm' ? '疑似重复将放入待确认由你决定' : '同订单号的重复通知将跳过');
    });
    container.querySelector('#optSmsListen').addEventListener('change', (e) => {
      app.state.settings.smsListenEnabled = e.target.checked;
      window.Toolbox.Bridge.setSmsListenEnabled(e.target.checked);
      app.saveAndRefresh(true);
      app.toast(e.target.checked ? '已开启银行/花呗/白条动账短信监听' : '已关闭短信监听');
    });
    container.querySelector('#optAutoScreenshotOcr').addEventListener('change', (e) => {
      app.state.settings.screenshotAutoOcr = e.target.checked;
      window.Toolbox.Bridge.setScreenshotAutoOcrEnabled(e.target.checked);
      app.saveAndRefresh(true);
      app.toast(e.target.checked ? '已开启三指截屏自动离线 OCR（请在弹窗选「全部允许」）' : '已关闭截屏自动识别');
    });
    const grantMediaBtn = container.querySelector('#optGrantMediaPermBtn');
    if (grantMediaBtn) {
      grantMediaBtn.addEventListener('click', () => {
        window.Toolbox.Bridge.setScreenshotAutoOcrEnabled(true);
        app.toast('请在系统弹窗选择「全部允许」以监听新截屏');
      });
    }
    container.querySelector('#optSupportedAppsBtn').addEventListener('click', () => openSupportedAppsModal(app));
    container.querySelector('#optRefreshRulesBtn').addEventListener('click', () => {
      const ok = window.Toolbox.Bridge.refreshNativeRules();
      if (ok) {
        app.toast('正在后台拉取最新 native-rules.json…');
        setTimeout(() => app.renderCurrent(), 1800);
      } else {
        app.toast('当前为预览模式，正式版将从云端自动热更新规则');
      }
    });
    container.querySelector('#optClearOrderPoolBtn').addEventListener('click', () => {
      const ok = window.Toolbox.Bridge.clearOrderPool();
      app.renderCurrent();
      app.toast(ok ? '已清空本地商品记忆池' : '当前预览模式无原生缓存');
    });

    const aiExpandBtn = container.querySelector('#aiToggleExpandBtn');
    if (aiExpandBtn) {
      aiExpandBtn.addEventListener('click', () => {
        ui.aiExpanded = !(ui.aiExpanded || app.state.settings.aiParserEnabled);
        if (!ui.aiExpanded && app.state.settings.aiParserEnabled) {
          const body = container.querySelector('#aiConfigBody');
          if (body) {
            const nowHidden = body.classList.toggle('hidden');
            aiExpandBtn.textContent = nowHidden ? '配置 ▾' : '收起 ▴';
            return;
          }
        }
        app.renderCurrent();
      });
    }
    const aiToggle = container.querySelector('#aiParserEnabled');
    const aiAutoToggle = container.querySelector('#aiAutoFallback');
    const aiProviderSel = container.querySelector('#aiProviderSelect');
    const aiKeyInput = container.querySelector('#aiApiKeyInput');
    const aiBaseInput = container.querySelector('#aiBaseUrlInput');
    const aiModelInput = container.querySelector('#aiModelInput');
    const saveAiFields = () => {
      app.state.settings.aiParserEnabled = Boolean(aiToggle && aiToggle.checked);
      app.state.settings.aiAutoFallback = Boolean(aiAutoToggle && aiAutoToggle.checked);
      app.state.settings.aiProvider = aiProviderSel ? aiProviderSel.value : 'deepseek';
      app.state.settings.aiApiKey = aiKeyInput ? aiKeyInput.value.trim() : '';
      app.state.settings.aiBaseUrl = aiBaseInput ? aiBaseInput.value.trim() : '';
      app.state.settings.aiModel = aiModelInput ? aiModelInput.value.trim() : '';
      window.Toolbox.Storage.save(app.state);
    };
    aiToggle.addEventListener('change', () => {
      saveAiFields();
      ui.aiExpanded = aiToggle.checked;
      app.renderCurrent();
      app.toast(aiToggle.checked ? '已开启 AI 文本兜底' : '已关闭 AI 文本兜底');
    });
    aiAutoToggle.addEventListener('change', saveAiFields);
    aiProviderSel.addEventListener('change', saveAiFields);
    aiKeyInput.addEventListener('change', saveAiFields);
    aiBaseInput.addEventListener('change', saveAiFields);
    aiModelInput.addEventListener('change', saveAiFields);
    container.querySelector('#aiSaveBtn').addEventListener('click', () => {
      saveAiFields();
      app.toast('已保存 AI 配置（API Key 仅存本机）');
    });
    container.querySelector('#aiTestBtn').addEventListener('click', async () => {
      saveAiFields();
      try {
        app.toast('正在测试 AI 接口连通性…');
        const res = await window.Toolbox.AiParser.testConnection(app.state.settings);
        app.toast(`连接成功：${res.provider} (${res.model})`);
      } catch (err) {
        app.toast(err.message || '连接失败，请检查 API Key 或网络');
      }
    });

    const forgetLearning = (ids) => {
      const selected = ids && new Set(ids);
      const targets = app.state.transactions.filter(tx => tx.learnCategory && (!selected || selected.has(tx.id)));
      targets.forEach(tx => { tx.learnCategory = false; });
      if (!app.saveAndRefresh()) return;
      app.toast(`已移除 ${targets.length} 笔账单的学习证据`, '撤销', () => {
        targets.forEach(tx => { if (app.state.transactions.includes(tx)) tx.learnCategory = true; });
        app.saveAndRefresh();
      });
    };
    container.querySelector('#autoLearnEnabled')?.addEventListener('change', e => {
      app.state.settings.autoLearn = e.target.checked;
      app.saveAndRefresh();
    });
    container.querySelectorAll('[data-pause-learning]').forEach(btn => {
      btn.addEventListener('click', () => {
        const group = learningRows[Number(btn.dataset.pauseLearning)];
        if (!group) return;
        if (pausedLearning.has(group.key)) pausedLearning.delete(group.key);
        else pausedLearning.add(group.key);
        app.state.settings.pausedLearning = [...pausedLearning];
        app.saveAndRefresh();
      });
    });
    container.querySelectorAll('[data-forget-learning]').forEach(btn => {
      btn.addEventListener('click', () => {
        const group = learningRows[Number(btn.dataset.forgetLearning)];
        if (group) forgetLearning(group.ids);
      });
    });
    container.querySelector('#forgetAllLearning')?.addEventListener('click', () => forgetLearning(null));

    container.querySelectorAll('[data-del-mem]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-del-mem');
        delete app.state.merchantMemory[key];
        app.saveAndRefresh();
        app.toast(`已忘记商户「${key}」`);
      });
    });
    container.querySelectorAll('[data-del-rule]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-del-rule');
        app.state.rules = app.state.rules.filter((r) => r.id !== id);
        app.saveAndRefresh();
      });
    });
    container.querySelector('#addRuleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const keyword = String(fd.get('keyword') || '').trim();
      const category = fd.get('category');
      if (!keyword) return;
      app.state.rules.unshift({ id: window.Toolbox.Storage.uid('r'), keyword, category });
      app.saveAndRefresh();
      app.toast(`已添加规则：${keyword}`);
    });
    container.querySelector('#addIgnoreForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const kw = String(fd.get('keyword') || '').trim();
      if (!kw) return;
      app.state.ignoreKeywords = app.state.ignoreKeywords || [];
      if (!app.state.ignoreKeywords.includes(kw)) app.state.ignoreKeywords.unshift(kw);
      app.saveAndRefresh();
      app.toast(`已添加忽略词：${kw}`);
    });
    container.querySelectorAll('[data-del-ignore]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kw = btn.getAttribute('data-del-ignore');
        app.state.ignoreKeywords = (app.state.ignoreKeywords || []).filter((x) => x !== kw);
        app.saveAndRefresh();
      });
    });
  }

  function renderLedgerPrefs(container, app) {
    const s = app.state.settings;
    container.innerHTML = `
      <div class="settings-group-label">预算与账本</div>
      <div class="card">
        <div class="setting-item" style="padding-top:0;">
          <div>
            <div class="setting-title">月度支出预算</div>
            <div class="setting-desc">当前：${Number(s.monthlyBudget) > 0 ? `¥${Number(s.monthlyBudget).toLocaleString('zh-CN')}/月` : '已关闭'}（最小单位 1 元）</div>
          </div>
          <button class="btn btn-sm" type="button" id="optBudgetBtn">设置</button>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">多账本管理</div>
            <div class="setting-desc">当前 ${(app.state.ledgers || [{ id: 'default' }]).length} 本账本，每个账本可设独立预算与图标</div>
          </div>
          <button class="btn btn-sm btn-soft" type="button" id="optManageBooksBtn">管理账本</button>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">账单分类与图标库</div>
            <div class="setting-desc">当前 ${window.Toolbox.Storage.EXPENSE_CATEGORIES.length} 个分类 · 内置 ${window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.TOTAL : 200}+ 图标</div>
          </div>
          <button class="btn btn-sm btn-soft" type="button" id="optManageCatsBtn">管理分类</button>
        </div>
        <div class="setting-item" style="padding-bottom:0;border-bottom:none;">
          <div>
            <div class="setting-title">周期固定账单 & 常用模板</div>
            <div class="setting-desc">周期规则 ${(app.state.recurringBills || []).length} 条 · 模板 ${(app.state.templates || []).length} 个</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="btn btn-sm btn-soft" type="button" id="optRecurringBtn">周期</button>
            <button class="btn btn-sm" type="button" id="optTemplatesBtn">模板</button>
          </div>
        </div>
      </div>
    `;

    container.querySelector('#optBudgetBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openBudgetModal(app));
    container.querySelector('#optManageBooksBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openLedgersModal(app));
    container.querySelector('#optManageCatsBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openCategoriesModal(app));
    container.querySelector('#optRecurringBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openRecurringModal(app));
    container.querySelector('#optTemplatesBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openTemplatesModal(app));
  }

  function renderBackup(container, app) {
    const s = app.state.settings;
    container.innerHTML = `
      <div class="settings-group-label">私有云同步</div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <div style="font-size:14px;font-weight:700;">GitHub 私有仓库自动备份</div>
          <label class="switch" title="数据改动 8 秒后静默自动上传">
            <input type="checkbox" id="cloudBackupEnabled" ${s.cloudBackupEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-desc" style="margin-bottom:8px;">
          Token <strong>仅存在本机</strong>，绝不写入公开代码或上传进备份文件。<br>
          上次云备份：${s.cloudBackupLastAt ? app.esc(s.cloudBackupLastAt) : '尚未备份'}
        </div>
        <div class="form-group" style="margin-bottom:8px;">
          <input class="search-input" style="width:100%;margin-bottom:6px;" id="cloudRepoInput" type="text" value="${app.esc(s.cloudBackupRepo || 'laccant2026/pocket-toolbox-android')}" placeholder="私有仓库：用户名/仓库名">
          <input class="search-input" style="width:100%;margin-bottom:6px;" id="cloudPathInput" type="text" value="${app.esc(s.cloudBackupPath || 'backups/cloud-backup.json')}" placeholder="备份路径：backups/cloud-backup.json">
          <input class="search-input" style="width:100%;" id="cloudTokenInput" type="password" value="${app.esc(s.cloudBackupToken || '')}" placeholder="GitHub Fine-grained Token（仅勾选该仓库 Contents 读写）">
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-primary" type="button" id="cloudBackupNowBtn">立即备份到云端</button>
          <button class="btn" type="button" id="cloudRestoreBtn">从云端恢复</button>
        </div>
      </div>

      <div class="settings-group-label">本地文件与维护</div>
      <div class="card">
        ${!s.cloudBackupEnabled ? `
          <div class="setting-item" style="padding-top:0;margin-bottom:10px;">
            <div>
              <div class="setting-title">定期备份提醒</div>
              <div class="setting-desc">上次备份：${s.lastBackupAt ? app.esc(s.lastBackupAt) : '尚未备份'}</div>
            </div>
            <select class="sort-select" id="optBackupRemind">
              <option value="7" ${Number(s.backupRemindDays) === 7 ? 'selected' : ''}>每 7 天</option>
              <option value="14" ${Number(s.backupRemindDays) === 14 ? 'selected' : ''}>每 14 天</option>
              <option value="30" ${Number(s.backupRemindDays) === 30 ? 'selected' : ''}>每 30 天</option>
              <option value="0" ${Number(s.backupRemindDays) === 0 ? 'selected' : ''}>关闭提醒</option>
            </select>
          </div>
        ` : `<div class="setting-desc" style="margin-bottom:10px;">已开启私有云自动备份，无需手动提醒（本地备份随时可用）。</div>`}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-soft" type="button" id="exportJsonBtn">${window.Toolbox.icon('download', 15)} 导出 JSON</button>
          <button class="btn" type="button" id="importJsonBtn">${window.Toolbox.icon('upload', 15)} 导入恢复</button>
        </div>
        <button class="btn btn-danger btn-block" style="margin-top:8px;" type="button" id="clearAllBtn">清空全部数据</button>
        <input type="file" id="jsonFileInput" accept=".json,application/json" class="hidden">
      </div>
    `;

    const cloudToggle = container.querySelector('#cloudBackupEnabled');
    const cloudRepoInput = container.querySelector('#cloudRepoInput');
    const cloudPathInput = container.querySelector('#cloudPathInput');
    const cloudTokenInput = container.querySelector('#cloudTokenInput');
    const saveCloudFields = () => {
      app.state.settings.cloudBackupRepo = cloudRepoInput.value.trim();
      app.state.settings.cloudBackupPath = cloudPathInput.value.trim() || 'backups/cloud-backup.json';
      app.state.settings.cloudBackupToken = cloudTokenInput.value.trim();
      window.Toolbox.Storage.save(app.state);
    };
    cloudRepoInput.addEventListener('change', saveCloudFields);
    cloudPathInput.addEventListener('change', saveCloudFields);
    cloudTokenInput.addEventListener('change', saveCloudFields);
    cloudToggle.addEventListener('change', (e) => {
      saveCloudFields();
      app.state.settings.cloudBackupEnabled = e.target.checked;
      window.Toolbox.Storage.save(app.state);
      app.renderCurrent();
      app.toast(e.target.checked ? '已开启数据变动自动备份到私有云' : '已关闭自动云备份');
    });
    container.querySelector('#cloudBackupNowBtn').addEventListener('click', async () => {
      saveCloudFields();
      try {
        app.toast('正在上传备份到私有云…');
        const res = await window.Toolbox.Cloud.uploadToGitHub(app, false);
        app.renderCurrent();
        if (res.skipped) return app.toast('已有备份任务正在执行，请稍后检查结果');
        app.toast(`云备份成功${res.imgCount > 0 ? `（含 ${res.imgCount} 张物品照片）` : ''}`);
      } catch (err) {
        app.toast(err.message || '云备份失败，请检查 Token 与仓库名');
      }
    });
    container.querySelector('#cloudRestoreBtn').addEventListener('click', async () => {
      saveCloudFields();
      if (!confirm('将用 GitHub 私有仓库中的备份覆盖当前本地数据，确定继续吗？')) return;
      try {
        const res = await window.Toolbox.Cloud.downloadFromGitHub(app);
        app.toast(`已从私有云恢复${res.imgCount > 0 ? `（含 ${res.imgCount} 张照片）` : ''}`);
      } catch (err) {
        app.toast(err.message || '恢复失败，请检查 Token 与备份路径');
      }
    });
    const remindSel = container.querySelector('#optBackupRemind');
    if (remindSel) {
      remindSel.addEventListener('change', (e) => {
        app.state.settings.backupRemindDays = Number(e.target.value);
        app.saveAndRefresh(false);
        app.toast(Number(e.target.value) > 0 ? `已设为每 ${e.target.value} 天提醒备份` : '已关闭备份提醒');
      });
    }
    container.querySelector('#exportJsonBtn').addEventListener('click', async () => {
      let payload;
      try { payload = await buildBackupPayload(app.state); }
      catch (err) { app.toast(err.message || '导出失败'); return; }
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `qingxia-backup-${window.Toolbox.Storage.formatDateOffset(0)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      app.state.settings.lastBackupAt = window.Toolbox.Rules.nowDateTime();
      app.saveAndRefresh();
      const imgCount = Object.keys(payload.images || {}).length;
      app.toast(`已导出 JSON 备份${imgCount > 0 ? `（含 ${imgCount} 张照片）` : ''}`);
    });
    const jsonInput = container.querySelector('#jsonFileInput');
    container.querySelector('#importJsonBtn').addEventListener('click', () => jsonInput.click());
    jsonInput.addEventListener('change', () => {
      const file = jsonInput.files && jsonInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!confirm('恢复将覆盖当前账本与物品，请确认已备份当前数据。继续吗？')) return;
          const imgCount = await applyBackupPayload(parsed, app);
          app.toast(`备份已成功恢复！${imgCount > 0 ? `（含 ${imgCount} 张照片）` : ''}`);
        } catch (err) {
          app.toast(err instanceof SyntaxError ? '导入失败：JSON 文件格式不正确' : (err.message || '导入失败'));
        }
      };
      reader.onerror = () => app.toast('无法读取备份文件');
      jsonInput.value = '';
      reader.readAsText(file, 'utf-8');
    });
    container.querySelector('#clearAllBtn').addEventListener('click', async () => {
      if (!confirm('确定清空账单、周期账单、商户记忆、物品及照片吗？设置会保留，建议先备份。')) return;
      window.Toolbox.Cloud.cancelAutoBackup();
      if (window.Toolbox.Images && await window.Toolbox.Images.clear() === false) return app.toast('照片清理失败，已停止清空');
      app.state.transactions = [];
      app.state.assets = [];
      app.state.merchantMemory = {};
      app.state.recurringBills = [];
      if (!app.saveAndRefresh(true, true)) return;
      app.toast('已清空全部记录');
    });
  }

  function renderLedgerSettingsRoot(container, app) {
    const s = app.state.settings;
    const backLabel = app.route === 'assets' ? '‹ 惜物' : '‹ 轻账';
    app.setFab(null);
    app.setHeader('轻账与惜物设置', `<button class="settings-back-btn" type="button" id="ledgerSetBackBtn">${backLabel}</button>`);
    const backBtn = document.querySelector('#ledgerSetBackBtn');
    if (backBtn) backBtn.addEventListener('click', () => closeLedgerSettings(app, false));

    container.innerHTML = `
      <div class="card settings-menu-card">
        <button class="settings-menu-item" type="button" data-open-lsub="autobook">
          <span class="settings-menu-icon brand">⚡</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">自动记账与识别</span>
            <span class="settings-menu-desc" style="display:block;">无感开关 · 防重 · 记忆池 · AI 兜底${s.aiParserEnabled ? '（已开）' : ''}</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>

        <button class="settings-menu-item" type="button" data-open-lsub="ledger">
          <span class="settings-menu-icon purple">📚</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">账本与分类</span>
            <span class="settings-menu-desc" style="display:block;">多账本 · 月度预算 · 分类与图标 · 周期</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>

        <button class="settings-menu-item" type="button" id="experimentModeToggle" role="switch" aria-checked="false" style="display:none">
          <span class="settings-menu-icon blue" aria-hidden="true">🔍</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">实验测试模式</span>
            <span class="settings-menu-desc" style="display:block;">开启多平台实验识别与闪购本机 OCR，强制增强诊断。账本不变；截图不保存、不上传；关闭恢复稳定识别。</span>
          </span>
          <span class="settings-menu-right">已关闭</span>
        </button>

        <button class="settings-menu-item" type="button" id="testSamplingEntry" style="display:none">
          <span class="settings-menu-icon blue">🧪</span>
          <span class="settings-menu-text"><span class="settings-menu-title" style="display:block">结账测试采样</span><span class="settings-menu-desc">开启后自动合并本轮脱敏结账结果；京东/淘宝读不到时，可在结账页点控制中心识别记账磁贴。最多30分钟，不自动上传。</span></span>
          <span class="settings-menu-right">›</span>
        </button>

        <button class="settings-menu-item" type="button" id="ledgerDiagEntryBtn">
          <span class="settings-menu-icon blue">🔎</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">本地识别诊断日志</span>
            <span class="settings-menu-desc" style="display:block;">查看最近 30 条脱敏识别记录与订单池状态</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>

        <button class="settings-menu-item" type="button" id="fbMissing"><span class="settings-menu-text">反馈漏记 <small>　按付款时间查找</small></span><span>›</span></button>
        <button class="settings-menu-item" type="button" id="fbRange"><span class="settings-menu-text">时间段反馈 <small>　检查连续交易</small></span><span>›</span></button>
        <button class="settings-menu-item" type="button" id="ledgerFeedbackEntryBtn">
          <span class="settings-menu-icon amber">💬</span>
          <span class="settings-menu-text">
            <span class="settings-menu-title" style="display:block;">错误账单反馈</span>
            <span class="settings-menu-desc" style="display:block;">选择识别出错的账单同步日志，便于精准修复</span>
          </span>
          <span class="settings-menu-right">›</span>
        </button>
      </div>
    `;

    container.querySelectorAll('[data-open-lsub]').forEach((btn) => {
      btn.addEventListener('click', () => openLedgerSubPage(btn.getAttribute('data-open-lsub'), app));
    });
    const toggle = container.querySelector('#experimentModeToggle');
    const bridge = window.Toolbox.Bridge;
    const sampleEntry=container.querySelector('#testSamplingEntry');
    function openSampling() {
      const state=bridge.testSampling();
      if(!state)return app.toast('请更新外壳');
      const source={STRUCTURE:'结构',TEXT:'同窗文字',OCR:'本机OCR',NONE:'无'};
      const status={ACCEPTED:'已确认',WAITING:'待第二帧/核对',NO_TEXT:'未取得文字',NO_CONTEXT:'未确认结账',NO_AMOUNT:'未取得金额',CONFLICT:'冲突拒绝',ZERO:'0元',REJECTED:'安全拒绝'};
      const rows=state.rows.slice(0,120);
      const count=rows.filter(x=>x.outcome==='ACCEPTED').length;
      const details=rows.map(x=>'<div style="padding:6px 0;border-bottom:1px solid var(--border)">'+app.esc(String(x.platform||''))+' · '+app.esc(new Date(x.at).toLocaleTimeString())+' · '+(x.amount===null?'未取得':'¥'+Number(x.amount).toFixed(2))+' · 商品字段 '+(x.goods?'有':'无')+(x.localTitle?'（本地采用标题：'+app.esc(x.localTitle)+'）':'')+' · 规格 '+(x.spec?'有':'无')+' · '+app.esc(source[x.source]||'无')+' · '+app.esc(status[x.outcome]||'未确认')+' · 合并 '+Math.max(1,Math.min(999,Number(x.frames)||1))+' 帧</div>').join('');
      app.openModal('<div class="modal-head"><span class="modal-title">结账测试采样</span><button class="icon-btn" data-close-modal>✕</button></div>'+
        '<p>仅实验模式，30分钟自动结束。停在结账页，不实际付款。京东/淘宝读不到时，在确认订单窗口点击控制中心临时「结账测试采样」磁贴，两次本机窗口OCR，不保存原图。不要用于密码或支付验证页。</p>'+
        '<p>本轮 '+rows.length+' 条，确认 '+count+' 条。商品字段“有”不是正确率。本地采用标题字段不附带反馈；原有脱敏诊断仍按预览发送，可能含商品和金额。未自动发送。</p>'+
        '<div style="max-height:45vh;overflow:auto">'+(details||'暂无结账测试记录')+'</div>'+
        '<div class="modal-footer"><button class="btn" type="button" id="sampleToggle">'+(state.active?'结束采样':'开始新采样')+'</button>'+
        (!state.active&&state.start>0?'<button class="btn btn-primary" type="button" id="sampleFeedback">预览反馈</button>':'')+'</div>');
      document.querySelector('#sampleToggle').onclick=()=>{
        if(!bridge.setTestSampling(!state.active))return app.toast('操作失败，请确认实验模式');
        openSampling();
      };
      const send=document.querySelector('#sampleFeedback');
      if(send)send.onclick=()=>{
        // Use the exact frozen sample and existing explicit feedback preview.
        if(!bridge.setTestSampling(false))return app.toast('无法准备反馈');
        const current=bridge.testSampling();
        window.Toolbox.Modules.ledger.openSamplingFeedback(app,current.start,current.end,current.rows);
      };
    }
    sampleEntry.addEventListener('click',openSampling);

    function refreshExperimentSwitch() {
      const mode = bridge.recognitionMode();
      toggle.style.display = mode === null ? 'none' : '';
      sampleEntry.style.display = mode?.enabled && bridge.testSampling()!==null ? "" : "none";
      toggle.setAttribute('aria-checked', String(!!mode?.enabled));
      toggle.querySelector('.settings-menu-right').textContent = mode?.enabled ? '实验中' : '稳定模式';
    }
    refreshExperimentSwitch();
    toggle.addEventListener('click', () => {
      const enabled = !bridge.recognitionMode()?.enabled;
      if (!bridge.setRecognitionMode(enabled)) app.toast('切换失败，请检查外壳版本');
      else {
        app.syncRecognitionMode();
        app.toast(enabled ? '已进入实验模式，增强诊断已开启' : '已恢复稳定模式');
      }
      refreshExperimentSwitch();
    });
    container.querySelector('#ledgerDiagEntryBtn').addEventListener('click', () => openDiagLogModal(app));
    container.querySelector('#fbMissing').onclick=()=>window.Toolbox.Modules.ledger.openTimeFeedback(app,true);
    container.querySelector('#fbRange').onclick=()=>window.Toolbox.Modules.ledger.openTimeFeedback(app,false);
    container.querySelector('#ledgerFeedbackEntryBtn').addEventListener('click', () => window.Toolbox.Modules.ledger.openBatchFeedbackModal(app));
  }

  function renderLedgerSettingsSub(container, app, sub) {
    const meta = LEDGER_SUB_META[sub];
    if (!meta) {
      renderLedgerSettingsRoot(container, app);
      return;
    }
    app.setFab(null);
    app.setHeader(meta.title, `<button class="settings-back-btn" type="button" id="ledgerSubBackBtn">‹ 返回</button>`);
    const backBtn = document.querySelector('#ledgerSubBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        ui.ledgerSub = '';
        renderLedgerSettingsRoot(container, app);
      });
    }
    if (sub === 'autobook') renderAutoBook(container, app);
    else if (sub === 'ledger') renderLedgerPrefs(container, app);
  }

  // 一次操作协调两个检查。下载完成前不能刷新 WebView，否则会丢失安装进度。
  function runUpdate(app) {
    const web = ui.webCheck;
    if (web.busy) return;
    const tb = window.Toolbox;
    const bridge = tb.Bridge;
    const unsafe = () => tb.Storage.hasReadError() || app.unsaved || app.restoring;
    if (unsafe()) return app.toast('本地数据尚未保存或正在恢复，请稍后重试');
    const android = bridge.isAndroidShell();
    const settings = app.state.settings;
    const isolated=android && bridge.isolatedUpdateState ? bridge.isolatedUpdateState() : null;
    const isolatedMode=isolated?.enabled===true;
    // In the independent mode do not obtain, change or reuse the backup credentials.
    const repo = isolatedMode ? '' : (settings.cloudBackupRepo || 'laccant2026/pocket-toolbox-android').trim();
    const token = isolatedMode ? '' : (settings.cloudBackupToken || '').trim();
    const refresh = () => {
      if (app.route === 'settings' && ui.subPage === 'about') app.renderCurrent();
    };
    Object.assign(web, { busy:true, next:'', message:'正在检查更新…', shellNote:'', rules:'' });
    ui.shellUpdate = {stage:'idle'};
    let ended = false, webReady = false, shellReady = !android, downloading = false, timer;
    function finish(note = '') {
      if (ended) return;
      ended = true;
      if (web.next && (note || ui.shellUpdate.stage === 'error') && ui.shellUpdate.stage !== 'installing') web.message = '前端 v' + web.next + ' 可用';
      clearTimeout(timer);
      ui.acceptUpdate = null;
      web.busy = false;
      if (ui.shellUpdate.stage === 'downloading') ui.shellUpdate = {stage:'idle'};
      web.shellNote = note;
      refresh();
    }
    function arm(ms) {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const waitingForInstall = ui.shellUpdate.stage === 'installing';
        ui.shellUpdate = {stage:'error', message:waitingForInstall ? '等待系统安装结果超时，请查看系统安装页面' :
          downloading ? '下载安装包超时，请重试' : '安装包检查超时，请重试'};
        finish();
      }, ms);
    }
    function applyWeb(note = '') {
      if (ended) return;
      if (!web.next) return finish(note);
      if (unsafe()) return finish('本地数据尚未保存，已暂停刷新');
      try {
        sessionStorage.setItem('ptExpectedVersion', web.next);
        if (note && ui.shellUpdate.stage !== 'installing') sessionStorage.setItem('ptUpgradeNotice', note);
      } catch (_) {}
      finish(note);
      try { bridge.reloadApp(); }
      catch (_) { app.toast('刷新失败，请重新打开轻匣'); }
    }
    function advance() {
      if (ended || !webReady || !shellReady || downloading) return;
      const ev = ui.shellUpdate;
      if (ev.stage !== 'checked' || !ev.hasUpdate) return applyWeb(web.shellNote);
      if (unsafe()) return finish('本地数据尚未保存，已暂停下载');
      if (!Number.isSafeInteger(ev.assetId) || ev.assetId <= 0) return finish('安装包信息异常，请稍后重试');
      downloading = true;
      ui.shellUpdate = {...ev,stage:'downloading',progress:0};
      web.shellNote = '下载完成后请在系统窗口确认安装。';
      arm(120000);
      refresh();
      try {
        const started=isolatedMode ? bridge.downloadAndInstallIsolatedShellUpdate(ev.assetId) : bridge.downloadAndInstallShellUpdate(repo,token,ev.assetId);
        if (!started) finish('当前外壳不支持下载安装');
      } catch (_) { finish('启动下载失败，请重试'); }
    }
    ui.acceptUpdate = ev => {
      if (!ev || ended) return;
      if (shellReady && !downloading) return;
      if (ui.shellUpdate.stage === 'installing' && ev.stage !== 'error') return;
      if (ev.stage === 'error' || ev.stage === 'need_install_perm') {
        const msg = ev.stage === 'need_install_perm' ? '请按系统提示授权安装，返回后点同一按钮重试' : ev.message || '安装包更新失败';
        ui.shellUpdate = {stage:'error',message:msg};
        if (downloading) return finish();
        web.shellNote = msg;
        shellReady = true;
        clearTimeout(timer);
        advance();
      } else if (!shellReady && ev.stage === 'checked') {
        ui.shellUpdate = ev;
        shellReady = true;
        clearTimeout(timer);
        advance();
      } else if (downloading && ev.stage === 'downloading') {
        ui.shellUpdate = {...ui.shellUpdate,progress:Math.min(100, Math.max(0,Number(ev.progress)||0))};
        arm(120000);
      } else if (downloading && ev.stage === 'installing' && ui.shellUpdate.stage === 'downloading') {
        ui.shellUpdate = {stage:'installing'};
        web.shellNote = '请在系统窗口确认安装，安装后重新打开轻匣。';
        // 保留监听直到系统返回安装结果（成功将自动重启，失败可立即显示真实状态码）
        arm(180000);
      }
      refresh();
    };
    if (android) {
      try { web.rules = bridge.refreshNativeRules() ? '已请求刷新识别规则' : ''; } catch (_) { web.rules = '规则刷新失败'; }
      if (isolatedMode && !isolated.configured) {
        shellReady=true;
        web.shellNote='独立更新凭据未配置或不可用，请展开「高级设置」重新配置；不会使用备份凭据';
      } else if (isolated && !isolatedMode && repo.toLowerCase()==='laccant2026/pocket-toolbox-updates') {
        shellReady=true;
        web.shellNote='请展开「高级设置」，在原生入口配置独立更新凭据；旧备份字段不会用于该独立仓库';
      } else if (!isolatedMode && (!token || typeof window.AndroidBridge.checkShellUpdate !== 'function')) {
        shellReady = true;
        web.shellNote = '未检查安装包，请检查更新凭据或外壳支持情况';
      } else {
        arm(45000);
        try {
          const started=isolatedMode ? bridge.checkIsolatedShellUpdate() : bridge.checkShellUpdate(repo,token);
          if(!started)throw new Error();
        }
        catch (_) { clearTimeout(timer); shellReady = true; web.shellNote = '安装包检查启动失败'; }
      }
    }
    refresh();
    Promise.resolve().then(() => bridge.checkForUpdates()).then(info => {
      web.next = info.hasUpdate ? info.remoteVersion : '';
      web.message = info.hasUpdate ? '发现前端新版 v' + web.next + '，将自动刷新' :
        info.ahead ? '当前前端高于更新源版本，已保留本地版本' : '前端已是最新版 v' + info.moduleVersion;
      if (ui.shellUpdate.stage === 'checked' && !ui.shellUpdate.hasUpdate) web.message += ' · 外壳已是最新版';
    }).catch(err => {
      web.message = err.message || '前端检查失败，请稍后重试';
    }).finally(() => { webReady = true; advance(); refresh(); });
  }



  function renderAbout(container, app) {
    const isAndroid = window.Toolbox.Bridge.isAndroidShell();
    const dev = window.Toolbox.Bridge.getDeviceProfile();
    const s = app.state.settings;
    try {
      const notice = sessionStorage.getItem('ptUpgradeNotice');
      if (notice) { ui.webCheck.shellNote = notice; sessionStorage.removeItem('ptUpgradeNotice'); }
    } catch (_) {}
    const upd = ui.shellUpdate;
    const web = ui.webCheck;

    if (!ui.shellUpdateBound && window.Toolbox.Bridge.onShellUpdate) {
      ui.shellUpdateBound = true;
      window.Toolbox.Bridge.onShellUpdate(ev => ui.acceptUpdate?.(ev));
    }

    const sizeMb = upd.sizeBytes > 0 ? `${(upd.sizeBytes / 1048576).toFixed(1)} MB` : '';
    const poolInfo = window.Toolbox.Bridge.getOrderPoolSummary();
    const isolated=isAndroid && window.Toolbox.Bridge.isolatedUpdateState ? window.Toolbox.Bridge.isolatedUpdateState() : null;
    const shellLabel = dev.shellVersion || (isAndroid ? '未知' : '预览');
    const ruleLabel = poolInfo.rulesVersion ? `v${poolInfo.rulesVersion}` : '—';

    container.innerHTML = `
      <div class="settings-group-label">软件更新</div>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;">
          <div style="font-size:12px;color:var(--text-sub);font-variant-numeric:tabular-nums;">
            Shell <strong>${app.esc(shellLabel)}</strong> · 模块 <strong>v${app.esc(app.state.moduleVersion)}</strong> · 规则 <strong>${app.esc(ruleLabel)}</strong>
          </div>
          ${upd.stage === 'checked' && upd.hasUpdate ? `<span class="tag tag-auto">有新外壳</span>` : ''}
        </div>
        ${web.message ? `<div role="status" class="setting-desc" style="margin:8px 0;">${app.esc(web.message)}</div>` : ''}
        ${web.shellNote && upd.stage !== 'error' ? `<div class="setting-desc" style="margin:6px 0;">${app.esc(web.shellNote)}</div>` : ''}
        ${web.rules ? `<div class="setting-desc" style="margin:8px 0;">${app.esc(web.rules)}</div>` : ''}
        ${upd.stage === 'downloading' ? `
          <div style="margin:8px 0;">
            <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--text-sub);margin-bottom:4px;">
              <span>正在下载直装安装包…</span>
              <span>${upd.progress || 0}%</span>
            </div>
            <div class="progress-track"><div class="progress-bar" style="width:${upd.progress || 0}%"></div></div>
          </div>
        ` : ''}
        ${upd.stage === 'checked' && upd.hasUpdate ? `
          <div style="font-size:12px;color:var(--text-sub);background:var(--bg-app);padding:8px 10px;border-radius:10px;margin:8px 0;line-height:1.5;">
            <div><strong>最新外壳：v${app.esc(upd.remoteName)} (${upd.remoteCode})</strong>${sizeMb ? ` · ${sizeMb}` : ''}</div>
            ${upd.notes ? `<div style="color:var(--text-faint);margin-top:2px;">${app.esc(upd.notes)}</div>` : ''}
          </div>
        ` : ''}
        ${upd.stage === 'error' && upd.message ? `
          <div style="font-size:11.5px;color:var(--danger);margin:6px 0;">${app.esc(upd.message)}</div>
        ` : ''}
        <button class="btn btn-primary btn-block" type="button" id="unifiedCheckUpdateBtn" ${web.busy ? 'disabled' : ''}>
          ${web.busy ? (upd.stage === 'downloading' ? '正在下载…' : upd.stage === 'installing' ? '正在打开安装程序…' : '检查中…') : '检查并更新'}
        </button>
        <div class="setting-desc" style="margin-top:8px;">发现新版后自动更新。${isAndroid ? '安装包将自动下载，系统会要求确认安装。' : ''}</div>
        <div style="margin-top:10px;padding-top:9px;border-top:1px dashed var(--border);">
          <button type="button" id="toggleUpdateAdvBtn" class="btn btn-sm btn-soft btn-block" aria-expanded="${ui.updateAdvExpanded}" aria-controls="updateAdvancedPanel" style="display:flex;align-items:center;justify-content:space-between;">
            <span>高级设置</span><span aria-hidden="true">${ui.updateAdvExpanded ? '▴' : '▾'}</span>
          </button>
          <div id="updateAdvancedPanel" ${ui.updateAdvExpanded ? '' : 'hidden'}>
            ${ui.updateAdvExpanded ? `
              ${isolated ? `
                <div style="margin-top:12px;">
                  <div class="setting-title">独立安装包更新凭据</div>
                  <div class="setting-desc" style="margin:5px 0;">${isolated.enabled ? (isolated.configured ? '独立更新已配置 · 本机加密存储' : '独立更新未配置或凭据不可用 · 不会回退到备份凭据') : '目前沿用旧更新方式；可选择独立只读凭据，不改变备份或反馈。'}</div>
                  <div class="setting-desc" style="margin:5px 0;">仅授权 pocket-toolbox-updates 仓库的 Contents 只读权限。请在原生安全输入框内自行输入，不要通过聊天分享令牌。</div>
                  <button id="configureIsolatedUpdateBtn" type="button" class="btn btn-sm btn-soft btn-block" ${web.busy ? 'disabled' : ''}>${isolated.enabled ? '管理独立更新凭据' : '启用独立更新凭据'}</button>
                </div>
              ` : ''}
              <div style="margin-top:12px;${isolated ? 'padding-top:10px;border-top:1px dashed var(--border);' : ''}">
                <div class="setting-title" style="margin-bottom:8px;">自定义更新源</div>
                <input class="search-input" style="width:100%;margin-bottom:8px;" id="hotUpdateUrlInput" type="url" value="${app.esc(isAndroid ? window.Toolbox.Bridge.getAppUrl() : window.Toolbox.Bridge.DEFAULT_HOT_UPDATE_URL)}" placeholder="https://laccant2026.github.io/pocket-toolbox-web/">
                <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
                  <button class="btn btn-sm btn-soft" style="height:32px;" type="button" id="hotUpdateApplyBtn">保存并拉取</button>
                  <button class="btn btn-sm" style="height:32px;" type="button" id="hotUpdateLocalBtn">切回内置离线版</button>
                </div>
              </div>
            ` : ''}
          </div>
        </div>
      </div>

      <div class="settings-group-label">存储说明</div>
      <div class="card">
        <div style="font-size:12px;color:var(--text-sub);line-height:1.65;">
          <div>运行环境：<strong>${isAndroid ? 'Android 原生外壳' : '电脑浏览器预览模式'}</strong></div>
          <div>文本账本存 <code>localStorage</code>，物品照片存 <code>IndexedDB</code>（不占 5MB 配额）。</div>
        </div>
      </div>
    `;

    container.querySelector('#unifiedCheckUpdateBtn').addEventListener('click', () => runUpdate(app));
    const configureIsolated=container.querySelector('#configureIsolatedUpdateBtn');
    if(isolated&&configureIsolated)configureIsolated.addEventListener('click',()=>{
      try{if(!window.Toolbox.Bridge.configureIsolatedUpdate())app.toast('当前外壳不支持独立更新凭据')}
      catch(_){app.toast('无法打开原生凭据设置，请重新打开轻匣')}
    });
    const toggleAdvBtn = container.querySelector('#toggleUpdateAdvBtn');
    if (toggleAdvBtn) {
      toggleAdvBtn.addEventListener('click', () => {
        ui.updateAdvExpanded = !ui.updateAdvExpanded;
        app.renderCurrent();
      });
    }
    const hotApplyBtn = container.querySelector('#hotUpdateApplyBtn');
    if (hotApplyBtn) {
      hotApplyBtn.disabled = web.busy;
      hotApplyBtn.addEventListener('click', () => {
        const hotInput = container.querySelector('#hotUpdateUrlInput');
        const targetUrl = hotInput ? hotInput.value.trim() : window.Toolbox.Bridge.DEFAULT_HOT_UPDATE_URL;
        if (!/^https:\/\/[^/\s]+/i.test(targetUrl)) {
          app.toast('请使用有效的 HTTPS 更新地址');
          return;
        }
        if (isAndroid) {
          window.Toolbox.Bridge.setAppUrl(targetUrl);
          app.toast('正在切换到热更新源并刷新…');
        } else {
          app.toast('已记录地址；刷新即可拉取最新网页');
          window.Toolbox.Bridge.reloadApp();
        }
      });
    }
    const hotLocalBtn = container.querySelector('#hotUpdateLocalBtn');
    if (hotLocalBtn) {
      hotLocalBtn.disabled = web.busy;
      hotLocalBtn.addEventListener('click', () => {
        if (isAndroid) {
          window.Toolbox.Bridge.setAppUrl('file:///android_asset/www/index.html');
          app.toast('已切回 APK 内置离线版');
        } else {
          app.toast('当前已在浏览器预览模式');
        }
      });
    }
  }

  function render(container, app) {
    if (!ui.subPage || !SUB_META[ui.subPage]) {
      ui.subPage = '';
      renderRoot(container, app);
      return;
    }

    const meta = SUB_META[ui.subPage];
    app.setHeader(meta.title, `<button class="settings-back-btn" type="button" id="settingsSubBackBtn">‹ 返回</button>`);
    const backBtn = document.querySelector('#settingsSubBackBtn');
    if (backBtn) {
      backBtn.addEventListener('click', () => backToRoot(app, false));
    }

    if (ui.subPage === 'backup') renderBackup(container, app);
    else if (ui.subPage === 'about') renderAbout(container, app);
  }

  function isLedgerSettingsOpen() {
    return ui.ledgerOpen;
  }

  function renderActiveLedgerSettings(container, app) {
    if (ui.ledgerSub) renderLedgerSettingsSub(container, app, ui.ledgerSub);
    else renderLedgerSettingsRoot(container, app);
  }

  function resetLedgerSettings() {
    ui.ledgerOpen = false;
    ui.ledgerSub = '';
  }

  window.Toolbox.Modules.settings = {
    render,
    handleBack,
    openLedgerSettings,
    closeLedgerSettings,
    isLedgerSettingsOpen,
    renderActiveLedgerSettings,
    resetLedgerSettings
  };
})();
