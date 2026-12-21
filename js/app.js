/* 口袋工具箱主控制器 */
(function () {
  const TB = window.Toolbox;

  const SIM_PRESETS = [
    {
      title: '瑞幸咖啡（已知商户）',
      sub: '微信支付 · 静默 0 操作直接入账',
      channel: 'wechat',
      amountText: '-¥19.00',
      amountColor: '#182230',
      text: '微信支付：付款金额19.00元，商户：瑞幸咖啡'
    },
    {
      title: '美团外卖（已知商户）',
      sub: '支付宝 · 命中关键词自动归到餐饮',
      channel: 'alipay',
      amountText: '-¥34.50',
      amountColor: '#182230',
      text: '支付宝：你有一笔支出34.50元，收款方：美团外卖'
    },
    {
      title: '张记水果店（陌生商户）',
      sub: '微信支付 · 进入待确认，确认一次就记住',
      channel: 'wechat',
      amountText: '-¥26.80',
      amountColor: '#D98218',
      text: '微信支付：向张记水果店付款26.80元'
    },
    {
      title: '索尼耳机旗舰店（大额消费）',
      sub: '支付宝 · 触发「纳入归物本」轻提示',
      channel: 'alipay',
      amountText: '-¥399.00',
      amountColor: '#4F52E6',
      text: '支付宝：你有一笔支出399.00元，收款方：索尼耳机旗舰店'
    },
    {
      title: '老王（个人转账）',
      sub: '微信支付 · 转账自动进待确认',
      channel: 'wechat',
      amountText: '-¥120.00',
      amountColor: '#D98218',
      text: '微信支付：向老王转账120.00元'
    },
    {
      title: '京东退款到账',
      sub: '支付宝 · 自动识别为退款冲减支出',
      channel: 'alipay',
      amountText: '+¥65.00',
      amountColor: '#0F9D7A',
      text: '京东退款到账65.00元'
    },
    {
      title: '支付宝优惠券/积分广告',
      sub: '广告过滤 · 命中忽略词自动丢弃',
      channel: 'alipay',
      amountText: '已忽略',
      amountColor: '#8A96A3',
      text: '支付宝：恭喜获得5元消费优惠券，积分已到账'
    }
  ];

  function esc(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const app = {
    state: TB.Storage.load(),
    route: 'home',
    _modalOpen: false,
    _ignoreNextPop: false,
    esc,

    setHeader(title, actionsHtml) {
      document.getElementById('headerTitle').textContent = title;
      document.getElementById('headerActions').innerHTML = actionsHtml || '';
    },

    setFab(opts) {
      const btn = document.getElementById('fabAddBtn');
      const frame = document.querySelector('.app-frame');
      if (!btn) return;
      if (!opts || typeof opts.onClick !== 'function') {
        btn.classList.add('hidden');
        btn.classList.remove('assets');
        btn.onclick = null;
        btn.innerHTML = '';
        if (frame) frame.classList.remove('has-fab');
        return;
      }
      btn.classList.remove('hidden');
      btn.classList.toggle('assets', opts.variant === 'assets');
      btn.setAttribute('title', opts.label || '添加');
      btn.setAttribute('aria-label', opts.label || '添加');
      btn.innerHTML = TB.icon('plus', 24);
      btn.onclick = opts.onClick;
      if (frame) frame.classList.add('has-fab');
    },

    navigate(route, opts) {
      const fromPop = Boolean(opts && opts.fromPop);
      const changed = route !== this.route;
      if (this._modalOpen && !fromPop) {
        this._hideModalDom();
      }
      this.route = route;
      if (changed && !fromPop && window.history && typeof window.history.pushState === 'function') {
        try {
          window.history.pushState({ ptRoute: route, ptModal: false }, '', `#${route}`);
        } catch (_) {}
      }
      this.renderTabBar();
      this.renderCurrent();
      const main = document.getElementById('appMain');
      if (main) main.scrollTop = 0;
    },

    getPinnedIds() {
      const validIds = new Set(TB.Registry.map((m) => m.id));
      const raw = Array.isArray(this.state.settings.pinnedTabs)
        ? this.state.settings.pinnedTabs
        : ['ledger'];
      return raw.filter((id, idx) => validIds.has(id) && raw.indexOf(id) === idx).slice(0, 3);
    },

    renderTabBar() {
      const bar = document.getElementById('tabBar');
      if (!bar) return;
      const pinnedIds = this.getPinnedIds();
      const pendingCount = this.state.transactions.filter((t) => t.status === 'pending').length;
      const isLedgerPinned = pinnedIds.includes('ledger');
      /* 归物本已并入无感记账，高亮时归属到 ledger */
      const activeAppRoute = this.route === 'assets' ? 'ledger' : this.route;

      const items = [
        {
          route: 'home',
          label: '工具箱',
          icon: 'grid',
          active: activeAppRoute === 'home' || (!pinnedIds.includes(activeAppRoute) && activeAppRoute !== 'settings'),
          badge: !isLedgerPinned && pendingCount > 0 ? pendingCount : 0
        },
        ...pinnedIds.map((id) => {
          const mod = TB.Registry.find((m) => m.id === id);
          return {
            route: mod.route,
            label: mod.shortName || mod.name,
            icon: mod.icon,
            active: activeAppRoute === mod.route,
            badge: mod.id === 'ledger' ? pendingCount : 0
          };
        }),
        {
          route: 'settings',
          label: '设置',
          icon: 'sliders',
          active: activeAppRoute === 'settings',
          badge: 0
        }
      ];

      bar.style.gridTemplateColumns = `repeat(${items.length}, 1fr)`;
      bar.innerHTML = items.map((item) => `
        <button class="tab-btn ${item.active ? 'active' : ''}" data-route="${esc(item.route)}" type="button">
          <span class="tab-icon">${TB.icon(item.icon, 20)}</span>
          <span class="tab-label">${esc(item.label)}</span>
          ${item.badge > 0 ? `<span class="tab-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
        </button>
      `).join('');

      bar.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => this.navigate(btn.getAttribute('data-route')));
      });
    },

    openTabBarModal() {
      const renderSheet = () => {
        const pinnedIds = this.getPinnedIds();
        const maxSlots = 3;

        const pinnedHtml = pinnedIds.length === 0
          ? '<div style="font-size:12px;color:var(--text-faint);padding:10px 0;">当前没有固定任何程序，底栏仅保留「工具箱」与「设置」。</div>'
          : pinnedIds.map((id, idx) => {
              const mod = TB.Registry.find((m) => m.id === id);
              return `
                <div class="bar-item-row">
                  <div class="bar-item-info">
                    <span class="bar-item-icon" style="background:${mod.bg};color:${mod.color};">${TB.icon(mod.icon, 16)}</span>
                    <div>
                      <div class="bar-item-name">${esc(mod.name)}</div>
                      <div class="bar-item-sub">底栏标签：${esc(mod.shortName || mod.name)}</div>
                    </div>
                  </div>
                  <div class="bar-item-actions">
                    <button class="icon-btn bar-mini-btn" type="button" data-bar-up="${esc(id)}" ${idx === 0 ? 'disabled' : ''} title="左移">←</button>
                    <button class="icon-btn bar-mini-btn" type="button" data-bar-down="${esc(id)}" ${idx === pinnedIds.length - 1 ? 'disabled' : ''} title="右移">→</button>
                    <button class="btn btn-sm btn-danger" type="button" data-bar-remove="${esc(id)}">移除</button>
                  </div>
                </div>
              `;
            }).join('');

        const unpinned = TB.Registry.filter((m) => !pinnedIds.includes(m.id));
        const unpinnedHtml = unpinned.length === 0
          ? '<div style="font-size:12px;color:var(--text-faint);padding:6px 0;">全部程序都已加入底栏。</div>'
          : unpinned.map((mod) => `
              <div class="bar-item-row">
                <div class="bar-item-info">
                  <span class="bar-item-icon" style="background:${mod.bg};color:${mod.color};">${TB.icon(mod.icon, 16)}</span>
                  <div>
                    <div class="bar-item-name">${esc(mod.name)}</div>
                    <div class="bar-item-sub">${esc(mod.desc)}</div>
                  </div>
                </div>
                <button class="btn btn-sm btn-soft" type="button" data-bar-add="${esc(mod.id)}" ${pinnedIds.length >= maxSlots ? 'disabled' : ''}>添加</button>
              </div>
            `).join('');

        this.openModal(`
          <div class="modal-head">
            <span class="modal-title">自定义底栏程序</span>
            <button class="icon-btn" type="button" data-close-modal>✕</button>
          </div>
          <div style="font-size:12px;color:var(--text-faint);margin-bottom:12px;">
            左侧「工具箱」与右侧「设置」固定保留，中间可自由放入 <strong>0～${maxSlots} 个</strong>常用程序。
          </div>
          <div class="bar-section-label">已固定在底栏（${pinnedIds.length}/${maxSlots}）</div>
          ${pinnedHtml}
          <div class="bar-section-label" style="margin-top:14px;">可添加的程序</div>
          ${unpinnedHtml}
          <div class="modal-footer">
            <button class="btn btn-primary" type="button" data-close-modal>完成</button>
          </div>
        `);

        const sheet = document.getElementById('modalSheet');
        sheet.querySelectorAll('[data-bar-remove]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-bar-remove');
            this.state.settings.pinnedTabs = this.getPinnedIds().filter((x) => x !== id);
            this.saveAndRefresh();
            renderSheet();
          });
        });
        sheet.querySelectorAll('[data-bar-add]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-bar-add');
            const next = this.getPinnedIds();
            if (next.length >= maxSlots) {
              this.toast(`中间最多固定 ${maxSlots} 个程序，先移除一个吧`);
              return;
            }
            next.push(id);
            this.state.settings.pinnedTabs = next;
            this.saveAndRefresh();
            renderSheet();
          });
        });
        sheet.querySelectorAll('[data-bar-up]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-bar-up');
            const next = this.getPinnedIds();
            const i = next.indexOf(id);
            if (i > 0) {
              [next[i - 1], next[i]] = [next[i], next[i - 1]];
              this.state.settings.pinnedTabs = next;
              this.saveAndRefresh();
              renderSheet();
            }
          });
        });
        sheet.querySelectorAll('[data-bar-down]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-bar-down');
            const next = this.getPinnedIds();
            const i = next.indexOf(id);
            if (i >= 0 && i < next.length - 1) {
              [next[i], next[i + 1]] = [next[i + 1], next[i]];
              this.state.settings.pinnedTabs = next;
              this.saveAndRefresh();
              renderSheet();
            }
          });
        });
      };

      renderSheet();
    },

    renderCurrent() {
      const main = document.getElementById('appMain');
      const mod = TB.Modules[this.route] || TB.Modules.home;
      this.setFab(null);
      mod.render(main, this);
      this.updateBadges();
    },

    updateBadges() {
      this.renderTabBar();
    },

    saveAndRefresh(rerender = true, skipCloud = false) {
      TB.Storage.save(this.state);
      this.updateBadges();
      if (rerender) this.renderCurrent();
      if (!skipCloud && TB.Cloud && typeof TB.Cloud.scheduleAutoBackup === 'function') {
        TB.Cloud.scheduleAutoBackup(this);
      }
    },

    _hideModalDom() {
      this._modalOpen = false;
      document.getElementById('modalBackdrop').classList.add('hidden');
      document.getElementById('modalSheet').innerHTML = '';
    },

    openModal(html) {
      const backdrop = document.getElementById('modalBackdrop');
      const sheet = document.getElementById('modalSheet');
      sheet.innerHTML = html;
      backdrop.classList.remove('hidden');
      if (!this._modalOpen && window.history && typeof window.history.pushState === 'function') {
        try {
          window.history.pushState({ ptRoute: this.route, ptModal: true }, '', `#${this.route}/modal`);
        } catch (_) {}
      }
      this._modalOpen = true;
      sheet.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => this.closeModal());
      });
    },

    closeModal(fromPop) {
      const wasOpen = this._modalOpen;
      this._hideModalDom();
      if (!fromPop && wasOpen && window.history && window.history.state && window.history.state.ptModal) {
        this._ignoreNextPop = true;
        try {
          window.history.back();
        } catch (_) {
          this._ignoreNextPop = false;
        }
      }
    },

    toast(message, actionLabel, onAction) {
      const box = document.getElementById('toastContainer');
      const el = document.createElement('div');
      el.className = 'toast';
      el.innerHTML = `
        <span>${esc(message)}</span>
        ${actionLabel ? `<button class="toast-action" type="button">${esc(actionLabel)}</button>` : ''}
      `;

      let dismissed = false;
      const dismiss = () => {
        if (dismissed || !el.parentNode) return;
        dismissed = true;
        clearTimeout(timer);
        el.classList.add('leaving');
        const removeNow = () => {
          if (el.parentNode) el.remove();
        };
      el.addEventListener('animationend', (e) => {
          if (e.animationName === 'toastOut') removeNow();
        });
        // 兜底：防止极少数情况未触发 animationend
        setTimeout(removeNow, 380);
      };

      if (actionLabel && typeof onAction === 'function') {
        el.querySelector('.toast-action').addEventListener('click', () => {
          onAction();
          dismiss();
        });
      }

      // 最多同时保留 2 条，避免连点时堆叠过长
      const activeToasts = Array.from(box.querySelectorAll('.toast:not(.leaving)'));
      if (activeToasts.length >= 2 && typeof activeToasts[0]._dismiss === 'function') {
        activeToasts[0]._dismiss();
      }

      el._dismiss = dismiss;
      box.appendChild(el);
      const timer = setTimeout(dismiss, actionLabel ? 3200 : 1200);
    },

    openSimPanel() {
      const panel = document.getElementById('simPanel');
      if (window.innerWidth <= 820) {
        panel.classList.add('open');
      } else {
        panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        panel.style.boxShadow = '0 0 0 3px rgba(15, 157, 122, 0.35), 0 20px 44px rgba(15, 25, 38, 0.12)';
        setTimeout(() => { panel.style.boxShadow = ''; }, 900);
      }
    },

    appendSimLog(text, resultLabel, color) {
      const log = document.getElementById('simLog');
      if (!log) return;
      const empty = log.querySelector('.sim-log-empty');
      if (empty) empty.remove();
      const time = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const item = document.createElement('div');
      item.className = 'sim-log-item';
      item.innerHTML = `
        <div style="display:flex;justify-content:space-between;gap:6px;">
          <strong style="color:${color};">${esc(resultLabel)}</strong>
          <span style="color:var(--text-faint);">${time}</span>
        </div>
        <div style="color:var(--text-sub);margin-top:2px;">${esc(text)}</div>
      `;
      log.prepend(item);
    },

    applyTheme() {
      const mode = this.state.settings.themeMode || 'auto';
      const root = document.documentElement;
      if (mode === 'light' || mode === 'dark') {
        root.setAttribute('data-theme', mode);
      } else {
        root.removeAttribute('data-theme');
      }
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) {
        const isDark = mode === 'dark' || (mode === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
        meta.setAttribute('content', isDark ? '#141B24' : '#0F9D7A');
      }
    },

    handleIncomingNotification(payload) {
      // 1. 先拦截广告 / 积分 / 账单预告等非真实付款通知
      const ignoreRes = TB.Rules.shouldIgnoreNotification(payload.rawText, this.state);
      if (ignoreRes.ignored) {
        this.appendSimLog(payload.rawText, `已自动忽略 · 命中词「${ignoreRes.keyword}」`, '#8A96A3');
        this.toast(`已过滤非付款通知（含「${ignoreRes.keyword}」）`);
        return;
      }

      const parsed = TB.Rules.parseNotification(payload.rawText, payload.channelHint);
      if (!parsed) {
        this.toast('未识别出有效金额，试试包含“付款 28.50 元”等文字');
        this.appendSimLog(payload.rawText, '解析失败', '#D94B4B');
        return;
      }

      const nowMs = Date.now();
      const dupWindow = Number(this.state.settings.dedupWindowSec || 30);
      const dup = TB.Rules.isDuplicateRecent(
        { type: parsed.type, amount: parsed.amount, merchant: parsed.merchant, channel: parsed.channel, createdAt: nowMs },
        this.state.transactions,
        dupWindow
      );

      const cls = TB.Rules.classify(parsed, this.state);
      const notifyEnabled = this.state.settings.notifyOnAutoRecord !== false;
      const genericMerchants = new Set(['微信支付', '支付宝支出', '银行卡支出', '未知商户', '微信红包', '支付宝红包', '微信转账', '支付宝转账']);
      const mask = (t) => (TB.Cloud && TB.Cloud.maskSensitive ? TB.Cloud.maskSensitive(t) : String(t || '').slice(0, 260));
      const devInfo = TB.Bridge.getDeviceProfile ? TB.Bridge.getDeviceProfile() : {};
      const makeTrace = (stepName) => ({
        rawText: mask(payload.rawText),
        channelHint: payload.channelHint || '',
        shellVersion: devInfo.shellVersion || (TB.Bridge.isAndroidShell() ? 'unknown' : 'web'),
        moduleVersion: (this.state && this.state.moduleVersion) || '2.7.0',
        initial: {
          type: parsed.type,
          amount: parsed.amount,
          merchant: parsed.merchant,
          shopName: parsed.shopName || parsed.merchant,
          shopItem: parsed.shopItem || parsed.note || '',
          ruleId: parsed.ruleId || '',
          confidence: Number(parsed.confidence || 0),
          confidenceLevel: parsed.confidenceLevel || '',
          note: parsed.note || '',
          category: cls.category,
          creditAccount: parsed.creditAccount || '',
          installments: Number(parsed.installments || 0),
          feeTotal: parsed.feeTotal !== null && parsed.feeTotal !== undefined ? Number(parsed.feeTotal) : null,
          isRepayment: Boolean(parsed.isRepayment)
        },
        classifyReason: cls.reason || '',
        events: [{
          at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          step: stepName,
          detail: mask(`${parsed.channel} | rule=${parsed.ruleId || 'generic'} | conf=${parsed.confidence || 0} | ${parsed.merchant} ¥${parsed.amount.toFixed(2)} | ${cls.reason || ''}`)
        }]
      });
      const pushTrace = (txObj, stepName, detailStr) => {
        if (!txObj.debugTrace) {
          txObj.debugTrace = { rawText: '', channelHint: txObj.channel || '', events: [] };
        }
        if (!Array.isArray(txObj.debugTrace.events)) txObj.debugTrace.events = [];
        txObj.debugTrace.events.push({
          at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          step: stepName,
          detail: mask(detailStr)
        });
        if (txObj.debugTrace.events.length > 12) {
          txObj.debugTrace.events = txObj.debugTrace.events.slice(-12);
        }
      };

      if (dup) {
        // 智能补全合并：同金额跨渠道（如微信+银行短信）或模糊名 -> 保留最完整的商户、备注、花呗/白条负债、分期与利息！
        const dupHasNoNote = !dup.note || dup.note === '待确认分类';
        const canUpgradeMerchant = genericMerchants.has(dup.merchant) && !genericMerchants.has(parsed.merchant);
        const canUpgradeNote = Boolean(parsed.note) && dupHasNoNote;
        const canUpgradeCredit = Boolean(parsed.creditAccount && !dup.creditAccount)
          || Boolean(parsed.installments >= 2 && !dup.installments)
          || Boolean(parsed.feeTotal !== null && (dup.feeTotal === null || dup.feeTotal === undefined));
        if (canUpgradeMerchant || canUpgradeNote || canUpgradeCredit) {
          if (canUpgradeMerchant) dup.merchant = parsed.merchant;
          if (parsed.note) dup.note = parsed.note;
          else if (canUpgradeMerchant && !cls.matched) dup.note = cls.reason;
          if (parsed.creditAccount && !dup.creditAccount) dup.creditAccount = parsed.creditAccount;
          if (parsed.installments >= 2 && !dup.installments) dup.installments = parsed.installments;
          if (parsed.perPeriod > 0 && !dup.perPeriod) dup.perPeriod = parsed.perPeriod;
          if (parsed.feeTotal !== null && (dup.feeTotal === null || dup.feeTotal === undefined)) {
            dup.feeTotal = parsed.feeTotal;
            dup.isInterestFree = Boolean(parsed.isInterestFree);
          }
          const reCls = TB.Rules.classify(
            { type: dup.type, merchant: dup.merchant, rawText: `${dup.merchant} ${dup.note || ''}` },
            this.state
          );
          if (reCls.matched || canUpgradeMerchant) dup.category = reCls.category;
          if (this.state.settings.silentAutoRecord && reCls.matched) {
            dup.status = 'confirmed';
          }
          pushTrace(dup, '智能补全合并', `新输入: ${payload.rawText} -> ${dup.merchant} / ${dup.note || ''}`);
          this.saveAndRefresh();
          const mergedCat = TB.Storage.getExpenseCategory(dup.category);
          const displayLabel = dup.note && dup.note !== '待确认分类' ? `${dup.merchant} · ${dup.note}` : dup.merchant;
          this.appendSimLog(payload.rawText, `已智能补全 · ${displayLabel} ¥${dup.amount.toFixed(2)}（${mergedCat.name}）`, '#0F9D7A');
          this.toast(`已补全账单：${displayLabel} ¥${dup.amount.toFixed(2)} → ${mergedCat.name}`);
          if (notifyEnabled) {
            TB.Bridge.showBookedNotification(
              `已补全账单 · ¥${dup.amount.toFixed(2)}`,
              `${displayLabel}（${mergedCat.name}）`
            );
          }
          return;
        }

        const dupAction = this.state.settings.dupAction || 'confirm';
        if (dupAction === 'skip') {
          this.appendSimLog(payload.rawText, `已防重跳过 · ${dupWindow}秒内已有同额记录`, '#64748B');
          this.toast(`已跳过重复通知：${parsed.merchant} ¥${parsed.amount.toFixed(2)}`);
          return;
        }
        // 默认：不直接吞掉，放入「待确认」并标注「疑似重复」，由用户决定是否记账
        const dupTx = {
          id: TB.Storage.uid('tx'),
          type: parsed.type,
          amount: parsed.amount,
          merchant: parsed.merchant,
          note: `疑似重复（${dupWindow}秒内已有同额记录）`,
          category: cls.category,
          channel: parsed.channel,
          source: 'auto',
          status: 'pending',
          possibleDup: true,
          datetime: parsed.datetime,
          createdAt: nowMs,
          linkedAssetId: null
        };
        this.state.transactions.unshift(dupTx);
        this.saveAndRefresh();
        TB.Bridge.vibrate(20);
        this.appendSimLog(payload.rawText, `疑似重复 · 已放入待确认（不计入支出）`, '#D98218');
        if (notifyEnabled) {
          TB.Bridge.showBookedNotification(
            `疑似重复 · ¥${dupTx.amount.toFixed(2)}`,
            `${dupTx.merchant} · 点开选择「仍要记账」或「忽略」`
          );
        }
        this.toast(
          `疑似重复：${dupTx.merchant} ¥${dupTx.amount.toFixed(2)}`,
          '仍要记账',
          () => {
            dupTx.possibleDup = false;
            dupTx.status = 'confirmed';
            dupTx.note = '';
            this.saveAndRefresh();
            this.toast(`已保留记账：¥${dupTx.amount.toFixed(2)}`);
          }
        );
        return;
      }

      const burstSec = Number(this.state.settings.autoMergeBurstSec != null ? this.state.settings.autoMergeBurstSec : 5);
      // 同渠道 ≤ 5 秒连续两笔【不同金额】真实扣款（典型场景：淘宝闪购买券 + 运费同时扣款），无损自动合二为一！
      if (burstSec > 0 && parsed.type === 'expense' && !parsed.isRepayment) {
        const burstTarget = this.state.transactions.find((t) => {
          if (t.type !== 'expense' || t.possibleDup || t.isRepayment) return false;
          if (t.channel !== parsed.channel) return false;
          if (Math.abs(Number(t.amount || 0) - parsed.amount) <= 0.001) return false;
          const ts = Number(t.createdAt || 0);
          return ts > 0 && Math.abs(nowMs - ts) <= burstSec * 1000;
        });
        if (burstTarget) {
          const prevSnap = Object.assign({}, burstTarget);
          const partA = Array.isArray(burstTarget.mergedParts) && burstTarget.mergedParts.length > 0
            ? burstTarget.mergedParts
            : [{
                id: burstTarget.id,
                type: burstTarget.type,
                amount: Number(burstTarget.amount),
                merchant: burstTarget.merchant,
                note: burstTarget.note || '',
                category: burstTarget.category,
                channel: burstTarget.channel,
                source: burstTarget.source || 'auto',
                status: burstTarget.status || 'confirmed',
                datetime: burstTarget.datetime,
                createdAt: burstTarget.createdAt
              }];
          const partB = {
            id: TB.Storage.uid('tx'),
            type: parsed.type,
            amount: parsed.amount,
            merchant: parsed.merchant,
            note: parsed.note || '',
            category: cls.category,
            channel: parsed.channel,
            source: 'auto',
            status: this.state.settings.silentAutoRecord && cls.matched ? 'confirmed' : 'pending',
            datetime: parsed.datetime,
            createdAt: nowMs
          };
          const allParts = [...partA, partB];
          const sumAmt = Math.round(allParts.reduce((s, p) => s + Number(p.amount || 0), 0) * 100) / 100;
          // 优先保留金额更大 / 非通用名的商户与分类（如保留“奶茶券 ¥15.x”为主名，不让“运费 ¥2.x”盖过主订单）
          const bestPart = [...allParts].sort((a, b) => {
            const aGen = genericMerchants.has(a.merchant) ? 0 : 1;
            const bGen = genericMerchants.has(b.merchant) ? 0 : 1;
            if (aGen !== bGen) return bGen - aGen;
            return Number(b.amount || 0) - Number(a.amount || 0);
          })[0];
          const detailNote = allParts.map((p) => {
            const label = p.note && p.note !== '待确认分类' ? p.note : p.merchant;
            return `${label} ¥${Number(p.amount).toFixed(2)}`;
          }).join(' + ');

          burstTarget.amount = sumAmt;
          burstTarget.merchant = bestPart.merchant;
          burstTarget.category = bestPart.category;
          burstTarget.note = detailNote;
          burstTarget.mergedParts = allParts;
          burstTarget.createdAt = nowMs;
          if (!burstTarget.creditAccount && parsed.creditAccount) burstTarget.creditAccount = parsed.creditAccount;
          pushTrace(burstTarget, '同秒连扣合并', `+ ${parsed.merchant} ¥${parsed.amount.toFixed(2)} (raw: ${payload.rawText}) -> 合计 ¥${sumAmt.toFixed(2)}`);
          this.saveAndRefresh();
          TB.Bridge.vibrate(25);
          const mergedCat = TB.Storage.getExpenseCategory(burstTarget.category);
          this.appendSimLog(payload.rawText, `已自动合并连扣 · ${burstTarget.merchant} ¥${sumAmt.toFixed(2)}（${detailNote}）`, '#0F9D7A');
          if (notifyEnabled) {
            TB.Bridge.showBookedNotification(
              `已自动合并 · ¥${sumAmt.toFixed(2)}`,
              `${burstTarget.merchant} · ${detailNote}`
            );
          }
          this.toast(
            `已自动合并：${burstTarget.merchant} ¥${sumAmt.toFixed(2)}`,
            '拆回两笔',
            () => {
              Object.assign(burstTarget, prevSnap);
              if (!prevSnap.mergedParts) delete burstTarget.mergedParts;
              this.state.transactions.unshift(partB);
              this.saveAndRefresh();
              this.toast('已拆回原始两笔账单');
            }
          );
          return;
        }
      }

      const shouldConfirmSilently = this.state.settings.silentAutoRecord && cls.matched;
      const newTx = {
        id: TB.Storage.uid('tx'),
        type: parsed.type,
        amount: parsed.amount,
        merchant: parsed.merchant,
        shopName: parsed.shopName || parsed.merchant,
        shopItem: parsed.shopItem || parsed.note || '',
        note: parsed.note || (cls.matched ? '' : cls.reason),
        category: cls.category,
        channel: parsed.channel,
        ruleId: parsed.ruleId || '',
        confidence: Number(parsed.confidence || 0),
        confidenceLevel: parsed.confidenceLevel || '',
        aiEnhanced: false,
        creditAccount: parsed.creditAccount || '',
        isRepayment: Boolean(parsed.isRepayment),
        installments: Number(parsed.installments || 0),
        perPeriod: Number(parsed.perPeriod || 0),
        feeTotal: parsed.feeTotal !== null && parsed.feeTotal !== undefined ? Number(parsed.feeTotal) : null,
        isInterestFree: Boolean(parsed.isInterestFree),
        source: 'auto',
        status: shouldConfirmSilently ? 'confirmed' : 'pending',
        datetime: parsed.datetime,
        createdAt: nowMs,
        ledgerId: (this.state.settings.activeLedgerId && this.state.settings.activeLedgerId !== 'all')
          ? this.state.settings.activeLedgerId
          : 'default',
        linkedAssetId: null,
        debugTrace: makeTrace(shouldConfirmSilently ? '静默入账' : '待确认入账')
      };

      this.state.transactions.unshift(newTx);
      this.saveAndRefresh();
      TB.Bridge.vibrate(20);

      // 双引擎兜底：仅当开启 AI、允许自动兜底、且本地识别置信度低 (< 0.65) 时异步调用纯文本 AI 精修
      if (
        TB.AiParser
        && TB.AiParser.isConfigured(this.state.settings)
        && this.state.settings.aiAutoFallback !== false
        && Number(newTx.confidence || 0) < 0.65
        && !newTx.isRepayment
      ) {
        const snapshotRaw = payload.rawText;
        TB.AiParser.parseText(snapshotRaw, this.state, { channel: parsed.channel, amount: parsed.amount })
          .then((aiRes) => {
            if (!aiRes || (!aiRes.shopName && !aiRes.shopItem)) return;
            if (aiRes.confidence <= Number(newTx.confidence || 0)) return;
            if (aiRes.shopName) {
              newTx.shopName = aiRes.shopName;
              newTx.merchant = aiRes.shopName;
            }
            if (aiRes.shopItem) {
              newTx.shopItem = aiRes.shopItem;
              newTx.note = aiRes.shopItem;
            }
            if (aiRes.category && aiRes.category !== 'other') newTx.category = aiRes.category;
            if (aiRes.creditAccount && !newTx.creditAccount) newTx.creditAccount = aiRes.creditAccount;
            if (aiRes.installments >= 2 && !newTx.installments) newTx.installments = aiRes.installments;
            if (aiRes.feeTotal !== null && (newTx.feeTotal === null || newTx.feeTotal === undefined)) {
              newTx.feeTotal = aiRes.feeTotal;
              newTx.isInterestFree = Boolean(aiRes.isInterestFree);
            }
            newTx.confidence = aiRes.confidence;
            newTx.confidenceLevel = aiRes.confidenceLevel;
            newTx.aiEnhanced = true;
            pushTrace(newTx, 'AI文本兜底', `${newTx.shopName || ''} · ${newTx.shopItem || ''} (conf=${aiRes.confidence})`);
            this.saveAndRefresh();
            this.toast(`AI 已精修：${newTx.merchant}${newTx.note ? ` · ${newTx.note}` : ''}`);
          })
          .catch(() => {});
      }

      const cat = TB.Storage.getExpenseCategory(newTx.category);
      const txDisplayName = parsed.note ? `${newTx.merchant} · ${parsed.note}` : newTx.merchant;
      const isBigExpense = newTx.type === 'expense'
        && this.state.settings.promptAssetEnabled
        && newTx.amount >= Number(this.state.settings.assetThreshold || 100);

      // 在系统顶部弹轻量横幅，用户还在滴滴/微信/支付宝里也能确认已记上
      if (notifyEnabled) {
        const prefix = newTx.type === 'income' ? '+' : newTx.type === 'refund' ? '退款 +' : '';
        const titleStr = shouldConfirmSilently
          ? `已自动记账 · ${prefix}¥${newTx.amount.toFixed(2)}`
          : `待确认记账 · ${prefix}¥${newTx.amount.toFixed(2)}`;
        const bodyStr = shouldConfirmSilently
          ? `${txDisplayName}（${cat.name}）`
          : `${txDisplayName} · 点此确认分类`;
        TB.Bridge.showBookedNotification(titleStr, bodyStr);
      }

      if (shouldConfirmSilently) {
        this.appendSimLog(payload.rawText, `静默入账 · ${txDisplayName} ¥${newTx.amount.toFixed(2)}（${cat.name}）`, '#0F9D7A');
        if (isBigExpense) {
          this.toast(
            `已自动记下 ¥${newTx.amount.toFixed(2)}（${txDisplayName}），要纳入归物本算日均成本吗？`,
            '纳入归物本',
            () => TB.Modules.assets.openAssetModalFromTx(this, newTx)
          );
        } else {
          this.toast(`静默入账：${txDisplayName} ¥${newTx.amount.toFixed(2)} → ${cat.name}`);
        }
      } else {
        this.appendSimLog(payload.rawText, `已进入待确认 · ${txDisplayName} ¥${newTx.amount.toFixed(2)}（${cls.reason}）`, '#D98218');
        this.toast(
          `待确认：${txDisplayName} ¥${newTx.amount.toFixed(2)}`,
          isBigExpense ? '纳入归物本' : '去确认',
          () => {
            if (isBigExpense) {
              TB.Modules.assets.openAssetModalFromTx(this, newTx);
            } else {
              TB.Modules.ledger.setSubTab('pending');
              this.navigate('ledger');
            }
          }
        );
      }
    },

    handleEnrichTransaction(payload) {
      const amt = Number(payload && payload.amount);
      if (!Number.isFinite(amt) || amt <= 0) return;
      const inMerchant = String(payload.merchant || '').trim();
      const inNote = String(payload.note || '').trim();
      const inCreditMeta = String(payload.creditMeta || '').trim();
      const source = String(payload.source || '');
      if (!inMerchant && !inNote && !inCreditMeta) return;
      const metaParsed = inCreditMeta ? TB.Rules.parseNotification(`已支付 ¥${amt.toFixed(2)}${inCreditMeta}`, payload.channel || '') : null;

      const channel = payload.channel || '';
      const nowMs = Date.now();
      const maxAgeMs = 21 * 86400000;
      const vagueNames = new Set(['微信支付', '支付宝支出', '未知商户', '拼多多平台商户', '淘宝平台商户', '京东平台商户']);
      const placeholderNotes = new Set(['', '待确认分类', '先用后付', '自动扣款', '免密扣款']);
      const isPlaceholderNote = (n) => placeholderNotes.has(String(n || '').trim());

      const candidates = this.state.transactions.filter((t) => {
        if (t.type !== 'expense' || t.possibleDup) return false;
        if (Math.abs(Number(t.amount || 0) - amt) > 0.005) return false;
        if (channel && t.channel && t.channel !== channel) return false;
        const ts = Number(t.createdAt || new Date(String(t.datetime || '').replace(' ', 'T')).getTime() || 0);
        if (ts > 0 && (nowMs - ts) > maxAgeMs) return false;
        const curM = String(t.merchant || '').trim();
        const isVagueMerchant = vagueNames.has(curM);
        // 安全保护：来自电商订单屏的“事后回填”只补全仍为模糊名或同一平台的账单，绝不误覆盖无关商户（如瑞幸/大米先生）
        if (source === 'order_screen' && !isVagueMerchant && curM !== inMerchant) return false;
        const lacksNote = isPlaceholderNote(t.note);
        const missingCredit = Boolean(metaParsed && ((metaParsed.creditAccount && !t.creditAccount) || (metaParsed.installments >= 2 && !t.installments) || (metaParsed.feeTotal !== null && (t.feeTotal === null || t.feeTotal === undefined))));
        return isVagueMerchant || lacksNote || missingCredit;
      });
      if (candidates.length === 0) {
        // 分享/选图手动识别时，若没有可补全的历史同额账单，则自动新建一笔（防重不丢单）
        if (payload.fallbackCreate) {
          const ch = channel === 'alipay' ? 'alipay' : 'wechat';
          const chName = ch === 'alipay' ? '支付宝' : '微信支付';
          const mName = inMerchant || chName;
          const raw = inNote
            ? `${chName}：已支付 ¥${amt.toFixed(2)}，商户：${mName}，商品：${inNote}`
            : `${chName}：已支付 ¥${amt.toFixed(2)}，商户：${mName}`;
          this.handleIncomingNotification({ rawText: raw, channelHint: ch });
        }
        return;
      }

      // 优先补全商户名仍为“微信支付/支付宝支出”的最近一笔
      candidates.sort((a, b) => {
        const aVague = vagueNames.has(String(a.merchant || '').trim()) ? 1 : 0;
        const bVague = vagueNames.has(String(b.merchant || '').trim()) ? 1 : 0;
        if (aVague !== bVague) return bVague - aVague;
        return String(b.datetime || '').localeCompare(String(a.datetime || ''));
      });

      const target = candidates[0];
      let changed = false;
      if (inMerchant && vagueNames.has(String(target.merchant || '').trim()) && target.merchant !== inMerchant) {
        target.merchant = inMerchant;
        changed = true;
      }
      if (inNote && isPlaceholderNote(target.note) && target.note !== inNote) {
        // 避免用 “先用后付” 覆盖掉已经存在的更具体备注
        if (!placeholderNotes.has(inNote) || !String(target.note || '').trim() || target.note === '待确认分类') {
          target.note = inNote;
          changed = true;
        }
      }
      if (metaParsed) {
        if (metaParsed.creditAccount && !target.creditAccount) { target.creditAccount = metaParsed.creditAccount; changed = true; }
        if (metaParsed.installments >= 2 && !target.installments) { target.installments = metaParsed.installments; changed = true; }
        if (metaParsed.perPeriod > 0 && !target.perPeriod) { target.perPeriod = metaParsed.perPeriod; changed = true; }
        if (metaParsed.feeTotal !== null && (target.feeTotal === null || target.feeTotal === undefined)) {
          target.feeTotal = metaParsed.feeTotal;
          target.isInterestFree = Boolean(metaParsed.isInterestFree);
          changed = true;
        }
      }
      if (!changed) return;

      const reCls = TB.Rules.classify(
        { type: target.type, merchant: target.merchant, rawText: `${target.merchant} ${target.note || ''}` },
        this.state
      );
      if (reCls.matched) {
        target.category = reCls.category;
        if (this.state.settings.silentAutoRecord && target.status === 'pending') {
          target.status = 'confirmed';
        }
      }
      if (!target.debugTrace) target.debugTrace = { rawText: '', channelHint: target.channel || '', events: [] };
      if (!Array.isArray(target.debugTrace.events)) target.debugTrace.events = [];
      target.debugTrace.events.push({
        at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        step: `回填(${source || 'enrich'})`,
        detail: (TB.Cloud && TB.Cloud.maskSensitive ? TB.Cloud.maskSensitive : String)(`merchant=${inMerchant} note=${inNote} meta=${inCreditMeta}`)
      });
      this.saveAndRefresh();
      const label = target.note && target.note !== '待确认分类' ? `${target.merchant} · ${target.note}` : target.merchant;
      this.toast(`已自动补全：${label}`);
    }
  };

  function initStaticIcons() {
    document.querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = TB.icon(el.getAttribute('data-icon'), 20);
    });
  }

  function initSimulator() {
    const presetContainer = document.getElementById('simPresets');
    presetContainer.innerHTML = SIM_PRESETS.map((p, idx) => `
      <button class="sim-preset-btn" type="button" data-preset-idx="${idx}">
        <div>
          <div class="sim-preset-title">${esc(p.title)}</div>
          <div class="sim-preset-sub">${esc(p.sub)}</div>
        </div>
        <span class="sim-preset-amt" style="color:${p.amountColor};">${esc(p.amountText)}</span>
      </button>
    `).join('');

    presetContainer.querySelectorAll('[data-preset-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = SIM_PRESETS[Number(btn.getAttribute('data-preset-idx'))];
        if (!p) return;
        TB.Bridge.emitNotification(p.text, p.channel);
        if (window.innerWidth <= 820) {
          document.getElementById('simPanel').classList.remove('open');
        }
      });
    });

    document.getElementById('simSendRawBtn').addEventListener('click', () => {
      const textarea = document.getElementById('simRawText');
      const text = textarea.value.trim();
      if (!text) {
        app.toast('先输入一条模拟通知文本');
        return;
      }
      const checked = document.querySelector('input[name="simChannel"]:checked');
      TB.Bridge.emitNotification(text, checked ? checked.value : 'wechat');
      if (window.innerWidth <= 820) {
        document.getElementById('simPanel').classList.remove('open');
      }
    });

    document.getElementById('fabSim').addEventListener('click', () => {
      document.getElementById('simPanel').classList.toggle('open');
    });

    document.getElementById('simCloseBtn').addEventListener('click', () => {
      document.getElementById('simPanel').classList.remove('open');
    });
  }

  function init() {
    app.applyTheme();
    if (window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq && mq.addEventListener) {
        mq.addEventListener('change', () => {
          if ((app.state.settings.themeMode || 'auto') === 'auto') app.applyTheme();
        });
      }
    }
    initStaticIcons();

    const envBadge = document.getElementById('envBadge');
    const fabSim = document.getElementById('fabSim');
    if (TB.Bridge.isAndroidShell()) {
      if (envBadge) envBadge.classList.add('hidden');
      if (fabSim) fabSim.classList.add('hidden');
    } else if (location.protocol === 'file:') {
      if (envBadge) envBadge.textContent = '本地预览';
    } else {
      if (envBadge) envBadge.textContent = 'PWA 就绪';
    }

    document.getElementById('modalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modalBackdrop') app.closeModal();
    });

    // 适配手机右边缘左滑 / 系统返回键：先关弹层 -> 返回上一页面 -> 回到工具箱首页 -> 退出
    if (window.history && typeof window.history.replaceState === 'function') {
      try {
        window.history.replaceState({ ptRoute: app.route, ptModal: false }, '', `#${app.route}`);
      } catch (_) {}
    }
    window.addEventListener('popstate', (e) => {
      if (app._ignoreNextPop) {
        app._ignoreNextPop = false;
        return;
      }
      if (app._modalOpen) {
        app.closeModal(true);
        return;
      }
      const nextRoute = e.state && e.state.ptRoute;
      if (nextRoute) {
        app.navigate(nextRoute, { fromPop: true });
      } else if (app.route !== 'home') {
        app.navigate('home', { fromPop: true });
      }
    });

    TB.Bridge.onPaymentNotification((payload) => app.handleIncomingNotification(payload));
    TB.Bridge.onTransactionEnrich((payload) => app.handleEnrichTransaction(payload));
    TB.Bridge.onAdSkipped((payload) => {
      const cfg = app.state.adSkip;
      if (TB.Modules.adskip && TB.Modules.adskip.ensureToday) {
        TB.Modules.adskip.ensureToday(cfg);
      }
      cfg.totalSkipped = Number(cfg.totalSkipped || 0) + 1;
      cfg.todaySkipped = Number(cfg.todaySkipped || 0) + 1;
      cfg.logs = Array.isArray(cfg.logs) ? cfg.logs : [];
      cfg.logs.unshift({
        appName: payload.appName,
        matchedText: payload.matchedText,
        simulated: payload.simulated,
        time: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      });
      if (cfg.logs.length > 30) cfg.logs = cfg.logs.slice(0, 30);
      app.saveAndRefresh();
      app.toast(`${payload.simulated ? '模拟跳过' : '已跳过'}：${payload.appName}（${payload.matchedText}）`);
    });
    initSimulator();
    if (TB.Bridge && typeof TB.Bridge.syncAdSkipConfig === 'function' && app.state.adSkip) {
      TB.Bridge.syncAdSkipConfig(app.state.adSkip);
    }
    if (TB.Modules.ledger && typeof TB.Modules.ledger.runRecurringBills === 'function') {
      const recAdded = TB.Modules.ledger.runRecurringBills(app);
      if (recAdded > 0) app.toast(`已自动生成 ${recAdded} 笔本月周期账单`);
    }
    app.renderCurrent();

    // 仅在 http(s) localhost 或 HTTPS 站点下注册 Service Worker，避免双击 file:// 时报错
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  window.Toolbox.App = app;
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
