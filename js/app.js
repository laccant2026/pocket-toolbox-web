/* 轻匣主控制器 */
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
      sub: '支付宝 · 触发「纳入惜物」轻提示',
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

  // 独立于账本和云备份。只存固定判断、随机编号和结构化统计。
  const diagKey = 'ptRecognitionJournal3';
  function activeExtra() { return Number(TB.Bridge.diagnosisUntil?.() || 0) > Date.now(); }
  function readRecognitionEvents() {
    try {
      const rows = JSON.parse(localStorage.getItem(diagKey) || '[]');
      return Array.isArray(rows) ? rows.filter(x=>x && x.tag==='识别' && Number.isFinite(x.ts) && typeof x.detail==='string') : [];
    } catch (_) { return []; }
  }
  const app = {
    recognitionEvents: readRecognitionEvents(),
    traceGeneration:0,
    clearRecognitionEvents() {
      this.checkoutHint = null;
      this.flashOcrHint = null;
      this.traceGeneration++;
      this.recognitionEvents = [];
      this.traceWarning = '';
      try { localStorage.removeItem(diagKey); sessionStorage.removeItem('ptRecognitionSession1'); } catch (_) {}
    },
    pruneTrace(extra=activeExtra()) {
      const now=Date.now();
      this.recognitionEvents=this.recognitionEvents.filter(e => (!e.extra || extra) &&
        now>=e.ts && now-e.ts < (e.extra?14:7)*86400000);
      if(this.recognitionEvents.length>1600) {
        const groups=new Map();
        for(const row of this.recognitionEvents) {
          if(!groups.has(row.trace)) groups.set(row.trace,[]);
          groups.get(row.trace).push(row);
        }
        const keep=new Set(); let size=0;
        const ordered=[...groups.values()];
        const critical=g=>g.some(r=>/失败|异常|冲突|未命中|无法|重试/.test(r.detail));
        for(const g of [...ordered.slice(0,40),...ordered.slice(40).sort((a,b)=>Number(critical(b))-Number(critical(a)))]) {
          if(size+g.length<=1500){keep.add(g[0].trace);size+=g.length;}
        }
        this.recognitionEvents=this.recognitionEvents.filter(r=>keep.has(r.trace));
        this.traceWarning='已达容量，部分旧档案被淘汰';
      }
      try { localStorage.setItem(diagKey,JSON.stringify(this.recognitionEvents)); }
      catch (_) {
        // 空间不足时优先裁剪保留近期诊断，避免无条件清空后每笔事件重复写入失败。
        let persisted = false;
        for (const cap of [300, 100]) {
          if (this.recognitionEvents.length > cap) {
            this.recognitionEvents = this.recognitionEvents.slice(0, cap);
            try {
              localStorage.setItem(diagKey, JSON.stringify(this.recognitionEvents));
              persisted = true;
              this.traceWarning = '诊断空间紧张，已裁剪保留近期记录';
              break;
            } catch (_) {}
          }
        }
        if (!persisted) {
          this.recognitionEvents = this.recognitionEvents.slice(0, 300);
          this.traceWarning = '诊断空间不足，仅在内存中保留近期记录';
          try { localStorage.removeItem(diagKey); } catch (_) {}
        }
      }
    },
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
      if (changed && route !== 'ledger' && route !== 'assets' && TB.Modules.settings && TB.Modules.settings.resetLedgerSettings) {
        TB.Modules.settings.resetLedgerSettings();
      }
      if (changed && route !== 'adskip' && TB.Modules.adskip && TB.Modules.adskip.resetSettings) {
        TB.Modules.adskip.resetSettings();
      }
      if (changed && route !== 'home' && TB.Modules.quota && TB.Modules.quota.stopHomeTicker) {
        TB.Modules.quota.stopHomeTicker();
      }
      if (changed && route !== 'quota' && TB.Modules.quota) {
        if (TB.Modules.quota.onLeave) TB.Modules.quota.onLeave();
        if (TB.Modules.quota.resetSettings) TB.Modules.quota.resetSettings();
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

    /* 动态上下文底栏：主界面 2 项（轻匣/设置），子功能 3 项（轻匣/当前功能/当前功能设置） */
    renderTabBar() {
      const bar = document.getElementById('tabBar');
      if (!bar) return;
      const pendingCount = this.state.transactions.filter((t) => t.status === 'pending').length;
      const ledgerSetOpen = Boolean(TB.Modules.settings && TB.Modules.settings.isLedgerSettingsOpen && TB.Modules.settings.isLedgerSettingsOpen());
      const adSkipSetOpen = Boolean(TB.Modules.adskip && TB.Modules.adskip.isSettingsOpen && TB.Modules.adskip.isSettingsOpen());
      const quotaSetOpen = Boolean(TB.Modules.quota && TB.Modules.quota.isSettingsOpen && TB.Modules.quota.isSettingsOpen());

      let items = [];
      if (this.route === 'ledger' || this.route === 'assets') {
        const isAssets = this.route === 'assets';
        items = [
          { action: 'home', label: '轻匣', icon: 'grid', active: false, badge: 0 },
          {
            action: isAssets ? 'assets' : 'ledger',
            label: isAssets ? '惜物' : '轻账',
            icon: isAssets ? 'box' : 'wallet',
            active: !ledgerSetOpen,
            badge: !isAssets ? pendingCount : 0
          },
          { action: 'ledgerSettings', label: '设置', icon: 'sliders', active: ledgerSetOpen, badge: 0 }
        ];
      } else if (this.route === 'adskip') {
        items = [
          { action: 'home', label: '轻匣', icon: 'grid', active: false, badge: 0 },
          { action: 'adskip', label: '净屏', icon: 'skip', active: !adSkipSetOpen, badge: 0 },
          { action: 'adskipSettings', label: '设置', icon: 'sliders', active: adSkipSetOpen, badge: 0 }
        ];
      } else if (this.route === 'quota') {
        items = [
          { action: 'home', label: '轻匣', icon: 'grid', active: false, badge: 0 },
          { action: 'quota', label: '时额', icon: 'gauge', active: !quotaSetOpen, badge: 0 },
          { action: 'quotaSettings', label: '设置', icon: 'sliders', active: quotaSetOpen, badge: 0 }
        ];
      } else {
        items = [
          { action: 'home', label: '轻匣', icon: 'grid', active: this.route === 'home', badge: pendingCount },
          { action: 'settings', label: '设置', icon: 'sliders', active: this.route === 'settings', badge: 0 }
        ];
      }

      bar.style.gridTemplateColumns = `repeat(${items.length}, 1fr)`;
      bar.innerHTML = items.map((item) => `
        <button class="tab-btn ${item.active ? 'active' : ''}" data-action="${esc(item.action)}" type="button">
          <span class="tab-icon">${TB.icon(item.icon, 20)}</span>
          <span class="tab-label">${esc(item.label)}</span>
          ${item.badge > 0 ? `<span class="tab-badge">${item.badge > 99 ? '99+' : item.badge}</span>` : ''}
        </button>
      `).join('');

      bar.querySelectorAll('.tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.getAttribute('data-action');
          if (act === 'ledgerSettings') {
            if (TB.Modules.settings && TB.Modules.settings.openLedgerSettings) {
              TB.Modules.settings.openLedgerSettings(this);
            }
            return;
          }
          if (act === 'adskipSettings') {
            if (TB.Modules.adskip && TB.Modules.adskip.openSettings) {
              TB.Modules.adskip.openSettings(this);
            }
            return;
          }
          if (act === 'quotaSettings') {
            if (TB.Modules.quota && TB.Modules.quota.openSettings) {
              TB.Modules.quota.openSettings(this);
            }
            return;
          }
          if ((act === 'ledger' || act === 'assets') && TB.Modules.settings && TB.Modules.settings.closeLedgerSettings) {
            if (TB.Modules.settings.isLedgerSettingsOpen()) {
              TB.Modules.settings.closeLedgerSettings(this, false);
              return;
            }
          }
          if (act === 'adskip' && TB.Modules.adskip && TB.Modules.adskip.closeSettings) {
            if (TB.Modules.adskip.isSettingsOpen()) {
              TB.Modules.adskip.closeSettings(this, false);
              return;
            }
          }
          if (act === 'quota' && TB.Modules.quota && TB.Modules.quota.closeSettings) {
            if (TB.Modules.quota.isSettingsOpen()) {
              TB.Modules.quota.closeSettings(this, false);
              return;
            }
          }
          this.navigate(act);
        });
      });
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
      TB.Rules.refreshRefunds(this.state.transactions);
      this.unsaved = TB.Storage.save(this.state) === false;
      if (this.unsaved) {
        if(this.trace) this.recordStage('本地保存失败');
        this.toast('保存失败，改动仅在内存中。请先导出备份，勿刷新或退出。');
        return false;
      }
      if (this.trace) this._savedInTrace = true;
      this.updateBadges();
      if (rerender) this.renderCurrent();
      if (!skipCloud && TB.Cloud && typeof TB.Cloud.scheduleAutoBackup === 'function') {
        TB.Cloud.scheduleAutoBackup(this);
      }
      return true;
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

    recordStage(detail, ctx=this.trace, extra=false) {
      const ts=Date.now();
      this.recognitionEvents.unshift({ts,mode: TB.Bridge.recognitionMode?.()?.enabled ? 'experiment' : 'stable',tag:'识别',detail,extra,trace:ctx?.trace||TB.Storage.uid('event'),origin:ctx?.origin||ts,tx:ctx?.tx});
      if(!this.trace || ctx!==this.trace) this.pruneTrace();
    },
    bindTrace(tx) {
      if(!this.trace || !tx?.id) return;
      this.trace.tx=tx.id;
      for(const row of this.recognitionEvents) if(row.trace===this.trace.trace) row.tx=tx.id;
    },
    runTrace(payload,fn) {
      if(this.trace) return fn();
      this.trace={trace:TB.Storage.uid('event'),origin:Number(payload?.ts)||Date.now()};
      try { return fn(); } finally { this.trace=null; this.pruneTrace(); }
    },
    handleIncomingNotification(payload) {
      return this.runTrace(payload,()=>this.processPayment(payload));
    },
    processPayment(payload) {
      this.recordStage('已送达前端');
      // 1. 先拦截广告 / 积分 / 账单预告等非真实付款通知
      const ignoreRes = TB.Rules.shouldIgnoreNotification(payload.rawText, this.state);
      if (ignoreRes.ignored) {
        this.recordStage(['扣款未完成','尚无实际扣款','交易未完成','退款未确认','缺少交易动作'].includes(ignoreRes.keyword) ? ignoreRes.keyword : '过滤规则拦截');
        this.appendSimLog(payload.rawText, `已自动忽略 · 命中词「${ignoreRes.keyword}」`, '#8A96A3');
        this.toast(`已过滤非付款通知（含「${ignoreRes.keyword}」）`);
        return;
      }

      const audit=[];
      const parsed = TB.Rules.parseNotification(payload.rawText, payload.channelHint,audit);
      const extra=activeExtra();
      this.recordStage('金额候选 '+audit.length+' · 非实付排除 '+audit.filter(x=>!x.amount).length);
      if(extra) for(const v of audit.slice(0,24)) this.recordStage('金额 · '+v.reason+(v.amount>0 && v.amount<100000?' ¥'+v.amount.toFixed(2):''),this.trace,true);
      if(audit.length>24) this.recordStage('候选过多，明细仅保留前24项');
      if (!parsed) {
        this.recordStage('金额或交易状态无法确认');
        this.toast('未识别出有效金额，试试包含“付款 28.50 元”等文字');
        this.appendSimLog(payload.rawText, '解析失败', '#D94B4B');
        return;
      }

      this.recordStage('接收字段 · 商户标签 '+/商户|收款方|收款人/.test(payload.rawText)+' · 商品标签 '+/商品/.test(payload.rawText));
      if(parsed.channel==='bank'||parsed.bankName)this.recordStage('银行来源 · '+(parsed.bankName?'已识别':'缺少可靠行名')+' · '+(parsed.bankFallback?'缺商户，显示银行':'保留交易对方'));
      this.recordStage('解析 · '+(parsed.type==='expense'?'支出':parsed.type==='refund'?'退款':'其他收支')+
        ' · 商户'+(TB.Rules.platformOnly(parsed.merchant)?'缺失或仅平台':'已获取')+' · 商品'+(parsed.shopItem?'已获取':'未提取')+
        ' · 流水号'+(parsed.flowRef?'有':'无')+' · 订单号'+(parsed.orderRef||parsed.merchantOrderRef?'有':'无')+
        ' · 结账关联'+(payload.checkoutId?'有':'无')+' · 待核实'+!!parsed.needsReview);
      const at = Number(payload.ts);
      const nowMs = Number.isFinite(at) && at > 0 && at <= Date.now() + 60000 ? at : Date.now();
      const when = new Date(nowMs);
      const pad = TB.Storage.pad;
      parsed.datetime = [when.getFullYear(), pad(when.getMonth()+1), pad(when.getDate())].join('-') +
        ' ' + pad(when.getHours()) + ':' + pad(when.getMinutes());
      const active = this.state.settings.activeLedgerId;
      const ledgerId = active && active !== 'all' ? active : 'default';
      parsed.ledgerId = ledgerId;
      if (/^[0-9a-f-]{36}$/i.test(payload.checkoutId || '')) parsed.checkoutId = payload.checkoutId;
      parsed.createdAt = nowMs;
      parsed.nativeKinds=['screen','notification'].includes(payload.sourceKind)?[payload.sourceKind]:[];
      parsed.attemptId=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.attemptId||'')?payload.attemptId:'';
      const boundItem=typeof payload.verifiedItem==='string'&&payload.verifiedItem.length<=64?TB.Rules.purchaseNote(payload.verifiedItem):'';
      parsed.verifiedGoods=!!(parsed.checkoutId&&payload.verifiedGoods&&boundItem);
      if(parsed.verifiedGoods)parsed.note=parsed.shopItem=boundItem;
      if(payload.reviewShot) { parsed.needsReview=true; this.recordStage('截图补记，等待人工核对'); }
      if (TB.Rules.identityConflict(parsed, this.state.transactions)) {
        parsed.needsReview = true;
        parsed.confidence = Math.min(0.5, parsed.confidence);
        parsed.confidenceLevel = 'low';
        parsed.identityConflict = true;
      }
      const nativeMatch=TB.Rules.nativeReconciliation(parsed,this.state.transactions);
      if(nativeMatch) this.recordStage('分级查重 · 候选 '+nativeMatch.count+' · '+(nativeMatch.target?nativeMatch.level:nativeMatch.count?'拒绝歧义或同源复用':'无可证明关联'));
      if(nativeMatch?.target){
        const target=nativeMatch.target;
        this.bindTrace(target);
        target.nativeKinds=[...new Set([...(target.nativeKinds||[]),...parsed.nativeKinds])];
        if(!target.userReviewed){
          if(TB.Rules.partyRank(parsed)>TB.Rules.partyRank(target)||(['支付宝支出','微信支付','未知商户'].includes(target.merchant)&&!['支付宝支出','微信支付','未知商户'].includes(parsed.merchant))){
            target.merchant=target.shopName=parsed.merchant;target.merchantFromPackage=parsed.merchantFromPackage;
          }
          if(parsed.platform&&!target.platform)target.platform=parsed.platform;
          if(parsed.verifiedGoods && (!target.verifiedGoods||target.shopItem===parsed.shopItem)){
            target.shopItem=target.note=parsed.shopItem;target.verifiedGoods=true;
          } else if(!target.shopItem&&parsed.shopItem&&!target.note) target.note=target.shopItem=parsed.shopItem;
          target.checkoutId ||= parsed.checkoutId;target.attemptId ||= parsed.attemptId;
          target.flowRef ||= parsed.flowRef;target.orderRef ||= parsed.orderRef;target.merchantOrderRef ||= parsed.merchantOrderRef;
          target.confidence=Math.max(Number(target.confidence||0),Number(parsed.confidence||0));
          target.confidenceLevel=target.confidence>=0.8?'high':target.confidence>=0.58?'medium':'low';
          if(parsed.createdAt<target.createdAt){target.createdAt=parsed.createdAt;target.datetime=parsed.datetime;}
          if(this.checkoutHint && target.checkoutId===this.checkoutHint.captureId) this.applyCashierHint(target,this.checkoutHint);
          if(target.status==='pending'){
            const c=TB.Rules.classify({...target,rawText:target.merchant+' '+(target.shopItem||'')},this.state);
            if(c.matched){target.category=c.category;if(this.state.settings.silentAutoRecord&&TB.Rules.autoRecordAllowed(target))target.status='confirmed';}
          }
        }
        this.recordStage('付款合并 · 保留账单编号；'+(target.userReviewed?'人工字段不覆盖':target.verifiedGoods?'保留已验证商品':'无可靠商品不猜测'));
        this.saveAndRefresh();return;
      }
      const packet = TB.Rules.matchPacketReceipt(parsed, this.state.transactions);
      if (packet) {
        this.bindTrace(packet);
        // 成功回执补全唯一的聊天页候选，保留原金额与待确认状态。
        packet.social = parsed.social;
        packet.confidence = parsed.confidence;
        packet.confidenceLevel = parsed.confidenceLevel;
        packet.needsReview = false;
        packet.note = parsed.note || '红包回执已确认';
        packet.shopItem = parsed.shopItem || '';
        packet.flowRef = parsed.flowRef || packet.flowRef;
        if (!TB.Rules.platformOnly(parsed.merchant)) {
          packet.merchant = parsed.merchant;
          packet.shopName = parsed.merchant;
        }
        this.recordStage('红包成功回执已补全候选');
        this.saveAndRefresh();
        return;
      }
      const dupWindow = Number(this.state.settings.dedupWindowSec || 30);
      let dup = TB.Rules.isDuplicateRecent(
        { ...parsed, ledgerId, createdAt: nowMs },
        this.state.transactions,
        dupWindow
      );

      // 银行扣款先到时，保留还款性质，银行卡记录只进入待核对，不删除。
      if(dup && parsed.isRepayment && parsed.type==='ignore' && dup.type==='expense' && TB.Rules.bankChannel(dup.channel)
          && !dup.userReviewed && !dup.needsReview && dup.source==='auto') {
        dup.possibleDup=true;
        dup.status='pending';
        this.recordStage('同额银行扣款先到，转待核对',{trace:TB.Storage.uid('review'),origin:nowMs,tx:dup.id});
        this.recordStage('还款匹配到同额银行扣款，银行侧待核对');
        dup=null;
      }
      const cls = TB.Rules.classify(parsed, this.state);
      const lm=cls.learnMeta;
      this.recordStage('分类 · '+(lm?'学习 '+lm.mode+' 样本 '+lm.total+' 状态 '+lm.status:
        /商户记忆/.test(cls.reason)?'商户记忆':/规则命中/.test(cls.reason)?'规则命中':cls.matched?'内置匹配':'未自动匹配'));
      if(!dup) this.recordStage('查重 · 无重复候选');
      if (cls.reason === "同商品多次修正确认") this.recordStage("已按历史修正匹配");
      if (parsed.needsReview) {
        cls.reason = parsed.identityConflict ? '交易编号相同，金额或商户有冲突' :
          parsed.merchantNeedsReview ? '请核实商户与交易信息' : '请核实金额与交易状态';
      }
      const notifyEnabled = this.state.settings.notifyOnAutoRecord !== false;
      const genericMerchants = new Set(['微信支付', '支付宝支出', '银行卡支出', '未知商户', '微信红包', '支付宝红包', '微信转账', '支付宝转账']);
      const devInfo = TB.Bridge.getDeviceProfile ? TB.Bridge.getDeviceProfile() : {};
      const makeTrace = (stepName) => ({
        rawText: '',
        channelHint: payload.channelHint || '',
        shellVersion: devInfo.shellVersion || (TB.Bridge.isAndroidShell() ? 'unknown' : 'web'),
        moduleVersion: (this.state && this.state.moduleVersion) || TB.MODULE_VERSION,
        initial: {
          platform: parsed.platform || '',
          type: parsed.type,
          bankName:parsed.bankName,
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
          detail: parsed.needsReview ? '需核实' : '已解析'
        }]
      });
      const pushTrace = (txObj, stepName) => {
        if (!txObj.debugTrace) {
          txObj.debugTrace = { rawText: '', channelHint: txObj.channel || '', events: [] };
        }
        if (!Array.isArray(txObj.debugTrace.events)) txObj.debugTrace.events = [];
        txObj.debugTrace.events.push({
          at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          step: stepName,
          detail: '已处理'
        });
        if (txObj.debugTrace.events.length > 12) {
          txObj.debugTrace.events = txObj.debugTrace.events.slice(-12);
        }
      };

      if (dup) {
        const strong = !dup.reconciliationAmbiguous && TB.Rules.evidence(dup, parsed) === 'same';
        if(strong) this.bindTrace(dup);
        this.recordStage(strong ? '相同交易编号' : '疑似重复，等待核对');
        // 智能补全合并：同金额跨渠道（如微信+银行短信）或模糊名 -> 保留最完整的商户、备注、花呗/白条负债、分期与利息！
        const dupHasNoNote = !dup.note || dup.note === '待确认分类';
        const canUpgradeMerchant = TB.Rules.partyRank(parsed) > TB.Rules.partyRank(dup);
        const canUpgradeNote = Boolean(parsed.note) && dupHasNoNote;
        const canUpgradeCredit = Boolean(parsed.creditAccount && !dup.creditAccount)
          || Boolean(parsed.installments >= 2 && !dup.installments)
          || Boolean(parsed.feeTotal !== null && (dup.feeTotal === null || dup.feeTotal === undefined));
        const crossChannel = dup.channel !== parsed.channel;
        const keepWallet = crossChannel && TB.Rules.bankChannel(dup.channel) && !TB.Rules.bankChannel(parsed.channel);
        const seenChannels = [...new Set([...(dup.paymentSources || [dup.channel]), parsed.channel])];
        const firstCrossChannel = !dup.paymentSources || seenChannels.length > dup.paymentSources.length;
        if (strong && dup.type === 'expense' && dup.source === 'auto' && !dup.userReviewed &&
            !dup.needsReview && !parsed.needsReview &&
            (canUpgradeMerchant || canUpgradeNote || canUpgradeCredit || (parsed.bankName && !dup.bankName) || (crossChannel && firstCrossChannel))) {
          if (crossChannel) dup.paymentSources = seenChannels;
          if (parsed.platform) dup.platform ||= parsed.platform;
          if(parsed.bankName)dup.bankName ||= parsed.bankName;
          if (parsed.bankSuffix) dup.bankSuffix ||= parsed.bankSuffix;
          if (keepWallet) {
            dup.channel = parsed.channel;
            dup.flowRef = parsed.flowRef;
            dup.orderRef = parsed.orderRef || dup.orderRef;
          } else if (!crossChannel && !dup.flowRef && parsed.flowRef) {
            dup.flowRef = parsed.flowRef;
          }
          if (parsed.merchantOrderRef) dup.merchantOrderRef ||= parsed.merchantOrderRef;
          if (parsed.checkoutId) dup.checkoutId ||= parsed.checkoutId;
          if (canUpgradeMerchant) {
            dup.bankFallback=!!parsed.bankFallback;
            dup.merchant = parsed.merchant;
            dup.shopName = parsed.merchant;
            dup.merchantFromPackage = parsed.merchantFromPackage;
          }
          if (canUpgradeNote) {
            dup.note = parsed.note;
            dup.shopItem = parsed.shopItem;
          }
          else if (canUpgradeMerchant && !cls.matched) dup.note = cls.reason;
          if (parsed.creditAccount && !dup.creditAccount) dup.creditAccount = parsed.creditAccount;
          if (parsed.installments >= 2 && !dup.installments) dup.installments = parsed.installments;
          if (parsed.perPeriod > 0 && !dup.perPeriod) dup.perPeriod = parsed.perPeriod;
          if (parsed.feeTotal !== null && (dup.feeTotal === null || dup.feeTotal === undefined)) {
            dup.feeTotal = parsed.feeTotal;
            dup.isInterestFree = Boolean(parsed.isInterestFree);
          }
          dup.confidence = Math.max(Number(dup.confidence || 0), parsed.confidence);
          dup.confidenceLevel = dup.confidence >= 0.8 ? 'high' : dup.confidence >= 0.58 ? 'medium' : 'low';
          const reCls = TB.Rules.classify({ ...dup, rawText: `${dup.merchant} ${dup.note || ''}` }, this.state);
          if (dup.status === 'pending') {
            if (reCls.matched || canUpgradeMerchant) dup.category = reCls.category;
            if (this.state.settings.silentAutoRecord && reCls.matched && TB.Rules.autoRecordAllowed(dup)) dup.status = 'confirmed';
          }
          this.recordStage('智能合并 · 商户替换 '+canUpgradeMerchant+' · 备注补全 '+canUpgradeNote);
          pushTrace(dup, '智能补全合并');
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

        if (strong && dup.source === 'auto') {
          this.appendSimLog(payload.rawText, `已防重跳过 · 交易编号一致`, '#64748B');
          this.toast(`已跳过重复通知：${parsed.merchant} ¥${parsed.amount.toFixed(2)}`);
          return;
        }
        // 默认：不直接吞掉，放入「待确认」并标注「疑似重复」，由用户决定是否记账
        const dupTx = {
          id: TB.Storage.uid('tx'),
          type: parsed.type,
          amount: parsed.amount,
          merchant: parsed.merchant,
          note: dup.isRepayment && TB.Rules.bankChannel(parsed.channel) ? '疑似重复（90秒内有同额还款）' : strong ? '疑似重复（订单号相同）' : `疑似重复（${dupWindow}秒内已有同额记录）`,
          category: cls.category,
          channel: parsed.channel,
          source: 'auto',
          status: 'pending',
          isRepayment:!!parsed.isRepayment,creditAccount:parsed.creditAccount||'',
          bankName:parsed.bankName,bankFallback:parsed.bankFallback,
          nativeKinds:parsed.nativeKinds,attemptId:parsed.attemptId,verifiedGoods:parsed.verifiedGoods,
          possibleDup: true, checkoutId: parsed.checkoutId, orderRef: parsed.orderRef, merchantOrderRef: parsed.merchantOrderRef,
          flowRef: parsed.flowRef, partial: parsed.partial, social: parsed.social,
          ledgerId,
          datetime: parsed.datetime,
          createdAt: nowMs,
          linkedAssetId: null
        };
        this.bindTrace(dupTx);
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
            dupTx.userReviewed = true;
            dupTx.possibleDup = false;
            dupTx.status = 'confirmed';
            dupTx.note = '';
            this.saveAndRefresh();
            this.toast(`已保留记账：¥${dupTx.amount.toFixed(2)}`);
          }
        );
        return;
      }

      const burstSec = Number(this.state.settings.autoMergeBurstSec || 0);
      // 不用事件到达时间单独判断，离线补发也会在同一秒到达。
      if (burstSec > 0 && parsed.type === 'expense' && parsed.orderRef && TB.Rules.autoRecordAllowed(parsed) &&
          !genericMerchants.has(parsed.merchant) && !parsed.isRepayment && cls.matched && this.state.settings.silentAutoRecord) {
        const burstTarget = this.state.transactions.find((t) => {
          if (t.type !== 'expense' || t.possibleDup || t.isRepayment || t.userReviewed) return false;
          if (t.creditAccount || parsed.creditAccount || t.linkedAssetId) return false;
          if (t.channel !== parsed.channel || t.source !== 'auto' || t.status !== 'confirmed') return false;
          if ((t.ledgerId || 'default') !== ledgerId || t.merchant !== parsed.merchant) return false;
          if (t.orderRef !== parsed.orderRef || t.needsReview || t.refunded || t.mergedParts || !!t.splitFee === parsed.splitFee) return false;
          if (Math.abs(Number(t.amount || 0) - parsed.amount) <= 0.001) return false;
          const ts = Number(t.createdAt || 0);
          return ts > 0 && Math.abs(nowMs - ts) <= burstSec * 1000;
        });
        if (burstTarget) {
          this.bindTrace(burstTarget);
          this.recordStage('已合并订单拆分扣款');
          const prevSnap = Object.assign({}, burstTarget);
          const partA = Array.isArray(burstTarget.mergedParts) && burstTarget.mergedParts.length > 0
            ? burstTarget.mergedParts
            : [{
                ledgerId, orderRef: burstTarget.orderRef, splitFee: burstTarget.splitFee,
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
            ledgerId, orderRef: parsed.orderRef, splitFee: parsed.splitFee,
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
          pushTrace(burstTarget, '同秒连扣合并');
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

      const shouldConfirmSilently = this.state.settings.silentAutoRecord && cls.matched && TB.Rules.autoRecordAllowed(parsed);
      const newTx = {
        nativeKinds:parsed.nativeKinds,attemptId:parsed.attemptId,verifiedGoods:parsed.verifiedGoods,
        flowRef: parsed.flowRef, partial: parsed.partial,
        needsReview: parsed.needsReview,
        merchantFromPackage: parsed.merchantFromPackage,
        platform: parsed.platform,
        bankName:parsed.bankName,bankFallback:parsed.bankFallback,
        bankSuffix: parsed.bankSuffix,
        checkoutId: parsed.checkoutId,
        merchantOrderRef: parsed.merchantOrderRef,
        social: parsed.social,
        orderRef: parsed.orderRef,
        splitFee: parsed.splitFee,
        id: TB.Storage.uid('tx'),
        type: parsed.type,
        amount: parsed.amount,
        merchant: parsed.merchant,
        shopName: parsed.shopName || parsed.merchant,
        shopItem: parsed.shopItem || parsed.note || '',
        note: TB.Rules.purchaseNote(parsed.note),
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
        ledgerId,
        linkedAssetId: null,
        debugTrace: makeTrace(shouldConfirmSilently ? '静默入账' : '待确认入账')
      };

      if (['alipay','wechat'].includes(newTx.channel) && (payload.reviewShot || /(?:代扣|免密|自动扣款|先用后付|续费|转账|红包|还款)/.test(payload.rawText))) newTx.cashierExcluded = true;
      const mode = this.syncRecognitionMode();
      const hint = this.checkoutHint;
      const hintMatchChannel = (mode.enabled ? ['alipay','wechat','jd','unionpay','bank'] : ['alipay','wechat']).includes(newTx.channel);
      if (hint && nowMs >= hint.ts && hintMatchChannel && newTx.type === 'expense') {
        const sameId = Boolean(newTx.checkoutId && hint.captureId && newTx.checkoutId === hint.captureId);
        const dupAmountNearby = !sameId && this.state.transactions.some(t => t.ledgerId === ledgerId && t.type === 'expense' && Math.abs(t.createdAt-nowMs) <= 12000 && Math.round(t.amount*100) === hint.cents);
        if (!hint.conflict && (!newTx.cashierExcluded || sameId) && !dupAmountNearby) {
          this.applyCashierHint(newTx, hint);
        }
      }
      this.applyFlashOcrHint(newTx, this.flashOcrHint);
      const original = TB.Rules.linkRefund(newTx, this.state.transactions);
      if (newTx.type === 'refund' && !original) this.recordStage(newTx.needsReview ? '退款待核实' : '未关联原单或等待确认');
      if (newTx.needsReview && shouldConfirmSilently) newTx.debugTrace.events[0].step = '待确认入账';
      if (original) pushTrace(newTx, '退款自动关联');
      this.bindTrace(newTx);
      this.state.transactions.unshift(newTx);
      if (this.saveAndRefresh() === false) {
        this.recordStage('本地保存失败');
        return;
      }
      if (hint && nowMs >= hint.ts && hintMatchChannel && newTx.type === 'expense') this.checkoutHint = null;
      this.recordStage(original ? '退款已关联' : newTx.status === 'pending' ? '已放入待确认' : '已保存');
      TB.Bridge.vibrate(20);

      // 双引擎兜底：仅当开启 AI、允许自动兜底、且本地识别置信度低 (< 0.65) 时异步调用纯文本 AI 精修
      if (
        TB.AiParser
        && TB.AiParser.isConfigured(this.state.settings)
        && this.state.settings.aiAutoFallback !== false
        && Number(newTx.confidence || 0) < 0.65
        && !newTx.needsReview
        && !newTx.isRepayment && !newTx.social && newTx.type !== 'refund' && !cls.matched
      ) {
        const aiTrace={...this.trace,generation:this.traceGeneration};
        this.recordStage('AI · 已请求文本解析 · 含交易文本、渠道和金额');
        const snapshotRaw = payload.rawText;
        TB.AiParser.parseText(snapshotRaw, this.state, { channel: parsed.channel, amount: parsed.amount })
          .then((aiRes) => {
            if (aiTrace.generation!==this.traceGeneration || newTx.needsReview) return;
            if (!aiRes || (!aiRes.shopName && !aiRes.shopItem) || newTx.userReviewed || newTx.verifiedGoods || newTx.checkoutId ||
                newTx.status !== 'pending' || !this.state.transactions.includes(newTx)) return this.recordStage('AI · 无可用建议或账单已变更',aiTrace);
            if (aiRes.confidence <= Number(newTx.confidence || 0)) return this.recordStage('AI · 未采用，置信度未提高',aiTrace);
            if (aiRes.shopName && TB.Rules.partyRank(newTx) < 2 && !TB.Rules.merchantIdentity(aiRes.shopName).isPackage) {
              newTx.shopName = aiRes.shopName;
              newTx.merchant = aiRes.shopName;
            }
            if (aiRes.shopItem && !newTx.shopItem) {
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
            this.recordStage('AI · 已采用 · 商户建议 '+!!aiRes.shopName+' · 商品建议 '+!!aiRes.shopItem,aiTrace);
            pushTrace(newTx, 'AI文本兜底');
            this.saveAndRefresh();
            this.toast(`AI 已精修：${newTx.merchant}${newTx.note ? ` · ${newTx.note}` : ''}`);
          })
          .catch(() => {if(aiTrace.generation===this.traceGeneration)this.recordStage('AI · 请求或处理失败',aiTrace);});
      } else this.recordStage('AI · 未启用或未满足条件');

      const cat = TB.Storage.getExpenseCategory(newTx.category);
      const txDisplayName = TB.Rules.purchaseTitle(newTx);
      const isBigExpense = newTx.type === 'expense'
        && this.state.settings.promptAssetEnabled
        && newTx.amount >= Number(this.state.settings.assetThreshold || 100);

      // 在系统顶部弹轻量横幅，用户还在滴滴/微信/支付宝里也能确认已记上
      if (notifyEnabled) {
        const prefix = newTx.type === 'income' ? '+' : newTx.type === 'refund' ? '退款 +' : '';
        const titleStr = newTx.status === 'confirmed'
          ? `已自动记账 · ${prefix}¥${newTx.amount.toFixed(2)}`
          : `待确认记账 · ${prefix}¥${newTx.amount.toFixed(2)}`;
        const bodyStr = newTx.status === 'confirmed'
          ? `${txDisplayName}（${cat.name}）`
          : `${txDisplayName} · 点此核实账单`;
        TB.Bridge.showBookedNotification(titleStr, bodyStr);
      }

      if (newTx.status === 'confirmed') {
        this.appendSimLog(payload.rawText, `静默入账 · ${txDisplayName} ¥${newTx.amount.toFixed(2)}（${cat.name}）`, '#0F9D7A');
        if (isBigExpense) {
          this.toast(
            `已自动记下 ¥${newTx.amount.toFixed(2)}（${txDisplayName}），要纳入惜物算日均成本吗？`,
            '纳入惜物',
            () => TB.Modules.assets.openAssetModalFromTx(this, newTx)
          );
        } else {
          this.toast(`静默入账：${txDisplayName} ¥${newTx.amount.toFixed(2)} → ${cat.name}`);
        }
      } else {
        this.appendSimLog(payload.rawText, `已进入待确认 · ${txDisplayName} ¥${newTx.amount.toFixed(2)}（${cls.reason}）`, '#D98218');
        this.toast(
          `待确认：${txDisplayName} ¥${newTx.amount.toFixed(2)}`,
          isBigExpense ? '纳入惜物' : '去确认',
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

    // 两条原生队列可能反序送达。优先可靠编号，严格校验应用/平台、账本、时间线与金额；平台线索绝不当作已核实店名。
    applyStableCashierHint(tx, hint) {
      const sameStore = !!hint?.store && tx.merchant === hint.store;
      const addGoods = !!hint?.goods && !TB.Rules.purchaseNote(tx.shopItem) && !TB.Rules.purchaseNote(tx.note);
      if (!hint || hint.conflict || tx.identityConflict || tx.mergedParts || tx.type !== 'expense' || tx.social || tx.isRepayment || tx.possibleDup ||
          !['alipay','wechat'].includes(tx.channel) || (hint.wallet && tx.channel !== hint.wallet) || tx.source !== 'auto' || tx.userReviewed || tx.checkoutId ||
          tx.ledgerId !== hint.ledger || tx.createdAt < hint.ts || tx.createdAt - hint.ts > 12000 ||
          Math.round(tx.amount * 100) !== hint.cents || (tx.platform && tx.platform !== hint.platform && !(hint.platform === '淘宝闪购' && tx.platform === '淘宝')) ||
          (!sameStore && !['支付宝支出','微信支付','未知商户',hint.platform].includes(tx.merchant) && !(hint.platform === '淘宝闪购' && tx.merchant === '淘宝')) ||
          (sameStore && !addGoods && tx.platform === hint.platform)) return false;
      tx.platform = hint.platform;
      tx.merchant = tx.shopName = hint.store || tx.platform;
      tx.note = TB.Rules.purchaseNote(tx.note);
      if (addGoods) tx.note = tx.shopItem = hint.goods;
      tx.needsReview = true;
      tx.status = 'pending';
      tx.confidenceLevel = 'low';
      tx.confidence = Math.min(Number(tx.confidence || 0), 0.5);
      this.recordStage('收银台关联 · 同额短时待确认 · 店铺 '+!!hint.store+' · 商品 '+!!tx.shopItem);
      return true;
    },
    syncRecognitionMode() {
      const state = TB.Bridge.recognitionMode?.() || {enabled:false,epoch:0};
      if (this.modeEpoch !== state.epoch) {
        this.checkoutHint = null;
        this.flashOcrHint = null;
        this.checkoutInvalidatedAt = state.epoch;
        this.modeEpoch = state.epoch;
        if (!state.enabled) this.pruneTrace?.();
      }
      return state;
    },
    applyCashierHint(tx, hint) {
      const mode = this.syncRecognitionMode();
      if (!hint || (mode.epoch && hint.ts <= mode.epoch)) return false;
      if (!mode.enabled) return this.applyStableCashierHint(tx, hint);
      const sameStore = !!hint?.store && tx.merchant === hint.store;
      const addGoods = !!hint?.goods && !TB.Rules.purchaseNote(tx.shopItem) && !TB.Rules.purchaseNote(tx.note);
      const sameCheckoutId = Boolean(hint?.captureId && tx?.checkoutId && tx.checkoutId === hint.captureId);
      // 普通购物候选已有可靠编号时，通知未提供同一编号就宁可保留真实账单原字段；
      // 即使原生撤销事件由于付款优先队列而晚到，也不能按同金额捡回旧商品。
      if (hint?.captureId && !sameCheckoutId && hint.platform !== '淘宝闪购' &&
          (hint.goods || ['拼多多','淘宝','抖音','京东'].includes(hint.platform))) return false;
      const allowedChannels = sameCheckoutId || hint?.platform === '京东'
        ? ['alipay', 'wechat', 'jd', 'unionpay', 'bank']
        : ['alipay', 'wechat'];
      // 已核验商户与候选中的具体门店冲突，不能靠同一个编号改写人工或支付证据。
      if(sameCheckoutId&&hint.store&&TB.Rules.partyRank(tx)>=2&&!['支付宝支出','微信支付','未知商户',hint.platform].includes(tx.merchant)&&tx.merchant!==hint.store)return false;
      const maxWindow = sameCheckoutId ? 30000 : 12000;
      if (!hint || hint.conflict || tx.identityConflict || tx.mergedParts || tx.type !== 'expense' || tx.social || tx.isRepayment || tx.possibleDup ||
          !allowedChannels.includes(tx.channel) || (hint.wallet && tx.channel !== hint.wallet) || tx.source !== 'auto' || tx.userReviewed ||
          (tx.checkoutId && !sameCheckoutId) ||
          tx.ledgerId !== hint.ledger || tx.createdAt < hint.ts || tx.createdAt - hint.ts > maxWindow ||
          Math.round(tx.amount * 100) !== hint.cents || (tx.platform && tx.platform !== hint.platform && !(hint.platform === '淘宝闪购' && tx.platform === '淘宝')) ||
          (!sameCheckoutId && !sameStore && !['支付宝支出','微信支付','未知商户','京东金融','京东白条',hint.platform].includes(tx.merchant) && !(hint.platform === '淘宝闪购' && tx.merchant === '淘宝')) ||
          (sameStore && !addGoods && tx.platform === hint.platform)) return false;
      tx.platform = hint.platform;
      if (hint.captureId && hint.platform === '淘宝闪购') tx.flashCheckoutId = hint.captureId;
      if(hint.store || !sameCheckoutId || TB.Rules.partyRank(tx)<2 || ['支付宝支出','微信支付','未知商户'].includes(tx.merchant))tx.merchant = tx.shopName = hint.store || tx.platform;
      tx.note = TB.Rules.purchaseNote(tx.note);
      if (addGoods) {tx.note = tx.shopItem = hint.goods; if(sameCheckoutId)tx.verifiedGoods=true;}
      if (!sameCheckoutId) {
        tx.needsReview = true;
        tx.status = 'pending';
        tx.confidenceLevel = 'low';
        tx.confidence = Math.min(Number(tx.confidence || 0), 0.5);
      }
      this.applyFlashOcrHint(tx, this.flashOcrHint);
      this.recordStage((sameCheckoutId ? '编号关联' : '收银台关联') + ' · 店铺 ' + !!hint.store + ' · 商品 ' + !!tx.shopItem);
      return true;
    },
    // OCR 只补备注。只有同一个结账编号能把读到的商品交给已有付款。
    applyFlashOcrHint(tx, hint) {
      if (!hint || hint.conflict || !this.syncRecognitionMode().enabled) return false;
      const since = TB.Bridge.flashOcrSince();
      if (!(since > 0 && since <= hint.ts) || !tx || tx.type !== 'expense' || tx.source !== 'auto' || tx.userReviewed ||
          tx.possibleDup || tx.identityConflict || tx.mergedParts || tx.social || tx.isRepayment || tx.cashierExcluded ||
          !['alipay', 'wechat'].includes(tx.channel) || (tx.platform && tx.platform !== '淘宝闪购') ||
          (tx.checkoutId || tx.flashCheckoutId) !== hint.captureId || tx.ledgerId !== hint.ledger ||
          Math.round(tx.amount * 100) !== hint.cents || tx.createdAt < hint.ts || tx.createdAt - hint.ts > 30000 ||
          TB.Rules.purchaseNote(tx.shopItem) || TB.Rules.purchaseNote(tx.note)) return false;
      if (this.state.transactions.some(other => other !== tx && other.ledgerId === tx.ledgerId &&
          (other.checkoutId || other.flashCheckoutId) === hint.captureId)) return false;
      tx.note = tx.shopItem = hint.goods;
      tx.platform = '淘宝闪购';
      this.recordStage('补全采用 · 闪购OCR商品已写入原账单');
      return true;
    },
    receiveFlashOcr(payload, amt, goods) {
      const captureId = String(payload.captureId || '');
      const ts = Number(payload.ts);
      const now = Date.now();
      const since = TB.Bridge.flashOcrSince();
      if (!(since > 0) || ts < since || payload.merchant !== '淘宝闪购' || !/^[0-9a-f-]{36}$/i.test(captureId) || !goods ||
          goods.length > 48 || /[<>\n\r]|\d{7,}/.test(goods) || !Number.isFinite(ts) ||
          ts > now + 1000 || now - ts > 120000) return;
      const active = this.state.settings.activeLedgerId;
      const ledger = active && active !== 'all' ? active : 'default';
      const hint = {captureId, ts, cents: Math.round(amt * 100), goods, ledger};
      const prev = this.flashOcrHint;
      if (prev?.captureId === captureId && (prev.conflict || prev.goods !== goods || prev.cents !== hint.cents)) {
        prev.conflict = true;
        return this.recordStage('闪购OCR · 同一结账商品证据冲突');
      }
      const matches = this.state.transactions.filter(tx => tx.ledgerId === ledger &&
        (tx.checkoutId || tx.flashCheckoutId) === captureId);
      if (matches.length > 1) return this.recordStage('闪购OCR · 对应多笔付款，未补全');
      if (matches.length === 1) {
        const tx = matches[0];
        if (!this.applyFlashOcrHint(tx, hint)) return this.recordStage('闪购OCR · 账单已有备注或关联条件不符');
        this.bindTrace(tx);
        this.saveAndRefresh();
        return;
      }
      this.flashOcrHint = hint;
      setTimeout(() => { if (this.flashOcrHint === hint) this.flashOcrHint = null; }, 120000);
      this.recordStage('闪购OCR · 暂存商品，等待同一结账付款');
    },
    handleEnrichTransaction(payload) {
      return this.runTrace(payload,()=>this.processEnrich(payload));
    },
    processEnrich(payload) {
      const mode = this.syncRecognitionMode();
      const source = String(payload && payload.source || '');
      if (['app_checkout','flash_checkout_ocr','checkout_invalidate','order_screen','voucher','wechat_card'].includes(source) &&
          mode.epoch > 0 && Number(payload?.ts || 0) <= mode.epoch) return this.recordStage('切换识别模式 · 上一代补全已忽略');
      if (!mode.enabled && source === 'flash_checkout_ocr') return;
      if (source === 'checkout_invalidate') {
        const cid = String(payload && payload.captureId || '');
        const cancelledAt = Number(payload.ts);
        if (Number.isFinite(cancelledAt)) this.checkoutInvalidatedAt = Math.max(this.checkoutInvalidatedAt || 0, cancelledAt);
        // 晚到旧代撤销不能删除已经重新建立的较新候选；旧编号/旧时间只清对应线索。
        const invalidates = hint => hint && Number.isFinite(cancelledAt) && hint.ts <= cancelledAt &&
          (!cid || hint.captureId === cid);
        if (invalidates(this.checkoutHint)) this.checkoutHint = null;
        if (invalidates(this.flashOcrHint)) this.flashOcrHint = null;
        this.recordStage('结账失效 · 已清除暂存结账与OCR线索');
        return;
      }
      this.recordStage('补全送达 · 商户字段 '+!!payload?.merchant+' · 商品字段 '+!!payload?.note);
      if (['app_checkout', 'flash_checkout_ocr'].includes(source) && Number(payload.ts) <= (this.checkoutInvalidatedAt || 0)) return;
      const amt = Number(payload && payload.amount);
      if (!Number.isFinite(amt) || amt <= 0) return;
      const incoming = TB.Rules.merchantIdentity(payload.merchant);
      const inMerchant = incoming.unknown ? '' : incoming.name;
      const inNote = String(payload.note || '').trim();
      const inCreditMeta = String(payload.creditMeta || '').trim();
      if (source === 'flash_checkout_ocr') return this.receiveFlashOcr(payload, amt, inNote);
      // 旧外壳只有空备注的闪购收银台可提供平台提示，普通订单页不参与猜测。
      const checkout = source === 'app_checkout';
      const legacy = inMerchant === '淘宝闪购' && (source === 'flash_cashier' || (source === 'order_screen' && !inNote));
      if (checkout && !TB.Rules.purchaseApp(inMerchant)) return this.recordStage('结账应用不在支持范围');
      if ((checkout || legacy) && !payload.channel) {
        const ts = Number(payload.ts), cents = Math.round(amt*100);
        if (!(ts > 0) || !cents || ts > Date.now()+1000 || (!payload.captureId && Date.now()-ts > 120000)) return;
        const active = this.state.settings.activeLedgerId;
        const ledger = active && active !== 'all' ? active : 'default';
        const store = source !== 'order_screen' ? String(payload.store || '').trim() : '';
        const captureId = mode.enabled && checkout && /^[0-9a-f-]{36}$/i.test(payload.captureId || '') ? payload.captureId : '';
        const hint = {ts,cents,ledger,store,captureId,platform:inMerchant,wallet:legacy?'alipay':'',goods:source !== 'order_screen' && inNote !== inMerchant && inNote !== store ? inNote : ''};
        if (store && (TB.Rules.platformOnly(store) || TB.Rules.merchantIdentity(store).isPackage)) hint.store = '';
        // 优先按可靠结账编号精准回填（乱序通知场景），绝不猜测多笔冲突
        if (captureId) {
          const byId = this.state.transactions.filter(t => t.ledgerId === ledger && t.type === 'expense' && t.checkoutId === captureId);
          if (byId.length > 1) return this.recordStage('结账编号对应多笔付款，未覆盖');
          if (byId.length === 1) {
            const tx = byId[0];
            if (this.applyCashierHint(tx, hint)) {
              this.bindTrace(tx);
              this.saveAndRefresh();
            } else this.recordStage('编号关联 · 账单已核实或条件不符，未覆盖');
            return;
          }
        }
        // 已还原的同编号真实账单可按源时间乱序补全；过期的未匹配提示绝不复活。
        if(Date.now()-ts>120000)return;
        const recent = this.state.transactions.filter(t => t.ledgerId === ledger && t.type === 'expense' &&
          Math.abs(t.createdAt-ts)<=12000 && Math.round(t.amount*100) === cents);
        if (recent.length) {
          const tx = recent[0];
          if (recent.length===1 && tx.status==='pending' && !tx.cashierExcluded && this.applyCashierHint(tx,hint)) {
            this.bindTrace(tx);
            this.saveAndRefresh();
          } else this.recordStage('收银台关联 · 已有同额交易，未覆盖');
          return;
        }
        const prev = this.checkoutHint;
        if (prev && prev.ledger===ledger && Math.abs(ts-prev.ts)<=12000) {
          hint.conflict = prev.conflict || (prev.captureId && captureId && prev.captureId !== captureId) || prev.platform!==hint.platform || prev.cents!==cents || (prev.store && store && prev.store!==store) ||
            (prev.goods && hint.goods && prev.goods!==hint.goods);
          if (!hint.conflict) { hint.store ||= prev.store; hint.goods ||= prev.goods; }
        }
        this.checkoutHint = hint;
        setTimeout(() => { if (this.checkoutHint === hint) this.checkoutHint = null; }, 120000);
        this.recordStage('收银台关联 · 暂存平台线索，等待付款');
        return;
      }
      // 历史凭证回调带的是打开时间。同名同价也不足以确定原账单。
      if (source === 'stale_voucher') {
        this.recordStage('历史凭证缺少交易编号，未自动补全');
        return;
      }
      if (!inMerchant && !inNote && !inCreditMeta && !(incoming.unknown && payload.fallbackCreate)) return this.recordStage('补全缺少有效字段，未修改');
      const metaParsed = inCreditMeta ? TB.Rules.parseNotification(`已支付 ¥${amt.toFixed(2)}${inCreditMeta}`, payload.channel || '') : null;

      const channel = payload.channel || '';
      const nowMs = Date.now();
      const payloadTime = Number(payload.ts);
      const seenAt = payloadTime > 0 && payloadTime <= nowMs + 60000 ? payloadTime : nowMs;
      // 打开订单页的时间不等于原交易时间，缺少编号时不能跨天猜测。
      const maxAgeMs = 120000;
      let expired=0, rejected=0;
      const vagueNames = new Set(['微信支付', '支付宝支出', '未知商户', '拼多多平台商户', '淘宝平台商户', '京东平台商户']);
      const placeholderNotes = new Set(['', '待确认分类', '先用后付', '自动扣款', '免密扣款']);
      const isPlaceholderNote = (n) => placeholderNotes.has(TB.Rules.purchaseNote(n));

      const candidates = this.state.transactions.filter((t) => {
        const active = this.state.settings.activeLedgerId;
        if ((t.ledgerId || 'default') !== (active && active !== 'all' ? active : 'default')) return false;
        if (t.type !== 'expense' || t.possibleDup || t.source !== 'auto' || t.needsReview || t.social || t.userReviewed) return false;
        if (Math.abs(Number(t.amount || 0) - amt) > 0.005) return false;
        if (channel && t.channel && t.channel !== channel) return false;
        const ts = Number(t.createdAt || new Date(String(t.datetime || '').replace(' ', 'T')).getTime() || 0);
        if (!(ts > 0) || Math.abs(seenAt - ts) > maxAgeMs) { expired++;return false; }
        const curM = String(t.merchant || '').trim();
        const isVagueMerchant = vagueNames.has(curM) ||
          (t.status === 'pending' && (t.merchantFromPackage || TB.Rules.merchantIdentity(curM).isPackage));
        // 安全保护：来自电商订单屏的“事后回填”只补全仍为模糊名或同一平台的账单，绝不误覆盖无关商户（如瑞幸/大米先生）
        if (inMerchant && !isVagueMerchant && curM !== inMerchant && !vagueNames.has(inMerchant)) return false;
        const sameMerchant = inMerchant && curM === inMerchant && !vagueNames.has(curM);
        if (sameMerchant && !TB.Rules.platformOnly(curM)) return true;
        if (TB.Rules.platformOnly(inMerchant) && (source==='order_screen'||sameMerchant)) {rejected++;return false;}
        if (source === 'order_screen' && inMerchant && t.platform === inMerchant && Math.abs(seenAt - ts) <= 120000) return true;
        // 缺商户的候选只在接近支付的时段回填。历史页打开的时间不等于支付时间。
        return Boolean(channel) && Math.abs(seenAt - ts) <= 120000;
      });
      this.recordStage('补全匹配 · 候选 '+candidates.length+' · 超时 '+expired+' · 仅平台排除 '+rejected);
      if (candidates.length === 0) {
        this.recordStage(payload.fallbackCreate?'凭证无原单，尝试新建':'无可靠关联，未改动账单');
        // 分享/选图手动识别时，若没有可补全的历史同额账单，则自动新建一笔（防重不丢单）
        if (payload.fallbackCreate) {
          // 手动补录同一张凭证时，不重复生成已完整的记录。
          const active = this.state.settings.activeLedgerId;
          const ledger = active && active !== 'all' ? active : 'default';
          if (inMerchant && this.state.transactions.some(t =>
            (t.ledgerId || 'default') === ledger && t.type === 'expense' &&
            t.merchant === inMerchant && (!channel || channel === t.channel) &&
            Math.abs(Number(t.amount) - amt) < 0.005 && inNote && inNote === t.note &&
            nowMs - Number(t.createdAt || 0) <= 30000)) return;
          const ch = ['alipay', 'wechat', 'jd', 'unionpay', 'bank', 'ecny'].includes(channel) ? channel : 'wechat';
          const chName = {alipay:'支付宝', wechat:'微信支付', jd:'京东金融', unionpay:'云闪付', bank:'银行', ecny:'数字人民币'}[ch];
          const originName=ch==='bank' && /^[\u4e00-\u9fa5]{2,8}银行$/.test(payload.bankName||'') ? payload.bankName : chName;
          const mName = incoming.unknown ? (String(payload.merchant||"").trim() || chName) : (inMerchant || chName);
          const raw = inNote
            ? `${originName}：已支付 ¥${amt.toFixed(2)}，商户：${mName}，商品：${inNote}`
            : `${originName}：已支付 ¥${amt.toFixed(2)}，商户：${mName}`;
          this.handleIncomingNotification({ rawText: raw, channelHint: ch,ts:seenAt, reviewShot:source==='ocr_shot' });
        }
        return;
      }

      // 同金额有多个候选时，不以最近一次代替订单身份。
      if (candidates.length !== 1) { this.recordStage('同额多笔，未自动补全'); return; }
      const target = candidates[0];
      this.bindTrace(target);
      const oldMerchant=target.merchant,oldNote=target.note;
      let changed = false;
      const currentIsPackage = target.status === 'pending' &&
        (target.merchantFromPackage || TB.Rules.merchantIdentity(target.merchant).isPackage);
      if (inMerchant && !(currentIsPackage && TB.Rules.platformOnly(inMerchant)) && (vagueNames.has(String(target.merchant || '').trim()) || currentIsPackage) && target.merchant !== inMerchant) {
        target.merchant = inMerchant;
        target.shopName = inMerchant;
        target.merchantFromPackage = incoming.isPackage;
        changed = true;
      }
      if (inNote && isPlaceholderNote(target.note) && target.note !== inNote) {
        // 避免用 “先用后付” 覆盖掉已经存在的更具体备注
        if (!placeholderNotes.has(inNote) || !String(target.note || '').trim() || target.note === '待确认分类') {
          target.note = inNote;
          target.shopItem = inNote;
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
      if (!changed) {this.recordStage('已有有效字段，未覆盖');return;}
      this.recordStage('补全采用 · 商户改变 '+(oldMerchant!==target.merchant)+' · 商品改变 '+(oldNote!==target.note));
      const reCls = TB.Rules.classify(
        { ...target, rawText: `${target.merchant} ${target.note || ''}` },
        this.state
      );
      if (target.status === 'pending' && reCls.matched && !incoming.unknown && !TB.Rules.merchantIdentity(target.merchant).isPackage && target.merchant !== '未知商户') {
        target.category = reCls.category;
        if (this.state.settings.silentAutoRecord && !currentIsPackage && TB.Rules.autoRecordAllowed(target)) {
          target.status = 'confirmed';
        }
      }
      if (!target.debugTrace) target.debugTrace = { rawText: '', channelHint: target.channel || '', events: [] };
      if (!Array.isArray(target.debugTrace.events)) target.debugTrace.events = [];
      target.debugTrace.events.push({
        at: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        step: `回填(${source || 'enrich'})`,
        detail: '已补全交易信息'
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
    void TB.Rules.refreshMerchantNames();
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
      if (TB.Modules.adskip && TB.Modules.adskip.handleBack && TB.Modules.adskip.handleBack(app)) {
        return;
      }
      if (TB.Modules.quota && TB.Modules.quota.handleBack && TB.Modules.quota.handleBack(app)) {
        return;
      }
      if (TB.Modules.settings && TB.Modules.settings.handleBack && TB.Modules.settings.handleBack(app)) {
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

    if (TB.Storage.hasReadError()) app.toast('读取本地账本失败，已阻止覆盖原数据。请检查存储或恢复有效备份。');
    try {
      const next = sessionStorage.getItem('ptExpectedVersion');
      if (next) {
        sessionStorage.removeItem('ptExpectedVersion');
        app.toast(next === TB.MODULE_VERSION ? '前端已更新至 v' + next : '未加载目标版本，当前前端 v' + TB.MODULE_VERSION);
      }
    } catch (_) {}
    // 仅在 http(s) localhost 或 HTTPS 站点下注册 Service Worker，避免双击 file:// 时报错
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  window.Toolbox.App = app;
  if(app.recognitionEvents.length) app.pruneTrace();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
