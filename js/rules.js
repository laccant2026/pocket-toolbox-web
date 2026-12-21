/* 自动记账规则引擎：解析微信/支付宝通知与付款页文案、智能忽略广告、自动归类、CSV 账单导入与防重 */
(function () {
  window.Toolbox = window.Toolbox || {};

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function nowDateTime() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /* 剥离微信/安卓通知折叠汇总前缀，如 "[13条]微信支付: 已支付¥1.00" -> "微信支付: 已支付¥1.00" */
  function stripSummaryPrefix(rawText) {
    return String(rawText || '')
      .replace(/^\s*(?:微信支付\s*[:：]\s*)?\[\d+条\]\s*/g, '')
      .trim();
  }

  /* 强交易信号：命中这些词说明是真实动账，即使结尾附带“点击领取X个支付宝积分”也绝不能误杀 */
  function hasStrongTransactionSignal(text) {
    return /已支付|支付成功|付款成功|已付款|免密扣款|自动扣款|扣费成功|已扣款|先用后付.{0,12}[¥￥\d]|花呗.{0,16}(?:支付|付款|扣款|分期|还款|[\d.,]+)|白条.{0,16}(?:支付|付款|扣款|分期|还款|[\d.,]+)|尾号\d{4}.{0,16}(?:支出|消费|扣款|转出|转入|收入|入账|还款|退款)|(?:还款成功|已还款)|你有一笔\s*[\d.,]+\s*元的?(?:支出|付款|消费|扣款)|(?:支出|付款|扣款|消费)\s*[:：]?\s*[¥￥]?\s*[\d.,]+\s*元?|退款到账|已退款|退回至|收到.*转账|已收到.*收款|向.{1,20}转账\s*[¥￥]?[\d.,]+|红包已发出|已发出.*红包|发出.*红包.*[\d.,]+|已转账/.test(text);
  }

  /* 明确的营销 / 抽奖 / 虚假金额特征词 */
  function isObviousPromo(text) {
    return /抽取机会|最高可抽取|最高可领|去抽取|免费领|抽奖|红包雨|天天领|待领取|立减金|账单已出|还款提醒/.test(text);
  }

  /**
   * 过滤广告/活动/余额变动/账单预告等非真实付款通知
   */
  function shouldIgnoreNotification(rawText, state) {
    const text = stripSummaryPrefix(rawText);
    const lower = text.toLowerCase();

    // 1. 强交易特征优先放行（解决支付宝真实支出通知末尾带“点击领取X个支付宝积分”被误杀的 bug）
    if (hasStrongTransactionSignal(text) && !/抽取机会|最高可抽取|去抽取|最高可领/.test(text)) {
      return { ignored: false, keyword: '' };
    }

    // 2. 明显抽奖/营销机会文案直接拦掉（解决“最高可抽取888元转账红包，去抽取>”被误记为 ¥888 的 bug）
    if (isObviousPromo(text)) {
      const m = text.match(/抽取机会|最高可抽取|最高可领|去抽取|免费领|抽奖|红包雨|天天领|待领取|立减金|账单已出|还款提醒/);
      return { ignored: true, keyword: m ? m[0] : '营销活动' };
    }

    // 3. 用户自定义忽略词兜底
    const keywords = Array.isArray(state.ignoreKeywords) ? state.ignoreKeywords : [];
    for (const kw of keywords) {
      const clean = String(kw || '').trim();
      if (clean && lower.includes(clean.toLowerCase())) {
        return { ignored: true, keyword: clean };
      }
    }
    return { ignored: false, keyword: '' };
  }

  /**
   * 从微信/支付宝通知或只读付款页摘要中提取交易信息
   */
  function parseNotification(rawText, channelHint) {
    const text = stripSummaryPrefix(rawText);
    if (!text) return null;

    let channel = channelHint || 'wechat';
    if (text.includes('京东白条') || text.includes('京东金融')) channel = 'jd';
    else if (text.includes('云闪付')) channel = 'unionpay';
    else if (text.includes('数字人民币')) channel = 'ecny';
    else if (text.includes('支付宝') || text.includes('花呗')) channel = 'alipay';
    else if (text.includes('微信')) channel = 'wechat';
    else if (/银行|尾号\d{4}|短信通知/.test(text)) channel = 'bank';

    // 安全校验：必须包含明确的交易动作词，防止把非付款消息里的数字（如"第1次机会/888元"）误记为账单
    if (!hasStrongTransactionSignal(text) && !/(?:¥|￥)\s*\d+(?:\.\d{1,2})?/.test(text) && !/付款|支出|扣款|消费|收款|退款|入账|到账|转账|发红包|红包|还款|分期/.test(text)) {
      return null;
    }
    // 如果只含“红包/转账”却含“抽取/机会/领取/最高”，也坚决拒收
    if (isObviousPromo(text) && !hasStrongTransactionSignal(text)) {
      return null;
    }

    // 判断是否花呗 / 京东白条 / 信用卡 负债账户及是否还款
    let creditAccount = '';
    if (/花呗/.test(text)) creditAccount = 'huabei';
    else if (/京东白条|白条/.test(text)) creditAccount = 'baitiao';
    else if (/信用卡|分付/.test(text)) creditAccount = 'credit_card';

    const isRepayment = /(?:花呗|白条|信用卡|分付).{0,8}还款|还款成功|已还款|归还(?:花呗|白条|信用卡)/.test(text);

    // 判断收支类型（还款自动视为“不计收支”并冲减负债，绝不重复算两次支出！）
    let type = 'expense';
    if (isRepayment) {
      type = 'ignore';
    } else if (/退款|退回/.test(text)) {
      type = 'refund';
    } else if (/收款(?!方)|收到.*(?:转账|红包)|入账|到账|转入/.test(text) && !/付款|支出|扣款|消费|发出|发给|已支付|已付款/.test(text)) {
      type = 'income';
    }

    // 提取分期期数、每期金额与总利息/免息
    let installments = 0;
    let perPeriod = 0;
    let feeTotal = null;
    let isInterestFree = /免息|0利息|零利息|0手续费/.test(text);
    const periodM = text.match(/(?:分期[:：]?\s*)?(\d{1,2})\s*期/);
    if (periodM) {
      const pNum = Number(periodM[1]);
      if (pNum >= 2 && pNum <= 60) installments = pNum;
    }
    const perM = text.match(/每期(?:应还|还款|金额|本息)?[:：\s]*[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/)
      || text.match(/[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*[×xX*]\s*\d{1,2}\s*期/);
    if (perM) perPeriod = parseFloat(perM[1].replace(/,/g, '')) || 0;
    const feeM = text.match(/(?:总利息|利息|总手续费|手续费|分期服务费)[:：\s]*[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
    if (isInterestFree) feeTotal = 0;
    else if (feeM) feeTotal = parseFloat(feeM[1].replace(/,/g, ''));

    // 提取金额：优先 ¥/￥，其次 "X.XX元"，其次紧跟金额动词的数字
    const amountMatch =
      text.match(/[¥￥]\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/) ||
      text.match(/(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*元/) ||
      text.match(/(?:金额|已支付|支付成功|已付款|付款|支出|扣款|消费|收款|退款|到账|转账|红包)\s*[:：]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);

    if (!amountMatch) return null;
    const amount = parseFloat(amountMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount <= 0) return null;

    // 优先使用分平台模块化规则（js/app-rules.js）拆分 shopName（平台/店铺）与 shopItem（具体商品）
    const appRule = (window.Toolbox.AppRules && typeof window.Toolbox.AppRules.matchAppRule === 'function')
      ? window.Toolbox.AppRules.matchAppRule(text, channel)
      : null;

    // 提取商品说明 / 备注（如「先用后付」订单配对回填的 "，商品：不锈钢保温杯"）
    let note = (appRule && appRule.shopItem) || '';
    if (!note) {
      const goodsMatch = text.match(/(?:商品说明|商品名称|商品)\s*[:：]\s*([^，,。;；\n]+)/);
      if (goodsMatch && goodsMatch[1]) {
        note = goodsMatch[1].trim().slice(0, 40);
      }
    }

    // 提取商户 / 收款方 / 红包说明
    let merchant = (appRule && appRule.shopName) || '';
    if (!merchant) {
      const patterns = [
        /(?:商户|收款方|商家|对方)\s*[:：]\s*([^，,。;；\n]+)/,
        /向\s*([^付转发]{1,22}?)\s*(?:付款|支付|转账|发红包)/,
        /发给\s*([^的红转]{1,18}?)\s*(?:的)?(?:红包|转账)/,
        /在\s*([^消付]{1,22}?)\s*(?:消费|付款|支付)/,
        /收到\s*([^转红]{1,18}?)\s*(?:转账|红包|付款)/,
        /^([^：:，,]{2,18}?)(?:退款|退回)/
      ];
      for (const p of patterns) {
        const m = text.match(p);
        if (m && m[1]) {
          merchant = m[1]
            .replace(/^(微信支付|支付宝|交易提醒|已向|您已向|你已向)\s*[:：]?\s*/, '')
            .trim();
          if (merchant) break;
        }
      }
    }
    if (!merchant && note) {
      merchant = note;
      note = '';
    }

    // 严禁把“送2元红包/可叠加红包”广告词当成真实发红包
    const isRealRedPacket = /红包已发出|已发出.*红包|发给.*红包|塞钱进红包|收到.*红包|^微信红包$|^支付宝红包$/.test(text);
    const isRealTransfer = /转账成功|已转账|你已转账|向.{1,20}转账|收到.*转账|^微信转账$|^支付宝转账$/.test(text);

    // 若含银行名 + 尾号，且未提取到更具体商户，则保留 "中国银行(8917)" 清晰展示
    if (!merchant && /银行|尾号/.test(text)) {
      const bm = text.match(/((?:中国|招商|工商|建设|农业|交通|浦发|广发|兴业|中信|平安|邮储)银行)/);
      const tm = text.match(/尾号\s*(\d{4})/);
      if (bm) merchant = tm ? `${bm[1]}(${tm[1]})` : bm[1];
    }

    if (!merchant) {
      if (isRepayment) {
        merchant = creditAccount === 'huabei' ? '花呗还款' : creditAccount === 'baitiao' ? '白条还款' : '信用卡还款';
      } else if (isRealRedPacket) {
        merchant = channel === 'alipay' ? '支付宝红包' : '微信红包';
      } else if (isRealTransfer) {
        merchant = channel === 'alipay' ? '支付宝转账' : '微信转账';
      } else if (type === 'refund') {
        merchant = '退款商家';
      } else if (type === 'income') {
        merchant = channel === 'alipay' ? '支付宝收款' : channel === 'bank' ? '银行入账' : '微信收款';
      } else if (creditAccount === 'huabei') {
        merchant = '花呗支出';
      } else if (creditAccount === 'baitiao') {
        merchant = '京东白条';
      } else if (channel === 'unionpay') {
        merchant = '云闪付';
      } else if (channel === 'ecny') {
        merchant = '数字人民币';
      } else if (channel === 'jd') {
        merchant = '京东金融';
      } else if (channel === 'bank') {
        merchant = '银行卡支出';
      } else {
        merchant = channel === 'alipay' ? '支付宝支出' : '微信支付';
      }
    }

    const roundAmt = Math.round(amount * 100) / 100;
    // 反推总利息：当有期数 + 每期金额，且未明确写出利息时
    if (feeTotal === null && installments >= 2 && perPeriod > 0 && perPeriod * installments >= roundAmt) {
      feeTotal = Math.round((perPeriod * installments - roundAmt) * 100) / 100;
      if (feeTotal <= 0.01) { feeTotal = 0; isInterestFree = true; }
    }

    const confInfo = scoreConfidence({
      merchant,
      note,
      channel,
      hasStrong: hasStrongTransactionSignal(text),
      ruleId: appRule ? appRule.ruleId : '',
      confidenceBoost: appRule ? Number(appRule.confidenceBoost || 0) : 0
    });

    return {
      type,
      amount: roundAmt,
      merchant,
      shopName: merchant,
      shopItem: note,
      note,
      channel,
      ruleId: appRule ? appRule.ruleId : '',
      confidence: confInfo.confidence,
      confidenceLevel: confInfo.confidenceLevel,
      creditAccount,
      isRepayment,
      installments,
      perPeriod: perPeriod > 0 ? Math.round(perPeriod * 100) / 100 : 0,
      feeTotal: feeTotal !== null ? Math.round(feeTotal * 100) / 100 : null,
      isInterestFree,
      datetime: nowDateTime(),
      rawText: text
    };
  }

  function getGenericMerchants() {
    if (window.Toolbox.AppRules && window.Toolbox.AppRules.GENERIC_MERCHANTS) {
      return window.Toolbox.AppRules.GENERIC_MERCHANTS;
    }
    return new Set(['微信支付', '支付宝支出', '银行卡支出', '未知商户', '微信红包', '支付宝红包', '微信转账', '支付宝转账']);
  }

  function scoreConfidence(info) {
    const generic = getGenericMerchants();
    const m = String(info.merchant || '').trim();
    const n = String(info.note || '').trim();
    const isGeneric = !m || generic.has(m);
    const hasRealItem = Boolean(n && n !== '待确认分类' && n !== '先用后付' && n !== '免密扣款' && n !== '自动扣款');
    let score = info.hasStrong ? 0.42 : 0.30;
    if (!isGeneric) {
      score += 0.34;
    } else if (/拼多多|淘宝|京东|美团|饿了么/.test(m)) {
      score += 0.14;
    }
    if (hasRealItem) score += 0.16;
    if (info.confidenceBoost) score += Math.min(0.12, Number(info.confidenceBoost));
    if (isGeneric && !hasRealItem) score = Math.min(score, 0.38);
    score = Math.round(Math.min(0.99, Math.max(0.15, score)) * 100) / 100;
    const confidenceLevel = score >= 0.8 ? 'high' : (score >= 0.58 ? 'medium' : 'low');
    return { confidence: score, confidenceLevel };
  }

  /**
   * 分类匹配顺序：
   * 1. 自学习商户记忆（精确/包含）
   * 2. 关键词规则表
   * 3. 红包/转账 -> 人情（待确认）
   * 4. 未命中 -> 标记为需要待确认
   */
  function classify(parsed, state) {
    const merchant = (parsed.merchant || '').trim();
    if (parsed.type === 'income' || parsed.type === 'refund' || parsed.type === 'ignore') {
      const reason = parsed.type === 'refund'
        ? '退款自动识别'
        : parsed.type === 'ignore'
          ? '不计收支'
          : '收入自动识别';
      return { category: 'other', matched: true, reason };
    }

    // 仅真正的个人转账 / 发红包才默认进“待确认 · 人情”，忽略支付页附带的“送红包/叠加红包”营销文案
    const combinedText = `${merchant} ${parsed.rawText || ''}`;
    const isRealSocial = /红包已发出|已发出.*红包|发给.*红包|塞钱进红包|收到.*红包|微信红包|支付宝红包|转账成功|已转账|你已转账|向.{1,20}转账|收到.*转账|微信转账|支付宝转账/.test(combinedText);
    if (isRealSocial) {
      return { category: 'social', matched: false, reason: '转账/红包需手动确认' };
    }

    const memory = state.merchantMemory || {};
    if (memory[merchant]) {
      return { category: memory[merchant], matched: true, reason: '商户记忆命中' };
    }

    const lowerMerchant = merchant.toLowerCase();
    for (const memKey of Object.keys(memory)) {
      if (memKey && lowerMerchant.includes(memKey.toLowerCase())) {
        return { category: memory[memKey], matched: true, reason: `商户记忆命中（${memKey}）` };
      }
    }

    const rawLower = `${merchant} ${parsed.rawText || ''}`.toLowerCase();
    for (const rule of state.rules || []) {
      if (rule.keyword && rawLower.includes(rule.keyword.toLowerCase())) {
        return { category: rule.category, matched: true, reason: `规则命中（${rule.keyword}）` };
      }
    }

    return {
      category: state.settings.defaultCategory || 'other',
      matched: false,
      reason: '待确认分类'
    };
  }

  /* 简易健壮 CSV 行解析（支持双引号字段） */
  function splitCsvLine(line) {
    const result = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        result.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur.trim());
    return result;
  }

  /**
   * 兼容解析微信支付 / 支付宝导出的 CSV 账单
   */
  function parseBillCsv(csvText, state, options) {
    const opts = options || {};
    const cleanText = String(csvText || '').replace(/^\uFEFF/, '');
    const lines = cleanText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length < 2) return { items: [], skippedHeader: true };

    let headerIdx = -1;
    let headers = [];
    for (let i = 0; i < Math.min(lines.length, 40); i++) {
      const cols = splitCsvLine(lines[i]);
      const joined = cols.join('|');
      if (joined.includes('交易时间') && (joined.includes('金额') || joined.includes('收/支'))) {
        headerIdx = i;
        headers = cols;
        break;
      }
    }

    if (headerIdx === -1) {
      return { items: [], error: '未找到包含“交易时间”和“金额”的表头行，请确认是微信/支付宝导出的 CSV 账单。' };
    }

    const findCol = (keywords) => headers.findIndex((h) => keywords.some((kw) => h.includes(kw)));
    const idxTime = findCol(['交易时间']);
    const idxCounterparty = findCol(['交易对方']);
    const idxGoods = findCol(['商品说明', '商品']);
    const idxDirection = findCol(['收/支']);
    const idxAmount = findCol(['金额']);
    const idxStatus = findCol(['交易状态', '当前状态']);

    const isAlipay = headers.join('').includes('商品说明') || cleanText.includes('支付宝');
    const channel = isAlipay ? 'alipay' : 'wechat';

    const items = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      if (cols.length < 3) continue;
      const statusText = idxStatus >= 0 ? cols[idxStatus] || '' : '';
      if (/已关闭|交易关闭|未支付/.test(statusText)) continue;

      const rawTime = idxTime >= 0 ? cols[idxTime] || '' : '';
      const timeMatch = rawTime.match(/(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s*(\d{1,2}:\d{2})?/);
      if (!timeMatch) continue;
      const dateParts = timeMatch[1].split(/[-/]/);
      const datetime = `${dateParts[0]}-${pad(dateParts[1])}-${pad(dateParts[2])} ${timeMatch[2] || '12:00'}`;

      const rawAmt = idxAmount >= 0 ? (cols[idxAmount] || '').replace(/[¥￥,\s]/g, '') : '';
      const amount = Math.abs(parseFloat(rawAmt));
      if (!Number.isFinite(amount) || amount <= 0) continue;

      const direction = idxDirection >= 0 ? cols[idxDirection] || '' : '';
      let type = 'expense';
      if (/不计收支/.test(direction)) {
        if (!opts.includeIgnore) continue;
        type = 'ignore';
      } else if (/收入/.test(direction)) {
        type = 'income';
      }
      if (/退款/.test(statusText) || /退款/.test(cols[idxGoods] || '')) type = 'refund';

      const merchant = (idxCounterparty >= 0 ? cols[idxCounterparty] : '') || '未知商户';
      const note = (idxGoods >= 0 ? cols[idxGoods] : '').replace(/^\/$/, '');
      const cls = classify({ type, merchant, rawText: `${merchant} ${note}` }, state);

      items.push({
        type,
        amount: Math.round(amount * 100) / 100,
        merchant,
        note: note || '账单导入',
        category: cls.category,
        channel,
        source: 'csv',
        status: cls.matched ? 'confirmed' : 'pending',
        datetime,
        linkedAssetId: null
      });
    }

    return { items, channel };
  }

  /* 用于去重的指纹：同日期(到天) + 同金额 + 同方向 + 同商户 */
  function dedupKey(tx) {
    const day = String(tx.datetime || '').slice(0, 10);
    const amt = Number(tx.amount || 0).toFixed(2);
    const m = String(tx.merchant || '').trim().toLowerCase();
    return `${day}|${tx.type}|${amt}|${m}`;
  }

  /**
   * 实时通知防重（兼顾“通知栏+付款页同时上报去重”与“1分钟内连付两笔同金额真实消费不被吞掉”）
   * - 同渠道同金额且时间在 windowSec 内，满足任一条件才视为重复：
   *   1) 商户相同（含均为空/通用名）；
   *   2) 一方为付款页无具体商户（微信支付/支付宝支出），另一方为通知栏/具体商户，且间隔 <= 20 秒
   */
  function isDuplicateRecent(candidate, existingTxs, windowSec) {
    const maxDiffMs = Math.max(5, Number(windowSec || 30)) * 1000;
    const nowMs = Number(candidate.createdAt || Date.now());
    const candAmt = Number(candidate.amount || 0);
    const candMerchant = String(candidate.merchant || '').trim().toLowerCase();
    const genericNames = new Set(['微信支付', '支付宝支出', '银行卡支出', '未知商户', '微信红包', '支付宝红包', '微信转账', '支付宝转账']);

    for (const tx of existingTxs || []) {
      if (tx.type !== candidate.type) continue;
      if (Math.abs(Number(tx.amount || 0) - candAmt) > 0.001) continue;
      const txTs = Number(tx.createdAt || 0);
      if (txTs <= 0 || Math.abs(nowMs - txTs) > maxDiffMs) continue;

      const txMerchant = String(tx.merchant || '').trim().toLowerCase();
      if (txMerchant === candMerchant) {
        return tx;
      }
      // 跨渠道（微信/支付宝 + 银行短信/App推送）同金额在 45 秒内自动去重合并
      const crossBank = (tx.channel === 'bank' || candidate.channel === 'bank' || tx.channel === 'unionpay' || candidate.channel === 'unionpay');
      if (crossBank && Math.abs(nowMs - txTs) <= 45000) {
        return tx;
      }
      if (tx.channel === candidate.channel && (genericNames.has(txMerchant) || genericNames.has(candMerchant))) {
        if (Math.abs(nowMs - txTs) <= 20000) return tx;
      }
    }
    return null;
  }

  window.Toolbox.Rules = {
    stripSummaryPrefix,
    hasStrongTransactionSignal,
    scoreConfidence,
    parseNotification,
    classify,
    parseBillCsv,
    dedupKey,
    shouldIgnoreNotification,
    isDuplicateRecent,
    nowDateTime
  };
})();
