/* 无感记账模块：月份切换、月度预算、不计收支、一键全确认、删除撤销、UTF-8/GBK CSV 导入 */
(function () {
  window.Toolbox = window.Toolbox || {};
  window.Toolbox.Modules = window.Toolbox.Modules || {};

  function currentMonth() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function shiftMonth(monthKey, delta) {
    const [y, m] = String(monthKey).split('-').map(Number);
    const d = new Date(y, (m - 1) + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  function formatMonthLabel(monthKey) {
    const [y, m] = String(monthKey).split('-');
    return `${y}年${Number(m)}月`;
  }

  function daysLeftInMonth(monthKey) {
    const now = new Date();
    const curKey = currentMonth();
    if (monthKey !== curKey) return 0;
    const [y, m] = monthKey.split('-').map(Number);
    const totalDays = new Date(y, m, 0).getDate();
    return Math.max(1, totalDays - now.getDate() + 1);
  }

  const ui = {
    subTab: 'all', // all | pending | stats
    catFilter: 'all',
    dayFilter: '', // 如 2026-12-18，点热力图某一天快速筛选
    reimburseOnly: false,
    debtOnly: false,
    query: '',
    month: currentMonth()
  };

  function creditAccountLabel(acc) {
    if (acc === 'huabei') return '花呗';
    if (acc === 'baitiao') return '京东白条';
    if (acc === 'credit_card') return '信用卡';
    return '';
  }

  function calcDebtSummary(allTx) {
    const byAcc = { huabei: 0, baitiao: 0, credit_card: 0 };
    (allTx || []).forEach((t) => {
      if (!t || t.possibleDup || !t.creditAccount) return;
      const acc = t.creditAccount;
      if (!Object.prototype.hasOwnProperty.call(byAcc, acc)) return;
      if (t.isRepayment || t.type === 'ignore') {
        if (t.isRepayment) byAcc[acc] -= Number(t.amount || 0);
      } else if (t.type === 'expense') {
        const fee = Number(t.feeTotal || 0);
        byAcc[acc] += Number(t.amount || 0) + (Number.isFinite(fee) && fee > 0 ? fee : 0);
      } else if (t.type === 'refund') {
        byAcc[acc] -= Number(t.amount || 0);
      }
    });
    Object.keys(byAcc).forEach((k) => { byAcc[k] = Math.max(0, Math.round(byAcc[k] * 100) / 100); });
    const total = Math.round((byAcc.huabei + byAcc.baitiao + byAcc.credit_card) * 100) / 100;
    return { total, byAcc };
  }

  /* 安全算式求值（零 eval）：支持 18+6.5、12*2-3、30/4 等简单表达式 */
  function safeEvalAmount(expr) {
    const clean = String(expr || '').replace(/[¥￥,\s]/g, '').replace(/×/g, '*').replace(/÷/g, '/').replace(/（/g, '(').replace(/）/g, ')');
    if (!clean || !/^[0-9.+\-*/()]+$/.test(clean)) return NaN;
    const tokens = clean.match(/\d+(?:\.\d+)?|\.\d+|[+\-*/()]/g);
    if (!tokens) return NaN;
    let pos = 0;
    const parseExpr = () => {
      let val = parseTerm();
      while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
        const op = tokens[pos++];
        const r = parseTerm();
        val = op === '+' ? val + r : val - r;
      }
      return val;
    };
    const parseTerm = () => {
      let val = parseFactor();
      while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
        const op = tokens[pos++];
        const r = parseFactor();
        val = op === '*' ? val * r : (r === 0 ? NaN : val / r);
      }
      return val;
    };
    const parseFactor = () => {
      const tok = tokens[pos];
      if (tok === '(') {
        pos++;
        const v = parseExpr();
        if (tokens[pos] === ')') pos++;
        return v;
      }
      if (tok === '+') { pos++; return parseFactor(); }
      if (tok === '-') { pos++; return -parseFactor(); }
      pos++;
      return parseFloat(tok);
    };
    const res = parseExpr();
    if (pos !== tokens.length || !Number.isFinite(res) || res <= 0) return NaN;
    return Math.round(res * 100) / 100;
  }

  /* 三餐时段智能推断 */
  function suggestMealNote(dateStr) {
    const d = dateStr ? new Date(String(dateStr).replace(' ', 'T')) : new Date();
    const h = isNaN(d.getTime()) ? new Date().getHours() : d.getHours();
    if (h >= 5 && h < 10) return '早餐';
    if (h >= 11 && h < 14) return '午餐';
    if (h >= 14 && h < 17) return '下午茶';
    if (h >= 17 && h < 21) return '晚餐';
    return '夜宵';
  }

  /* 一句话自然语言速记解析，如 "昨晚打车回家 38" / "午饭 18+6.5 支付宝" / "工资 8500" */
  function parseQuickInput(raw, app) {
    let text = String(raw || '').trim();
    if (!text) return null;

    let type = 'expense';
    if (/工资|奖金|收入|进账|发薪|兼职|报销到账/.test(text)) type = 'income';
    else if (/退款|退回/.test(text)) type = 'refund';
    else if (/还款|转账给自己|不计收支/.test(text)) type = 'ignore';

    let channel = 'wechat';
    if (/支付宝|花呗|余额宝/.test(text)) { channel = 'alipay'; text = text.replace(/支付宝|余额宝/g, ''); }
    else if (/京东白条|白条|京东金融/.test(text)) { channel = 'jd'; text = text.replace(/京东金融/g, ''); }
    else if (/云闪付/.test(text)) { channel = 'unionpay'; text = text.replace(/云闪付/g, ''); }
    else if (/数字人民币/.test(text)) { channel = 'ecny'; text = text.replace(/数字人民币/g, ''); }
    else if (/现金|银行卡|手动/.test(text)) { channel = 'manual'; text = text.replace(/现金|银行卡|手动/g, ''); }
    else if (/微信/.test(text)) { text = text.replace(/微信支付|微信/g, ''); }

    let creditAccount = '';
    if (/花呗/.test(raw)) { creditAccount = 'huabei'; text = text.replace(/花呗/g, ''); }
    else if (/京东白条|白条/.test(raw)) { creditAccount = 'baitiao'; text = text.replace(/京东白条|白条/g, ''); }
    else if (/信用卡|分付/.test(raw)) { creditAccount = 'credit_card'; }

    let installments = 0;
    const pm = raw.match(/(\d{1,2})\s*期/);
    if (pm && Number(pm[1]) >= 2 && Number(pm[1]) <= 60) {
      installments = Number(pm[1]);
      text = text.replace(pm[0], '');
    }
    let isInterestFree = /免息|0利息/.test(raw);
    let feeTotal = isInterestFree ? 0 : null;
    const fm = raw.match(/(?:利息|手续费)\s*[:：]?\s*(\d+(?:\.\d{1,2})?)/);
    if (!isInterestFree && fm) {
      feeTotal = parseFloat(fm[1]);
      text = text.replace(fm[0], '');
    }
    text = text.replace(/免息|0利息/g, '');

    let reimburseStatus = 'none';
    if (/待报销|报销|垫付/.test(text) && type === 'expense') {
      reimburseStatus = 'pending';
      text = text.replace(/待报销|垫付/g, '');
    }

    const now = new Date();
    const pad = window.Toolbox.Storage.pad;
    let d = new Date(now);
    if (/前天/.test(text)) { d.setDate(d.getDate() - 2); text = text.replace(/前天/g, ''); }
    else if (/昨天|昨晚|昨儿/.test(text)) { d.setDate(d.getDate() - 1); text = text.replace(/昨晚|昨天|昨儿/g, ''); }
    else {
      const dm = text.match(/(\d{1,2})月(\d{1,2})日?/);
      if (dm) {
        d = new Date(now.getFullYear(), Number(dm[1]) - 1, Number(dm[2]));
        text = text.replace(dm[0], '');
      }
    }
    const datetime = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;

    // 优先提取含运算符或小数的金额表达式
    const exprMatch = text.match(/(\d+(?:\.\d+)?(?:\s*[+\-*/×÷]\s*\d+(?:\.\d+)?)+)/) ||
      text.match(/[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元?/);
    if (!exprMatch) return null;
    const amount = safeEvalAmount(exprMatch[1]);
    if (!Number.isFinite(amount) || amount <= 0) return null;

    const rest = text.replace(exprMatch[0], ' ').replace(/[¥￥元花了消费买支出]/g, ' ').replace(/\s+/g, ' ').trim();
    const merchant = rest || (type === 'income' ? '收入' : type === 'refund' ? '退款' : '日常消费');

    let category = 'other';
    if (type === 'expense') {
      const cls = window.Toolbox.Rules.classify({ type, merchant, rawText: raw }, app.state);
      if (cls.matched) category = cls.category;
      else if (/早饭|早餐|午饭|午餐|晚饭|晚餐|夜宵|外卖|咖啡|奶茶|零食|吃饭|火锅|烧烤|饭/.test(raw)) category = 'food';
      else if (/打车|滴滴|地铁|公交|高铁|油费|停车|骑车|火车|机票/.test(raw)) category = 'transport';
      else if (/超市|水果|纸巾|买菜|日用|洗发|牙膏/.test(raw)) category = 'grocery';
      else if (/电影|游戏|唱歌|旅游|门票/.test(raw)) category = 'fun';
      else if (/房租|水电|燃气|物业|宽带|话费/.test(raw)) category = 'home';
      else if (/药|医院|挂号|体检|看病/.test(raw)) category = 'medical';
      else if (/衣服|裤子|鞋|外套|帽/.test(raw)) category = 'clothing';
      else if (/耳机|键盘|鼠标|手机|电脑|充电|数码/.test(raw)) category = 'digital';
      else if (/红包|礼物|请客|份子/.test(raw)) category = 'social';
    }
    const note = category === 'food' && /早饭|早餐|午饭|午餐|下午茶|晚饭|晚餐|夜宵/.test(raw)
      ? (raw.match(/早饭|早餐|午饭|午餐|下午茶|晚饭|晚餐|夜宵/)[0].replace('早饭', '早餐').replace('午饭', '午餐').replace('晚饭', '晚餐'))
      : '';

    return { type, amount, merchant, category, channel, datetime, note, reimburseStatus, creditAccount, installments, feeTotal, isInterestFree };
  }

  /* 启动与渲染时自动检查并生成当月到期的「周期固定账单」 */
  function runRecurringBills(app) {
    const list = Array.isArray(app.state.recurringBills) ? app.state.recurringBills : [];
    if (list.length === 0) return 0;
    const now = new Date();
    const curMonth = currentMonth();
    const pad = window.Toolbox.Storage.pad;
    let added = 0;

    list.forEach((rule) => {
      if (!rule || rule.enabled === false) return;
      if (rule.lastGeneratedMonth === curMonth) return;
      const targetDay = Math.min(28, Math.max(1, Number(rule.dayOfMonth) || 1));
      if (now.getDate() < targetDay) return;

      const dt = `${curMonth}-${pad(targetDay)} 09:00`;
      app.state.transactions.unshift({
        id: window.Toolbox.Storage.uid('tx'),
        type: rule.type || 'expense',
        amount: Math.max(0.01, Number(rule.amount) || 0),
        merchant: rule.name || '固定账单',
        note: rule.note || '周期自动入账',
        category: rule.category || 'home',
        channel: rule.channel || 'manual',
        source: 'recurring',
        status: 'confirmed',
        datetime: dt,
        reimburseStatus: 'none',
        linkedAssetId: null
      });
      rule.lastGeneratedMonth = curMonth;
      added++;
    });

    if (added > 0) {
      window.Toolbox.Storage.save(app.state);
    }
    return added;
  }

  function setSubTab(tab) {
    ui.subTab = tab;
  }

  function channelBadge(channel) {
    if (channel === 'wechat') return '<span class="tag tag-wechat">微信</span>';
    if (channel === 'alipay') return '<span class="tag tag-alipay">支付宝</span>';
    if (channel === 'jd') return '<span class="tag tag-jd">京东</span>';
    if (channel === 'unionpay') return '<span class="tag tag-unionpay">云闪付</span>';
    if (channel === 'ecny') return '<span class="tag tag-ecny">数币</span>';
    if (channel === 'bank') return '<span class="tag tag-bank">银行</span>';
    return '<span class="tag tag-manual">手动</span>';
  }

  function formatMonth(dt) {
    return String(dt || '').slice(0, 7);
  }

  function isBackupOverdue(settings) {
    const daysLimit = Number(settings.backupRemindDays || 0);
    if (daysLimit <= 0) return null;
    if (!settings.lastBackupAt) return { never: true, days: daysLimit };
    const lastDate = new Date(String(settings.lastBackupAt).replace(' ', 'T'));
    if (isNaN(lastDate.getTime())) return null;
    const diffDays = Math.floor((Date.now() - lastDate.getTime()) / 86400000);
    if (diffDays >= daysLimit) return { never: false, days: diffDays };
    return null;
  }

  function renderTxCard(tx, app) {
    const cat = window.Toolbox.Storage.getExpenseCategory(tx.category);
    const isPending = tx.status === 'pending';
    const isDup = Boolean(tx.possibleDup);
    const isLinked = Boolean(tx.linkedAssetId);
    const isIgnore = tx.type === 'ignore';
    const timeShort = String(tx.datetime || '').slice(11, 16);
    const amtPrefix = isIgnore ? '' : (tx.type === 'expense' ? '-' : '+');
    const amtClass = isDup ? 'ignore' : tx.type;
    const typeLabel = tx.type === 'refund'
      ? ' · 退款'
      : tx.type === 'income'
        ? ' · 收入'
        : isIgnore
          ? ' · 不计收支'
          : '';
    const emoji = tx.type === 'income' ? '💰' : tx.type === 'refund' ? '↩️' : isIgnore ? '🔄' : cat.emoji;

    return `
      <div class="tx-card ${isPending ? 'pending' : ''} ${isIgnore || isDup ? 'ignored' : ''}" data-tx-id="${app.esc(tx.id)}">
        <div class="tx-row" data-edit-tx="${app.esc(tx.id)}">
          <div class="tx-emoji">${emoji}</div>
          <div class="tx-main">
            <div class="tx-title-row">
              <span class="tx-merchant">${app.esc(tx.merchant)}</span>
              ${isDup ? '<span class="tag tag-danger">疑似重复</span>' : (isPending ? '<span class="tag tag-pending">待确认</span>' : '')}
              ${isIgnore ? '<span class="tag tag-ignore">不计收支</span>' : ''}
              ${tx.creditAccount ? `<span class="tag tag-debt">${app.esc(creditAccountLabel(tx.creditAccount))}${tx.isRepayment ? '还款' : ''}</span>` : ''}
              ${tx.installments >= 2 ? `<span class="tag tag-period">${Number(tx.installments)}期</span>` : ''}
              ${tx.installments >= 2 && tx.isInterestFree ? '<span class="tag tag-auto">免息</span>' : (tx.feeTotal > 0 ? `<span class="tag tag-danger">息 ¥${Number(tx.feeTotal).toFixed(2)}</span>` : '')}
              ${tx.reimburseStatus === 'pending' ? '<span class="tag tag-reimburse">待报销</span>' : (tx.reimburseStatus === 'done' ? '<span class="tag tag-reimbursed">已报销</span>' : '')}
              ${Array.isArray(tx.mergedParts) && tx.mergedParts.length >= 2 ? `<span class="tag tag-manual">已合并 ${tx.mergedParts.length} 笔</span>` : ''}
              ${tx.aiEnhanced ? '<span class="tag tag-auto">AI</span>' : (tx.source === 'auto' && tx.confidenceLevel === 'low' && tx.type === 'expense' ? '<span class="tag tag-pending">待精修</span>' : '')}
              ${isLinked ? '<span class="tag tag-linked">已入归物本</span>' : ''}
            </div>
            <div class="tx-meta">
              ${channelBadge(tx.channel)}
              <span>${app.esc(isIgnore ? '内部/代付' : cat.name)}${typeLabel}</span>
              ${tx.source === 'auto' ? '<span class="tag tag-auto">自动</span>' : tx.source === 'recurring' ? '<span class="tag tag-recurring">周期</span>' : tx.source === 'csv' ? '<span class="tag tag-manual">账单导入</span>' : ''}
              <span>${app.esc(timeShort)}</span>
              ${tx.note ? `<span>· ${app.esc(tx.note)}</span>` : ''}
            </div>
          </div>
          <div class="tx-amount ${amtClass}">${amtPrefix}¥${Number(tx.amount).toFixed(2)}</div>
        </div>
        ${(isPending || tx.reimburseStatus === 'pending' || (tx.type === 'expense' && !isLinked && Number(tx.amount) >= app.state.settings.assetThreshold)) ? `
          <div class="tx-actions">
            ${isDup ? `
              <button class="btn btn-sm btn-primary" type="button" data-keep-dup="${app.esc(tx.id)}">仍要记账</button>
              <button class="btn btn-sm btn-danger" type="button" data-drop-dup="${app.esc(tx.id)}">忽略重复</button>
            ` : isPending ? `
              <button class="btn btn-sm btn-primary" type="button" data-confirm-tx="${app.esc(tx.id)}">确认并记住</button>
              <button class="btn btn-sm btn-warning" type="button" data-reclass-tx="${app.esc(tx.id)}">改分类</button>
            ` : ''}
            ${tx.reimburseStatus === 'pending' ? `
              <button class="btn btn-sm btn-soft" type="button" data-mark-reimbursed="${app.esc(tx.id)}">标记已报销</button>
            ` : ''}
            ${tx.type === 'expense' && !isLinked && !isDup ? `
              <button class="btn btn-sm btn-soft" type="button" data-to-asset="${app.esc(tx.id)}">纳入归物本</button>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }

  function renderStats(monthTx, app, allTx) {
    const expenses = monthTx.filter((t) => t.type === 'expense' && !t.possibleDup);
    const total = expenses.reduce((s, t) => s + Number(t.amount || 0), 0);

    // 计算月历热力图与零消费日
    const [y, m] = ui.month.split('-').map(Number);
    const daysInMonth = new Date(y, m, 0).getDate();
    const firstWeekday = (new Date(y, m - 1, 1).getDay() + 6) % 7; // 周一=0
    const now = new Date();
    const isCurMonth = ui.month === currentMonth();
    const elapsedDays = isCurMonth ? now.getDate() : daysInMonth;
    const todayStr = window.Toolbox.Storage.formatDateOffset(0);
    const pad = window.Toolbox.Storage.pad;

    const byDay = {};
    expenses.forEach((t) => {
      const dk = String(t.datetime || '').slice(0, 10);
      byDay[dk] = (byDay[dk] || 0) + Number(t.amount || 0);
    });
    const maxDay = Math.max(1, ...Object.values(byDay));
    let zeroDays = 0;
    const cells = [];
    for (let b = 0; b < firstWeekday; b++) cells.push('<div class="heatmap-cell blank"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const dk = `${ui.month}-${pad(d)}`;
      const val = byDay[dk] || 0;
      const isFuture = isCurMonth && d > now.getDate();
      if (!isFuture && val <= 0) zeroDays++;
      let lv = 'lv0';
      if (val > 0) {
        const ratio = val / maxDay;
        lv = ratio >= 0.72 ? 'lv4' : ratio >= 0.44 ? 'lv3' : ratio >= 0.18 ? 'lv2' : 'lv1';
      }
      const amtShort = val >= 1000 ? `${(val / 1000).toFixed(1)}k` : (val > 0 ? `${Math.round(val)}` : '');
      cells.push(`
        <button class="heatmap-cell ${lv} ${dk === todayStr ? 'today' : ''}" type="button" data-heatmap-day="${dk}" style="${isFuture ? 'opacity:0.35;' : ''}" title="${dk} · ¥${val.toFixed(2)}">
          <span class="heatmap-day">${d}</span>
          ${amtShort ? `<span class="heatmap-amt">${amtShort}</span>` : ''}
        </button>
      `);
    }

    // 较上月同期对比（当月取 1..今天，历史月取整月）
    const prevKey = shiftMonth(ui.month, -1);
    const prevSameSum = (allTx || []).filter((t) => {
      if (t.type !== 'expense' || t.possibleDup) return false;
      if (formatMonth(t.datetime) !== prevKey) return false;
      const dd = Number(String(t.datetime || '').slice(8, 10)) || 1;
      return dd <= elapsedDays;
    }).reduce((s, t) => s + Number(t.amount || 0), 0);
    const diffPrev = total - prevSameSum;
    const insightHtml = `
      <div class="insight-strip">
        <div class="insight-box">
          <div class="insight-label">较上月同期</div>
          <div class="insight-val ${diffPrev > 0 ? 'up' : 'down'}">${prevSameSum <= 0 ? '暂无对比' : `${diffPrev > 0 ? '+' : '-'}¥${Math.abs(diffPrev).toFixed(0)}`}</div>
        </div>
        <div class="insight-box">
          <div class="insight-label">零消费日</div>
          <div class="insight-val down">${zeroDays} 天 <span style="font-size:11px;font-weight:500;color:var(--text-faint);">/ ${elapsedDays} 天</span></div>
        </div>
      </div>
    `;

    const heatmapHtml = `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <span style="font-size:14px;font-weight:700;">${formatMonthLabel(ui.month)}消费热力图</span>
          <span style="font-size:11px;color:var(--text-faint);">点击日期筛明细</span>
        </div>
        <div class="heatmap-weekdays"><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span><span>日</span></div>
        <div class="heatmap-grid">${cells.join('')}</div>
      </div>
    `;

    if (total <= 0) {
      const isAndroid = window.Toolbox.Bridge.isAndroidShell();
      return `${insightHtml}${heatmapHtml}
        <div class="empty-state">
          <div class="empty-emoji">📊</div>
          <div class="empty-title">${formatMonthLabel(ui.month)}暂无支出记录</div>
          <div class="empty-desc">${isAndroid ? '点右下角 + 记一笔即可查看分类占比' : '点右下角 + 记一笔，或点击“模拟付款”体验自动归类'}</div>
        </div>
        <button class="btn btn-soft btn-block" type="button" id="statsOpenRecurringBtn">🔁 管理周期固定账单（房租 / 话费 / 会员）</button>
      `;
    }

    const byCat = {};
    expenses.forEach((t) => {
      byCat[t.category] = (byCat[t.category] || 0) + Number(t.amount || 0);
    });

    const rows = Object.keys(byCat)
      .map((catId) => ({ cat: window.Toolbox.Storage.getExpenseCategory(catId), amount: byCat[catId] }))
      .sort((a, b) => b.amount - a.amount);

    return `${insightHtml}${heatmapHtml}
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <span style="font-size:14px;font-weight:700;">${formatMonthLabel(ui.month)}支出分类占比</span>
          <span style="font-size:11px;color:var(--text-faint);">点击查看明细</span>
        </div>
        ${rows.map((r) => {
          const pct = Math.max(2, Math.round((r.amount / total) * 100));
          return `
            <div class="stat-row clickable" data-drill-cat="${app.esc(r.cat.id)}" title="查看${app.esc(r.cat.name)}明细">
              <div class="stat-top">
                <span>${r.cat.emoji} ${app.esc(r.cat.name)}</span>
                <span style="font-weight:700;font-variant-numeric:tabular-nums;">¥${r.amount.toFixed(2)} <span style="color:var(--text-faint);font-weight:500;">${pct}% ›</span></span>
              </div>
              <div class="stat-bar-bg"><div class="stat-bar-fill" style="width:${pct}%"></div></div>
            </div>
          `;
        }).join('')}
      </div>
      <button class="btn btn-soft btn-block" type="button" id="statsOpenRecurringBtn">🔁 管理周期固定账单（房租 / 话费 / 会员）</button>
    `;
  }

  function getLedgers(app) {
    if (!Array.isArray(app.state.ledgers) || app.state.ledgers.length === 0) {
      app.state.ledgers = [{ id: 'default', name: '日常账本', emoji: '📒', monthlyBudget: Number(app.state.settings.monthlyBudget || 3000) }];
    }
    return app.state.ledgers;
  }

  function getActiveLedgerId(app) {
    const id = app.state.settings.activeLedgerId || 'default';
    if (id === 'all') return 'all';
    const list = getLedgers(app);
    return list.some((l) => l.id === id) ? id : 'default';
  }

  function getActiveLedgerBudget(app, activeId) {
    const list = getLedgers(app);
    if (activeId === 'all') {
      return list.reduce((s, l) => s + Math.max(0, Number(l.monthlyBudget || 0)), 0);
    }
    const found = list.find((l) => l.id === activeId);
    return found ? Math.max(0, Number(found.monthlyBudget || 0)) : Math.max(0, Number(app.state.settings.monthlyBudget || 0));
  }

  function txInLedger(tx, activeId) {
    if (activeId === 'all') return true;
    return (tx.ledgerId || 'default') === activeId;
  }

  function ledgerNameById(app, ledgerId) {
    const list = getLedgers(app);
    const found = list.find((l) => l.id === (ledgerId || 'default'));
    return found ? `${found.emoji || '📒'} ${found.name}` : '📒 日常账本';
  }

  function render(container, app) {
    runRecurringBills(app);
    const ledgers = getLedgers(app);
    const activeLedgerId = getActiveLedgerId(app);
    const activeLedgerObj = activeLedgerId === 'all'
      ? { id: 'all', name: '全部账本', emoji: '📊' }
      : (ledgers.find((l) => l.id === activeLedgerId) || ledgers[0]);

    const allTx = [...app.state.transactions]
      .filter((t) => txInLedger(t, activeLedgerId))
      .sort((a, b) => String(b.datetime).localeCompare(String(a.datetime)));
    const monthTx = allTx.filter((t) => formatMonth(t.datetime) === ui.month);
    /* 疑似重复项在用户点击“仍要记账”前不计入收支汇总与预算 */
    const activeMonthTx = monthTx.filter((t) => !t.possibleDup);
    const expenseSum = activeMonthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
    const refundSum = activeMonthTx.filter((t) => t.type === 'refund').reduce((s, t) => s + Number(t.amount), 0);
    const incomeSum = activeMonthTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const netExpense = Math.max(0, expenseSum - refundSum);
    const pendingList = allTx.filter((t) => t.status === 'pending');
    const reimburseList = allTx.filter((t) => t.reimburseStatus === 'pending' && !t.possibleDup);
    const reimburseSum = reimburseList.reduce((s, t) => s + Number(t.amount || 0), 0);
    const debt = calcDebtSummary(allTx);

    const budget = getActiveLedgerBudget(app, activeLedgerId);
    const budgetPct = budget > 0 ? Math.min(100, Math.round((netExpense / budget) * 100)) : 0;
    const budgetRemain = budget - netExpense;
    const daysLeft = daysLeftInMonth(ui.month);
    const dailyAllowance = budget > 0 && daysLeft > 0 ? budgetRemain / daysLeft : 0;
    const overdueBackup = isBackupOverdue(app.state.settings);

    app.setHeader('无感记账', `
      <button class="header-pill-btn assets" id="ledgerOpenAssetsBtn" type="button" title="打开归物本">
        ${window.Toolbox.icon('box', 14)}
        <span>归物</span>
      </button>
      <button class="icon-btn" id="ledgerOcrBtn" type="button" title="离线 OCR 识别账单截图">
        ${window.Toolbox.icon('scan', 17)}
      </button>
      <button class="icon-btn" id="ledgerCsvBtn" type="button" title="导入微信/支付宝账单 CSV">
        ${window.Toolbox.icon('upload', 17)}
      </button>
    `);
    app.setFab({
      label: '手动记一笔',
      variant: 'ledger',
      onClick: () => openTxModal(app, null)
    });

    const filtered = allTx.filter((t) => {
      /* 待报销跨月份全部展示 */
      if (ui.debtOnly) {
        if (!t.creditAccount || t.possibleDup) return false;
      } else if (ui.reimburseOnly) {
        if (t.reimburseStatus !== 'pending' || t.possibleDup) return false;
      } else if (ui.dayFilter) {
        if (String(t.datetime || '').slice(0, 10) !== ui.dayFilter) return false;
      } else if (ui.subTab === 'pending') {
        if (t.status !== 'pending') return false;
      } else if (formatMonth(t.datetime) !== ui.month) {
        return false;
      }
      if (ui.catFilter !== 'all' && t.category !== ui.catFilter) return false;
      if (ui.query) {
        const q = ui.query.toLowerCase();
        if (!`${t.merchant} ${t.note || ''}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    let listHtml = '';
    if (ui.subTab === 'stats') {
      listHtml = renderStats(monthTx, app, allTx);
    } else if (filtered.length === 0) {
      const isAndroid = window.Toolbox.Bridge.isAndroidShell();
      listHtml = `
        <div class="empty-state">
          <div class="empty-emoji">${ui.subTab === 'pending' ? '🎉' : '🧾'}</div>
          <div class="empty-title">${ui.subTab === 'pending' ? '没有待确认的账单，真清爽！' : `${formatMonthLabel(ui.month)}暂无匹配记录`}</div>
          <div class="empty-desc">${ui.subTab === 'pending'
            ? (isAndroid ? '所有自动记账都已处理完毕' : '所有待确认账单已处理完毕（预览模式可在模拟面板测试）')
            : '切换其他月份，或点右下角 + 手动记一笔'}</div>
        </div>
      `;
    } else {
      const groups = {};
      filtered.forEach((t) => {
        const d = String(t.datetime || '').slice(0, 10) || '未知日期';
        if (!groups[d]) groups[d] = [];
        groups[d].push(t);
      });
      listHtml = Object.keys(groups).map((day) => {
        const items = groups[day];
        const dayOut = items.filter((i) => i.type === 'expense').reduce((s, i) => s + Number(i.amount), 0);
        return `
          <div class="tx-date-group">
            <span>${app.esc(day)}</span>
            <span>${dayOut > 0 ? `支出 ¥${dayOut.toFixed(2)}` : `${items.length} 笔`}</span>
          </div>
          ${items.map((tx) => renderTxCard(tx, app)).join('')}
        `;
      }).join('');
    }

    container.innerHTML = `
      <div class="card hero-card">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;flex-wrap:wrap;">
          <div class="month-switcher" style="margin-bottom:0;">
            <button class="month-nav-btn" type="button" id="monthPrevBtn" aria-label="上个月">‹</button>
            <button class="month-label-btn" type="button" id="monthResetBtn" title="点击回到本月">${formatMonthLabel(ui.month)}</button>
            <button class="month-nav-btn" type="button" id="monthNextBtn" aria-label="下个月">›</button>
          </div>
          <button class="hero-pill" type="button" id="ledgerBookSwitchBtn" title="切换或管理多账本">
            ${app.esc(activeLedgerObj.emoji || '📒')} ${app.esc(activeLedgerObj.name)} ▾
          </button>
        </div>
        <div class="hero-top">
          <div>
            <div class="hero-label">净支出（已扣退款 · 不含“不计收支”）</div>
            <div class="hero-value">¥${netExpense.toFixed(2)}</div>
          </div>
          ${window.Toolbox.Bridge.isAndroidShell() ? '' : '<button class="hero-pill" type="button" id="ledgerSimBtn">⚡ 模拟付款</button>'}
        </div>
        ${budget > 0 ? `
          <div class="hero-budget" id="heroBudgetBox" title="点击调整月度预算">
            <div class="hero-budget-meta">
              <span>预算 ¥${budget.toLocaleString('zh-CN')} · ${budgetRemain >= 0 ? `剩余 ¥${budgetRemain.toFixed(0)}` : `超支 ¥${Math.abs(budgetRemain).toFixed(0)}`}</span>
              <span>${daysLeft > 0 && budgetRemain > 0 ? `日均可用 ¥${dailyAllowance.toFixed(0)}` : `${budgetPct}%`}</span>
            </div>
            <div class="hero-budget-track">
              <div class="hero-budget-fill ${budgetRemain < 0 ? 'over' : budgetPct >= 80 ? 'warn' : ''}" style="width:${budgetPct}%"></div>
            </div>
          </div>
        ` : `
          <button class="hero-budget-empty" type="button" id="heroBudgetBox">+ 设置本月预算</button>
        `}
        <div class="hero-sub-grid">
          <div>
            <div class="hero-sub-label">本月收入</div>
            <div class="hero-sub-value">¥${incomeSum.toFixed(2)}</div>
          </div>
          <div>
            <div class="hero-sub-label">结余</div>
            <div class="hero-sub-value">¥${(incomeSum - netExpense).toFixed(2)}</div>
          </div>
          <div>
            <div class="hero-sub-label">待确认</div>
            <div class="hero-sub-value">${pendingList.length} 笔</div>
          </div>
        </div>
      </div>

      ${overdueBackup ? `
        <div class="slim-reminder" id="ledgerBackupReminder">
          <span>${overdueBackup.never ? '还没做过数据备份，建议去设置开启私有云备份或导出' : `距上次备份已 ${overdueBackup.days} 天，顺手备份一下更安心`}</span>
          <span class="slim-reminder-link">去备份 ›</span>
        </div>
      ` : ''}

      ${debt.total > 0 ? `
        <div class="debt-bar" id="ledgerDebtBar">
          <span>💳 待还负债：¥${debt.total.toFixed(2)}<span style="opacity:0.82;font-weight:500;">（${[
            debt.byAcc.huabei > 0 ? `花呗 ¥${debt.byAcc.huabei.toFixed(0)}` : '',
            debt.byAcc.baitiao > 0 ? `白条 ¥${debt.byAcc.baitiao.toFixed(0)}` : '',
            debt.byAcc.credit_card > 0 ? `信用卡 ¥${debt.byAcc.credit_card.toFixed(0)}` : ''
          ].filter(Boolean).join(' · ')}）</span></span>
          <span>${ui.debtOnly ? '取消筛选 ×' : '查看 ›'}</span>
        </div>
      ` : ''}

      ${reimburseList.length > 0 ? `
        <div class="reimburse-bar" id="ledgerReimburseBar">
          <span>💼 待报销 / 代付：¥${reimburseSum.toFixed(2)}（${reimburseList.length} 笔）</span>
          <span>${ui.reimburseOnly ? '取消筛选 ×' : '只看这些 ›'}</span>
        </div>
      ` : ''}

      ${ui.dayFilter ? `
        <div style="margin-bottom:4px;">
          <button class="active-filter-pill" type="button" id="clearDayFilterBtn">📅 筛选日期：${app.esc(ui.dayFilter)} ×</button>
        </div>
      ` : ''}

      <div class="segmented">
        <button class="seg-btn ${ui.subTab === 'all' ? 'active' : ''}" type="button" data-subtab="all">全部明细</button>
        <button class="seg-btn ${ui.subTab === 'pending' ? 'active' : ''}" type="button" data-subtab="pending">
          待确认 ${pendingList.length > 0 ? `<span class="seg-count">${pendingList.length}</span>` : ''}
        </button>
        <button class="seg-btn ${ui.subTab === 'stats' ? 'active' : ''}" type="button" data-subtab="stats">分类统计</button>
      </div>

      ${ui.subTab === 'pending' && pendingList.length > 0 ? `
        <div class="batch-strip">
          <span style="font-size:12px;color:var(--text-sub);">共 <strong>${pendingList.length}</strong> 笔待确认</span>
          <button class="btn btn-sm btn-primary" type="button" id="confirmAllPendingBtn">一键全确认</button>
        </div>
      ` : ''}

      ${ui.subTab !== 'stats' ? `
        <div class="toolbar-row">
          <input class="search-input" id="ledgerSearch" type="search" value="${app.esc(ui.query)}" placeholder="搜索商户或备注…">
        </div>
        <div class="chip-scroll">
          <button class="chip ${ui.catFilter === 'all' ? 'active' : ''}" type="button" data-cat-filter="all">全部分类</button>
          ${window.Toolbox.Storage.EXPENSE_CATEGORIES.map((c) => `
            <button class="chip ${ui.catFilter === c.id ? 'active' : ''}" type="button" data-cat-filter="${c.id}">${c.emoji} ${app.esc(c.name)}</button>
          `).join('')}
          <button class="chip" type="button" id="ledgerManageCatsChip" style="color:var(--brand-dark);border-style:dashed;">⚙ 分类</button>
        </div>
      ` : ''}

      ${listHtml}
    `;

    document.querySelector('#ledgerOpenAssetsBtn').addEventListener('click', () => app.navigate('assets'));
    document.querySelector('#ledgerOcrBtn').addEventListener('click', () => {
      const ok = window.Toolbox.Bridge.pickOcrImage();
      if (!ok) {
        app.toast('安装 v2.3.0 APK 后可用离线 OCR 识别截图（也支持从微信直接分享截图或下拉磁贴「识别记账」）');
      }
    });
    document.querySelector('#ledgerCsvBtn').addEventListener('click', () => openCsvModal(app));
    const ledgerSimBtn = container.querySelector('#ledgerSimBtn');
    if (ledgerSimBtn) {
      ledgerSimBtn.addEventListener('click', () => app.openSimPanel());
    }

    container.querySelector('#monthPrevBtn').addEventListener('click', () => {
      ui.month = shiftMonth(ui.month, -1);
      app.renderCurrent();
    });
    container.querySelector('#monthNextBtn').addEventListener('click', () => {
      ui.month = shiftMonth(ui.month, 1);
      app.renderCurrent();
    });
    container.querySelector('#monthResetBtn').addEventListener('click', () => {
      ui.month = currentMonth();
      app.renderCurrent();
    });

    const bookSwitchBtn = container.querySelector('#ledgerBookSwitchBtn');
    if (bookSwitchBtn) {
      bookSwitchBtn.addEventListener('click', () => openLedgersModal(app));
    }

    container.querySelector('#heroBudgetBox').addEventListener('click', () => openBudgetModal(app));

    const backupReminder = container.querySelector('#ledgerBackupReminder');
    if (backupReminder) {
      backupReminder.addEventListener('click', () => app.navigate('settings'));
    }

    const debtBar = container.querySelector('#ledgerDebtBar');
    if (debtBar) {
      debtBar.addEventListener('click', () => {
        ui.debtOnly = !ui.debtOnly;
        if (ui.debtOnly) { ui.reimburseOnly = false; ui.subTab = 'all'; }
        app.renderCurrent();
      });
    }

    const reimburseBar = container.querySelector('#ledgerReimburseBar');
    if (reimburseBar) {
      reimburseBar.addEventListener('click', () => {
        ui.reimburseOnly = !ui.reimburseOnly;
        if (ui.reimburseOnly) ui.subTab = 'all';
        app.renderCurrent();
      });
    }

    const clearDayBtn = container.querySelector('#clearDayFilterBtn');
    if (clearDayBtn) {
      clearDayBtn.addEventListener('click', () => {
        ui.dayFilter = '';
        app.renderCurrent();
      });
    }

    container.querySelectorAll('[data-heatmap-day]').forEach((cell) => {
      cell.addEventListener('click', () => {
        ui.dayFilter = cell.getAttribute('data-heatmap-day');
        ui.subTab = 'all';
        ui.reimburseOnly = false;
        app.renderCurrent();
      });
    });

    const statsRecBtn = container.querySelector('#statsOpenRecurringBtn');
    if (statsRecBtn) {
      statsRecBtn.addEventListener('click', () => openRecurringModal(app));
    }

    container.querySelectorAll('[data-mark-reimbursed]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tx = app.state.transactions.find((t) => t.id === btn.getAttribute('data-mark-reimbursed'));
        if (!tx) return;
        tx.reimburseStatus = 'done';
        app.saveAndRefresh();
        app.toast(`已标记「${tx.merchant}」已报销`, '撤销', () => {
          tx.reimburseStatus = 'pending';
          app.saveAndRefresh();
        });
      });
    });

    const confirmAllBtn = container.querySelector('#confirmAllPendingBtn');
    if (confirmAllBtn) {
      confirmAllBtn.addEventListener('click', () => {
        // 一键全确认仅确认普通待确认项，跳过「疑似重复」让用户单独决定
        const normalPending = pendingList.filter((t) => !t.possibleDup);
        if (normalPending.length === 0) {
          app.toast('剩余均为「疑似重复」，请逐条选「仍要记账」或「忽略重复」');
          return;
        }
        const snapshot = normalPending.map((t) => ({ id: t.id, status: t.status }));
        const memSnapshot = Object.assign({}, app.state.merchantMemory);
        normalPending.forEach((t) => {
          t.status = 'confirmed';
          if (t.type === 'expense' && t.merchant && t.category !== 'other') {
            app.state.merchantMemory[t.merchant] = t.category;
          }
        });
        app.saveAndRefresh();
        app.toast(`已确认 ${snapshot.length} 笔账单`, '撤销', () => {
          snapshot.forEach((snap) => {
            const target = app.state.transactions.find((x) => x.id === snap.id);
            if (target) target.status = snap.status;
          });
          app.state.merchantMemory = memSnapshot;
          app.saveAndRefresh();
          app.toast('已撤销批量确认');
        });
      });
    }

    container.querySelectorAll('[data-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.subTab = btn.getAttribute('data-subtab');
        app.renderCurrent();
      });
    });

    const search = container.querySelector('#ledgerSearch');
    if (search) {
      search.addEventListener('input', (e) => {
        ui.query = e.target.value;
        const pos = e.target.selectionStart;
        app.renderCurrent();
        const nextSearch = document.querySelector('#ledgerSearch');
        if (nextSearch) {
          nextSearch.focus();
          nextSearch.setSelectionRange(pos, pos);
        }
      });
    }

    container.querySelectorAll('[data-drill-cat]').forEach((row) => {
      row.addEventListener('click', () => {
        ui.catFilter = row.getAttribute('data-drill-cat');
        ui.subTab = 'all';
        app.renderCurrent();
      });
    });

    container.querySelectorAll('[data-cat-filter]').forEach((chip) => {
      chip.addEventListener('click', () => {
        ui.catFilter = chip.getAttribute('data-cat-filter');
        app.renderCurrent();
      });
    });

    const manageCatsChip = container.querySelector('#ledgerManageCatsChip');
    if (manageCatsChip) {
      manageCatsChip.addEventListener('click', () => openCategoriesModal(app));
    }

    container.querySelectorAll('[data-edit-tx]').forEach((el) => {
      el.addEventListener('click', () => {
        const tx = app.state.transactions.find((t) => t.id === el.getAttribute('data-edit-tx'));
        if (tx) openTxModal(app, tx);
      });
    });

    container.querySelectorAll('[data-keep-dup]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const tx = app.state.transactions.find((t) => t.id === el.getAttribute('data-keep-dup'));
        if (!tx) return;
        tx.possibleDup = false;
        tx.status = 'confirmed';
        if (String(tx.note || '').startsWith('疑似重复')) tx.note = '';
        app.saveAndRefresh();
        app.toast(`已保留记账：${tx.merchant} ¥${Number(tx.amount).toFixed(2)}`);
      });
    });

    container.querySelectorAll('[data-drop-dup]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = el.getAttribute('data-drop-dup');
        const idx = app.state.transactions.findIndex((t) => t.id === id);
        if (idx < 0) return;
        const removed = Object.assign({}, app.state.transactions[idx]);
        app.state.transactions.splice(idx, 1);
        app.saveAndRefresh();
        app.toast('已忽略重复记录', '撤销', () => {
          app.state.transactions.splice(Math.min(idx, app.state.transactions.length), 0, removed);
          app.saveAndRefresh();
        });
      });
    });

    container.querySelectorAll('[data-confirm-tx]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const tx = app.state.transactions.find((t) => t.id === el.getAttribute('data-confirm-tx'));
        if (!tx) return;
        tx.status = 'confirmed';
        if (tx.merchant && tx.type === 'expense') {
          app.state.merchantMemory[tx.merchant] = tx.category;
        }
        app.saveAndRefresh();
        const cat = window.Toolbox.Storage.getExpenseCategory(tx.category);
        app.toast(`已确认，并记住「${tx.merchant}」→ ${cat.name}`);
      });
    });

    container.querySelectorAll('[data-reclass-tx]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const tx = app.state.transactions.find((t) => t.id === el.getAttribute('data-reclass-tx'));
        if (tx) openTxModal(app, tx);
      });
    });

    container.querySelectorAll('[data-to-asset]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const tx = app.state.transactions.find((t) => t.id === el.getAttribute('data-to-asset'));
        if (tx) window.Toolbox.Modules.assets.openAssetModalFromTx(app, tx);
      });
    });
  }

  function openBudgetModal(app) {
    const activeId = getActiveLedgerId(app);
    const list = getLedgers(app);
    const targetBook = activeId === 'all' ? null : list.find((l) => l.id === activeId);
    const cur = getActiveLedgerBudget(app, activeId);
    const titleLabel = targetBook ? `设置「${targetBook.name}」月度预算` : '设置日常账本预算（汇总视图）';
    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">${app.esc(titleLabel)}</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <form id="budgetForm">
        <div class="form-group">
          <label class="form-label">每月支出预算（元，最小单位 1 元，填 0 关闭进度条）</label>
          <input class="form-input" name="budget" type="number" step="1" min="0" value="${cur}">
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          ${[1500, 2000, 3000, 5000, 8000].map((v) => `
            <button class="chip" type="button" data-preset-budget="${v}">¥${v}</button>
          `).join('')}
        </div>
        <div class="modal-footer">
          <button class="btn" type="button" data-close-modal>取消</button>
          <button class="btn btn-primary" type="submit">保存预算</button>
        </div>
      </form>
    `);

    const input = document.querySelector('#budgetForm input[name="budget"]');
    document.querySelectorAll('[data-preset-budget]').forEach((btn) => {
      btn.addEventListener('click', () => {
        input.value = btn.getAttribute('data-preset-budget');
      });
    });

    document.querySelector('#budgetForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = Math.round(Math.max(0, Number(input.value) || 0));
      if (targetBook) {
        targetBook.monthlyBudget = val;
        if (targetBook.id === 'default') app.state.settings.monthlyBudget = val;
      } else {
        const defBook = list.find((l) => l.id === 'default') || list[0];
        if (defBook) defBook.monthlyBudget = val;
        app.state.settings.monthlyBudget = val;
      }
      app.closeModal();
      app.saveAndRefresh();
      app.toast(val > 0 ? `月度预算已设为 ¥${val}` : '已关闭预算进度条');
    });
  }

  function openTxModal(app, existingTx) {
    const isEdit = Boolean(existingTx);
    const activeBookId = getActiveLedgerId(app);
    const defaultBookId = activeBookId === 'all' ? 'default' : activeBookId;
    const ledgersList = getLedgers(app);
    const tx = existingTx || {
      type: 'expense',
      amount: '',
      merchant: '',
      note: '',
      category: 'food',
      channel: 'wechat',
      ledgerId: defaultBookId,
      reimburseStatus: 'none',
      datetime: window.Toolbox.Rules.nowDateTime()
    };
    const dtValue = String(tx.datetime || window.Toolbox.Rules.nowDateTime()).slice(0, 16).replace(' ', 'T');
    const templates = Array.isArray(app.state.templates) ? app.state.templates : [];
    const mealHint = suggestMealNote(tx.datetime);

    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">${isEdit ? '编辑 / 确认账单' : '极速记一笔'}</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      ${!isEdit ? `
        <div class="quick-parse-bar">
          <input class="quick-parse-input" id="txQuickInput" type="text" placeholder="一句话速记：午饭 18+6.5 / 昨晚打车 38 支付宝">
          <button class="btn btn-sm btn-primary" style="height:36px;" type="button" id="txQuickParseBtn">识别</button>
        </div>
        <div class="template-chip-row">
          ${templates.map((tpl) => `
            <button class="tpl-chip" type="button" data-use-tpl="${app.esc(tpl.id)}">${app.esc(tpl.emoji || '⚡')} ${app.esc(tpl.name)} ¥${Number(tpl.amount).toFixed(0)}</button>
          `).join('')}
          <button class="tpl-chip" type="button" id="txManageTplBtn" style="color:var(--text-faint);">+ 模板</button>
        </div>
      ` : ''}
      <form id="txForm">
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">类型</label>
            <select class="form-select" name="type">
              <option value="expense" ${tx.type === 'expense' ? 'selected' : ''}>支出</option>
              <option value="income" ${tx.type === 'income' ? 'selected' : ''}>收入</option>
              <option value="refund" ${tx.type === 'refund' ? 'selected' : ''}>退款</option>
              <option value="ignore" ${tx.type === 'ignore' ? 'selected' : ''}>不计收支（还款/代付）</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">金额（支持算式如 18+6.5）</label>
            <input class="form-input" name="amount" type="text" inputmode="decimal" required value="${app.esc(tx.amount)}" placeholder="0.00">
            <div class="calc-preview hidden" id="txCalcPreview"></div>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">商户 / 对方</label>
          <input class="form-input" name="merchant" type="text" required value="${app.esc(tx.merchant)}" placeholder="例如：瑞幸咖啡 / 信用卡还款">
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">分类</label>
            <select class="form-select" name="category">
              ${window.Toolbox.Storage.EXPENSE_CATEGORIES.map((c) => `
                <option value="${c.id}" ${tx.category === c.id ? 'selected' : ''}>${c.emoji} ${c.name}</option>
              `).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">渠道</label>
            <select class="form-select" name="channel">
              <option value="wechat" ${tx.channel === 'wechat' ? 'selected' : ''}>微信支付</option>
              <option value="alipay" ${tx.channel === 'alipay' ? 'selected' : ''}>支付宝</option>
              <option value="jd" ${tx.channel === 'jd' ? 'selected' : ''}>京东 / 白条</option>
              <option value="unionpay" ${tx.channel === 'unionpay' ? 'selected' : ''}>云闪付</option>
              <option value="ecny" ${tx.channel === 'ecny' ? 'selected' : ''}>数字人民币</option>
              <option value="bank" ${tx.channel === 'bank' ? 'selected' : ''}>银行卡 / 短信</option>
              <option value="manual" ${tx.channel === 'manual' ? 'selected' : ''}>手动 / 现金</option>
            </select>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">资金 / 负债账户</label>
            <select class="form-select" name="creditAccount" id="txCreditAccountSelect">
              <option value="" ${!tx.creditAccount ? 'selected' : ''}>普通账户（储蓄/零钱）</option>
              <option value="huabei" ${tx.creditAccount === 'huabei' ? 'selected' : ''}>花呗（负债）</option>
              <option value="baitiao" ${tx.creditAccount === 'baitiao' ? 'selected' : ''}>京东白条（负债）</option>
              <option value="credit_card" ${tx.creditAccount === 'credit_card' ? 'selected' : ''}>信用卡 / 分付（负债）</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">分期期数</label>
            <select class="form-select" name="installments" id="txInstallmentsSelect">
              <option value="0" ${!tx.installments || Number(tx.installments) < 2 ? 'selected' : ''}>不分期</option>
              ${[3, 6, 9, 12, 18, 24].map((n) => `<option value="${n}" ${Number(tx.installments) === n ? 'selected' : ''}>${n} 期</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row ${Number(tx.installments) >= 2 ? '' : 'hidden'}" id="txInstallmentDetailRow">
          <div class="form-group">
            <label class="form-label">每期应还（元，选填）</label>
            <input class="form-input" name="perPeriod" id="txPerPeriodInput" type="number" step="0.01" min="0" value="${tx.perPeriod > 0 ? app.esc(tx.perPeriod) : ''}" placeholder="如 108.50">
          </div>
          <div class="form-group">
            <label class="form-label">总利息/手续费（0=免息）</label>
            <input class="form-input" name="feeTotal" id="txFeeTotalInput" type="number" step="0.01" min="0" value="${tx.feeTotal !== null && tx.feeTotal !== undefined ? app.esc(tx.feeTotal) : ''}" placeholder="留空可自动反推">
          </div>
        </div>
        <div class="calc-preview hidden" id="txInstallmentPreview" style="margin:-6px 0 8px;"></div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">所属账本</label>
            <select class="form-select" name="ledgerId">
              ${ledgersList.map((l) => `<option value="${app.esc(l.id)}" ${(tx.ledgerId || 'default') === l.id ? 'selected' : ''}>${app.esc(l.emoji || '📒')} ${app.esc(l.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label">报销 / 垫付</label>
            <select class="form-select" name="reimburseStatus">
              <option value="none" ${(tx.reimburseStatus || 'none') === 'none' ? 'selected' : ''}>不涉及</option>
              <option value="pending" ${tx.reimburseStatus === 'pending' ? 'selected' : ''}>待报销（欠我钱）</option>
              <option value="done" ${tx.reimburseStatus === 'done' ? 'selected' : ''}>已报销收回</option>
            </select>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">时间</label>
          <input class="form-input" name="datetime" type="datetime-local" value="${app.esc(dtValue)}">
        </div>
        <div class="form-group">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <label class="form-label">备注 / 商品说明（可选）</label>
            ${!isEdit ? `<button class="btn btn-ghost" style="height:22px;padding:0 6px;font-size:11px;color:var(--brand-dark);" type="button" id="txMealHintBtn">+ ${mealHint}</button>` : ''}
          </div>
          <input class="form-input" name="note" type="text" value="${app.esc(tx.note || '')}" placeholder="例如：拿铁 / 帮朋友代付">
        </div>
        <label class="checkbox-row ${tx.type === 'expense' ? '' : 'hidden'}" id="txRememberRow">
          <input type="checkbox" name="remember" checked>
          <span>记住此商户的分类，下次付款自动 0 操作入账</span>
        </label>
        ${!isEdit ? `
          <div style="display:flex;gap:14px;align-items:center;margin-top:8px;">
            <label class="checkbox-row" style="margin:0;">
              <input type="checkbox" name="keepOpen" id="txKeepOpen">
              <span>再记一笔</span>
            </label>
            <label class="checkbox-row" style="margin:0;">
              <input type="checkbox" name="saveAsTpl">
              <span>顺便存为常用模板</span>
            </label>
          </div>
        ` : ''}
        ${isEdit ? `
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
            ${tx.type === 'expense' && !tx.linkedAssetId ? `<button class="btn btn-soft btn-block" type="button" id="modalToAssetBtn">📦 将这笔消费纳入「归物本」算日均成本</button>` : ''}
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              ${tx.type === 'expense' ? `<button class="btn btn-block" style="height:36px;font-size:12.5px;flex:1;min-width:96px;" type="button" id="modalMergeTxBtn">🔗 合并</button>` : ''}
              ${Array.isArray(tx.mergedParts) && tx.mergedParts.length >= 2 ? `<button class="btn btn-warning btn-block" style="height:36px;font-size:12.5px;flex:1;min-width:96px;" type="button" id="modalSplitTxBtn">↩ 拆回 ${tx.mergedParts.length} 笔</button>` : ''}
              <button class="btn btn-soft btn-block" style="height:36px;font-size:12.5px;flex:1;min-width:96px;" type="button" id="modalAiRefineTxBtn">✨ AI 精修</button>
              <button class="btn btn-block" style="height:36px;font-size:12.5px;flex:1;min-width:96px;" type="button" id="modalFeedbackTxBtn">🐞 反馈</button>
            </div>
          </div>
        ` : ''}
        <div class="modal-footer">
          ${isEdit ? `<button class="btn btn-danger" type="button" id="txDeleteBtn">删除</button>` : `<button class="btn" type="button" data-close-modal>取消</button>`}
          <button class="btn btn-primary" type="submit">${isEdit ? '保存并确认' : '记下'}</button>
        </div>
      </form>
    `);

    const formEl = document.querySelector('#txForm');
    const amountInput = formEl.querySelector('input[name="amount"]');
    const calcPreview = document.querySelector('#txCalcPreview');
    const merchantInput = formEl.querySelector('input[name="merchant"]');
    const catSelect = formEl.querySelector('select[name="category"]');
    const typeSelect = formEl.querySelector('select[name="type"]');
    const channelSelect = formEl.querySelector('select[name="channel"]');
    const dtInput = formEl.querySelector('input[name="datetime"]');
    const noteInput = formEl.querySelector('input[name="note"]');
    const reimbSelect = formEl.querySelector('select[name="reimburseStatus"]');
    const creditSelect = formEl.querySelector('#txCreditAccountSelect');
    const instSelect = formEl.querySelector('#txInstallmentsSelect');
    const instRow = document.querySelector('#txInstallmentDetailRow');
    const perPeriodInput = formEl.querySelector('#txPerPeriodInput');
    const feeTotalInput = formEl.querySelector('#txFeeTotalInput');
    const instPreview = document.querySelector('#txInstallmentPreview');
    const rememberRow = document.querySelector('#txRememberRow');

    const updateInstallmentPreview = () => {
      const n = Number(instSelect.value || 0);
      instRow.classList.toggle('hidden', n < 2);
      if (n < 2) { instPreview.classList.add('hidden'); return; }
      const principal = safeEvalAmount(amountInput.value);
      const per = parseFloat(perPeriodInput.value) || 0;
      const explicitFee = feeTotalInput.value !== '' ? parseFloat(feeTotalInput.value) : null;
      if (!Number.isFinite(principal) || principal <= 0) { instPreview.classList.add('hidden'); return; }
      let fee = explicitFee;
      if (fee === null && per > 0 && per * n >= principal) {
        fee = Math.round((per * n - principal) * 100) / 100;
      }
      const totalPay = fee !== null ? principal + fee : (per > 0 ? per * n : principal);
      const monthly = per > 0 ? per : totalPay / n;
      const feeText = fee === null ? '利息待填' : (fee <= 0.01 ? '免息' : `总利息 ¥${fee.toFixed(2)}`);
      instPreview.textContent = `共 ${n} 期 · 约 ¥${monthly.toFixed(2)}/期 · ${feeText} · 总还款 ¥${totalPay.toFixed(2)}`;
      instPreview.classList.remove('hidden');
    };
    instSelect.addEventListener('change', updateInstallmentPreview);
    perPeriodInput.addEventListener('input', updateInstallmentPreview);
    feeTotalInput.addEventListener('input', updateInstallmentPreview);
    updateInstallmentPreview();

    const updateCalcPreview = () => {
      const raw = amountInput.value.trim();
      if (/[+\-*/×÷]/.test(raw)) {
        const val = safeEvalAmount(raw);
        if (Number.isFinite(val)) {
          calcPreview.textContent = `= ¥${val.toFixed(2)}`;
          calcPreview.classList.remove('hidden');
          return;
        }
      }
      calcPreview.classList.add('hidden');
    };
    amountInput.addEventListener('input', () => { updateCalcPreview(); updateInstallmentPreview(); });

    const applyParsed = (p) => {
      if (!p) { app.toast('没识别出金额，试试如“午饭 23.5”'); return; }
      typeSelect.value = p.type;
      amountInput.value = p.amount.toFixed(2);
      merchantInput.value = p.merchant;
      catSelect.value = p.category;
      channelSelect.value = p.channel;
      dtInput.value = p.datetime.slice(0, 16).replace(' ', 'T');
      if (p.note) noteInput.value = p.note;
      reimbSelect.value = p.reimburseStatus || 'none';
      if (p.creditAccount) creditSelect.value = p.creditAccount;
      if (p.installments >= 2) instSelect.value = String(p.installments);
      if (p.feeTotal !== null && p.feeTotal !== undefined) feeTotalInput.value = String(p.feeTotal);
      rememberRow.classList.toggle('hidden', p.type !== 'expense');
      updateCalcPreview();
      updateInstallmentPreview();
      app.toast(`已填入：${p.merchant} ¥${p.amount.toFixed(2)}`);
    };

    const quickInput = document.querySelector('#txQuickInput');
    const quickBtn = document.querySelector('#txQuickParseBtn');
    if (quickInput && quickBtn) {
      const runQuick = () => applyParsed(parseQuickInput(quickInput.value, app));
      quickBtn.addEventListener('click', runQuick);
      quickInput.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); runQuick(); }
      });
    }

    document.querySelectorAll('[data-use-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = templates.find((x) => x.id === btn.getAttribute('data-use-tpl'));
        if (!tpl) return;
        typeSelect.value = tpl.type || 'expense';
        amountInput.value = Number(tpl.amount).toFixed(2);
        merchantInput.value = tpl.name;
        catSelect.value = tpl.category || 'food';
        channelSelect.value = tpl.channel || 'wechat';
        noteInput.value = tpl.note || (tpl.category === 'food' ? suggestMealNote(dtInput.value) : '');
        rememberRow.classList.toggle('hidden', typeSelect.value !== 'expense');
        updateCalcPreview();
      });
    });

    const manageTplBtn = document.querySelector('#txManageTplBtn');
    if (manageTplBtn) {
      manageTplBtn.addEventListener('click', () => openTemplatesModal(app));
    }

    const mealHintBtn = document.querySelector('#txMealHintBtn');
    if (mealHintBtn) {
      mealHintBtn.addEventListener('click', () => {
        noteInput.value = noteInput.value ? `${noteInput.value} · ${mealHint}` : mealHint;
      });
    }

    if (typeSelect && rememberRow) {
      typeSelect.addEventListener('change', () => {
        rememberRow.classList.toggle('hidden', typeSelect.value !== 'expense');
      });
    }

    const toAssetBtn = document.querySelector('#modalToAssetBtn');
    if (toAssetBtn && isEdit) {
      toAssetBtn.addEventListener('click', () => {
        window.Toolbox.Modules.assets.openAssetModalFromTx(app, existingTx);
      });
    }

    const mergeBtn = document.querySelector('#modalMergeTxBtn');
    if (mergeBtn && isEdit) {
      mergeBtn.addEventListener('click', () => openMergePickerModal(app, existingTx));
    }

    const splitBtn = document.querySelector('#modalSplitTxBtn');
    if (splitBtn && isEdit && Array.isArray(existingTx.mergedParts)) {
      splitBtn.addEventListener('click', () => {
        const idx = app.state.transactions.findIndex((t) => t.id === existingTx.id);
        const restored = existingTx.mergedParts.map((p) => Object.assign({}, p, {
          id: p.id || window.Toolbox.Storage.uid('tx')
        }));
        if (idx >= 0) {
          app.state.transactions.splice(idx, 1, ...restored);
        }
        app.closeModal();
        app.saveAndRefresh();
        app.toast(`已拆回原始 ${restored.length} 笔账单`);
      });
    }

    const aiRefineBtn = document.querySelector('#modalAiRefineTxBtn');
    if (aiRefineBtn && isEdit) {
      aiRefineBtn.addEventListener('click', async () => {
        if (!window.Toolbox.AiParser || !window.Toolbox.AiParser.isConfigured(app.state.settings)) {
          app.toast('请先去「设置 → 双引擎 AI 文本兜底」开启并填写 API Key', '去设置', () => {
            app.closeModal();
            app.navigate('settings');
          });
          return;
        }
        const rawSource = (existingTx.debugTrace && existingTx.debugTrace.rawText)
          || `${existingTx.merchant || ''} ${existingTx.note || ''} 金额 ¥${Number(existingTx.amount || 0).toFixed(2)}`;
        const oldLabel = aiRefineBtn.textContent;
        aiRefineBtn.disabled = true;
        aiRefineBtn.textContent = '精修中…';
        try {
          const aiRes = await window.Toolbox.AiParser.parseText(rawSource, app.state, {
            channel: existingTx.channel,
            amount: existingTx.amount
          });
          if (aiRes.shopName) merchantInput.value = aiRes.shopName;
          if (aiRes.shopItem) noteInput.value = aiRes.shopItem;
          if (aiRes.category) catSelect.value = aiRes.category;
          if (aiRes.type) typeSelect.value = aiRes.type;
          if (aiRes.creditAccount) creditSelect.value = aiRes.creditAccount;
          if (aiRes.installments >= 2) instSelect.value = String(aiRes.installments);
          if (aiRes.feeTotal !== null && aiRes.feeTotal !== undefined) feeTotalInput.value = String(aiRes.feeTotal);
          existingTx.aiEnhanced = true;
          existingTx.confidence = aiRes.confidence;
          existingTx.confidenceLevel = aiRes.confidenceLevel;
          updateInstallmentPreview();
          app.toast(`AI 已精修：${aiRes.shopName || merchantInput.value}${aiRes.shopItem ? ` · ${aiRes.shopItem}` : ''}，点「保存并确认」生效`);
        } catch (err) {
          app.toast(err.message || 'AI 精修失败，请检查网络或 API Key');
        } finally {
          aiRefineBtn.disabled = false;
          aiRefineBtn.textContent = oldLabel;
        }
      });
    }

    const feedbackBtn = document.querySelector('#modalFeedbackTxBtn');
    if (feedbackBtn && isEdit) {
      feedbackBtn.addEventListener('click', () => openFeedbackModal(app, [existingTx]));
    }

    const delBtn = document.querySelector('#txDeleteBtn');
    if (delBtn && isEdit) {
      delBtn.addEventListener('click', () => {
        const idx = app.state.transactions.findIndex((t) => t.id === existingTx.id);
        const removed = Object.assign({}, existingTx);
        app.state.transactions = app.state.transactions.filter((t) => t.id !== existingTx.id);
        app.closeModal();
        app.saveAndRefresh();
        app.toast(`已删除「${removed.merchant}」`, '撤销', () => {
          const insertAt = Math.min(Math.max(0, idx), app.state.transactions.length);
          app.state.transactions.splice(insertAt, 0, removed);
          app.saveAndRefresh();
          app.toast('已恢复该笔账单');
        });
      });
    }

    formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const amount = safeEvalAmount(fd.get('amount'));
      const merchant = String(fd.get('merchant') || '').trim();
      const category = fd.get('category');
      const type = fd.get('type');
      const channel = fd.get('channel');
      const note = String(fd.get('note') || '').trim();
      const reimburseStatus = fd.get('reimburseStatus') || 'none';
      const ledgerId = fd.get('ledgerId') || 'default';
      const creditAccount = fd.get('creditAccount') || '';
      const installments = Number(fd.get('installments') || 0);
      const perPeriod = installments >= 2 ? (parseFloat(fd.get('perPeriod')) || 0) : 0;
      let feeTotal = installments >= 2 && String(fd.get('feeTotal') || '').trim() !== '' ? Math.max(0, parseFloat(fd.get('feeTotal')) || 0) : null;
      if (installments >= 2 && feeTotal === null && perPeriod > 0 && perPeriod * installments >= amount) {
        feeTotal = Math.round((perPeriod * installments - amount) * 100) / 100;
      }
      const isInterestFree = installments >= 2 && feeTotal !== null && feeTotal <= 0.01;
      const isRepayment = type === 'ignore' && Boolean(creditAccount) && /还款/.test(merchant);
      const datetime = String(fd.get('datetime') || '').replace('T', ' ') || window.Toolbox.Rules.nowDateTime();
      const remember = fd.get('remember') === 'on';
      const keepOpen = fd.get('keepOpen') === 'on';
      const saveAsTpl = fd.get('saveAsTpl') === 'on';

      if (!Number.isFinite(amount) || amount <= 0 || !merchant) {
        app.toast('请输入有效金额和商户');
        return;
      }

      if (isEdit) {
        Object.assign(existingTx, { type, amount, merchant, shopName: merchant, shopItem: note, category, channel, ledgerId, note, reimburseStatus, creditAccount, isRepayment, installments, perPeriod, feeTotal, isInterestFree, datetime, status: 'confirmed' });
      } else {
        app.state.transactions.unshift({
          id: window.Toolbox.Storage.uid('tx'),
          type,
          amount,
          merchant,
          note,
          category,
          channel,
          ledgerId,
          reimburseStatus,
          creditAccount,
          isRepayment,
          installments,
          perPeriod,
          feeTotal,
          isInterestFree,
          source: 'manual',
          status: 'confirmed',
          datetime,
          linkedAssetId: null
        });
        ui.month = formatMonth(datetime) || ui.month;
      }

      if (remember && type === 'expense') {
        app.state.merchantMemory[merchant] = category;
      }

      if (saveAsTpl && !isEdit) {
        app.state.templates = Array.isArray(app.state.templates) ? app.state.templates : [];
        app.state.templates.push({
          id: window.Toolbox.Storage.uid('tpl'),
          name: merchant.slice(0, 8),
          emoji: window.Toolbox.Storage.getExpenseCategory(category).emoji,
          amount,
          category,
          type,
          channel,
          note
        });
      }

      if (keepOpen && !isEdit) {
        app.saveAndRefresh();
        amountInput.value = '';
        merchantInput.value = '';
        noteInput.value = '';
        if (quickInput) quickInput.value = '';
        calcPreview.classList.add('hidden');
        app.toast(`已记账 ¥${amount.toFixed(2)}，继续下一笔`);
        return;
      }

      app.closeModal();
      app.saveAndRefresh();
      const cat = window.Toolbox.Storage.getExpenseCategory(category);
      const tip = type === 'ignore'
        ? `已记为不计收支 ¥${amount.toFixed(2)}`
        : isEdit
          ? `已保存${remember && type === 'expense' ? `（已记住「${merchant}」→ ${cat.name}）` : ''}`
          : `已记账 ¥${amount.toFixed(2)}${saveAsTpl ? '（已存模板）' : ''}`;
      app.toast(tip);
    });
  }

  function openTemplatesModal(app) {
    const renderSheet = () => {
      const list = Array.isArray(app.state.templates) ? app.state.templates : [];
      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">高频速记模板</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <div style="margin-bottom:10px;">
          ${list.length === 0
            ? '<div style="font-size:12px;color:var(--text-faint);padding:8px 0;">暂无模板，可在下方添加。</div>'
            : list.map((tpl) => `
              <div class="bar-item-row">
                <div class="bar-item-info">
                  <span style="font-size:18px;">${app.esc(tpl.emoji || '⚡')}</span>
                  <div>
                    <div class="bar-item-name">${app.esc(tpl.name)} · ¥${Number(tpl.amount).toFixed(2)}</div>
                    <div class="bar-item-sub">${app.esc(window.Toolbox.Storage.getExpenseCategory(tpl.category).name)}</div>
                  </div>
                </div>
                <button class="btn btn-sm btn-danger" type="button" data-del-tpl="${app.esc(tpl.id)}">删</button>
              </div>
            `).join('')}
        </div>
        <form id="tplAddForm" style="border-top:1px dashed var(--border);padding-top:10px;">
          <div class="form-row">
            <input class="form-input" name="name" required placeholder="名称（如：理发）">
            <input class="form-input" name="amount" type="number" step="0.01" min="0.01" required placeholder="金额">
          </div>
          <div class="form-row" style="margin-top:8px;">
            <select class="form-select" name="category">
              ${window.Toolbox.Storage.EXPENSE_CATEGORIES.map((c) => `<option value="${c.id}">${c.emoji} ${c.name}</option>`).join('')}
            </select>
            <button class="btn btn-primary" type="submit">添加模板</button>
          </div>
        </form>
      `);
      document.querySelectorAll('[data-del-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-tpl');
          app.state.templates = (app.state.templates || []).filter((x) => x.id !== id);
          app.saveAndRefresh(false);
          renderSheet();
        });
      });
      document.querySelector('#tplAddForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const name = String(fd.get('name') || '').trim();
        const amount = parseFloat(fd.get('amount'));
        const category = fd.get('category');
        if (!name || !Number.isFinite(amount) || amount <= 0) return;
        app.state.templates = Array.isArray(app.state.templates) ? app.state.templates : [];
        app.state.templates.push({
          id: window.Toolbox.Storage.uid('tpl'),
          name,
          emoji: window.Toolbox.Storage.getExpenseCategory(category).emoji,
          amount,
          category,
          type: 'expense',
          channel: 'wechat',
          note: name
        });
        app.saveAndRefresh(false);
        renderSheet();
      });
    };
    renderSheet();
  }

  function openRecurringModal(app) {
    const renderSheet = () => {
      const list = Array.isArray(app.state.recurringBills) ? app.state.recurringBills : [];
      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">周期固定账单</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <div style="font-size:12px;color:var(--text-faint);margin-bottom:10px;">每月到期自动入账（如房租、话费、视频会员、订阅）。</div>
        <div style="margin-bottom:10px;">
          ${list.length === 0
            ? '<div style="font-size:12px;color:var(--text-faint);padding:8px 0;">暂无周期规则，在下方添加一条试试。</div>'
            : list.map((r) => `
              <div class="bar-item-row">
                <div class="bar-item-info">
                  <div>
                    <div class="bar-item-name">${app.esc(r.name)} · ${r.type === 'income' ? '+' : '-'}¥${Number(r.amount).toFixed(2)}</div>
                    <div class="bar-item-sub">每月 ${r.dayOfMonth} 号 · ${app.esc(window.Toolbox.Storage.getExpenseCategory(r.category).name)}${r.lastGeneratedMonth ? ` · 已记至 ${r.lastGeneratedMonth}` : ''}</div>
                  </div>
                </div>
                <button class="btn btn-sm btn-danger" type="button" data-del-rec="${app.esc(r.id)}">删</button>
              </div>
            `).join('')}
        </div>
        <form id="recAddForm" style="border-top:1px dashed var(--border);padding-top:10px;">
          <div class="form-row">
            <input class="form-input" name="name" required placeholder="如：房租 / 宽带">
            <input class="form-input" name="amount" type="number" step="0.01" min="0.01" required placeholder="金额">
          </div>
          <div class="form-row" style="margin-top:8px;">
            <input class="form-input" name="dayOfMonth" type="number" min="1" max="28" value="1" placeholder="每月几号(1-28)">
            <select class="form-select" name="type">
              <option value="expense">每月支出</option>
              <option value="income">每月收入</option>
            </select>
          </div>
          <div class="form-row" style="margin-top:8px;">
            <select class="form-select" name="category">
              ${window.Toolbox.Storage.EXPENSE_CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === 'home' ? 'selected' : ''}>${c.emoji} ${c.name}</option>`).join('')}
            </select>
            <button class="btn btn-primary" type="submit">保存规则</button>
          </div>
        </form>
      `);
      document.querySelectorAll('[data-del-rec]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-rec');
          app.state.recurringBills = (app.state.recurringBills || []).filter((x) => x.id !== id);
          app.saveAndRefresh(false);
          renderSheet();
        });
      });
      document.querySelector('#recAddForm').addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const name = String(fd.get('name') || '').trim();
        const amount = parseFloat(fd.get('amount'));
        const dayOfMonth = Math.min(28, Math.max(1, Number(fd.get('dayOfMonth')) || 1));
        const type = fd.get('type') || 'expense';
        const category = fd.get('category') || 'home';
        if (!name || !Number.isFinite(amount) || amount <= 0) return;
        app.state.recurringBills = Array.isArray(app.state.recurringBills) ? app.state.recurringBills : [];
        app.state.recurringBills.push({
          id: window.Toolbox.Storage.uid('rec'),
          name,
          amount,
          dayOfMonth,
          type,
          category,
          channel: 'manual',
          enabled: true,
          lastGeneratedMonth: ''
        });
        const generated = runRecurringBills(app);
        app.saveAndRefresh(true);
        if (generated > 0) app.toast(`已保存并自动记下本月「${name}」`);
        renderSheet();
      });
    };
    renderSheet();
  }

  /**
   * 智能解码 CSV：优先 UTF-8，若发现乱码替换符或缺少中文字段则自动回退 GB18030（兼容支付宝账单）
   */
  function decodeCsvBuffer(arrayBuffer) {
    let encoding = 'UTF-8';
    let text = new TextDecoder('utf-8').decode(arrayBuffer);
    const looksBroken = text.includes('\uFFFD') || (!text.includes('交易时间') && !text.includes('金额'));
    if (looksBroken) {
      try {
        const gbkText = new TextDecoder('gb18030').decode(arrayBuffer);
        if (gbkText.includes('交易时间') || gbkText.includes('金额') || !gbkText.includes('\uFFFD')) {
          text = gbkText;
          encoding = 'GB18030';
        }
      } catch (e) {
        // 浏览器不支持 gb18030 时保留 utf-8
      }
    }
    return { text, encoding };
  }

  function openCsvModal(app) {
    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">导入微信 / 支付宝账单 CSV</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <div style="font-size:12.5px;color:var(--text-sub);line-height:1.6;margin-bottom:12px;">
        已支持 <strong>UTF-8 与支付宝 GBK/GB18030 自动识别</strong>，导入时自动跳过已记录的重复账单。<br>
        <span style="color:var(--text-faint);">路径参考：微信 → 服务 → 钱包 → 账单 → 常见问题 → 下载账单；支付宝 → 我的 → 账单 → 开具交易流水证明。</span>
      </div>
      <div class="form-group">
        <input class="form-input" type="file" id="csvFileInput" accept=".csv,text/csv">
        <div id="csvEncodingTip" style="font-size:11px;color:var(--brand-dark);margin-top:4px;"></div>
      </div>
      <div class="form-group">
        <label class="form-label">或者直接粘贴 CSV 文本（可快速测试）</label>
        <textarea class="form-textarea" id="csvPasteArea" rows="4" placeholder="交易时间,交易对方,商品,收/支,金额(元),当前状态"></textarea>
      </div>
      <label class="checkbox-row" style="margin-bottom:4px;">
        <input type="checkbox" id="csvIncludeIgnore">
        <span>同时导入“不计收支”流水（如还信用卡/自己转自己）</span>
      </label>
      <div class="modal-footer">
        <button class="btn" type="button" id="csvSampleBtn">填入示例测试</button>
        <button class="btn btn-primary" type="button" id="csvImportRunBtn">开始导入去重</button>
      </div>
    `);

    const fileInput = document.querySelector('#csvFileInput');
    const pasteArea = document.querySelector('#csvPasteArea');
    const encTip = document.querySelector('#csvEncodingTip');

    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const res = decodeCsvBuffer(reader.result);
        pasteArea.value = res.text || '';
        encTip.textContent = `已自动识别文件编码：${res.encoding}`;
      };
      reader.readAsArrayBuffer(file);
    });

    document.querySelector('#csvSampleBtn').addEventListener('click', () => {
      const today = window.Toolbox.Storage.formatDateOffset(0);
      pasteArea.value = [
        '交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态',
        `${today} 09:18:00,商户消费,瑞幸咖啡,生椰拿铁,支出,¥19.00,零钱,支付成功`,
        `${today} 14:20:00,商户消费,喜茶,多肉葡萄,支出,¥28.00,零钱,支付成功`,
        `${today} 15:00:00,信用卡还款,招商银行信用卡,还款,不计收支,¥1200.00,零钱,还款成功`,
        `${today} 16:05:00,商户消费,楼下文具店,中性笔与便签,支出,¥15.50,零钱,支付成功`
      ].join('\n');
      encTip.textContent = '已填入示例数据（含 1 笔重复、1 笔不计收支）';
    });

    document.querySelector('#csvImportRunBtn').addEventListener('click', () => {
      const text = pasteArea.value.trim();
      if (!text) {
        app.toast('请先选择 CSV 文件或粘贴文本');
        return;
      }
      const includeIgnore = document.querySelector('#csvIncludeIgnore').checked;
      const parsed = window.Toolbox.Rules.parseBillCsv(text, app.state, { includeIgnore });
      if (parsed.error) {
        app.toast(parsed.error);
        return;
      }
      const existingKeys = new Set(app.state.transactions.map((t) => window.Toolbox.Rules.dedupKey(t)));
      let added = 0;
      let skipped = 0;
      parsed.items.forEach((item) => {
        const key = window.Toolbox.Rules.dedupKey(item);
        if (existingKeys.has(key)) {
          skipped++;
        } else {
          existingKeys.add(key);
          app.state.transactions.push(Object.assign({ id: window.Toolbox.Storage.uid('tx') }, item));
          added++;
        }
      });
      app.closeModal();
      app.saveAndRefresh();
      app.toast(`导入完成：新增 ${added} 笔，自动去重跳过 ${skipped} 笔`);
    });
  }

  function openMergePickerModal(app, sourceTx) {
    const others = [...app.state.transactions]
      .filter((t) => t.id !== sourceTx.id && t.type === 'expense' && !t.possibleDup)
      .sort((a, b) => String(b.datetime || '').localeCompare(String(a.datetime || '')))
      .slice(0, 20);
    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">选择要合并的账单</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-sub);margin-bottom:10px;background:var(--bg-muted);padding:8px 10px;border-radius:10px;">
        当前：<strong>${app.esc(sourceTx.merchant)}</strong> · ¥${Number(sourceTx.amount).toFixed(2)}（${app.esc(String(sourceTx.datetime || '').slice(5, 16))}）
      </div>
      <div style="max-height:300px;overflow-y:auto;">
        ${others.length === 0
          ? '<div style="font-size:12px;color:var(--text-faint);text-align:center;padding:18px 0;">没有其他可合并的支出账单</div>'
          : others.map((t) => `
            <div class="bar-item-row" style="cursor:pointer;" data-merge-target="${app.esc(t.id)}">
              <div class="bar-item-info">
                <div>
                  <div class="bar-item-name">${app.esc(t.merchant)} · ¥${Number(t.amount).toFixed(2)}</div>
                  <div class="bar-item-sub">${app.esc(String(t.datetime || '').slice(5, 16))}${t.note ? ` · ${app.esc(t.note)}` : ''}</div>
                </div>
              </div>
              <span class="btn btn-sm btn-primary" style="height:28px;font-size:11.5px;">合并</span>
            </div>
          `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn" type="button" data-close-modal>取消</button>
      </div>
    `);

    document.querySelectorAll('[data-merge-target]').forEach((row) => {
      row.addEventListener('click', () => {
        const targetId = row.getAttribute('data-merge-target');
        const target = app.state.transactions.find((t) => t.id === targetId);
        if (!target) return;
        const targetSnap = Object.assign({}, target);
        const sourceSnap = Object.assign({}, sourceTx);
        const sourceIdx = app.state.transactions.findIndex((t) => t.id === sourceTx.id);

        const partsOf = (x) => (Array.isArray(x.mergedParts) && x.mergedParts.length >= 2)
          ? x.mergedParts.map((p) => Object.assign({}, p))
          : [{
              id: x.id, type: x.type, amount: Number(x.amount), merchant: x.merchant,
              note: x.note || '', category: x.category, channel: x.channel,
              source: x.source || 'auto', status: x.status || 'confirmed',
              datetime: x.datetime, createdAt: x.createdAt
            }];
        const allParts = [...partsOf(target), ...partsOf(sourceTx)];
        const sumAmt = Math.round(allParts.reduce((s, p) => s + Number(p.amount || 0), 0) * 100) / 100;
        const primary = Number(target.amount) >= Number(sourceTx.amount) ? target : sourceTx;
        target.merchant = primary.merchant;
        target.category = primary.category;
        target.amount = sumAmt;
        target.mergedParts = allParts;
        target.note = allParts.map((p) => {
          const lbl = p.note && p.note !== '待确认分类' ? p.note : p.merchant;
          return `${lbl} ¥${Number(p.amount).toFixed(2)}`;
        }).join(' + ');

        app.state.transactions = app.state.transactions.filter((t) => t.id !== sourceTx.id);
        app.closeModal();
        app.saveAndRefresh();
        app.toast(`已合并为 ¥${sumAmt.toFixed(2)}`, '撤销', () => {
          Object.assign(target, targetSnap);
          if (!targetSnap.mergedParts) delete target.mergedParts;
          app.state.transactions.splice(Math.min(Math.max(0, sourceIdx), app.state.transactions.length), 0, sourceSnap);
          app.saveAndRefresh();
          app.toast('已撤销合并');
        });
      });
    });
  }

  const PRESET_NEW_CATEGORIES = [
    { name: '奶茶', emoji: '🧋' },
    { name: '咖啡', emoji: '☕' },
    { name: '宠物', emoji: '🐶' },
    { name: '学习', emoji: '📚' },
    { name: '美妆', emoji: '💄' },
    { name: '健身', emoji: '🏋️' },
    { name: '订阅', emoji: '🔄' },
    { name: '旅行', emoji: '✈️' },
    { name: '汽车', emoji: '🚗' },
    { name: '母婴', emoji: '👶' },
    { name: '水电', emoji: '💧' },
    { name: '投资', emoji: '📈' },
    { name: '数码配件', emoji: '🔌' },
    { name: '快递邮费', emoji: '📮' }
  ];

  function openCategoryEditorModal(app, existingCat, onBack) {
    const isEdit = Boolean(existingCat);
    const groups = window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.GROUPS : [];
    let selectedEmoji = isEdit ? existingCat.emoji : '🧋';
    let activeGroup = (groups.find((g) => g.items.includes(selectedEmoji)) || groups[0] || { id: 'food' }).id;

    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">${isEdit ? '编辑分类与图标' : '新增自定义分类'}</span>
        <button class="icon-btn" type="button" id="catEditBackBtn">✕</button>
      </div>
      <form id="catEditorForm">
        <div class="form-row" style="align-items:center;">
          <div style="width:52px;height:52px;border-radius:14px;background:var(--brand-soft);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;" id="catEmojiPreview">${app.esc(selectedEmoji)}</div>
          <div class="form-group" style="flex:1;margin-bottom:0;">
            <label class="form-label">分类名称（1～6 个字最清晰）</label>
            <input class="form-input" name="name" type="text" maxlength="10" required value="${isEdit ? app.esc(existingCat.name) : ''}" placeholder="如：宠物 / 咖啡 / 健身">
          </div>
        </div>
        <div class="form-group" style="margin-top:12px;">
          <label class="form-label">选择图标（共 ${window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.TOTAL : 0} 个 · 可按分类切换）</label>
          <div class="chip-scroll" id="catEmojiGroupTabs" style="margin-bottom:6px;padding-bottom:2px;">
            ${groups.map((g) => `<button class="chip ${g.id === activeGroup ? 'active' : ''}" type="button" data-cg="${g.id}">${app.esc(g.label)}</button>`).join('')}
          </div>
          <div class="emoji-picker" id="catEmojiPicker" style="max-height:190px;overflow-y:auto;"></div>
        </div>
        <div class="modal-footer">
          <button class="btn" type="button" id="catEditCancelBtn">返回</button>
          <button class="btn btn-primary" type="submit">${isEdit ? '保存修改' : '添加分类'}</button>
        </div>
      </form>
    `);

    const preview = document.querySelector('#catEmojiPreview');
    const renderIcons = () => {
      const picker = document.querySelector('#catEmojiPicker');
      const grp = groups.find((g) => g.id === activeGroup) || groups[0];
      if (!picker || !grp) return;
      picker.innerHTML = grp.items.map((em) => `
        <button type="button" class="emoji-opt ${em === selectedEmoji ? 'active' : ''}" data-pick-em="${em}">${em}</button>
      `).join('');
      picker.querySelectorAll('[data-pick-em]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedEmoji = b.getAttribute('data-pick-em');
          preview.textContent = selectedEmoji;
          picker.querySelectorAll('.emoji-opt').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
        });
      });
    };
    renderIcons();

    document.querySelectorAll('#catEmojiGroupTabs [data-cg]').forEach((tab) => {
      tab.addEventListener('click', () => {
        activeGroup = tab.getAttribute('data-cg');
        document.querySelectorAll('#catEmojiGroupTabs [data-cg]').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        renderIcons();
      });
    });

    const goBack = () => (typeof onBack === 'function' ? onBack() : app.closeModal());
    document.querySelector('#catEditBackBtn').addEventListener('click', goBack);
    document.querySelector('#catEditCancelBtn').addEventListener('click', goBack);

    document.querySelector('#catEditorForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = String(new FormData(e.target).get('name') || '').trim();
      if (!name) return;
      app.state.customCategories = Array.isArray(app.state.customCategories)
        ? app.state.customCategories
        : window.Toolbox.Storage.DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c));

      if (isEdit) {
        existingCat.name = name;
        existingCat.emoji = selectedEmoji;
      } else {
        const dup = app.state.customCategories.some((c) => c.name === name);
        if (dup) { app.toast(`已存在「${name}」分类`); return; }
        const newCat = { id: window.Toolbox.Storage.uid('cat'), name, emoji: selectedEmoji };
        const otherIdx = app.state.customCategories.findIndex((c) => c.id === 'other');
        if (otherIdx >= 0) app.state.customCategories.splice(otherIdx, 0, newCat);
        else app.state.customCategories.push(newCat);
      }
      window.Toolbox.Storage.syncActiveCategories(app.state);
      app.saveAndRefresh();
      app.toast(isEdit ? `已更新「${selectedEmoji} ${name}」` : `已添加分类「${selectedEmoji} ${name}」`);
      goBack();
    });
  }

  function openCategoriesModal(app) {
    const renderSheet = () => {
      app.state.customCategories = Array.isArray(app.state.customCategories) && app.state.customCategories.length > 0
        ? app.state.customCategories
        : window.Toolbox.Storage.DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c));
      window.Toolbox.Storage.syncActiveCategories(app.state);
      const list = app.state.customCategories;
      const countByCat = {};
      app.state.transactions.forEach((t) => {
        countByCat[t.category] = (countByCat[t.category] || 0) + 1;
      });
      const existingNames = new Set(list.map((c) => c.name));
      const presets = PRESET_NEW_CATEGORIES.filter((p) => !existingNames.has(p.name));

      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">管理账单分类（${list.length} 个）</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <div style="font-size:12px;color:var(--text-faint);margin-bottom:8px;">
          支持增删改名称、换图标（内置 <strong>${window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.TOTAL : 0}</strong> 个日常图标）及排序；删除分类时原有账单自动归入「其他」。
        </div>
        ${presets.length > 0 ? `
          <div style="font-size:11.5px;font-weight:700;color:var(--text-sub);margin-bottom:5px;">一键快捷添加</div>
          <div class="chip-scroll" style="margin-bottom:10px;">
            ${presets.map((p, idx) => `<button class="chip" type="button" data-add-preset-cat="${idx}">+ ${p.emoji} ${app.esc(p.name)}</button>`).join('')}
          </div>
        ` : ''}
        <div style="max-height:280px;overflow-y:auto;margin-bottom:10px;">
          ${list.map((c, idx) => `
            <div class="bar-item-row">
              <div class="bar-item-info" style="cursor:pointer;" data-edit-cat="${app.esc(c.id)}">
                <span style="font-size:20px;width:30px;text-align:center;">${app.esc(c.emoji)}</span>
                <div>
                  <div class="bar-item-name">${app.esc(c.name)}</div>
                  <div class="bar-item-sub">${countByCat[c.id] || 0} 笔账单 · 点此改名/换图标</div>
                </div>
              </div>
              <div class="bar-item-actions">
                <button class="icon-btn bar-mini-btn" type="button" data-cat-up="${app.esc(c.id)}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
                <button class="icon-btn bar-mini-btn" type="button" data-cat-down="${app.esc(c.id)}" ${idx === list.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                <button class="btn btn-sm btn-danger" type="button" data-del-cat="${app.esc(c.id)}" ${c.id === 'other' || list.length <= 1 ? 'disabled title="需保留其他分类兜底"' : ''}>删</button>
              </div>
            </div>
          `).join('')}
        </div>
        <div class="modal-footer">
          <button class="btn" type="button" id="catResetDefaultBtn">恢复默认</button>
          <button class="btn btn-primary" type="button" id="catAddCustomBtn">+ 新增分类</button>
        </div>
      `);

      document.querySelectorAll('[data-add-preset-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = presets[Number(btn.getAttribute('data-add-preset-cat'))];
          if (!p) return;
          const otherIdx = list.findIndex((c) => c.id === 'other');
          const newCat = { id: window.Toolbox.Storage.uid('cat'), name: p.name, emoji: p.emoji };
          if (otherIdx >= 0) list.splice(otherIdx, 0, newCat);
          else list.push(newCat);
          window.Toolbox.Storage.syncActiveCategories(app.state);
          app.saveAndRefresh();
          app.toast(`已添加「${p.emoji} ${p.name}」`);
          renderSheet();
        });
      });

      document.querySelector('#catAddCustomBtn').addEventListener('click', () => {
        openCategoryEditorModal(app, null, renderSheet);
      });

      document.querySelectorAll('[data-edit-cat]').forEach((el) => {
        el.addEventListener('click', () => {
          const c = list.find((x) => x.id === el.getAttribute('data-edit-cat'));
          if (c) openCategoryEditorModal(app, c, renderSheet);
        });
      });

      document.querySelectorAll('[data-cat-up]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = list.findIndex((x) => x.id === btn.getAttribute('data-cat-up'));
          if (i > 0) {
            [list[i - 1], list[i]] = [list[i], list[i - 1]];
            window.Toolbox.Storage.syncActiveCategories(app.state);
            app.saveAndRefresh();
            renderSheet();
          }
        });
      });

      document.querySelectorAll('[data-cat-down]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = list.findIndex((x) => x.id === btn.getAttribute('data-cat-down'));
          if (i >= 0 && i < list.length - 1) {
            [list[i], list[i + 1]] = [list[i + 1], list[i]];
            window.Toolbox.Storage.syncActiveCategories(app.state);
            app.saveAndRefresh();
            renderSheet();
          }
        });
      });

      document.querySelectorAll('[data-del-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-del-cat');
          if (id === 'other' || list.length <= 1) return;
          const idx = list.findIndex((x) => x.id === id);
          if (idx < 0) return;
          const removed = list[idx];
          const movedTxIds = app.state.transactions.filter((t) => t.category === id).map((t) => t.id);
          const movedRuleIdx = (app.state.rules || []).filter((r) => r.category === id);
          const movedTplIdx = (app.state.templates || []).filter((r) => r.category === id);
          const movedRecIdx = (app.state.recurringBills || []).filter((r) => r.category === id);

          list.splice(idx, 1);
          app.state.transactions.forEach((t) => { if (t.category === id) t.category = 'other'; });
          movedRuleIdx.forEach((r) => { r.category = 'other'; });
          movedTplIdx.forEach((r) => { r.category = 'other'; });
          movedRecIdx.forEach((r) => { r.category = 'other'; });
          Object.keys(app.state.merchantMemory || {}).forEach((k) => {
            if (app.state.merchantMemory[k] === id) app.state.merchantMemory[k] = 'other';
          });
          if (ui.catFilter === id) ui.catFilter = 'all';

          window.Toolbox.Storage.syncActiveCategories(app.state);
          app.saveAndRefresh();
          renderSheet();
          app.toast(
            `已删除「${removed.name}」${movedTxIds.length > 0 ? `（${movedTxIds.length} 笔已转入其他）` : ''}`,
            '撤销',
            () => {
              list.splice(Math.min(idx, list.length), 0, removed);
              movedTxIds.forEach((tid) => {
                const tx = app.state.transactions.find((x) => x.id === tid);
                if (tx) tx.category = id;
              });
              movedRuleIdx.forEach((r) => { r.category = id; });
              movedTplIdx.forEach((r) => { r.category = id; });
              movedRecIdx.forEach((r) => { r.category = id; });
              window.Toolbox.Storage.syncActiveCategories(app.state);
              app.saveAndRefresh();
              renderSheet();
            }
          );
        });
      });

      document.querySelector('#catResetDefaultBtn').addEventListener('click', () => {
        const defaults = window.Toolbox.Storage.DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c));
        const customOnly = list.filter((c) => !defaults.some((d) => d.id === c.id));
        app.state.customCategories = [...defaults.slice(0, -1), ...customOnly, defaults[defaults.length - 1]];
        window.Toolbox.Storage.syncActiveCategories(app.state);
        app.saveAndRefresh();
        renderSheet();
        app.toast('已补全默认分类（保留了你的自定义项）');
      });
    };
    renderSheet();
  }

  function openFeedbackModal(app, txList) {
    const mask = (v) => (window.Toolbox.Cloud && window.Toolbox.Cloud.maskSensitive ? window.Toolbox.Cloud.maskSensitive(v) : String(v || ''));
    const dev = window.Toolbox.Bridge.getDeviceProfile ? window.Toolbox.Bridge.getDeviceProfile() : {};
    const perms = window.Toolbox.Bridge.getPermissionStatus ? window.Toolbox.Bridge.getPermissionStatus() : {};
    const buildPayload = (userNote, includeDiag) => {
      const diag = includeDiag && window.Toolbox.Bridge.getDiagLogs
        ? (window.Toolbox.Bridge.getDiagLogs() || []).slice(0, 12)
        : [];
      return {
        submittedAt: window.Toolbox.Rules.nowDateTime(),
        shellVersion: dev.shellVersion || (window.Toolbox.Bridge.isAndroidShell() ? 'older-than-2.2.0' : 'web'),
        moduleVersion: app.state.moduleVersion || '2.5.1',
        permissions: {
          notificationListener: Boolean(perms.notificationListener),
          accessibility: Boolean(perms.accessibility),
          sms: Boolean(perms.sms),
          mediaImages: Boolean(perms.mediaImages)
        },
        userComment: mask(userNote),
        transactions: (txList || []).map((t) => ({
          id: t.id,
          type: t.type,
          amount: t.amount,
          merchant: t.merchant,
          note: mask(t.note || ''),
          category: t.category,
          categoryName: window.Toolbox.Storage.getExpenseCategory(t.category).name,
          channel: t.channel,
          source: t.source,
          status: t.status,
          datetime: t.datetime,
          creditAccount: t.creditAccount || '',
          installments: Number(t.installments || 0),
          feeTotal: t.feeTotal !== undefined ? t.feeTotal : null,
          mergedPartsCount: Array.isArray(t.mergedParts) ? t.mergedParts.length : 0,
          debugTrace: t.debugTrace || { note: '旧版记录无原始轨迹（v2.5.1 起新自动记账将完整记录）' }
        })),
        recentDiagLogs: diag
      };
    };

    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">提交识别反馈（${(txList || []).length} 笔）</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-sub);line-height:1.55;margin-bottom:10px;background:var(--bg-muted);padding:9px 10px;border-radius:10px;">
        将脱敏后的识别轨迹写入私有仓库 <code>backups/feedback-logs.json</code>（<strong>不污染正常备份、不触发打包</strong>），自动打码手机号/长单号/地址。
      </div>
      <div class="form-group">
        <label class="form-label">这笔实际应该是什么？（选填，帮助精准排查）</label>
        <input class="form-input" id="fbCommentInput" type="text" placeholder="如：这是淘宝闪购奶茶券¥15.6+运费¥2.5，应合为一笔">
      </div>
      <label class="checkbox-row" style="margin-bottom:10px;">
        <input type="checkbox" id="fbIncludeDiag" checked>
        <span>附带最近 12 条本地诊断日志（更容易定位漏抓）</span>
      </label>
      <div style="max-height:150px;overflow-y:auto;border:1px solid var(--border);border-radius:10px;padding:8px;font-size:11px;background:var(--bg-app);margin-bottom:10px;word-break:break-all;">
        ${(txList || []).map((t) => `
          <div style="padding:4px 0;border-bottom:1px dashed var(--border);">
            <strong>${app.esc(t.merchant)}</strong> ¥${Number(t.amount).toFixed(2)}（${app.esc(t.channel)}）<br>
            <span style="color:var(--text-faint);">原始：${app.esc(t.debugTrace && t.debugTrace.rawText ? t.debugTrace.rawText : '（旧账单无原文）')}</span>
          </div>
        `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn" type="button" id="fbCopyBtn">复制 JSON</button>
        <button class="btn btn-primary" type="button" id="fbUploadBtn">上传到反馈库</button>
      </div>
    `);

    const commentEl = document.querySelector('#fbCommentInput');
    const diagEl = document.querySelector('#fbIncludeDiag');
    const uploadBtn = document.querySelector('#fbUploadBtn');

    document.querySelector('#fbCopyBtn').addEventListener('click', () => {
      const jsonStr = JSON.stringify(buildPayload(commentEl.value, diagEl.checked), null, 2);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(jsonStr).then(() => app.toast('已复制脱敏反馈 JSON')).catch(() => app.toast('复制失败'));
      } else {
        app.toast('当前环境不支持复制，请直接点上传');
      }
    });

    uploadBtn.addEventListener('click', async () => {
      uploadBtn.disabled = true;
      uploadBtn.textContent = '上传中…';
      try {
        const entry = buildPayload(commentEl.value, diagEl.checked);
        const res = await window.Toolbox.Cloud.uploadFeedbackToGitHub(app, entry);
        app.closeModal();
        app.toast(`已同步到 ${res.path}（共 ${res.total} 条）`);
      } catch (err) {
        uploadBtn.disabled = false;
        uploadBtn.textContent = '上传到反馈库';
        app.toast(err && err.message ? err.message : '上传失败');
      }
    });
  }

  function openBatchFeedbackModal(app) {
    const recent = [...app.state.transactions]
      .sort((a, b) => String(b.datetime || '').localeCompare(String(a.datetime || '')))
      .slice(0, 25);
    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">勾选出错账单提交反馈</span>
        <button class="icon-btn" type="button" data-close-modal>✕</button>
      </div>
      <div style="font-size:12px;color:var(--text-faint);margin-bottom:8px;">勾选 1～10 笔识别有误的账单，一键同步至私有反馈库。</div>
      <div style="max-height:300px;overflow-y:auto;margin-bottom:10px;">
        ${recent.length === 0
          ? '<div style="font-size:12px;color:var(--text-faint);text-align:center;padding:18px 0;">暂无账单</div>'
          : recent.map((t) => `
            <label class="bar-item-row" style="cursor:pointer;">
              <div class="bar-item-info">
                <input type="checkbox" class="fb-batch-chk" value="${app.esc(t.id)}" style="width:16px;height:16px;flex-shrink:0;">
                <div>
                  <div class="bar-item-name">${app.esc(t.merchant)} · ¥${Number(t.amount).toFixed(2)}</div>
                  <div class="bar-item-sub">${app.esc(String(t.datetime || '').slice(5, 16))}${t.note ? ` · ${app.esc(t.note)}` : ''}</div>
                </div>
              </div>
            </label>
          `).join('')}
      </div>
      <div class="modal-footer">
        <button class="btn" type="button" data-close-modal>取消</button>
        <button class="btn btn-primary" type="button" id="fbBatchNextBtn">下一步提交</button>
      </div>
    `);
    document.querySelector('#fbBatchNextBtn').addEventListener('click', () => {
      const ids = Array.from(document.querySelectorAll('.fb-batch-chk:checked')).map((el) => el.value);
      if (ids.length === 0) { app.toast('请先勾选至少 1 笔账单'); return; }
      const picked = app.state.transactions.filter((t) => ids.includes(t.id)).slice(0, 10);
      openFeedbackModal(app, picked);
    });
  }

  const PRESET_BOOKS = [
    { name: '旅行账本', emoji: '✈️', monthlyBudget: 0 },
    { name: '家庭账本', emoji: '🏠', monthlyBudget: 5000 },
    { name: '宠物账本', emoji: '🐶', monthlyBudget: 500 },
    { name: '养车账本', emoji: '🚗', monthlyBudget: 1000 },
    { name: '工作报销', emoji: '💼', monthlyBudget: 0 },
    { name: '学习考证', emoji: '🎓', monthlyBudget: 500 },
    { name: '装修婚礼', emoji: '🎉', monthlyBudget: 0 }
  ];

  function openLedgerEditorModal(app, existingBook, onBack) {
    const isEdit = Boolean(existingBook);
    const groups = window.Toolbox.EmojiLib ? window.Toolbox.EmojiLib.GROUPS : [];
    let selectedEmoji = isEdit ? (existingBook.emoji || '📒') : '✈️';
    let activeGroup = (groups.find((g) => g.items.includes(selectedEmoji)) || groups[0] || { id: 'life' }).id;

    app.openModal(`
      <div class="modal-head">
        <span class="modal-title">${isEdit ? '编辑账本' : '新建账本'}</span>
        <button class="icon-btn" type="button" id="bookEditBackBtn">✕</button>
      </div>
      <form id="bookEditorForm">
        <div class="form-row" style="align-items:center;">
          <div style="width:52px;height:52px;border-radius:14px;background:var(--brand-soft);display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;" id="bookEmojiPreview">${app.esc(selectedEmoji)}</div>
          <div class="form-group" style="flex:1;margin-bottom:0;">
            <label class="form-label">账本名称</label>
            <input class="form-input" name="name" type="text" maxlength="12" required value="${isEdit ? app.esc(existingBook.name) : ''}" placeholder="如：云南旅行 / 家庭日常">
          </div>
        </div>
        <div class="form-group" style="margin-top:10px;">
          <label class="form-label">该账本独立月度预算（元，最小单位 1 元，0=不设）</label>
          <input class="form-input" name="monthlyBudget" type="number" step="1" min="0" value="${isEdit ? Math.round(Number(existingBook.monthlyBudget || 0)) : 0}">
        </div>
        <div class="form-group">
          <label class="form-label">账本图标</label>
          <div class="chip-scroll" id="bookEmojiTabs" style="margin-bottom:6px;">
            ${groups.map((g) => `<button class="chip ${g.id === activeGroup ? 'active' : ''}" type="button" data-bg="${g.id}">${app.esc(g.label)}</button>`).join('')}
          </div>
          <div class="emoji-picker" id="bookEmojiPicker" style="max-height:150px;overflow-y:auto;"></div>
        </div>
        <div class="modal-footer">
          <button class="btn" type="button" id="bookEditCancelBtn">返回</button>
          <button class="btn btn-primary" type="submit">${isEdit ? '保存账本' : '创建并切换'}</button>
        </div>
      </form>
    `);

    const preview = document.querySelector('#bookEmojiPreview');
    const renderIcons = () => {
      const picker = document.querySelector('#bookEmojiPicker');
      const grp = groups.find((g) => g.id === activeGroup) || groups[0];
      if (!picker || !grp) return;
      picker.innerHTML = grp.items.map((em) => `<button type="button" class="emoji-opt ${em === selectedEmoji ? 'active' : ''}" data-pick-bem="${em}">${em}</button>`).join('');
      picker.querySelectorAll('[data-pick-bem]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedEmoji = b.getAttribute('data-pick-bem');
          preview.textContent = selectedEmoji;
          picker.querySelectorAll('.emoji-opt').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
        });
      });
    };
    renderIcons();
    document.querySelectorAll('#bookEmojiTabs [data-bg]').forEach((tab) => {
      tab.addEventListener('click', () => {
        activeGroup = tab.getAttribute('data-bg');
        document.querySelectorAll('#bookEmojiTabs [data-bg]').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        renderIcons();
      });
    });

    const goBack = () => (typeof onBack === 'function' ? onBack() : app.closeModal());
    document.querySelector('#bookEditBackBtn').addEventListener('click', goBack);
    document.querySelector('#bookEditCancelBtn').addEventListener('click', goBack);

    document.querySelector('#bookEditorForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const name = String(fd.get('name') || '').trim();
      const monthlyBudget = Math.round(Math.max(0, Number(fd.get('monthlyBudget')) || 0));
      if (!name) return;
      const list = getLedgers(app);
      if (isEdit) {
        existingBook.name = name;
        existingBook.emoji = selectedEmoji;
        existingBook.monthlyBudget = monthlyBudget;
        if (existingBook.id === 'default') app.state.settings.monthlyBudget = monthlyBudget;
      } else {
        const newBook = { id: window.Toolbox.Storage.uid('book'), name, emoji: selectedEmoji, monthlyBudget };
        list.push(newBook);
        app.state.settings.activeLedgerId = newBook.id;
      }
      app.saveAndRefresh();
      app.toast(isEdit ? `已更新「${selectedEmoji} ${name}」` : `已创建并切换到「${selectedEmoji} ${name}」`);
      goBack();
    });
  }

  function openLedgersModal(app) {
    const renderSheet = () => {
      const list = getLedgers(app);
      const activeId = getActiveLedgerId(app);
      const countByBook = {};
      app.state.transactions.forEach((t) => {
        const bid = t.ledgerId || 'default';
        countByBook[bid] = (countByBook[bid] || 0) + 1;
      });
      const existingNames = new Set(list.map((l) => l.name));
      const presets = PRESET_BOOKS.filter((p) => !existingNames.has(p.name));

      app.openModal(`
        <div class="modal-head">
          <span class="modal-title">切换 / 管理账本（${list.length} 本）</span>
          <button class="icon-btn" type="button" data-close-modal>✕</button>
        </div>
        <div class="bar-item-row" style="cursor:pointer;${activeId === 'all' ? 'border-color:var(--brand);background:var(--brand-soft);' : ''}" data-switch-book="all">
          <div class="bar-item-info">
            <span style="font-size:20px;width:30px;text-align:center;">📊</span>
            <div>
              <div class="bar-item-name">全部账本（汇总视图）</div>
              <div class="bar-item-sub">共 ${app.state.transactions.length} 笔 · 查看所有账本合计收支</div>
            </div>
          </div>
          ${activeId === 'all' ? '<span class="tag tag-auto">当前</span>' : ''}
        </div>
        <div style="max-height:240px;overflow-y:auto;margin-bottom:10px;">
          ${list.map((b) => `
            <div class="bar-item-row" style="${activeId === b.id ? 'border-color:var(--brand);background:var(--brand-soft);' : ''}">
              <div class="bar-item-info" style="cursor:pointer;" data-switch-book="${app.esc(b.id)}">
                <span style="font-size:20px;width:30px;text-align:center;">${app.esc(b.emoji || '📒')}</span>
                <div>
                  <div class="bar-item-name">${app.esc(b.name)} ${activeId === b.id ? '<span class="tag tag-auto">当前</span>' : ''}</div>
                  <div class="bar-item-sub">${countByBook[b.id] || 0} 笔 · ${Number(b.monthlyBudget) > 0 ? `预算 ¥${Number(b.monthlyBudget)}` : '未设预算'}</div>
                </div>
              </div>
              <div class="bar-item-actions">
                <button class="btn btn-sm" type="button" data-edit-book="${app.esc(b.id)}">改</button>
                <button class="btn btn-sm btn-danger" type="button" data-del-book="${app.esc(b.id)}" ${b.id === 'default' || list.length <= 1 ? 'disabled' : ''}>删</button>
              </div>
            </div>
          `).join('')}
        </div>
        ${presets.length > 0 ? `
          <div style="font-size:11.5px;font-weight:700;color:var(--text-sub);margin-bottom:5px;">一键新建常用账本</div>
          <div class="chip-scroll" style="margin-bottom:10px;">
            ${presets.map((p, idx) => `<button class="chip" type="button" data-add-preset-book="${idx}">+ ${p.emoji} ${app.esc(p.name)}</button>`).join('')}
          </div>
        ` : ''}
        <div class="modal-footer">
          <button class="btn" type="button" data-close-modal>完成</button>
          <button class="btn btn-primary" type="button" id="bookAddNewBtn">+ 新建账本</button>
        </div>
      `);

      document.querySelectorAll('[data-switch-book]').forEach((el) => {
        el.addEventListener('click', () => {
          app.state.settings.activeLedgerId = el.getAttribute('data-switch-book');
          app.closeModal();
          app.saveAndRefresh();
        });
      });
      document.querySelectorAll('[data-edit-book]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const b = list.find((x) => x.id === btn.getAttribute('data-edit-book'));
          if (b) openLedgerEditorModal(app, b, renderSheet);
        });
      });
      document.querySelectorAll('[data-del-book]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-del-book');
          if (id === 'default' || list.length <= 1) return;
          const idx = list.findIndex((x) => x.id === id);
          if (idx < 0) return;
          const removed = list[idx];
          const movedIds = app.state.transactions.filter((t) => (t.ledgerId || 'default') === id).map((t) => t.id);
          list.splice(idx, 1);
          app.state.transactions.forEach((t) => { if ((t.ledgerId || 'default') === id) t.ledgerId = 'default'; });
          if (app.state.settings.activeLedgerId === id) app.state.settings.activeLedgerId = 'default';
          app.saveAndRefresh();
          renderSheet();
          app.toast(
            `已删除「${removed.name}」${movedIds.length > 0 ? `（${movedIds.length} 笔已转入日常账本）` : ''}`,
            '撤销',
            () => {
              list.splice(Math.min(idx, list.length), 0, removed);
              movedIds.forEach((tid) => {
                const tx = app.state.transactions.find((x) => x.id === tid);
                if (tx) tx.ledgerId = id;
              });
              app.saveAndRefresh();
              renderSheet();
            }
          );
        });
      });
      document.querySelectorAll('[data-add-preset-book]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = presets[Number(btn.getAttribute('data-add-preset-book'))];
          if (!p) return;
          const nb = { id: window.Toolbox.Storage.uid('book'), name: p.name, emoji: p.emoji, monthlyBudget: p.monthlyBudget };
          list.push(nb);
          app.state.settings.activeLedgerId = nb.id;
          app.saveAndRefresh();
          app.toast(`已创建并切换到「${p.emoji} ${p.name}」`);
          renderSheet();
        });
      });
      document.querySelector('#bookAddNewBtn').addEventListener('click', () => openLedgerEditorModal(app, null, renderSheet));
    };
    renderSheet();
  }

  window.Toolbox.Modules.ledger = {
    render,
    setSubTab,
    openTxModal,
    openCsvModal,
    openBudgetModal,
    openTemplatesModal,
    openRecurringModal,
    openCategoriesModal,
    openLedgersModal,
    openFeedbackModal,
    openBatchFeedbackModal,
    runRecurringBills
  };
})();
