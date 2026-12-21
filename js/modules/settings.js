/* 设置与热更新规则中心（含预算、备份提醒、IndexedDB 缩略图打包备份、GitHub 私有云自动备份） */
(function () {
  window.Toolbox = window.Toolbox || {};
  window.Toolbox.Modules = window.Toolbox.Modules || {};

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
      desc: '用于显示“待确认 / 大额纳入归物本”等轻提示',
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
      desc: '与开屏跳广告共用同一权限，不用重复申请',
      colorOsTip: '在 ColorOS 15「设置 → 其他设置 → 无障碍 → 已下载的应用」里开启口袋工具箱。'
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
      colorOsTip: '开启「允许自启动」后，记得在最近任务界面把口袋工具箱卡片下拉「锁定」。'
    }
  ];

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

  function render(container, app) {
    const s = app.state.settings;
    const memoryKeys = Object.keys(app.state.merchantMemory || {});
    const rules = app.state.rules || [];
    const ignoreKeywords = app.state.ignoreKeywords || [];
    const isAndroid = window.Toolbox.Bridge.isAndroidShell();
    const device = window.Toolbox.Bridge.getDeviceProfile();
    const permStatus = window.Toolbox.Bridge.getPermissionStatus();
    const permDone = ONEPLUS_PERMS.filter((p) => Boolean(permStatus[p.key])).length;
    const pinnedIds = app.getPinnedIds();
    const pinnedNames = pinnedIds
      .map((id) => window.Toolbox.Registry.find((m) => m.id === id))
      .filter(Boolean)
      .map((m) => m.shortName || m.name);

    app.setHeader('设置与规则', '');

    container.innerHTML = `
      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:8px;">外观主题</div>
        <div class="segmented" style="margin-bottom:0;">
          <button class="seg-btn ${(s.themeMode || 'auto') === 'auto' ? 'active' : ''}" type="button" data-theme-mode="auto">跟随系统</button>
          <button class="seg-btn ${s.themeMode === 'light' ? 'active' : ''}" type="button" data-theme-mode="light">浅色</button>
          <button class="seg-btn ${s.themeMode === 'dark' ? 'active' : ''}" type="button" data-theme-mode="dark">深色</button>
        </div>
      </div>

      <div class="card perm-entry-card">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
          <div>
            <div style="font-size:14px;font-weight:700;">一加 13 权限与保活中心</div>
            <div class="setting-desc">${app.esc(device.displayName)} · 已就绪 <strong>${permDone} / ${ONEPLUS_PERMS.length}</strong> 项</div>
          </div>
          <span class="tag ${permDone === ONEPLUS_PERMS.length ? 'tag-auto' : 'tag-pending'}">${permDone === ONEPLUS_PERMS.length ? '已全开' : '待授权'}</span>
        </div>
        <div class="perm-mini-bar">
          <div class="perm-mini-fill" style="width:${Math.round((permDone / ONEPLUS_PERMS.length) * 100)}%"></div>
        </div>
        <div class="setting-desc" style="margin:8px 0 10px;">
          Android 15 侧载安装包须先点「允许受限设置」，才能开启通知读取与无障碍服务。
        </div>
        <button class="btn btn-primary btn-block" type="button" id="oneClickPermBtn">
          ${permDone === ONEPLUS_PERMS.length ? '查看权限状态' : `一键依次授权（还差 ${ONEPLUS_PERMS.length - permDone} 项）`}
        </button>
      </div>

      <div class="card">
        <div class="setting-item" style="padding:0;">
          <div>
            <div class="setting-title">自定义底栏程序</div>
            <div class="setting-desc">当前中间槽位：${pinnedNames.length > 0 ? app.esc(pinnedNames.join(' / ')) : '无（仅工具箱与设置）'}</div>
          </div>
          <button class="btn btn-sm btn-soft" type="button" id="settingsCustomizeBarBtn">编辑底栏</button>
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:10px;">记账与预算偏好</div>
        <div class="setting-item">
          <div>
            <div class="setting-title">静默自动入账</div>
            <div class="setting-desc">已知商户/命中规则时直接入账，不进待确认</div>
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
        <div class="setting-item">
          <div>
            <div class="setting-title">大额提示「纳入归物本」</div>
            <div class="setting-desc">避免买瓶水也弹窗提醒，只对大件消费轻提示</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optPromptAsset" ${s.promptAssetEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">大额提示阈值（元）</div>
            <div class="setting-desc">单笔支出 ≥ 此金额时出现「纳入归物本」按钮</div>
          </div>
          <select class="sort-select" id="optThreshold">
            ${[50, 100, 200, 300, 500, 1000].map((v) => `
              <option value="${v}" ${Number(s.assetThreshold) === v ? 'selected' : ''}>¥${v}</option>
            `).join('')}
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">月度支出预算</div>
            <div class="setting-desc">当前：${Number(s.monthlyBudget) > 0 ? `¥${Number(s.monthlyBudget).toLocaleString('zh-CN')}/月` : '已关闭'}</div>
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
            <div class="setting-desc">当前 ${window.Toolbox.Storage.EXPENSE_CATEGORIES.length} 个分类 · 内置 ${window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.TOTAL : 200}+ 日常图标，支持增删改与排序</div>
          </div>
          <button class="btn btn-sm btn-soft" type="button" id="optManageCatsBtn">管理分类</button>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">周期固定账单 & 常用模板</div>
            <div class="setting-desc">周期规则 ${(app.state.recurringBills || []).length} 条 · 模板 ${(app.state.templates || []).length} 个</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="btn btn-sm btn-soft" type="button" id="optRecurringBtn">周期</button>
            <button class="btn btn-sm" type="button" id="optTemplatesBtn">模板</button>
          </div>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">实时通知防重窗口</div>
            <div class="setting-desc">${(s.dupAction || 'confirm') === 'skip'
              ? '此时间内同金额同商户的重复推送将自动跳过'
              : '此时间内同金额同商户的重复推送将标为「疑似重复」供你选择'}</div>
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
            <div class="setting-desc">此时间内同渠道两笔不同金额扣款（如买券+运费）自动合二为一，支持随时拆回</div>
          </div>
          <select class="sort-select" id="optAutoMergeBurst">
            <option value="0" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 5) === 0 ? 'selected' : ''}>关闭</option>
            <option value="5" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 5) === 5 ? 'selected' : ''}>5 秒</option>
            <option value="10" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 5) === 10 ? 'selected' : ''}>10 秒</option>
            <option value="30" ${Number(s.autoMergeBurstSec != null ? s.autoMergeBurstSec : 5) === 30 ? 'selected' : ''}>30 秒</option>
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">疑似重复通知处理</div>
            <div class="setting-desc">防止连续两笔同金额真实消费被静默吞掉</div>
          </div>
          <select class="sort-select" id="optDupAction">
            <option value="confirm" ${(s.dupAction || 'confirm') === 'confirm' ? 'selected' : ''}>让我选择</option>
            <option value="skip" ${s.dupAction === 'skip' ? 'selected' : ''}>直接跳过</option>
          </select>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">银行动账短信监听</div>
            <div class="setting-desc">覆盖中行/招行/工行/建行/农行/交行/花呗/白条/信用卡（跳过验证码与私人短信）${window.Toolbox.Bridge.isAndroidShell() ? (permStatus.sms ? ' · 已授权' : ' · 开启时将申请短信权限') : ''}</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optSmsListen" ${s.smsListenEnabled !== false ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">三指截屏自动 OCR 识别</div>
            <div class="setting-desc">仅检查新截图并离线识别，真发现账单/分期才轻提示（截表情包零打扰）${window.Toolbox.Bridge.isAndroidShell() ? (permStatus.mediaImages ? ' · 已授权' : ' · 开启时将申请图片权限') : ''}</div>
          </div>
          <label class="switch">
            <input type="checkbox" id="optAutoScreenshotOcr" ${s.screenshotAutoOcr !== false ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-item">
          <div>
            <div class="setting-title">先用后付 · 商品记忆池</div>
            <div class="setting-desc">${(() => {
              const info = window.Toolbox.Bridge.getOrderPoolSummary();
              const dev = window.Toolbox.Bridge.getDeviceProfile();
              const shellTip = window.Toolbox.Bridge.isAndroidShell() ? ` · 外壳 ${dev.shellVersion || '旧版'}` : '';
              return `本地暂存 ${info.pending || 0} 条待配对订单（保留 ${info.retentionDays || 21} 天，不上传）${shellTip} · 微信新版可下拉控制中心点「识别记账」或直接分享截图离线 OCR`;
            })()}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button class="btn btn-sm btn-soft" type="button" id="optDiagLogBtn">诊断</button>
            <button class="btn btn-sm btn-soft" type="button" id="optBatchFeedbackBtn">反馈</button>
            <button class="btn btn-sm" type="button" id="optClearOrderPoolBtn">清空</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:4px;">热更新源（免重装更新界面与功能）</div>
        <div class="setting-desc" style="margin-bottom:8px;">
          当前加载：<code>${app.esc(window.Toolbox.Bridge.getAppUrl())}</code>
        </div>
        <input class="search-input" style="width:100%;margin-bottom:8px;" id="hotUpdateUrlInput" type="url" value="${app.esc(window.Toolbox.Bridge.isAndroidShell() ? window.Toolbox.Bridge.getAppUrl() : window.Toolbox.Bridge.DEFAULT_HOT_UPDATE_URL)}" placeholder="https://laccant2026.github.io/pocket-toolbox-web/">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-primary" type="button" id="hotUpdateApplyBtn">保存并拉取新版</button>
          <button class="btn" type="button" id="hotUpdateLocalBtn">切回内置离线版</button>
        </div>
        <div style="font-size:11px;color:var(--text-faint);margin-top:6px;line-height:1.45;">
          注意：不同域名间的本地数据相互独立，切换热更新地址前建议先备份数据。
        </div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <div style="font-size:14px;font-weight:700;">双引擎识别 · AI 文本兜底（可选）</div>
          <label class="switch" title="仅在本地置信度低或手动点 AI 精修时调用">
            <input type="checkbox" id="aiParserEnabled" ${s.aiParserEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-desc" style="margin-bottom:8px;">
          仅发送<strong>脱敏文本</strong>（绝不传图），API Key <strong>仅存本机</strong>且自动排除出云备份。本地分平台规则（<code>${window.Toolbox.AppRules ? window.Toolbox.AppRules.MODULES.length : 10}</code> 个）永远优先。
        </div>
        <div class="setting-item" style="padding-top:2px;margin-bottom:8px;">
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

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <div style="font-size:14px;font-weight:700;">私有云自动备份（GitHub 私有仓库）</div>
          <label class="switch" title="数据改动 8 秒后静默自动上传">
            <input type="checkbox" id="cloudBackupEnabled" ${s.cloudBackupEnabled ? 'checked' : ''}>
            <span class="slider"></span>
          </label>
        </div>
        <div class="setting-desc" style="margin-bottom:8px;">
          无需装额外软件，Token <strong>仅存在本机</strong>，绝不写入公开代码或上传进备份文件。<br>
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

      <div class="card">
        <div style="font-size:14px;font-weight:700;margin-bottom:6px;">本地数据备份与提醒</div>
        <div class="setting-item" style="padding-top:4px;margin-bottom:10px;">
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
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
          <button class="btn btn-soft" type="button" id="exportJsonBtn">${window.Toolbox.icon('download', 15)} 导出 JSON（含图）</button>
          <button class="btn" type="button" id="importJsonBtn">${window.Toolbox.icon('upload', 15)} 导入恢复</button>
          <button class="btn" type="button" id="resetDemoBtn">重置演示数据</button>
          <button class="btn btn-danger" type="button" id="clearAllBtn">清空全部数据</button>
        </div>
        <input type="file" id="jsonFileInput" accept=".json,application/json" class="hidden">
      </div>

      <div class="card">
        <div style="font-size:14px;font-weight:700;">自学习商户记忆（${memoryKeys.length}）</div>
        <div class="setting-desc">你确认/改分类过的商户会出现在这里，下次付款自动归类</div>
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
        <div style="font-size:14px;font-weight:700;">关键词自动归类规则（${rules.length}）</div>
        <div class="setting-desc">未来可单独做成 JSON 文件热更新，不用重装 APK</div>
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
        <div class="setting-desc">命中这些词的微信/支付宝通知直接丢弃，过滤优惠券、积分、账单预告</div>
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

      <div class="card">
        <div style="font-size:14px;font-weight:700;">运行环境与存储说明</div>
        <div style="font-size:12px;color:var(--text-sub);line-height:1.65;">
          <div>当前模式：<strong>${isAndroid ? 'Android 原生外壳' : '电脑浏览器预览模式'}</strong></div>
          <div>功能模块版本：<strong>v${app.esc(app.state.moduleVersion)}</strong></div>
          <div>文本账本：<code>localStorage</code>（结构升级自动兼容）</div>
          <div>物品缩略图：<code>IndexedDB</code>（独立媒体库，不占 5MB 配额）</div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-theme-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        app.state.settings.themeMode = btn.getAttribute('data-theme-mode');
        app.applyTheme();
        app.saveAndRefresh();
      });
    });

    container.querySelector('#oneClickPermBtn').addEventListener('click', () => {
      openPermissionWizard(app);
    });

    container.querySelector('#settingsCustomizeBarBtn').addEventListener('click', () => {
      app.openTabBarModal();
    });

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
      app.saveAndRefresh(false);
    });

    container.querySelector('#optThreshold').addEventListener('change', (e) => {
      app.state.settings.assetThreshold = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(`大额提示阈值已设为 ¥${e.target.value}`);
    });

    container.querySelector('#optBudgetBtn').addEventListener('click', () => {
      window.Toolbox.Modules.ledger.openBudgetModal(app);
    });

    const manageBooksBtn = container.querySelector('#optManageBooksBtn');
    if (manageBooksBtn) {
      manageBooksBtn.addEventListener('click', () => window.Toolbox.Modules.ledger.openLedgersModal(app));
    }
    const manageCatsBtn = container.querySelector('#optManageCatsBtn');
    if (manageCatsBtn) {
      manageCatsBtn.addEventListener('click', () => window.Toolbox.Modules.ledger.openCategoriesModal(app));
    }
    const recBtn = container.querySelector('#optRecurringBtn');
    if (recBtn) {
      recBtn.addEventListener('click', () => window.Toolbox.Modules.ledger.openRecurringModal(app));
    }
    const tplBtn = container.querySelector('#optTemplatesBtn');
    if (tplBtn) {
      tplBtn.addEventListener('click', () => window.Toolbox.Modules.ledger.openTemplatesModal(app));
    }

    container.querySelector('#optDedupWindow').addEventListener('change', (e) => {
      app.state.settings.dedupWindowSec = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(`防重窗口已设为 ${e.target.value} 秒`);
    });

    const burstSel = container.querySelector('#optAutoMergeBurst');
    if (burstSel) {
      burstSel.addEventListener('change', (e) => {
        app.state.settings.autoMergeBurstSec = Number(e.target.value);
        app.saveAndRefresh(false);
        app.toast(Number(e.target.value) > 0 ? `已设为 ${e.target.value} 秒内连扣自动合并` : '已关闭连扣自动合并');
      });
    }

    container.querySelector('#optDupAction').addEventListener('change', (e) => {
      app.state.settings.dupAction = e.target.value;
      app.saveAndRefresh(true);
      app.toast(e.target.value === 'confirm' ? '疑似重复将放入待确认由你决定' : '疑似重复将直接跳过');
    });

    const smsToggle = container.querySelector('#optSmsListen');
    if (smsToggle) {
      smsToggle.addEventListener('change', (e) => {
        app.state.settings.smsListenEnabled = e.target.checked;
        window.Toolbox.Bridge.setSmsListenEnabled(e.target.checked);
        app.saveAndRefresh(false);
        app.toast(e.target.checked ? '已开启银行/花呗/白条动账短信监听' : '已关闭短信监听');
      });
    }

    const shotToggle = container.querySelector('#optAutoScreenshotOcr');
    if (shotToggle) {
      shotToggle.addEventListener('change', (e) => {
        app.state.settings.screenshotAutoOcr = e.target.checked;
        window.Toolbox.Bridge.setScreenshotAutoOcrEnabled(e.target.checked);
        app.saveAndRefresh(false);
        app.toast(e.target.checked ? '已开启三指截屏自动离线 OCR' : '已关闭截屏自动识别');
      });
    }

    const clearPoolBtn = container.querySelector('#optClearOrderPoolBtn');
    if (clearPoolBtn) {
      clearPoolBtn.addEventListener('click', () => {
        const ok = window.Toolbox.Bridge.clearOrderPool();
        app.renderCurrent();
        app.toast(ok ? '已清空本地商品记忆池' : '当前预览模式无原生缓存');
      });
    }

    const batchFbBtn = container.querySelector('#optBatchFeedbackBtn');
    if (batchFbBtn) {
      batchFbBtn.addEventListener('click', () => window.Toolbox.Modules.ledger.openBatchFeedbackModal(app));
    }

    const diagLogBtn = container.querySelector('#optDiagLogBtn');
    if (diagLogBtn) {
      diagLogBtn.addEventListener('click', () => {
        const dev = window.Toolbox.Bridge.getDeviceProfile();
        const perms = window.Toolbox.Bridge.getPermissionStatus();
        const logs = window.Toolbox.Bridge.getDiagLogs();
        const hasNativeDiag = window.Toolbox.Bridge.isAndroidShell()
          && typeof window.AndroidBridge.getDiagLogs === 'function';
        const fmtTime = (ts) => {
          try {
            return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
          } catch (_) {
            return '';
          }
        };
        const logText = logs.map((l) => `[${fmtTime(l.ts)}] [${l.tag}] ${l.detail}`).join('\n');
        app.openModal(`
          <div class="modal-head">
            <span class="modal-title">本地识别诊断日志</span>
            <button class="icon-btn" type="button" data-close-modal>✕</button>
          </div>
          <div style="font-size:12px;color:var(--text-sub);line-height:1.6;margin-bottom:10px;background:var(--bg-muted);padding:9px 10px;border-radius:10px;">
            外壳版本：<strong>${app.esc(dev.shellVersion || (window.Toolbox.Bridge.isAndroidShell() ? '低于 v2.2.0（请重装新版 APK）' : '浏览器预览'))}</strong><br>
            通知读取：<strong>${perms.notificationListener ? '已开启' : '未开启'}</strong> · 无障碍服务：<strong>${perms.accessibility ? '已开启' : '未开启'}</strong><br>
            仅存本机（自动打码手机号，绝不上传），最多保留 30 条。
          </div>
          ${!hasNativeDiag && window.Toolbox.Bridge.isAndroidShell() ? `
            <div style="font-size:12px;color:var(--warning);margin-bottom:10px;">
              当前手机安装的仍是旧版 APK，不包含诊断日志与 v2.2.0 节点读取修复，请先安装新版 APK。
            </div>
          ` : ''}
          <div style="max-height:280px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px;font-size:11.5px;line-height:1.5;background:var(--bg-app);">
            ${logs.length === 0
              ? '<div style="color:var(--text-faint);text-align:center;padding:18px 0;">暂无记录。切到微信支付卡片或拼多多订单页停 1 秒后再回来看。</div>'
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
            window.Toolbox.Bridge.clearDiagLogs();
            app.closeModal();
            app.toast('已清空诊断日志');
          });
        }
      });
    }

    container.querySelector('#optBackupRemind').addEventListener('change', (e) => {
      app.state.settings.backupRemindDays = Number(e.target.value);
      app.saveAndRefresh(false);
      app.toast(Number(e.target.value) > 0 ? `已设为每 ${e.target.value} 天提醒备份` : '已关闭备份提醒');
    });

    const hotInput = container.querySelector('#hotUpdateUrlInput');
    container.querySelector('#hotUpdateApplyBtn').addEventListener('click', () => {
      const targetUrl = hotInput ? hotInput.value.trim() : window.Toolbox.Bridge.DEFAULT_HOT_UPDATE_URL;
      if (!targetUrl) {
        app.toast('请输入有效的热更新地址');
        return;
      }
      if (window.Toolbox.Bridge.isAndroidShell()) {
        window.Toolbox.Bridge.setAppUrl(targetUrl);
        app.toast('正在切换到热更新源并刷新…');
      } else {
        app.toast('已记录地址；刷新即可拉取最新网页');
        window.Toolbox.Bridge.reloadApp();
      }
    });

    container.querySelector('#hotUpdateLocalBtn').addEventListener('click', () => {
      if (window.Toolbox.Bridge.isAndroidShell()) {
        window.Toolbox.Bridge.setAppUrl('file:///android_asset/www/index.html');
        app.toast('已切回 APK 内置离线版');
      } else {
        app.toast('当前已在浏览器预览模式');
      }
    });

    // 双引擎 AI 文本兜底配置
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
    if (aiToggle) aiToggle.addEventListener('change', () => { saveAiFields(); app.toast(aiToggle.checked ? '已开启 AI 文本兜底' : '已关闭 AI 文本兜底'); });
    if (aiAutoToggle) aiAutoToggle.addEventListener('change', saveAiFields);
    if (aiProviderSel) aiProviderSel.addEventListener('change', saveAiFields);
    if (aiKeyInput) aiKeyInput.addEventListener('change', saveAiFields);
    if (aiBaseInput) aiBaseInput.addEventListener('change', saveAiFields);
    if (aiModelInput) aiModelInput.addEventListener('change', saveAiFields);
    const aiSaveBtn = container.querySelector('#aiSaveBtn');
    if (aiSaveBtn) {
      aiSaveBtn.addEventListener('click', () => {
        saveAiFields();
        app.toast('已保存 AI 配置（API Key 仅存本机）');
      });
    }
    const aiTestBtn = container.querySelector('#aiTestBtn');
    if (aiTestBtn) {
      aiTestBtn.addEventListener('click', async () => {
        saveAiFields();
        try {
          app.toast('正在测试 AI 接口连通性…');
          const res = await window.Toolbox.AiParser.testConnection(app.state.settings);
          app.toast(`连接成功：${res.provider} (${res.model})`);
        } catch (err) {
          app.toast(err.message || '连接失败，请检查 API Key 或网络');
        }
      });
    }

    // GitHub 私有仓库自动云备份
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
      app.toast(e.target.checked ? '已开启数据变动自动备份到私有云' : '已关闭自动云备份');
    });

    container.querySelector('#cloudBackupNowBtn').addEventListener('click', async () => {
      saveCloudFields();
      try {
        app.toast('正在上传备份到私有云…');
        const res = await window.Toolbox.Cloud.uploadToGitHub(app, false);
        app.renderCurrent();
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
      if (!app.state.ignoreKeywords.includes(kw)) {
        app.state.ignoreKeywords.unshift(kw);
      }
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

    container.querySelector('#exportJsonBtn').addEventListener('click', async () => {
      const payload = await buildBackupPayload(app.state);
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pocket-toolbox-backup-${window.Toolbox.Storage.formatDateOffset(0)}.json`;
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
          const imgCount = await applyBackupPayload(parsed, app);
          app.toast(`备份已成功恢复！${imgCount > 0 ? `（含 ${imgCount} 张照片）` : ''}`);
        } catch (err) {
          app.toast('导入失败：JSON 文件格式不正确');
        }
      };
      reader.readAsText(file, 'utf-8');
    });

    container.querySelector('#resetDemoBtn').addEventListener('click', async () => {
      if (window.Toolbox.Images) await window.Toolbox.Images.clear();
      app.state = window.Toolbox.Storage.createDefaultData();
      app.saveAndRefresh();
      app.toast('已重置为演示数据');
    });

    container.querySelector('#clearAllBtn').addEventListener('click', async () => {
      if (!confirm('确定清空全部记账、归物本与缩略图数据吗？（建议先备份）')) return;
      if (window.Toolbox.Images) await window.Toolbox.Images.clear();
      app.state.transactions = [];
      app.state.assets = [];
      app.state.merchantMemory = {};
      app.saveAndRefresh();
      app.toast('已清空全部记录');
    });
  }

  window.Toolbox.Modules.settings = { render };
})();
