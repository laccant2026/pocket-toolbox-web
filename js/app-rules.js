/* 分平台模块化解析规则（借鉴 AutoAccounting / AutoRule 架构，支持热更新独立维护）
 * - 统一将识别结果拆分为：
 *   1) shopName: 平台 / 店铺 / 交易对方（如 "大米先生新鲜现炒"、"拼多多"、"滴滴出行"）
 *   2) shopItem: 具体商品 / 服务说明（如 "先用后付 · 不锈钢保温杯"、"生椰拿铁"）
 * - 后续根据 backups/feedback-logs.json 的真实样本，可单独增改某一平台规则而绝不误伤其他平台。
 */
(function () {
  window.Toolbox = window.Toolbox || {};

  const GENERIC_MERCHANTS = new Set([
    '微信支付', '支付宝支出', '支付宝付款', '银行卡支出', '未知商户',
    '微信红包', '支付宝红包', '微信转账', '支付宝转账',
    '拼多多平台商户', '淘宝平台商户', '京东平台商户', '日常消费'
  ]);

  function cleanText(s) {
    return String(s || '')
      .replace(/\s+/g, ' ')
      .replace(/^[：:·\-—\s]+|[：:·\-—\s]+$/g, '')
      .trim();
  }

  function cleanGoods(s) {
    return cleanText(s)
      .replace(/^(商品说明|商品名称|商品|订单内容|备注)\s*[:：]\s*/, '')
      .replace(/(?:实付|实付款|应付|合计|总优惠|点击查看|去领取|订单号).*$/, '')
      .trim()
      .slice(0, 48);
  }

  function extractExplicitGoods(text) {
    const m = text.match(/(?:商品说明|商品名称|商品|订单内容)\s*[:：]\s*([^，,。;；\n]+)/);
    return m && m[1] ? cleanGoods(m[1]) : '';
  }

  function extractExplicitMerchant(text) {
    const m = text.match(/(?:商户|收款方|商家|店铺|对方)\s*[:：]\s*([^，,。;；\n]+)/);
    if (!m || !m[1]) return '';
    return cleanText(m[1].replace(/^(微信支付|支付宝|交易提醒|已向|您已向|你已向)\s*[:：]?\s*/, ''));
  }

  const MODULES = [
    {
      id: 'pinduoduo',
      appName: '拼多多',
      packages: ['com.xunmeng.pinduoduo'],
      match: (text) => /拼多多|先用后付.*拼多多|多多买菜/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const isDdmc = /多多买菜/.test(text);
        let shopName = isDdmc ? '多多买菜' : '拼多多';
        if (explicitM && !GENERIC_MERCHANTS.has(explicitM) && explicitM !== '拼多多') {
          shopName = explicitM.includes('拼多多') ? explicitM : `拼多多 · ${explicitM}`;
        }
        const shopItem = goods || (/先用后付/.test(text) ? '先用后付' : '');
        return {
          shopName,
          shopItem,
          confidenceBoost: goods ? 0.14 : (shopName !== '拼多多' ? 0.08 : 0.02)
        };
      }
    },
    {
      id: 'taobao_flash',
      appName: '淘宝闪购',
      packages: ['com.taobao.taobao', 'me.ele'],
      match: (text) => /淘宝闪购|闪购准时达|闪购\s+\S+|商家正在备餐/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        // 典型结构："闪购 大米先生新鲜现炒(天安数码城店)"
        const storeMatch = text.match(/闪购\s+([^\s>›\n]{2,28})/);
        let storeName = storeMatch && storeMatch[1] ? cleanText(storeMatch[1]) : '';
        storeName = storeName.replace(/准时达$/, '').trim();
        const explicitM = extractExplicitMerchant(text);
        const shopName = storeName || (explicitM && !GENERIC_MERCHANTS.has(explicitM) ? explicitM : '淘宝闪购');
        const shopItem = goods || (storeName ? '外卖闪购' : '');
        return {
          shopName,
          shopItem,
          confidenceBoost: storeName ? 0.15 : (goods ? 0.12 : 0.03)
        };
      }
    },
    {
      id: 'taobao',
      appName: '淘宝 / 天猫',
      packages: ['com.taobao.taobao', 'com.tmall.wireless'],
      match: (text) => /淘宝|天猫/.test(text) && !/淘宝闪购|闪购准时达/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const isTmall = /天猫/.test(text);
        const base = isTmall ? '天猫' : '淘宝';
        let shopName = base;
        if (explicitM && !GENERIC_MERCHANTS.has(explicitM) && explicitM !== base) {
          shopName = explicitM;
        }
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: goods ? 0.13 : (shopName !== base ? 0.08 : 0.02)
        };
      }
    },
    {
      id: 'jd',
      appName: '京东',
      packages: ['com.jingdong.app.mall', 'com.jd.jrapp'],
      match: (text, channel) => channel === 'jd' || /京东白条|京东金融|京东商城|京东到家|京东/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        let shopName = /白条/.test(text) ? '京东白条' : /京东到家/.test(text) ? '京东到家' : '京东';
        if (explicitM && !GENERIC_MERCHANTS.has(explicitM) && !/^京东/.test(explicitM)) {
          shopName = explicitM;
        }
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: goods ? 0.13 : (explicitM && !GENERIC_MERCHANTS.has(explicitM) ? 0.08 : 0.03)
        };
      }
    },
    {
      id: 'meituan',
      appName: '美团',
      packages: ['com.sankuai.meituan', 'com.sankuai.meituan.takeoutnew'],
      match: (text) => /美团外卖|美团买菜|小象超市|美团/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const isTakeout = /美团外卖/.test(text);
        const isXiaoxiang = /小象超市|美团买菜/.test(text);
        let shopName = isXiaoxiang ? '小象超市' : isTakeout ? '美团外卖' : '美团';
        if (explicitM && !GENERIC_MERCHANTS.has(explicitM) && !/^美团/.test(explicitM)) {
          shopName = explicitM;
        }
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: goods ? 0.14 : (explicitM ? 0.09 : 0.05)
        };
      }
    },
    {
      id: 'eleme',
      appName: '饿了么',
      packages: ['me.ele'],
      match: (text) => /饿了么/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const shopName = explicitM && !GENERIC_MERCHANTS.has(explicitM) ? explicitM : '饿了么';
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: goods ? 0.14 : 0.05
        };
      }
    },
    {
      id: 'didi',
      appName: '滴滴 / 打车',
      packages: ['com.sdu.didi.psnger', 'com.autonavi.minimap'],
      match: (text) => /滴滴出行|滴滴快车|滴滴打车|滴滴|高德打车|花小猪|T3出行/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        let shopName = '滴滴出行';
        if (/高德打车/.test(text)) shopName = '高德打车';
        else if (/花小猪/.test(text)) shopName = '花小猪打车';
        else if (/T3出行/.test(text)) shopName = 'T3出行';
        const routeM = text.match(/(?:行程|路线)\s*[:：]\s*([^，,。;；\n]+)/);
        const shopItem = goods || (routeM ? cleanGoods(routeM[1]) : '打车出行');
        return {
          shopName,
          shopItem,
          confidenceBoost: 0.14
        };
      }
    },
    {
      id: 'wechat',
      appName: '微信支付',
      packages: ['com.tencent.mm'],
      match: (text, channel) => channel === 'wechat' || /微信支付|微信红包|微信转账/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const actionM = text.match(/向\s*([^付转发]{1,22}?)\s*(?:付款|支付|转账|发红包)/)
          || text.match(/发给\s*([^的红转]{1,18}?)\s*(?:的)?(?:红包|转账)/)
          || text.match(/收到\s*([^转红]{1,18}?)\s*(?:转账|红包|付款)/);
        const candidate = explicitM || (actionM ? cleanText(actionM[1].replace(/^(微信支付|已向|您已向|你已向)\s*[:：]?\s*/, '')) : '');
        const shopName = candidate && !GENERIC_MERCHANTS.has(candidate) ? candidate : '';
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: shopName ? (goods ? 0.14 : 0.08) : 0
        };
      }
    },
    {
      id: 'alipay',
      appName: '支付宝',
      packages: ['com.eg.android.AlipayGphone'],
      match: (text, channel) => channel === 'alipay' || /支付宝|花呗/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const inStoreM = text.match(/在\s*([^消付]{1,22}?)\s*(?:消费|付款|支付)/);
        const toM = text.match(/向\s*([^付转发]{1,22}?)\s*(?:付款|支付|转账|发红包)/);
        const candidate = explicitM || (inStoreM ? cleanText(inStoreM[1]) : '') || (toM ? cleanText(toM[1]) : '');
        const shopName = candidate && !GENERIC_MERCHANTS.has(candidate) ? candidate : '';
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: shopName ? (goods ? 0.14 : 0.08) : 0
        };
      }
    },
    {
      id: 'bank',
      appName: '银行卡短信',
      packages: [],
      match: (text, channel) => channel === 'bank' || /银行|尾号\d{4}/.test(text),
      extract: (text) => {
        const goods = extractExplicitGoods(text);
        const explicitM = extractExplicitMerchant(text);
        const bm = text.match(/((?:中国|招商|工商|建设|农业|交通|浦发|广发|兴业|中信|平安|邮储)银行)/);
        const tm = text.match(/尾号\s*(\d{4})/);
        const cardLabel = bm ? (tm ? `${bm[1]}(${tm[1]})` : bm[1]) : '';
        const shopName = explicitM && !GENERIC_MERCHANTS.has(explicitM) ? explicitM : cardLabel;
        return {
          shopName,
          shopItem: goods,
          confidenceBoost: explicitM ? 0.10 : (cardLabel ? 0.04 : 0)
        };
      }
    }
  ];

  function matchAppRule(text, channel) {
    let best = null;
    for (const mod of MODULES) {
      let matched = false;
      try {
        matched = Boolean(mod.match(text, channel));
      } catch (_) {
        matched = false;
      }
      if (!matched) continue;
      const res = mod.extract(text) || {};
      const candidate = {
        ruleId: mod.id,
        appName: mod.appName,
        shopName: cleanText(res.shopName || ''),
        shopItem: cleanGoods(res.shopItem || ''),
        confidenceBoost: Number(res.confidenceBoost || 0)
      };
      if (!best) {
        best = candidate;
      } else {
        // 优先选择提取出具体店铺名或商品名的规则（例如“淘宝闪购”胜过通用“支付宝”）
        const bestScore = (best.shopName && !GENERIC_MERCHANTS.has(best.shopName) ? 2 : 0) + (best.shopItem ? 2 : 0) + best.confidenceBoost;
        const candScore = (candidate.shopName && !GENERIC_MERCHANTS.has(candidate.shopName) ? 2 : 0) + (candidate.shopItem ? 2 : 0) + candidate.confidenceBoost;
        if (candScore > bestScore) best = candidate;
      }
    }
    return best;
  }

  window.Toolbox.AppRules = {
    GENERIC_MERCHANTS,
    MODULES,
    matchAppRule,
    cleanText,
    cleanGoods
  };
})();
