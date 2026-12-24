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
  // 商户和商品可包含“微信”“退款”或价格说明，不能改变支付事实。
  function transactionText(text) {
    return text.replace(/(^|[，,。；;\n])\s*(?:商户全称|商户名称|商户|门店名称|商家名称|门店|店铺名称|店铺|收款方|商家|对方|商品说明|商品名称|菜品名称|菜品|订单内容|商品|消费平台|订单平台|来源应用)\s*[:：][^，,。；;\n]*/g, '$1');
  }

  function hasStrongTransactionSignal(text) {
    return /已支付|支付成功|付款成功|已付款|免密扣款|自动扣款|扣费成功|已扣款|先用后付.{0,12}[¥￥\d]|花呗.{0,16}(?:支付|付款|扣款|分期|还款|还清|结清|[\d.,]+)|白条.{0,16}(?:支付|付款|扣款|分期|还款|还清|结清|[\d.,]+)|尾号\d{4}.{0,16}(?:支出|消费|扣款|转出|转入|收入|入账|还款|退款)|(?:(?:提前)?还款成功|已(?:提前)?还款|提前结清|已还清|已结清)|你有一笔\s*[\d.,]+\s*元的?(?:支出|付款|消费|扣款)|(?:支出|付款|扣款|消费)\s*[:：]?\s*[¥￥]?\s*[\d.,]+\s*元?|退款到账|已退款|退回至|收到.*转账|已收到.*收款|向.{1,20}转账\s*[¥￥]?[\d.,]+|红包已发出|已发出.*红包|发出.*红包.*[\d.,]+|已转账/.test(text);
  }

  /* 明确的营销 / 抽奖 / 虚假金额特征词 */
  function isObviousPromo(text) {
    return /抽取机会|最高可抽取|最高可领|去抽取|免费领|抽奖|红包雨|天天领|待领取|立减金|账单已出|还款提醒/.test(text);
  }

  /**
   * 过滤广告/活动/余额变动/账单预告等非真实付款通知
   */
  // 状态优先于商户和分类，避免把订单、提醒或优惠文案当成动账。
  const notSettled = /未扣费|未付款|支付异常|待缴费|已取消订单|未成功支付|退款尚未到账|退款未到账|退款失败|支付被拒|扣款未完成|尚未付款|交易已撤销|待确认收款|退款待处理|(?:支付|付款|交易|扣款|扣费|转账|还款|退款|提现)(?:已)?(?:失败|取消|关闭|处理中|未成功|不成功|中止)|未(?:完成)?(?:支付|付款|扣款)|待(?:支付|付款|扣款|收款|还款)|等待(?:支付|付款|扣款)|订单已?取消|请(?:尽快|及时)?(?:支付|付款|还款)|即将(?:扣款|扣费|支付)|还款提醒|退款(?:申请|审核|处理中|进行中|中|待到账)|申请退款|预计.{0,10}(?:到账|退回)|待退款/;
  const refunded = /红包(?:已|超时|已超时)?退回|退款(?:已)?(?:到账|成功|完成|入账)|已退款|已退回|退回至|退款\s*[¥￥]?\s*[\d.,]+\s*元?已到账/;
  function settlementBlock(text) {
    if (/确认还款|立即还款|确认结清|还款处理中|还款提醒|还款失败|申请提前结清|立即办理|去还款|预约还款|可提前结清|预计结清/.test(text) && !/还款成功|结清成功/.test(text)) return '交易未完成';
    if (/还款成功|已提前还款|已还款|结清成功|已还清|已结清/.test(text)) text=text.replace(/(?:剩余|当前|本期待结清)待还款(?:金额)?/g,'其余应还');
    if (deferredBlock(text)) return deferredBlock(text);
    if (notSettled.test(text.replace(/(?:支持|可)申请退款/g, ''))) return '交易未完成';
    if (/退款中|退款待入账|待退回|预计退回|等待退回/.test(text) && !/退款到账|退款已到账/.test(text)) return '退款未确认';
    if (/退款|退回/.test(text) && !refunded.test(text) && !/已支付|付款成功|支付成功|已扣款|支出|消费/.test(text)) return '退款未确认';
    if (!charged.test(text) && !hasStrongTransactionSignal(text) && !/付款|支出|扣款|消费|收款(?!方)|退款|入账|到账|转账|发红包|还款|还清|结清|转入|转出|扣费|实际支付|交易成功|已退回|退回至|收到.{0,12}红包|实付/.test(text)) return '缺少交易动作';
    return '';
  }

  // 只接受有币种、单位或金额标签的候选值。原价、余额、未领补贴/券、会员卡、顺手买及分期费用不能替代实付；0元非现金不记支出。
  function paymentAmount(text, type, audit) {
    const values = [];
    const re = /[¥￥]?\s*\d+(?:,\d{3})*(?:\.\d+)?\s*元?/g;
    let m;
    while ((m = re.exec(text))) {
      const before = text.slice(Math.max(0, m.index - 24), m.index).trim().replace(/[:：为\s]+$/, '').replace(/(?:人民币|CNY)$/i, '').trim();
      const raw = m[0].trim();
      const num = raw.replace(/[¥￥,\s元]/g, '');
      if (!/^\d+(?:\.\d{1,2})?$/.test(num) || !Number.isSafeInteger(Math.round(Number(num)*100))) continue;
      if (/(余额|可用额度|剩余额度|剩余待还款?|当前待还款?|待还款?|未还|原价|划线价|商品总价|商品金额|未领补贴(?:价)?|补贴价|补贴后|国补(?:价)?|政府补贴|券后(?:价|预计)?|预计到手|到手价|未领券|领券后|用券后|优惠券?|立减|已减|折扣|返现|减免|积分|红包抵扣|顺手买|会员卡|咖啡自由卡|省钱卡|开通会员|手续费|服务费|配送费|打包费|包装费|运费|每期(?:应还|还款)?|利息|节省|满减|最高|尾号|订单号|交易单号)(?:金额|合计|共)?$/.test(before)) {
        if (audit) audit.push({reason:'非实付标签排除'});
        continue;
      }
      const refund = /(?:退款|退回)(?:已)?(?:成功|到账|入账|完成|金额)?$/.test(before);
      const label = /(?:支付|付款|消费|支出|扣款|扣费|还款|实还|还清|结清|转入|转出|转账|交易|收款|到账|入账|收入|红包|金额|打白条|现在买|合计|应付)(?:金额)?$/;
      const strong = /(?:实付(?:金额|款)?|实际支付|已自动支付|已自动扣[款费]|已代扣|代扣成功|扣费成功|自动续费成功|免密支付成功|已扣费|扣款成功|已支付|支付成功|已付款|付款成功|已扣款|(?:提前)?还款成功|已(?:提前)?还款|提前结清(?:成功)?|已还清|已结清)$/.test(before);
      if (!/[¥￥元]/.test(raw) && !strong && !label.test(before) && !refund) continue;
      const rank = refund && type === 'refund' ? 4 : strong ? 3 : label.test(before) ? 2 : 1;
      values.push({ amount: Number(num), rank });
    }
    values.sort((a,b) => b.rank - a.rank);
    const best = values[0];
    if (best && best.amount === 0 && best.rank >= 2) {
      if (audit) audit.push({ amount: 0, reason: '0元非现金不记支出' });
      return null;
    }
    if (audit) for(const v of values) audit.push({
      amount:v.amount, reason:['','货币标记','金额标签','支付标记','退款标记'][v.rank] + (v===best && v.amount>0?'采用':'未采用')
    });
    if (!best || best.amount <= 0) return null;
    const conflict = values.some(v => v.amount !== best.amount && (v.rank === best.rank || (v.rank >= 2 && best.rank === 3)));
    return { amount: best.amount, conflict };
  }

  function shouldIgnoreNotification(rawText, state) {
    const text = stripSummaryPrefix(rawText);
    const statusText = transactionText(text);
    const blocked = settlementBlock(statusText);
    if (blocked) return { ignored: true, keyword: blocked };
    const lower = text.toLowerCase();

    // 1. 强交易特征优先放行（解决支付宝真实支出通知末尾带“点击领取X个支付宝积分”被误杀的 bug）
    if (hasStrongTransactionSignal(statusText) && !/抽取机会|最高可抽取|去抽取|最高可领/.test(statusText)) {
      return { ignored: false, keyword: '' };
    }

    // 2. 明显抽奖/营销机会文案直接拦掉（解决“最高可抽取888元转账红包，去抽取>”被误记为 ¥888 的 bug）
    if (isObviousPromo(statusText)) {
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
  // 内置名单与随包规则同步，首次启动和离线时均可使用。
  const appNames = new Map([
    ["com.xunmeng.pinduoduo","拼多多"],
    ["com.taobao.taobao","淘宝"],
    ["com.tmall.wireless","天猫"],
    ["com.jingdong.app.mall","京东"],
    ["com.jd.jrapp","京东金融"],
    ["com.ss.android.ugc.aweme","抖音"],
    ["com.ss.android.ugc.aweme.lite","抖音"],
    ["com.smile.gifmaker","快手"],
    ["com.xingin.xhs","小红书"],
    ["com.xiaohongshu.discover","小红书"],
    ["com.achievo.vipshop","唯品会"],
    ["com.shizhuang.duapp","得物"],
    ["com.taobao.idlefish","闲鱼"],
    ["com.suning.mobile.ebuy","苏宁易购"],
    ["com.netease.yanxuan","网易严选"],
    ["com.mi.shop","小米商城"],
    ["com.huawei.vmall","华为商城"],
    ["com.tencent.weread","微信读书"],
    ["com.wudaokou.hippo","盒马"],
    ["com.sankuai.meituan","美团"],
    ["com.sankuai.meituan.takeoutnew","美团外卖"],
    ["com.meituan.retail.v.android","小象超市"],
    ["me.ele","饿了么"],
    ["com.yaya.zone","叮咚买菜"],
    ["cn.samsclub.app","山姆会员商店"],
    ["com.pupumall.customer","朴朴超市"],
    ["cn.yonghui.hyd","永辉生活"],
    ["com.dm.metro","麦德龙"],
    ["com.wm.dmall","多点"],
    ["com.lucky.luckyclient","瑞幸咖啡"],
    ["com.chagee.application.cn","霸王茶姬"],
    ["com.heyteago","喜茶"],
    ["com.cotticoffee.cotticlient","库迪咖啡"],
    ["com.mxbc.mxsa","蜜雪冰城"],
    ["com.pindao.nayuki","奈雪的茶"],
    ["com.starbucks.cn","星巴克"],
    ["com.mcdonalds.gma.cn","麦当劳"],
    ["com.yek.android.kfc.activitys","肯德基"],
    ["com.sdu.didi.psnger","滴滴出行"],
    ["com.autonavi.minimap","高德打车"],
    ["com.mobileticket","铁路12306"],
    ["ctrip.android.view","携程"],
    ["com.taobao.trip","飞猪旅行"],
    ["com.qunar","去哪儿"],
    ["cn.damai","大麦"],
    ["com.sankuai.movie","猫眼"],
    ["com.alibaba.android.rimet","钉钉"]
  ]);
  const packageId = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/i;
  const packagePrefix = /^(?:com|cn|net|org|io|app|me|tv|im|gov|edu|android)\./i;

  function merchantIdentity(value) {
    const name = String(value || '').trim();
    const mapped = appNames.get(name.toLowerCase());
    if (mapped) return { name: mapped, isPackage: true, unknown: false };
    const isPackage = packageId.test(name) && (packagePrefix.test(name) ||
      (name.split('.').length >= 3 && !/\.(?:com|cn|net|org|io|app|shop)$/i.test(name)));
    return { name: isPackage ? '未知商户' : name, isPackage, unknown: isPackage };
  }

  async function refreshMerchantNames() {
    try {
      const res = await fetch('./native-rules.json', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (!Number.isInteger(data.version) || data.version < 3 || !Array.isArray(data.apps) || data.apps.length > 500) return;
      for (const row of data.apps) {
        if (!row || typeof row.pkg !== 'string' || typeof row.name !== 'string') continue;
        const name = row.name.trim();
        if (!packageId.test(row.pkg) || row.pkg.length > 200 || !name || name.length > 60 ||
            /[\x00-\x1f<>，,。；;]/.test(name) || packageId.test(name)) continue;
        appNames.set(row.pkg.toLowerCase(), name);
      }
    } catch { /* 离线时继续使用内置名单 */ }
  }

  // 只认可明确的平台字段或已登记的消费应用，商品中的品牌名不能反推购买软件。
  function purchaseApp(value) {
    const name = String(value || '').trim();
    if (!name || ['钉钉','京东金融','微信','支付宝','云闪付'].includes(name)) return '';
    return ['淘宝闪购','多多买菜','京东到家'].includes(name) || Array.from(appNames.values()).includes(name) ? name : '';
  }
  function purchaseMerchant(tx) {
    return tx.type === 'expense' && !tx.social && !tx.isRepayment && !tx.userReviewed
      ? purchaseApp(tx.platform) || tx.merchant : tx.merchant;
  }

  function purchaseNote(value) {
    const note = String(value || '').trim();
    return /^(?:待确认分类|请核实金额与交易状态|请核实商户与交易信息|交易编号相同，金额或商户有冲突)$/.test(note) ? '' : note;
  }

  function purchaseTitle(tx) {
    if (tx.type !== 'expense' || tx.social || tx.isRepayment) return tx.merchant;
    const name = purchaseMerchant(tx);
    const item = purchaseNote(tx.shopItem);
    if (!item || item === name || item === tx.merchant || /^(?:先用后付|自动扣款|免密扣款|待确认分类|餐饮消费|生鲜日用|打车出行|外卖闪购|演出\/电影票|行程\/票务)$/.test(item)) return name;
    return name + ' · ' + item;
  }

  function readMerchantFields(text) {
    const fields = /(?:商户全称|商户名称|商户|门店名称|商家名称|门店|店铺名称|店铺|收款方|商家|对方)\s*[:：]\s*([^，,。;；\n]+)|(?:向|在)\s*([a-z][a-z0-9_.]+)\s*(?:付款|支付|转账|消费)/gi;
    let packageMerchant = null;
    let actualMerchant = '';
    let merchantPriority = -1;
    for (const match of text.matchAll(fields)) {
      const [name, item = ''] = (match[1] || match[2]).trim().split(/\s+·\s+/, 2);
      const identity = merchantIdentity(name);
      if (identity.isPackage) {
        if (!packageMerchant || (packageMerchant.unknown && !identity.unknown)) packageMerchant = { ...identity, item };
      } else if (name && !getGenericMerchants().has(name)) {
        const label = match[0];
        const priority = /^(?:门店名称|商家名称|门店|店铺名称|店铺)\s*[:：]/.test(label) ? 3 : !platformOnly(name) ? 2 : 0;
        if (priority > merchantPriority) {
          merchantPriority = priority;
          actualMerchant = name;
        }
      }
    }
    return { packageMerchant, actualMerchant };
  }

  // 只信任通知抬头、银行签名或明确的付款银行字段，避免拿收款方当发卡行。
  const bankNames=['中国邮政储蓄银行','中国工商银行','中国建设银行','中国农业银行','中国光大银行','上海浦东发展银行','中国民生银行','招商银行','中国银行','工商银行','建设银行','农业银行','交通银行','浦发银行','广发银行','兴业银行','中信银行','平安银行','邮储银行','民生银行','光大银行','华夏银行','北京银行','上海银行','宁波银行','浙商银行'];
  function sourceBank(text,channel) {
    const prefix=text.replace(/^短信通知[：:]\s*/,'');
    const bank=channel==='bank'?bankNames.find(n=>prefix.startsWith(n)||prefix.startsWith('【'+n+'】')||prefix.endsWith('【'+n+'】')||prefix.startsWith('['+n+']')):'';
    if(bank)return bank;
    const label=/(?:付款银行|支付银行|付款方式|支付方式|扣款银行|发卡行)\s*[:：]\s*([^，,。；;\n]+)/.exec(text)?.[1]?.trim();
    return bankNames.find(n=>label?.startsWith(n))||'';
  }

  function parseNotification(rawText, channelHint, audit) {
    const text = stripSummaryPrefix(rawText);
    if (!text) return null;

    const statusText = transactionText(text);
    let channel = channelHint || 'wechat';
    const channelPrefix = statusText.match(/^(微信支付|支付宝|云闪付|数字人民币|京东金融|京东白条)\s*[:：]/)?.[1];
    const channelByPrefix = { 微信支付: 'wechat', 支付宝: 'alipay', 云闪付: 'unionpay',
      数字人民币: 'ecny', 京东金融: 'jd', 京东白条: 'jd' };
    if (channelHint === 'bank' || (text.startsWith('短信通知') && sourceBank(statusText,'bank'))) channel = 'bank';
    else if (channelPrefix) channel = channelByPrefix[channelPrefix];
    else if (statusText.includes('京东白条') || statusText.includes('京东金融')) channel = 'jd';
    else if (statusText.includes('云闪付')) channel = 'unionpay';
    else if (statusText.includes('数字人民币')) channel = 'ecny';
    else if (statusText.includes('支付宝') || statusText.includes('花呗')) channel = 'alipay';
    else if (statusText.includes('微信')) channel = 'wechat';
    else if (/银行|尾号\d{4}|短信通知/.test(statusText)) channel = 'bank';

    if (settlementBlock(statusText)) return null;
    // 如果只含“红包/转账”却含“抽取/机会/领取/最高”，也坚决拒收
    if (isObviousPromo(statusText) && !hasStrongTransactionSignal(statusText)) {
      return null;
    }

    // 判断是否花呗 / 京东白条 / 信用卡 负债账户及是否还款
    let creditAccount = '';
    if (/花呗/.test(statusText)) creditAccount = 'huabei';
    else if (/京东白条|白条/.test(statusText)) creditAccount = 'baitiao';
    else if (/信用卡|分付/.test(statusText)) creditAccount = 'credit_card';

    const isRepayment = !refunded.test(statusText) && /(?:花呗|白条|信用卡|分付).{0,10}(?:还款|还清|结清)|(?:提前)?还款成功|已(?:提前)?还款|提前结清|已还清|已结清|归还(?:花呗|白条|信用卡)/.test(statusText);

    // 判断收支类型（还款自动视为“不计收支”并冲减负债，绝不重复算两次支出！）
    let type = 'expense';
    if (isRepayment) {
      type = 'ignore';
    } else if (refunded.test(statusText)) {
      type = 'refund';
    } else if (/收款(?!方)|收到.*(?:转账|红包)|入账|到账|转入/.test(statusText) && !/付款|支出|扣款|消费|发出|发给|已支付|已付款/.test(statusText)) {
      type = 'income';
    }

    // 提取分期期数、每期金额与总利息/免息
    let installments = 0;
    let perPeriod = 0;
    let feeTotal = null;
    let isInterestFree = /免息|0利息|零利息|0手续费/.test(statusText);
    const periodM = statusText.match(/(?:分期[:：]?\s*)?(\d{1,2})\s*期/);
    if (periodM) {
      const pNum = Number(periodM[1]);
      if (pNum >= 2 && pNum <= 60) installments = pNum;
    }
    const perM = statusText.match(/每期(?:应还|还款|金额|本息)?[:：\s]*[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/)
      || statusText.match(/[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)\s*[×xX*]\s*\d{1,2}\s*期/);
    if (perM) perPeriod = parseFloat(perM[1].replace(/,/g, '')) || 0;
    const feeM = statusText.match(/(?:总利息|利息|总手续费|手续费|分期服务费)[:：\s]*[¥￥]?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
    if (isInterestFree) feeTotal = 0;
    else if (feeM) feeTotal = parseFloat(feeM[1].replace(/,/g, ''));

    const choice = paymentAmount(statusText, type, audit);
    if (!choice) return null;
    const amount = choice.amount;
    const social = socialPayment(statusText, channel, text);
    const settled = social?.receipt || /(?:你|您)有一笔\s*[\d.,]+\s*元的?(?:支出|付款|消费|扣款)/.test(statusText) || charged.test(statusText) || refunded.test(statusText) || /已支付|支付成功|付款成功|已付款|已扣款|扣款成功|扣费成功|已(?:提前)?还款|(?:提前)?还款成功|提前结清|已还清|已结清|交易成功|已转账|收款成功|已收款|收到.*(?:转账|红包)|红包已发出|已发出.*红包|(?:消费|支出|入账|到账|转入|转出|扣款)\s*[:：]?\s*(?:人民币)?[¥￥]?\s*\d|微信支付[：:].*付款金额/.test(statusText);
    let needsReview = choice.conflict || !settled || /(?:将|预计|计划|拟|明日|即将)(?:于.{0,12})?(?:扣款|支出|消费|还款)/.test(statusText);
    // 原支付流水号和退款流水号分开处理，允许同一订单分次退款。
    const flow = text.match(type === 'refund' ? /(?:退款单号|退款流水号|退款订单号)\s*[:：]?\s*([A-Za-z0-9_-]{6,64})/ : /(?:交易单号|交易流水号)\s*[:：]?\s*([A-Za-z0-9_-]{6,64})/);
    const order = text.replace(/退款订单号\s*[:：]?\s*[A-Za-z0-9_-]+/g, "").match(/(?:原交易单号|商户订单号|订单编号|订单号)\s*[:：]?\s*([A-Za-z0-9_-]{6,64})/);

    const { packageMerchant, actualMerchant } = readMerchantFields(text);
    const ruleText = !actualMerchant && packageMerchant?.name === '滴滴出行' ? `${text}，来源应用：滴滴出行` : text;
    // 优先使用分平台模块化规则（js/app-rules.js）拆分 shopName（平台/店铺）与 shopItem（具体商品）
    const appRule = (window.Toolbox.AppRules && typeof window.Toolbox.AppRules.matchAppRule === 'function')
      ? window.Toolbox.AppRules.matchAppRule(ruleText, channel)
      : null;

    // 提取商品说明 / 备注（如「先用后付」订单配对回填的 "，商品：不锈钢保温杯"）
    let note = (appRule && appRule.shopItem) || '';
    if (!note) {
      const goodsMatch = text.match(/(?:商品说明|商品名称|菜品名称|菜品|订单内容|商品)\s*[:：]\s*([^，,。;；\n]+)/);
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
    if (!merchant && note && !social) {
      merchant = note;
      note = '';
    }

    // 严禁把“送2元红包/可叠加红包”广告词当成真实发红包
    const isRealRedPacket = social?.kind === 'packet' || /红包已发出|已发出.*红包|发给.*红包|塞钱进红包|收到.*红包|^微信红包$|^支付宝红包$/.test(text);
    const isRealTransfer = social?.kind === 'transfer' || /转账成功|已转账|你已转账|向.{1,20}转账|收到.*转账|^微信转账$|^支付宝转账$/.test(text);



    if (!merchant && type === 'expense' && later.test(text)) {
      merchant = text.match(/地铁|公交|停车场|滴滴出行|高德打车|共享单车/)?.[0] || '';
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

    const explicitPlatform = actualMerchant && platformOnly(actualMerchant) ? actualMerchant : '';
    const labeledApp = text.match(/(?:来源应用|购买平台|下单应用)\s*[:：]\s*([^，,。;；\n]{2,28})/)?.[1];
    const knownApp = purchaseApp(labeledApp) || purchaseApp(merchantIdentity(labeledApp).name);
    // 闪购等平台的解析器可从订单抬头提取具体店铺。保留该证据，平台独立保存。
    if (actualMerchant && (!explicitPlatform || platformOnly(merchant))) merchant = actualMerchant;
    const identity = packageMerchant || merchantIdentity(merchant);
    const platform = text.match(/(?:消费平台|订单平台|下单平台)\s*[:：]\s*([^，,。;；\n]{2,28})/)?.[1].trim() ||
      knownApp || (/淘宝闪购/.test(text) && appRule?.ruleId === 'taobao_flash' ? '淘宝闪购' : '') || explicitPlatform || (packageMerchant && !packageMerchant.unknown ? packageMerchant.name : platformOnly(merchant) && !getGenericMerchants().has(merchant) ? merchant : '');
    let merchantNeedsReview = false;
    if (identity.isPackage) {
      merchant = actualMerchant || identity.name;
      if (!note && identity.item) note = identity.item.slice(0, 40);
      merchantNeedsReview = !actualMerchant && identity.unknown;
      needsReview = needsReview || merchantNeedsReview;
    }

    if(type==='refund' && /红包.{0,6}退回|红包退还/.test(statusText)) merchant='红包退回';
    if (social) {
      merchant = type==='refund' && social.kind==='packet' ? '红包退回' : social.label;
      note = social.receipt ? '' : '微信红包待核实';
    }

    if (/^luckin\s*coffee$/i.test(merchant || '')) merchant = '瑞幸咖啡';
    const roundAmt = Math.round(amount * 100) / 100;
    // 反推总利息：当有期数 + 每期金额，且未明确写出利息时
    if (feeTotal === null && installments >= 2 && perPeriod > 0 && perPeriod * installments >= roundAmt) {
      feeTotal = Math.round((perPeriod * installments - roundAmt) * 100) / 100;
      if (feeTotal <= 0.01) { feeTotal = 0; isInterestFree = true; }
    }

    const bankName=sourceBank(text,channel);
    const bankFallback=!!bankName && (/^(银行卡支出|银行入账|银行|未知商户)$/.test(merchant)||merchant===bankName);
    const confInfo = scoreConfidence({
      merchant,
      note,
      channel,
      hasStrong: hasStrongTransactionSignal(statusText),
      ruleId: appRule ? appRule.ruleId : '',
      confidenceBoost: appRule ? Number(appRule.confidenceBoost || 0) : 0
    });

    return {
      type,
      amount: roundAmt,
      needsReview,
      merchantNeedsReview,
      merchantFromPackage: identity.isPackage && !actualMerchant,
      bankName,bankFallback,
      platform,
      bankSuffix: channel === 'bank' ? text.match(/尾号\s*(\d{4})(?!\d)/)?.[1] || '' : '',
      social,
      merchantOrderRef: type === 'expense' ? text.match(/商户订单号\s*[:：]?\s*([A-Za-z0-9_-]{6,64})(?![A-Za-z0-9_-])/)?.[1] || '' : '',
      orderRef: order?.[1] || (type === 'expense' ? flow?.[1] : '') || '',
      flowRef: flow?.[1] || '', partial: /部分退款/.test(text),
      splitFee: /(?:配送费|运费|服务费)(?:单独扣款|扣款|单独支付)|(?:商品|项目|费用类型)[:：]\s*(?:配送费|运费|服务费)/.test(text),
      merchant:bankFallback?bankName:merchant,
      shopName:bankFallback?bankName:merchant,
      shopItem: note,
      note,
      channel,
      ruleId: appRule ? appRule.ruleId : '',
      confidence: needsReview ? Math.min(0.5, confInfo.confidence) : confInfo.confidence,
      confidenceLevel: needsReview ? 'low' : confInfo.confidenceLevel,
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

  function socialPayment(text, channel, original = text) {
    if (channel !== 'wechat' && channel !== 'alipay') return null;
    const prefix = channel === 'wechat' ? '微信' : '支付宝';
    const summary = /^微信支付[：:]\s*发红包\s+微信红包\s*[¥￥]\s*\d+(?:\.\d{1,2})?\s*[，,]\s*商品[：:]\s*微信红包待核实$/.test(original);
    const packet = summary || /红包已发出|已发出.{0,12}红包|(?:群|专属|普通)?红包(?:发送成功|发放成功)|发红包成功|收到.{0,16}红包|红包.{0,10}(?:已退回|退回至)/.test(text);
    const transfer = /转账成功|已向.{1,30}转账|已转账|收到.{0,16}转账|转账.{0,12}(?:已退回|退回至)/.test(text);
    if (!packet && !transfer) return null;
    return { kind: packet ? 'packet' : 'transfer', receipt: !summary, label: prefix + (packet ? '红包' : '转账') };
  }

  function autoRecordAllowed(tx) {
    return !tx.needsReview && !tx.possibleDup && !tx.social && !tx.merchantFromPackage &&
      (tx.type !== 'expense' || Number(tx.confidence) >= 0.58);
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

  // 综合平台的不同商品可能属于不同分类，禁止套用整个平台的商户记忆。
  function platformOnly(name) {
    return !name || getGenericMerchants().has(name) || /^(?:淘宝闪购|淘宝|天猫|京东|拼多多|美团|美团外卖|饿了么|抖音|快手|微信|支付宝|云闪付|平台商户)(?:平台商户)?$/.test(name);
  }

  function normalizeLearningText(value) {
    return String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function learningItem(value) {
    const item = normalizeLearningText(value);
    return item.length >= 2 && item.length <= 120 &&
      !/待确认|先用后付|自动扣款|免密扣款|支付金额|待核实|请核实|账单导入|疑似重复/.test(item) ? item : '';
  }

  // 核心商户名归一化：剥离尾部门店括号/分店后缀，避免换分店就失忆
  function normalizeCoreMerchant(value) {
    let core = normalizeLearningText(value);
    if (!core) return '';
    core = core
      .replace(/\s*[（(][^）)]{0,18}?(?:店|分店|旗舰店|专卖店|专营店|门店|营业厅|广场|大厦|校区|路|街|站|中心|馆|城|村|园|区)[）)]\s*$/g, '')
      .replace(/\s*[·\-—]\s*[^·\-—]{1,18}?(?:分店|旗舰店|专卖店|门店|店)\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (core.length < 2 || platformOnly(core) || getGenericMerchants().has(core)) return '';
    return core;
  }

  // 核心商品名归一化：剥离合并件数、容量包装规格与常见杯型/冷热/糖度词
  function normalizeCoreItem(value) {
    const base = learningItem(value);
    if (!base) return '';
    const core = base
      .replace(/等\s*\d+\s*件/g, ' ')
      .replace(/\(([^()]+)\)/g, (full, spec) => /^(?:\d+(?:\.\d+)?\s*(?:ml|l|kg|g|克|升|斤|杯|盒|瓶|袋|包|件)|超大杯|标准杯|大杯|中杯|小杯|去冰|少冰|正常冰|无糖|半糖|热|冰)$/i.test(spec.trim()) ? ' ' : full)
      .replace(/\d+(?:\.\d+)?\s*(?:ml|l|g|kg|克|升|斤|瓶|盒|袋|箱|份|杯|枚|包|片|支|颗|粒|个|罐|听|只|条|抽|卷|对|双|套|件)/gi, ' ')
      .replace(/(?:^|[\s·、,/])(?:超大杯|标准杯|大杯|中杯|不另外加糖|七分糖|五分糖|三分糖|正常冰|少冰|去冰|多冰|全糖|半糖|微糖|无糖|热|温|冰)(?=$|[\s·、,/])/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s·、,/_-]+|[\s·、,/_-]+$/g, '')
      .trim();
    if (core.length < 2) return '';
    return learningItem(core);
  }

  function parseLearningTs(row) {
    const created = Number(row.createdAt);
    if (Number.isFinite(created) && created > 0) return created;
    const raw = String(row.datetime || '').trim();
    if (!raw) return 0;
    const parsed = Date.parse(raw.replace(' ', 'T'));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  // 汇总并评估学习证据：支持一致命中、近期连续偏好恢复（近 4~5 笔占比 ≥80%）及冲突提示
  function evaluateLearningEvidence(entries, defaultCategory) {
    if (!Array.isArray(entries) || entries.length === 0) return null;
    const byRef = new Map();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!e || !e.ref || !e.category) continue;
      const prev = byRef.get(e.ref);
      const ts = Number(e.ts || 0);
      if (!prev || ts > prev.ts || (ts === prev.ts && i >= prev.idx)) {
        byRef.set(e.ref, { ref: e.ref, category: e.category, ts, idx: i });
      }
    }
    const dedup = [...byRef.values()].sort((a, b) => (a.ts - b.ts) || (a.idx - b.idx));
    const catStats = new Map();
    for (const item of dedup) {
      if (!item.category || item.category === 'other') continue;
      const st = catStats.get(item.category) || { category: item.category, count: 0, latestTs: 0 };
      st.count++;
      if (item.ts >= st.latestTs) st.latestTs = item.ts;
      catStats.set(item.category, st);
    }
    const topCategories = [...catStats.values()]
      .sort((a, b) => (b.count - a.count) || (b.latestTs - a.latestTs))
      .slice(0, 2)
      .map(s => s.category);

    if (dedup.length < 2) return null;

    const distinctCats = new Set(dedup.map(d => d.category));
    if (distinctCats.size === 1) {
      const only = distinctCats.values().next().value;
      if (!only || only === 'other') return null;
      return { status: 'matched', category: only, count: dedup.length, total: dedup.length, topCategories };
    }

    // 历史存在冲突时，若总样本 ≥4 且最近最多 5 笔中单一分类占比 ≥80%（4/4 或 4/5），允许恢复自动归类
    const recentSlice = dedup.slice(-5);
    const recentStats = new Map();
    for (const item of recentSlice) {
      if (!item.category || item.category === 'other') continue;
      const st = recentStats.get(item.category) || { category: item.category, count: 0, latestTs: 0 };
      st.count++;
      if (item.ts >= st.latestTs) st.latestTs = item.ts;
      recentStats.set(item.category, st);
    }
    const topRecent = [...recentStats.values()]
      .sort((a, b) => (b.count - a.count) || (b.latestTs - a.latestTs))[0];
    if (dedup.length >= 4 && topRecent && (topRecent.count / recentSlice.length) >= 0.8 &&
        recentSlice.slice(-2).every(item => item.category === topRecent.category)) {
      return {
        status: 'recent_majority',
        category: topRecent.category,
        count: topRecent.count,
        total: recentSlice.length,
        topCategories
      };
    }

    return {
      status: 'conflict',
      category: defaultCategory || 'other',
      count: dedup.length,
      total: dedup.length,
      topCategories
    };
  }

  function canLearn(tx) {
    const merchant = normalizeLearningText(tx.merchant);
    if (tx.bankFallback || bankNames.includes(tx.merchant) || tx.type !== 'expense' || tx.learningDisabled || tx.mergedParts || tx.needsReview || tx.possibleDup || tx.social ||
        tx.isRepayment || tx.merchantFromPackage || tx.aiEnhanced || !merchant ||
        merchantIdentity(tx.merchant).isPackage || getGenericMerchants().has(tx.merchant)) return false;
    if (tx.source === 'auto' && tx.confidence != null && Number(tx.confidence) < 0.58) return false;
    return true;
  }

  // 每笔经用户确认的账单最多提供一次证据，删除记录或取消学习会立即撤销证据。
  function learningGroups(state) {
    const groups = new Map();
    const knownCategories = new Set((state.customCategories || []).map(c => c.id));
    for (const row of state.transactions || []) {
      if (!row.learnCategory || row.status !== 'confirmed' || !canLearn(row) || !row.channel ||
          !knownCategories.has(row.category) || !row.id) continue;
      // 兼容旧版的原始商品样本。新样本以用户最终编辑的内容为准。
      const reference = row.userReviewed ? row : row.debugTrace?.initial;
      if (!reference) continue;
      const merchant = normalizeLearningText(reference.merchant);
      if (!merchant || getGenericMerchants().has(reference.merchant)) continue;
      const item = learningItem(reference.shopItem || reference.note);
      const ledger = row.ledgerId || 'default';
      const scope = [ledger, row.channel, merchant];
      const ref = row.flowRef || row.merchantOrderRef || row.orderRef || row.id;
      const ts = parseLearningTs(row);
      // 综合平台只学习明确商品。实际店铺的商品冲突会阻止该店铺的通用分类。
      const items = [];
      if (item && item !== merchant) items.push(item);
      if (!platformOnly(reference.merchant)) items.push('');
      for (const text of items) {
        const key = JSON.stringify([...scope, text]);
        let group = groups.get(key);
        if (!group) {
          group = {
            key,
            merchant: reference.merchant,
            item: text,
            ledger,
            channel: row.channel,
            ids: [],
            categories: new Set(),
            distinct: new Set(),
            entries: []
          };
          groups.set(key, group);
        }
        group.ids.push(row.id);
        group.categories.add(row.category);
        group.distinct.add(ref);
        const existingIdx = group.entries.findIndex(e => e.ref === ref);
        if (existingIdx >= 0) {
          if (ts >= group.entries[existingIdx].ts) {
            group.entries[existingIdx] = { ref, category: row.category, ts };
          }
        } else {
          group.entries.push({ ref, category: row.category, ts });
        }
      }
    }
    return groups;
  }

  function learnedCategory(parsed, state) {
    if (!canLearn(parsed) || !parsed.channel) return null;
    if (state.settings?.autoLearn === false) return null;
    const active = state.settings?.activeLedgerId;
    const ledger = parsed.ledgerId || (active && active !== 'all' ? active : 'default');
    const channel = parsed.channel;
    const merchant = normalizeLearningText(parsed.merchant);
    const coreMerchant = normalizeCoreMerchant(parsed.merchant);
    const item = learningItem(parsed.shopItem || parsed.note);
    const coreItem = item ? normalizeCoreItem(item) : '';
    const isPlatform = platformOnly(parsed.merchant);
    const defaultCategory = state.settings.defaultCategory || 'other';
    const paused = new Set(Array.isArray(state.settings?.pausedLearning) ? state.settings.pausedLearning : []);
    const groups = learningGroups(state);

    // 精确匹配组已被用户显式暂停时，直接终止，避免通过归一化或跨渠道越权生效
    const exactItemKey = item && item !== merchant ? JSON.stringify([ledger, channel, merchant, item]) : '';
    const exactMerchantKey = !isPlatform ? JSON.stringify([ledger, channel, merchant, '']) : '';
    if (exactItemKey && paused.has(exactItemKey)) return null;
    if (exactMerchantKey && paused.has(exactMerchantKey)) return null;

    const allUnpaused = [...groups.values()].filter(g => !paused.has(g.key));
    const collectEntries = (predicate) => {
      const entries = [];
      for (const g of allUnpaused) {
        if (predicate(g)) entries.push(...g.entries);
      }
      return entries;
    };

    const candidates = [];
    // 1. 同渠道精确商品
    if (exactItemKey && groups.has(exactItemKey)) {
      candidates.push({ entries: groups.get(exactItemKey).entries, reason: '同商品多次修正确认', mode: 'exact_item' });
    }
    // 2. 同渠道核心商品名归一化（优先于整店商户级记忆，避免“盒马买牛奶/买海鲜”互盖）
    if (coreItem && coreItem !== merchant) {
      const entries = collectEntries(g =>
        g.ledger === ledger &&
        g.channel === channel &&
        g.item &&
        (normalizeLearningText(g.merchant) === merchant || (coreMerchant && normalizeCoreMerchant(g.merchant) === coreMerchant)) &&
        normalizeCoreItem(g.item) === coreItem
      );
      if (entries.length) candidates.push({ entries, reason: '核心商品名学习', mode: 'core_item' });
    }
    // 3. 同渠道精确商户（仅非综合平台）
    if (exactMerchantKey && groups.has(exactMerchantKey)) {
      candidates.push({ entries: groups.get(exactMerchantKey).entries, reason: '同商户多次修正确认', mode: 'exact_merchant' });
    }
    // 4. 同渠道核心商户名归一化（仅非综合平台）
    if (!isPlatform && coreMerchant) {
      const entries = collectEntries(g =>
        g.ledger === ledger &&
        g.channel === channel &&
        !g.item &&
        normalizeCoreMerchant(g.merchant) === coreMerchant
      );
      if (entries.length) candidates.push({ entries, reason: '核心商户名学习', mode: 'core_merchant' });
    }
    // 5. 同账本跨渠道回退：精确商品 → 核心商品 → 非综合平台精确商户 → 非综合平台核心商户
    if (item && item !== merchant) {
      const entries = collectEntries(g =>
        g.ledger === ledger &&
        g.channel !== channel &&
        normalizeLearningText(g.merchant) === merchant &&
        g.item === item
      );
      if (entries.length) candidates.push({ entries, reason: '跨渠道同商品学习', mode: 'cross_item' });
    }
    if (coreItem && coreItem !== merchant) {
      const entries = collectEntries(g =>
        g.ledger === ledger &&
        g.channel !== channel &&
        g.item &&
        (normalizeLearningText(g.merchant) === merchant || (coreMerchant && normalizeCoreMerchant(g.merchant) === coreMerchant)) &&
        normalizeCoreItem(g.item) === coreItem
      );
      if (entries.length) candidates.push({ entries, reason: '跨渠道核心商品学习', mode: 'cross_core_item' });
    }
    if (!isPlatform) {
      const exactCross = collectEntries(g =>
        g.ledger === ledger &&
        g.channel !== channel &&
        !g.item &&
        normalizeLearningText(g.merchant) === merchant
      );
      if (exactCross.length) candidates.push({ entries: exactCross, reason: '跨渠道商户学习', mode: 'cross_merchant' });

      if (coreMerchant) {
        const coreCross = collectEntries(g =>
          g.ledger === ledger &&
          g.channel !== channel &&
          !g.item &&
          normalizeCoreMerchant(g.merchant) === coreMerchant
        );
        if (coreCross.length) candidates.push({ entries: coreCross, reason: '跨渠道核心商户学习', mode: 'cross_core_merchant' });
      }
    }

    const priority = ['exact_item', 'cross_item', 'core_item', 'cross_core_item', 'exact_merchant', 'cross_merchant', 'core_merchant', 'cross_core_merchant'];
    candidates.sort((a, b) => priority.indexOf(a.mode) - priority.indexOf(b.mode));
    for (const cand of candidates) {
      const res = evaluateLearningEvidence(cand.entries, defaultCategory);
      if (!res) continue;
      const learnMeta = {
        mode: cand.mode,
        count: res.count,
        total: res.total,
        status: res.status,
        topCategories: res.topCategories
      };
      if (res.status === 'matched') {
        return { category: res.category, matched: true, reason: cand.reason, learnMeta };
      }
      if (res.status === 'recent_majority') {
        return { category: res.category, matched: true, reason: '近期偏好自动归类', learnMeta };
      }
      if (res.status === 'conflict') {
        return {
          category: defaultCategory,
          matched: false,
          reason: '历史分类有冲突，请确认',
          topCategories: res.topCategories,
          learnMeta
        };
      }
    }
    return null;
  }

  function buildQuickCategoryIndex(state) {
    const bins = new Map();
    const paused = new Set(Array.isArray(state.settings?.pausedLearning) ? state.settings.pausedLearning : []);
    if (state.settings?.autoLearn !== false) {
      for (const g of learningGroups(state).values()) {
        if (paused.has(g.key)) continue;
        const merchant = normalizeLearningText(g.merchant);
        const core = normalizeCoreMerchant(g.merchant);
        for (const name of new Set([merchant, core].filter(Boolean))) {
          const key = JSON.stringify([g.ledger, name]);
          if (!bins.has(key)) bins.set(key, []);
          bins.get(key).push(g);
        }
      }
    }
    return { bins, paused };
  }

  // 为待确认支出推荐最多 2 个历史常用分类（按频次 + 近因排序，严格遵守综合平台与暂停规则）
  function suggestQuickCategories(tx, state, index) {
    if (!tx || tx.type !== 'expense' || tx.possibleDup || tx.needsReview || !canLearn(tx)) return [];
    if (state.settings?.autoLearn === false) return [];
    const active = state.settings?.activeLedgerId;
    const ledger = tx.ledgerId || (active && active !== 'all' ? active : 'default');
    const channel = tx.channel || '';
    const merchant = normalizeLearningText(tx.merchant);
    const coreMerchant = normalizeCoreMerchant(tx.merchant);
    const item = learningItem(tx.shopItem || tx.note);
    const coreItem = item ? normalizeCoreItem(item) : '';
    const isPlatform = platformOnly(tx.merchant);
    const {bins, paused} = index || buildQuickCategoryIndex(state);
    const knownCategories = new Set((state.customCategories || []).map(c => c.id));
    const groups = new Set([merchant, coreMerchant].filter(Boolean).flatMap(name => bins.get(JSON.stringify([ledger, name])) || []));

    const exactItemKey = item && item !== merchant && channel ? JSON.stringify([ledger, channel, merchant, item]) : '';
    const exactMerchantKey = !isPlatform && channel ? JSON.stringify([ledger, channel, merchant, '']) : '';
    if (exactItemKey && paused.has(exactItemKey)) return [];
    if (exactMerchantKey && paused.has(exactMerchantKey)) return [];

    const byRef = new Map();
    for (const g of groups) {
      if (g.ledger !== ledger || paused.has(g.key)) continue;
      const gMerchant = normalizeLearningText(g.merchant);
      const gCoreMerchant = normalizeCoreMerchant(g.merchant);
      const gCoreItem = g.item ? normalizeCoreItem(g.item) : '';
      const merchantMatches = gMerchant === merchant || (coreMerchant && gCoreMerchant === coreMerchant);
      const itemMatches = item && g.item && (g.item === item || (coreItem && gCoreItem === coreItem));
      const matched = isPlatform ? (merchantMatches && itemMatches) : (itemMatches && merchantMatches) || (!g.item && merchantMatches);
      if (!matched) continue;
      const sameChannel = g.channel === channel;
      for (const e of g.entries) {
        if (!e || !e.category || e.category === 'other') continue;
        if (knownCategories.size > 0 && !knownCategories.has(e.category)) continue;
        const prev = byRef.get(e.ref);
        if (!prev || e.ts > prev.ts || (e.ts === prev.ts && sameChannel && !prev.sameChannel)) {
          byRef.set(e.ref, { category: e.category, ts: e.ts, sameChannel });
        }
      }
    }

    const stats = new Map();
    for (const e of byRef.values()) {
      const st = stats.get(e.category) || { category: e.category, score: 0, count: 0, latestTs: 0 };
      st.score += e.sameChannel ? 1.2 : 1;
      st.count++;
      if (e.ts > st.latestTs) st.latestTs = e.ts;
      stats.set(e.category, st);
    }

    return [...stats.values()]
      .sort((a, b) => (b.score - a.score) || (b.latestTs - a.latestTs))
      .slice(0, 2)
      .map(s => s.category);
  }

  function classify(parsed, state) {
    const merchant = (parsed.merchant || '').trim();
    if (parsed.needsReview || parsed.merchantNeedsReview) {
      return { category: state.settings.defaultCategory || 'other', matched: false, reason: parsed.merchantNeedsReview ? '请核实商户' : '请核实交易' };
    }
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
    if (parsed.social || isRealSocial) {
      return { category: 'social', matched: false, reason: '转账/红包需手动确认' };
    }

    if(parsed.bankFallback) return {category: state.settings.defaultCategory||'other',matched:false,reason:'已识别银行，商户待确认'};
    const learned = learnedCategory(parsed, state);
    if (learned) return learned;
    const memory = state.merchantMemory || {};
    if (!platformOnly(merchant) && Object.prototype.hasOwnProperty.call(memory, merchant) && memory[merchant]) {
      return { category: memory[merchant], matched: true, reason: '商户记忆命中' };
    }

    // 只对完整商户名应用历史商户记忆。

    const rawLower = `${merchant} ${parsed.rawText || ''}`.toLowerCase();
    for (const rule of state.rules || []) {
      if (rule.keyword && rawLower.includes(rule.keyword.toLowerCase())) {
        return { category: rule.category, matched: true, reason: `规则命中（${rule.keyword}）` };
      }
    }

    if (merchant === '滴滴出行' &&
        (!state.customCategories?.length || state.customCategories.some(c => c.id === 'transport'))) {
      return { category: 'transport', matched: true, reason: '滴滴出行订单' };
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
    const idxId = headers.findIndex(h => /^(交易单号|交易号|交易流水号)$/.test(h.trim()));
    const ledgerId = (state.settings || {}).activeLedgerId;
    const idxStatus = findCol(['交易状态', '当前状态']);

    const isAlipay = headers.join('').includes('商品说明') || lines.slice(0, headerIdx).join('').includes('支付宝');
    const channel = isAlipay ? 'alipay' : 'wechat';

    const items = [];
    for (let i = headerIdx + 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      if (cols.length < 3) continue;
      const statusText = idxStatus >= 0 ? cols[idxStatus] || '' : '';
      if (notSettled.test(statusText) || /已关闭|已取消|已撤销|交易失败/.test(statusText)) continue;

      const rawTime = idxTime >= 0 ? cols[idxTime] || '' : '';
      const timeMatch = rawTime.match(/(\d{4}[-/]\d{1,2}[-/]\d{1,2})\s*(\d{1,2}:\d{2})?(?::(\d{2}))?/);
      if (!timeMatch) continue;
      const dateParts = timeMatch[1].split(/[-/]/);
      const datetime = `${dateParts[0]}-${pad(dateParts[1])}-${pad(dateParts[2])} ${timeMatch[2] || '12:00'}`;

      const csvTime = datetime + (timeMatch[3] ? ':' + timeMatch[3] : '');
      const id = idxId >= 0 ? String(cols[idxId] || '').trim() : '';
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
      if ((refunded.test(statusText) && !/支出/.test(direction)) || (/退款/.test(cols[idxGoods] || '') && type === 'income')) type = 'refund';

      const identity = merchantIdentity(idxCounterparty >= 0 ? cols[idxCounterparty] : '');
      const merchant = identity.name || '未知商户';
      const note = (idxGoods >= 0 ? cols[idxGoods] : '').replace(/^\/$/, '');
      const cls = classify({ type, merchant, merchantNeedsReview: identity.unknown, rawText: `${merchant} ${note}` }, state);

      items.push({
        type,
        amount: Math.round(amount * 100) / 100,
        merchant,
        note: note || '账单导入',
        category: cls.category,
        channel,
        source: 'csv',
        needsReview: identity.unknown,
        csvTime,
        csvId: /^[\w-]{6,80}$/.test(id) ? id : '',
        ledgerId: ledgerId && ledgerId !== 'all' ? ledgerId : 'default',
        status: cls.matched ? 'confirmed' : 'pending',
        datetime,
        linkedAssetId: null
      });
    }

    return { items, channel };
  }

  // 单号优先，缺失时使用完整交易时间。旧记录只有分钟精度时按笔数一对一匹配。
  function dedupKey(tx, minuteOnly) {
    const scope = [tx.ledgerId || 'default', tx.channel || '', tx.type];
    if (!minuteOnly && tx.csvId) return JSON.stringify([...scope, 'id', tx.csvId]);
    const time = String(tx.csvTime || tx.datetime || '').replace('T', ' ');
    return JSON.stringify([...scope, minuteOnly ? time.slice(0,16) : time,
      Math.round(Number(tx.amount) * 100), String(tx.merchant || '').trim().toLowerCase()]);
  }

  function filterImported(items, existing) {
    const known = new Set();
    const minutes = new Map();
    for (const tx of existing) {
      if (tx.possibleDup || tx.needsReview) continue;
      if (tx.csvId) known.add(dedupKey(tx));
      else {
        const key = dedupKey(tx, true);
        if (!minutes.has(key)) minutes.set(key, []);
        minutes.get(key).push(tx);
      }
    }
    const fresh = [];
    for (const row of items) {
      const key = dedupKey(row);
      if (row.csvId && known.has(key)) continue;
      if (row.csvId) known.add(key);
      const pool = minutes.get(dedupKey(row, true)) || [];
      let i = pool.findIndex(tx => tx.csvTime === row.csvTime);
      if (i < 0) i = pool.findIndex(tx => !tx.csvTime || tx.csvTime.length <= 16);
      if (i >= 0) {
        const [old] = pool.splice(i, 1);
        if (row.csvId) old.csvId = row.csvId;
        continue;
      }
      fresh.push(row);
    }
    return fresh;
  }

  function reconcileStatement(items, existing) {
    const claims = new Set();
    const result = { matched: [], review: [], missing: [] };
    for (const row of items) {
      const comparable = existing.filter(tx => sameLedgerType(row, tx) && tx.channel === row.channel);
      const byId = comparable.filter(tx => row.csvId && (tx.csvId === row.csvId || tx.flowRef === row.csvId));
      const sameMinute = comparable.filter(tx => sameCents(row, tx) &&
        String(tx.csvTime || tx.datetime || '').replace('T', ' ').slice(0, 16) === row.csvTime.slice(0, 16));
      const candidates = byId.length ? byId : sameMinute;
      const match = candidates[0];
      const exactTime = match && match.csvTime && match.csvTime === row.csvTime && match.merchant === row.merchant;
      const compatibleName = match && (match.merchant === row.merchant || partyRank(match) < 2 || partyRank(row) < 2);
      if (candidates.length === 1 && compatibleName && sameCents(row, match) && !match.needsReview &&
          (byId.length === 1 || (exactTime && !(match.csvId && row.csvId))) && !claims.has(match.id)) {
        result.matched.push({ row, match });
        claims.add(match.id);
      } else if (candidates.length) {
        result.review.push(row);
      } else {
        result.missing.push(row);
      }
    }
    return result;
  }

  // 预告和履约信息不能替代实际扣款。
  const charged = /已自动支付|已自动扣[费款]|已代扣|代扣成功|自动扣[费款]成功|自动续费成功|免密支付成功|扣费成功|扣款成功|已扣费|已扣款|已支付|支付成功|付款成功/;
  const later = /先用后付|免密|自动扣[费款]|自动续费|代扣|乘车扣费|停车扣费/;
  function deferredBlock(text) {
    if (refunded.test(text)) return '';
    if (/(?:扣费|代扣|续费|扣款)(?:已)?(?:失败|取消|处理中|未成功)|未(?:扣款|代扣|续费)|扣款未成功/.test(text)) return '扣款未完成';
    if (!charged.test(text) && /(?:预计|即将|明日|待|将于).{0,18}(?:扣款|扣费|续费)|(?:扣费|扣款|续费)提醒|先用后付.{0,16}(?:下单成功|待收货)/.test(text)) return '尚无实际扣款';
    if (!charged.test(text) && !/(?:实际支付|实付|支出)\s*[:：]?\s*[¥￥]?\d/.test(text) && (later.test(text) || /(?:预计|待|将于|即将).{0,16}(?:扣款|扣费|续费)/.test(text))) return '尚无实际扣款';
    return '';
  }

  function bankChannel(channel) {
    return channel === 'bank' || channel === 'unionpay';
  }

  function partyRank(tx) {
    if (tx.bankFallback || bankNames.includes(tx.merchant)) return 0;
    if (tx.merchantFromPackage) return 1;
    if (platformOnly(tx.merchant) || /银行(?:\(\d{4}\))?$/.test(tx.merchant || '')) return 0;
    return 2;
  }

  function sharedMerchantOrder(a, b) {
    return a.type === 'expense' && b.type === 'expense' && a.merchantOrderRef &&
      a.merchantOrderRef === b.merchantOrderRef &&
      (a.channel === b.channel || (bankChannel(a.channel) !== bankChannel(b.channel) &&
        ['wechat', 'alipay'].includes(bankChannel(a.channel) ? b.channel : a.channel)));
  }

  // 只接受原生生成的付款来源和动作编号，不把原文、到达时间或同额当作动作证据。
  function nativeReconciliation(a, rows) {
    const kind=a.nativeKinds?.[0], wallet=['alipay','wechat'].includes(a.channel);
    if (!wallet || !kind || a.type!=='expense' || a.social || a.isRepayment || a.needsReview || a.splitFee || a.creditAccount || a.installments>1 || a.feeTotal>0) return null;
    const other=kind==='screen'?'notification':'screen';
    const generic=x=>!x.merchant || x.merchantFromPackage || ['支付宝支出','支付宝','微信支付','微信支出','未知商户'].includes(x.merchant);
    const normalized=x=>String(x||'').trim().replace(/\s+/g,'').toLowerCase();
    const compatible=(x,y)=>!x||!y||normalized(x)===normalized(y);
    let near=[],exact=[];
    for(const b of rows||[]) {
      if(b.source!=='auto'||b.ledgerId!==a.ledgerId||b.type!==a.type||b.channel!==a.channel||b.isRepayment||b.social||b.splitFee||b.creditAccount||b.installments>1||b.feeTotal>0||!sameCents(a,b))continue;
      const dt=Math.abs(a.createdAt-b.createdAt);
      if(!Number.isFinite(dt)||dt>30000||!compatible(a.checkoutId,b.checkoutId)||!compatible(a.attemptId,b.attemptId)||
        !compatible(a.flowRef,b.flowRef)||!compatible(a.orderRef,b.orderRef)||!compatible(a.merchantOrderRef,b.merchantOrderRef)||
        (!generic(a)&&!generic(b)&&!compatible(a.merchant,b.merchant))||!compatible(a.platform,b.platform)||
        (a.verifiedGoods&&b.verifiedGoods&&!compatible(a.shopItem,b.shopItem)))continue;
      if(!b.possibleDup&&!b.needsReview&&evidence(a,b)==='same') {exact.push(b);continue;}
      if(dt<=3000&&a.attemptId&&a.attemptId===b.attemptId&&b.nativeKinds?.includes(other))near.push(b);
    }
    const found=exact.length?exact:near;
    const target=found.length===1&&!found[0].possibleDup&&!found[0].needsReview&&
      (exact.length||!found[0].nativeKinds?.includes(kind))?found[0]:null;
    return {target,count:found.length,level:exact.length?'可靠编号':'同一付款动作的通知与成功页'};
  }

  function evidence(a, b) {
    if (a.checkoutId && b.checkoutId && a.checkoutId!==b.checkoutId || a.attemptId && b.attemptId && a.attemptId!==b.attemptId) return 'different';
    if(a.bankName && b.bankName && a.bankName!==b.bankName) return 'different';
    if (!!a.isRepayment !== !!b.isRepayment || !!a.splitFee !== !!b.splitFee) return 'different';
    if (a.channel === b.channel && a.flowRef && b.flowRef) return a.flowRef === b.flowRef ? 'same' : 'different';
    // 跨渠道要求明确标注的同一商户订单号。银行与支付平台的各自流水号不互相替代。
    if (a.channel !== b.channel) {
      if (a.merchantOrderRef && b.merchantOrderRef && a.merchantOrderRef !== b.merchantOrderRef) return 'different';
      if (sharedMerchantOrder(a, b)) return partyRank(a) < 2 || partyRank(b) < 2 || a.merchant === b.merchant ? 'same' : 'different';
      return 'weak';
    }
    if (a.merchantOrderRef && b.merchantOrderRef && a.merchantOrderRef !== b.merchantOrderRef) return 'different';
    if (a.orderRef && b.orderRef && a.orderRef !== b.orderRef && a.flowRef !== b.orderRef && b.flowRef !== a.orderRef) {
      return 'different';
    }
    if (a.type === 'expense' && !a.social && !b.social && a.checkoutId && a.checkoutId === b.checkoutId &&
        sameCents(a, b) && Math.abs(a.createdAt - b.createdAt) <= 30000 &&
        (a.merchant === b.merchant || partyRank(a) < 2 || partyRank(b) < 2)) return 'same';
    // 原单号不能合并同一订单下的多次退款。
    if (a.type === 'expense' && a.orderRef && a.orderRef === b.orderRef &&
        (a.merchant === b.merchant || partyRank(a) < 2 || partyRank(b) < 2)) return 'same';
    return 'weak';
  }

  function sameLedgerType(a, b) {
    return a.type === b.type && !b.possibleDup && (a.ledgerId || 'default') === (b.ledgerId || 'default');
  }

  function sameCents(a, b) {
    return Math.round(a.amount * 100) === Math.round(b.amount * 100);
  }

  function identityConflict(candidate, rows) {
    return rows.some(tx => {
      if (!sameLedgerType(candidate, tx) || tx.source !== 'auto' || tx.needsReview ||
          Math.abs(candidate.createdAt - Number(tx.createdAt || 0)) > 30 * 86400000 ||
          !!tx.splitFee !== !!candidate.splitFee || !!tx.isRepayment !== !!candidate.isRepayment) return false;
      const flow = candidate.channel === tx.channel && candidate.flowRef && candidate.flowRef === tx.flowRef;
      return (flow || sharedMerchantOrder(candidate, tx)) && (!sameCents(candidate, tx) ||
        (partyRank(candidate) === 2 && partyRank(tx) === 2 && candidate.merchant !== tx.merchant));
    });
  }

  function isDuplicateRecent(candidate, existingTxs, windowSec) {
    const limit = Math.max(5, Number(windowSec || 30)) * 1000;
    const key = t => normalizeLearningText(t.merchant);
    let possible = null;
    const bankCandidates = [];
    const exact = [];
    for (const tx of existingTxs || []) {
      if (tx.possibleDup || tx.needsReview || candidate.needsReview || !sameCents(candidate, tx)) continue;
      if ((candidate.ledgerId || 'default') !== (tx.ledgerId || 'default')) continue;
      const age = Math.abs((candidate.createdAt || Date.now()) - Number(tx.createdAt || 0));
      // 跨渠道防重：白条/花呗/信用卡还款（不计收支）与短时间窗内的同额银行卡扣款（如中国银行→京东支付）进入待核对，避免重复计真实支出。
      const repaySide = candidate.isRepayment && candidate.type === 'ignore' ? candidate : (tx.isRepayment && tx.type === 'ignore' ? tx : null);
      const bankSide = repaySide === candidate ? tx : candidate;
      if (repaySide && bankSide.type === 'expense' && bankChannel(bankSide.channel) && tx.source === 'auto' && age <= 90000) {
        const bankLabel = `${bankSide.merchant || ''} ${bankSide.note || ''}`;
        const matchesRepayChannel = 
          (repaySide.creditAccount === 'baitiao' && /京东|网银在线|白条/.test(bankLabel)) ||
          (repaySide.creditAccount === 'huabei' && /支付宝|花呗|蚂蚁/.test(bankLabel)) ||
          (repaySide.creditAccount === 'credit_card' && /信用卡|财付通|云闪付|银联|还款/.test(bankLabel));
        if (matchesRepayChannel && !bankSide.userReviewed && !bankSide.mergedParts && !bankSide.refunded &&
            !bankSide.refundTxId && !(repaySide.merchantOrderRef && bankSide.merchantOrderRef && repaySide.merchantOrderRef!==bankSide.merchantOrderRef)) {
          bankCandidates.push(tx);
        }
        continue;
      }
      if (!sameLedgerType(candidate, tx)) continue;
      const level = evidence(tx, candidate);
      if (level === 'different' || tx.source !== 'auto' && level === 'same') continue;
      if (level === 'same' && tx.source === 'auto' && age <= 30 * 86400000) {
        exact.push(tx);
        continue;
      }
      const exactParty = partyRank(tx) === 2 && partyRank(candidate) === 2 && key(tx) === key(candidate);
      const bankAndWallet = (tx.channel === 'bank' && ['wechat', 'alipay'].includes(candidate.channel)) ||
        (candidate.channel === 'bank' && ['wechat', 'alipay'].includes(tx.channel));
      // 银行和钱包的通知可间隔较久。同店同额只进入待核对，编号冲突已在上面排除。
      if (!(age <= limit || (bankAndWallet && exactParty && candidate.type === 'expense' && age <= 90000))) continue;
      if (tx.channel !== candidate.channel && !bankChannel(tx.channel) && !bankChannel(candidate.channel)) continue;
      if (key(tx) === key(candidate) || partyRank(tx) < 2 || partyRank(candidate) < 2) possible ||= tx;
    }
    return exact.length > 1 ? { ...exact[0], reconciliationAmbiguous: true } : exact[0] || possible || (bankCandidates.length===1 ? bankCandidates[0] : null);
  }

  function matchPacketReceipt(candidate, rows) {
    if (candidate.social?.kind !== 'packet' || !candidate.social.receipt ||
        candidate.type !== 'expense' || candidate.needsReview) return null;
    const matches = rows.filter(tx => sameLedgerType(candidate, tx) && sameCents(candidate, tx) &&
      tx.source === 'auto' && tx.status === 'pending' && !tx.userReviewed &&
      tx.channel === candidate.channel && tx.social?.kind === 'packet' && !tx.social.receipt &&
      Math.abs(candidate.createdAt - Number(tx.createdAt || 0)) <= 15000);
    return matches.length === 1 ? matches[0] : null;
  }

  function manualRefundCandidates(refund, rows) {
    if (refund.type !== 'refund' || refund.refundForTxId || refund.possibleDup || refund.needsReview) return [];
    const used = new Map();
    for (const row of rows) {
      if (row.type !== 'refund' || row.status !== 'confirmed' || !row.refundForTxId) continue;
      used.set(row.refundForTxId, (used.get(row.refundForTxId) || 0) + Math.round(row.amount * 100));
    }
    const date = new Date(String(refund.datetime).replace(' ', 'T')).getTime();
    const cents = Math.round(refund.amount * 100);
    if (!(cents > 0)) return [];
    return rows.filter(tx => {
      const age = date - new Date(String(tx.datetime).replace(' ', 'T')).getTime();
      return tx.type === 'expense' && tx.status === 'confirmed' && !tx.isRepayment &&
        !tx.possibleDup && !tx.needsReview && tx.channel === refund.channel &&
        (tx.ledgerId || 'default') === (refund.ledgerId || 'default') &&
        (!refund.orderRef || [tx.orderRef, tx.flowRef, tx.merchantOrderRef].includes(refund.orderRef)) &&
        age >= 0 && age <= 30 * 86400000 &&
        (used.get(tx.id) || 0) + cents <= Math.round(tx.amount * 100);
    });
  }

  // 只对唯一、未超额的原支出建立关系。保留每一笔退款的独立流水。
  function linkRefund(r, rows) {
    if (r.type !== 'refund' || r.status !== 'confirmed' || r.needsReview || r.possibleDup || r.refundForTxId) return;
    const cents = Math.round(r.amount * 100);
    if (!(cents > 0)) return;
    const matches = rows.filter(t => {
      if (t.type !== 'expense' || t.status !== 'confirmed' || t.possibleDup || t.needsReview || t.isRepayment ||
          (t.ledgerId || 'default') !== (r.ledgerId || 'default') || t.channel !== r.channel) return false;
      const age = new Date(String(r.datetime).replace(' ', 'T')) - new Date(String(t.datetime).replace(' ', 'T'));
      if (!(age >= 0 && age <= 30 * 86400000)) return false;
      if(r.bankName && t.bankName && r.bankName!==t.bankName) return false;
      if(r.merchant==='红包退回' && !/红包/.test(t.merchant)) return false;
      if (r.orderRef) return [t.orderRef,t.flowRef,t.merchantOrderRef].includes(r.orderRef) &&
        (r.merchant === t.merchant || r.merchant === '退款商家' || /^(?:红包退回|信用卡退款)$/.test(r.merchant) || getGenericMerchants().has(r.merchant));
      return !r.partial && !/红包退回|信用卡退款/.test(r.merchant) && Math.round(t.amount * 100) === cents && t.merchant === r.merchant &&
        !getGenericMerchants().has(t.merchant) && !/退款|平台商户|支付宝|银行|微信支付|淘宝|京东|拼多多|美团|云闪付/.test(t.merchant);
    });
    const exact = matches.filter(t => r.orderRef && [t.orderRef,t.flowRef,t.merchantOrderRef].includes(r.orderRef));
    const pool = exact.length ? exact : matches;
    if (pool.length !== 1) return;
    const t = pool[0];
    const used = rows.reduce((n,x) => n + (x.refundForTxId === t.id && x.status === 'confirmed' && x.type === 'refund' ? Math.round(x.amount * 100) : 0), 0);
    if (used + cents > Math.round(t.amount * 100)) {
      r.status = 'pending';
      r.needsReview = true;
      r.note = '累计退款超过原单，请核实';
      return;
    }
    r.refundForTxId = t.id;
    r.category = t.category;
    return t;
  }

  function refreshRefunds(rows) {
    const expenses = new Map();
    for (const t of rows) {
      if (t.type !== 'expense') { delete t.refundedCents; continue; }
      expenses.set(t.id, t);
      if (t.refunded || t.refundTxId || t.refundedCents) {
        t.refunded = false;
        t.refundTxId = null;
        t.refundedCents = 0;
      }
    }
    for (const r of rows) {
      if (!r.refundForTxId || r.type !== 'refund' || r.status !== 'confirmed') continue;
      const t = expenses.get(r.refundForTxId);
      if (!t || t.status !== 'confirmed' || t.channel !== r.channel ||
          (t.ledgerId || 'default') !== (r.ledgerId || 'default')) continue;
      const sum = (t.refundedCents || 0) + Math.round(r.amount * 100);
      t.refundedCents = sum;
      t.refunded = sum === Math.round(t.amount * 100);
      if (t.refunded) t.refundTxId = r.id;
    }
  }


  window.Toolbox.Rules = {
    merchantIdentity, refreshMerchantNames, purchaseApp, purchaseTitle, purchaseMerchant, purchaseNote,
    autoRecordAllowed, canLearn, learningGroups, normalizeCoreMerchant, normalizeCoreItem, suggestQuickCategories, buildQuickCategoryIndex, evaluateLearningEvidence,
    partyRank, bankChannel, identityConflict, matchPacketReceipt,
    platformOnly, evidence, nativeReconciliation, linkRefund, manualRefundCandidates, refreshRefunds,
    stripSummaryPrefix,
    hasStrongTransactionSignal,
    scoreConfidence,
    parseNotification,
    classify,
    parseBillCsv,
    dedupKey,
    filterImported, reconcileStatement,
    shouldIgnoreNotification,
    isDuplicateRecent,
    nowDateTime
  };
})();
