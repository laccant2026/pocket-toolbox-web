/* 本地数据持久化与演示数据（未来可无缝替换为 Android SQLite / Room） */
(function () {
  window.Toolbox = window.Toolbox || {};
  /* 单一版本源：严格遵循 SemVer（大重构.新功能.修Bug，禁止跳号） */
  window.Toolbox.MODULE_VERSION = '3.11.2';

  const STORAGE_KEY = 'pocket_toolbox_state_v1';

  const DEFAULT_EXPENSE_CATEGORIES = [
    { id: 'food', name: '餐饮', emoji: '🍜' },
    { id: 'transport', name: '交通', emoji: '🚇' },
    { id: 'grocery', name: '日用', emoji: '🛒' },
    { id: 'digital', name: '数码', emoji: '🎧' },
    { id: 'clothing', name: '服饰', emoji: '👕' },
    { id: 'fun', name: '娱乐', emoji: '🎬' },
    { id: 'home', name: '居住', emoji: '🏠' },
    { id: 'medical', name: '医疗', emoji: '💊' },
    { id: 'social', name: '人情', emoji: '🎁' },
    { id: 'other', name: '其他', emoji: '📦' }
  ];
  let EXPENSE_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c));

  function syncActiveCategories(state) {
    if (state && Array.isArray(state.customCategories) && state.customCategories.length > 0) {
      EXPENSE_CATEGORIES.length = 0;
      state.customCategories.forEach((c) => {
        if (c && c.id && c.name) EXPENSE_CATEGORIES.push(c);
      });
      if (!EXPENSE_CATEGORIES.some((c) => c.id === 'other')) {
        EXPENSE_CATEGORIES.push({ id: 'other', name: '其他', emoji: '📦' });
      }
    } else if (state) {
      state.customCategories = DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c));
      EXPENSE_CATEGORIES.length = 0;
      state.customCategories.forEach((c) => EXPENSE_CATEGORIES.push(c));
    }
  }

  const ASSET_CATEGORIES = [
    { id: 'digital', name: '数码', emoji: '💻' },
    { id: 'appliance', name: '家电', emoji: '☕' },
    { id: 'clothing', name: '鞋服', emoji: '👟' },
    { id: 'home', name: '家居', emoji: '🪑' },
    { id: 'outdoor', name: '出行', emoji: '🎒' },
    { id: 'beauty', name: '个护', emoji: '🧴' },
    { id: 'other', name: '其他', emoji: '📦' }
  ];

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function formatDateOffset(daysAgo) {
    const d = new Date();
    d.setDate(d.getDate() - daysAgo);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function formatDateTimeOffset(daysAgo, timeStr) {
    return `${formatDateOffset(daysAgo)} ${timeStr}`;
  }

  function uid(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function isAndroidShell() {
    return typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;
  }

  function createDefaultData(forceDemo) {
    const useDemo = typeof forceDemo === 'boolean' ? forceDemo : !isAndroidShell();
    return {
      version: 15,
      moduleVersion: window.Toolbox.MODULE_VERSION,
      demoDataStripped: !useDemo,
      settings: {
        silentAutoRecord: true,
        promptAssetEnabled: true,
        assetThreshold: 100,
        defaultCategory: 'other',
        monthlyBudget: 3000,
        activeLedgerId: 'default', // default | 自定义账本id | all（全部汇总）
        backupRemindDays: 14,
        lastBackupAt: '',
        /* 私有 GitHub 仓库自动云备份（Token 仅存本机，绝不写入前端源码） */
        cloudBackupEnabled: false,
        cloudBackupRepo: 'laccant2026/pocket-toolbox-android',
        cloudBackupPath: 'backups/cloud-backup.json',
        cloudBackupToken: '',
        cloudBackupLastAt: '',
        themeMode: 'auto', // auto | light | dark
        dedupWindowSec: 30,
        autoMergeBurstSec: 0, // 仅明确同一订单的拆分扣款可选合并
        dupAction: 'confirm', // confirm=放入待确认让我选择是否记账 | skip=直接跳过
        notifyOnAutoRecord: true, // 自动记账后弹出系统顶部小横幅确认已记上
        smsListenEnabled: true, // 银行/花呗/白条动账短信监听
        screenshotAutoOcr: true, // 三指截屏后静默离线 OCR 轻提示
        /* 双引擎可选 AI 文本兜底（API Key 仅存本机，绝不上传云端备份或公开仓库） */
        aiParserEnabled: false,
        aiAutoFallback: true,
        aiProvider: 'deepseek', // deepseek | qwen | gemini | openai
        aiApiKey: '',
        aiBaseUrl: '',
        aiModel: '',
        /* 时额模块：私有 GitHub Gist 同步配置（Token 仅存本机，绝不写入云端备份） */
        quotaGistToken: '',
        quotaGistId: '',
        quotaRefreshSec: 30,
        quotaWarnPct: 20,
        /* 底部导航栏中间可自由固定的程序 ID（顺序即显示顺序，最多 3 个） */
        pinnedTabs: ['ledger']
      },
      /* 内置开屏广告自动跳过（单 App 路线 B：通用关键词 + 借鉴 GKD 的分应用规则 + JSON 订阅热更新） */
      adSkip: {
        enabled: true,
        delayMs: 120,
        windowSec: 5,
        cooldownMs: 1500,
        maxClicksPerLaunch: 1,
        matchMode: 'blacklist', // blacklist=默认全跳排除白名单 | whitelist=仅跳已添加应用
        keywords: ['跳过', '跳过广告', '点击跳过', 'Skip', 'Skip Ad', '跳过 ›'],
        whitelistApps: [
          'com.tencent.mm',
          'com.eg.android.AlipayGphone',
          'com.android.incallui',
          'com.oplus.dialer',
          'com.coloros.dialer',
          'com.android.dialer',
          'com.google.android.dialer',
          'com.android.server.telecom',
          'com.android.contacts',
          'com.oplus.contacts'
        ],
        targetApps: [],
        appRules: [
          {
            id: 'ar_demo_1',
            enabled: true,
            appName: '哔哩哔哩（示例）',
            packageName: 'tv.danmaku.bili',
            activityId: '',
            matchType: 'viewId',
            matchValue: 'tv.danmaku.bili:id/count_down',
            matchTimeMs: 5000,
            actionMax: 1
          },
          {
            id: 'ar_demo_2',
            enabled: true,
            appName: '网易云音乐（示例）',
            packageName: 'com.netease.cloudmusic',
            activityId: '',
            matchType: 'desc',
            matchValue: '跳过广告',
            matchTimeMs: 5000,
            actionMax: 1
          }
        ],
        subscriptionUrl: '',
        autoUpdateSub: true,
        lastSubUpdatedAt: '',
        totalSkipped: 0,
        todayDate: formatDateOffset(0),
        todaySkipped: 0,
        logs: []
      },
      /* 忽略关键词：命中后直接丢弃（强交易信号如“你有一笔9.00元的支出”会自动放行，不会被“支付宝积分”误杀） */
      ignoreKeywords: [
        '优惠券', '积分', '签到', '账单已出', '还款提醒',
        '抽取机会', '最高可抽取', '去抽取', '最高可领', '待领取',
        '立减金', '天天领', '免费领', '余额提醒', '理财收益',
        '零钱通收益', '余额宝收益', '红包雨', '抽奖'
      ],
      /* 多账本（每个账本拥有独立名称、图标与月度预算，旧账单默认归入 default） */
      ledgers: [
        { id: 'default', name: '日常账本', emoji: '📒', monthlyBudget: 3000 }
      ],
      /* 自定义账单分类（支持增删改名称、图标、排序；至少保留 other） */
      customCategories: DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c)),
      /* 高频速记模板（点击一键填入） */
      templates: [
        { id: 'tpl_breakfast', name: '早餐', emoji: '🥟', amount: 8, category: 'food', type: 'expense', channel: 'wechat', note: '早餐' },
        { id: 'tpl_lunch', name: '午餐', emoji: '🍜', amount: 22, category: 'food', type: 'expense', channel: 'wechat', note: '午餐' },
        { id: 'tpl_subway', name: '地铁', emoji: '🚇', amount: 4, category: 'transport', type: 'expense', channel: 'alipay', note: '通勤' },
        { id: 'tpl_coffee', name: '咖啡', emoji: '☕', amount: 19, category: 'food', type: 'expense', channel: 'wechat', note: '咖啡' }
      ],
      /* 周期固定账单（房租 / 话费 / 会员每月自动入账） */
      recurringBills: [],
      /* 自学习商户记忆：手动改过一次分类后，下次该商户自动静默归类 */
      merchantMemory: useDemo ? {
        '楼下包子铺': 'food',
        '滴滴出行': 'transport'
      } : {},
      /* 关键词自动归类规则（未来可单独从远端热更新 JSON） */
      rules: [
        { id: 'r1', keyword: '瑞幸', category: 'food' },
        { id: 'r2', keyword: '星巴克', category: 'food' },
        { id: 'r3', keyword: '喜茶', category: 'food' },
        { id: 'r4', keyword: '美团', category: 'food' },
        { id: 'r5', keyword: '饿了么', category: 'food' },
        { id: 'r6', keyword: '肯德基', category: 'food' },
        { id: 'r7', keyword: '麦当劳', category: 'food' },
        { id: 'r8', keyword: '滴滴', category: 'transport' },
        { id: 'r9', keyword: '地铁', category: 'transport' },
        { id: 'r10', keyword: '公交', category: 'transport' },
        { id: 'r11', keyword: '高德打车', category: 'transport' },
        { id: 'r12', keyword: '山姆', category: 'grocery' },
        { id: 'r13', keyword: '盒马', category: 'grocery' },
        { id: 'r14', keyword: '屈臣氏', category: 'grocery' },
        { id: 'r15', keyword: 'Apple', category: 'digital' },
        { id: 'r16', keyword: '苹果', category: 'digital' },
        { id: 'r17', keyword: '索尼', category: 'digital' },
        { id: 'r18', keyword: '小米', category: 'digital' },
        { id: 'r19', keyword: '京东', category: 'digital' },
        { id: 'r20', keyword: '优衣库', category: 'clothing' },
        { id: 'r21', keyword: '中国移动', category: 'home' },
        { id: 'r22', keyword: '电费', category: 'home' },
        { id: 'r23', keyword: '水费', category: 'home' },
        { id: 'r24', keyword: '电影', category: 'fun' },
        { id: 'r25', keyword: 'Steam', category: 'fun' },
        { id: 'r26', keyword: '药店', category: 'medical' },
        { id: 'r27', keyword: '医院', category: 'medical' }
      ],
      transactions: useDemo ? [
        {
          id: 'tx_demo_1',
          type: 'expense',
          amount: 19.00,
          merchant: '瑞幸咖啡',
          note: '生椰拿铁',
          category: 'food',
          channel: 'wechat',
          source: 'auto',
          status: 'confirmed',
          datetime: formatDateTimeOffset(0, '09:18'),
          linkedAssetId: null
        },
        {
          id: 'tx_demo_2',
          type: 'expense',
          amount: 32.50,
          merchant: '美团外卖',
          note: '午饭轻食沙拉',
          category: 'food',
          channel: 'alipay',
          source: 'auto',
          status: 'confirmed',
          datetime: formatDateTimeOffset(0, '12:24'),
          linkedAssetId: null
        },
        {
          id: 'tx_demo_3',
          type: 'expense',
          amount: 168.00,
          merchant: '优衣库',
          note: '基础款针织衫',
          category: 'clothing',
          channel: 'alipay',
          source: 'auto',
          status: 'confirmed',
          datetime: formatDateTimeOffset(1, '19:40'),
          linkedAssetId: 'as_demo_4'
        },
        {
          id: 'tx_demo_4',
          type: 'expense',
          amount: 24.00,
          merchant: '王记商贸',
          note: '待分类：识别为陌生商户',
          category: 'other',
          channel: 'wechat',
          source: 'auto',
          status: 'pending',
          datetime: formatDateTimeOffset(1, '15:06'),
          linkedAssetId: null
        },
        {
          id: 'tx_demo_5',
          type: 'expense',
          amount: 6.00,
          merchant: '地铁出行',
          note: '通勤',
          category: 'transport',
          channel: 'alipay',
          source: 'auto',
          status: 'confirmed',
          datetime: formatDateTimeOffset(2, '08:35'),
          linkedAssetId: null
        },
        {
          id: 'tx_demo_6',
          type: 'expense',
          amount: 88.00,
          merchant: '盒马鲜生',
          note: '水果与牛奶',
          category: 'grocery',
          channel: 'alipay',
          source: 'manual',
          status: 'confirmed',
          datetime: formatDateTimeOffset(3, '18:12'),
          linkedAssetId: null
        },
        {
          id: 'tx_demo_7',
          type: 'income',
          amount: 8500.00,
          merchant: '工资入账',
          note: '本月薪资',
          category: 'other',
          channel: 'manual',
          source: 'manual',
          status: 'confirmed',
          datetime: formatDateTimeOffset(5, '10:00'),
          linkedAssetId: null
        }
      ] : [],
      assets: useDemo ? [
        {
          id: 'as_demo_1',
          name: 'MacBook Air M2',
          emoji: '💻',
          category: 'digital',
          price: 7499,
          purchaseDate: formatDateOffset(412),
          status: 'active',
          costMode: 'daily',
          usageCount: 1,
          targetDailyCost: 5.0,
          resalePrice: 0,
          endDate: '',
          warrantyDate: formatDateOffset(-24),
          maintenanceDate: '',
          hasImage: false,
          note: '主力开发与日常办公',
          sourceTxId: null
        },
        {
          id: 'as_demo_2',
          name: '索尼 XM4 降噪耳机',
          emoji: '🎧',
          category: 'digital',
          price: 1699,
          purchaseDate: formatDateOffset(286),
          status: 'active',
          costMode: 'daily',
          usageCount: 1,
          targetDailyCost: 3.0,
          resalePrice: 0,
          endDate: '',
          warrantyDate: formatDateOffset(-79),
          maintenanceDate: formatDateOffset(-14),
          hasImage: false,
          note: '通勤降噪神器（半年换一次耳罩）',
          sourceTxId: null
        },
        {
          id: 'as_demo_3',
          name: '人体工学椅',
          emoji: '🪑',
          category: 'home',
          price: 1280,
          purchaseDate: formatDateOffset(195),
          status: 'active',
          costMode: 'daily',
          usageCount: 1,
          targetDailyCost: 2.0,
          resalePrice: 0,
          endDate: '',
          warrantyDate: formatDateOffset(-170),
          maintenanceDate: '',
          hasImage: false,
          note: '书房久坐必备',
          sourceTxId: null
        },
        {
          id: 'as_demo_4',
          name: '优衣库针织衫',
          emoji: '👕',
          category: 'clothing',
          price: 168,
          purchaseDate: formatDateOffset(1),
          status: 'active',
          costMode: 'usage',
          usageCount: 2,
          targetDailyCost: 10.0,
          resalePrice: 0,
          endDate: '',
          warrantyDate: '',
          maintenanceDate: '',
          hasImage: false,
          note: '由自动记账一键转入，按穿着次数算更直观',
          sourceTxId: 'tx_demo_3'
        },
        {
          id: 'as_demo_5',
          name: '旧款机械键盘',
          emoji: '⌨️',
          category: 'digital',
          price: 499,
          purchaseDate: formatDateOffset(520),
          status: 'sold',
          costMode: 'daily',
          usageCount: 1,
          targetDailyCost: 1.0,
          resalePrice: 220,
          endDate: formatDateOffset(60),
          warrantyDate: '',
          maintenanceDate: '',
          hasImage: false,
          note: '闲鱼转卖回血',
          sourceTxId: null
        }
      ] : []
    };
  }

  function stripDemoRecords(state) {
    let changed = false;
    const origTxLen = state.transactions.length;
    state.transactions = state.transactions.filter((t) => !String(t && t.id || '').startsWith('tx_demo_'));
    if (state.transactions.length !== origTxLen) changed = true;

    const origAsLen = state.assets.length;
    state.assets = state.assets.filter((a) => !String(a && a.id || '').startsWith('as_demo_'));
    if (state.assets.length !== origAsLen) changed = true;

    if (state.merchantMemory) {
      if (state.merchantMemory['楼下包子铺'] === 'food') {
        delete state.merchantMemory['楼下包子铺'];
        changed = true;
      }
      if (state.merchantMemory['滴滴出行'] === 'transport') {
        delete state.merchantMemory['滴滴出行'];
        changed = true;
      }
    }
    return changed;
  }

  function migrateAsset(a) {
    return Object.assign({
      costMode: 'daily',
      usageCount: 1,
      warrantyDate: '',
      maintenanceDate: '',
      hasImage: false
    }, a || {});
  }

  let readFailed = false;
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const fresh = createDefaultData();
        save(fresh);
        return fresh;
      }
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.transactions) || !Array.isArray(parsed.assets) ||
          !parsed.settings || typeof parsed.settings !== 'object' || Array.isArray(parsed.settings)) {
        throw new Error('本地数据结构不完整');
      }
      const defaults = createDefaultData();
      const parsedAdSkip = parsed.adSkip || {};
      const merged = Object.assign(defaults, parsed, {
        version: defaults.version,
        moduleVersion: defaults.moduleVersion,
        settings: Object.assign(defaults.settings, parsed.settings || {}),
        adSkip: Object.assign(defaults.adSkip, parsedAdSkip, {
          keywords: Array.isArray(parsedAdSkip.keywords) ? parsedAdSkip.keywords : defaults.adSkip.keywords,
          whitelistApps: Array.isArray(parsedAdSkip.whitelistApps) ? parsedAdSkip.whitelistApps : defaults.adSkip.whitelistApps,
          targetApps: Array.isArray(parsedAdSkip.targetApps) ? parsedAdSkip.targetApps : defaults.adSkip.targetApps,
          appRules: Array.isArray(parsedAdSkip.appRules) ? parsedAdSkip.appRules : defaults.adSkip.appRules,
          logs: Array.isArray(parsedAdSkip.logs) ? parsedAdSkip.logs : []
        }),
        ignoreKeywords: Array.isArray(parsed.ignoreKeywords) ? parsed.ignoreKeywords : defaults.ignoreKeywords,
        ledgers: Array.isArray(parsed.ledgers) && parsed.ledgers.length > 0
          ? parsed.ledgers
          : [{ id: 'default', name: '日常账本', emoji: '📒', monthlyBudget: Number((parsed.settings && parsed.settings.monthlyBudget) || 3000) }],
        customCategories: Array.isArray(parsed.customCategories) && parsed.customCategories.length > 0
          ? parsed.customCategories
          : DEFAULT_EXPENSE_CATEGORIES.map((c) => Object.assign({}, c)),
        templates: Array.isArray(parsed.templates) ? parsed.templates : defaults.templates,
        recurringBills: Array.isArray(parsed.recurringBills) ? parsed.recurringBills : [],
        merchantMemory: parsed.merchantMemory || {},
        rules: Array.isArray(parsed.rules) ? parsed.rules : defaults.rules,
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
        assets: Array.isArray(parsed.assets) ? parsed.assets.map(migrateAsset) : []
      });
      // 手机端正式使用：自动清理首次测试时残留的演示数据，保留所有真实记录
      if (isAndroidShell() && !parsed.demoDataStripped) {
        stripDemoRecords(merged);
        merged.demoDataStripped = true;
        save(merged);
      }
      // v9 升级：收紧防重窗口避免吞掉连续两笔同额付款，并补全支付宝抽奖广告忽略词
      if ((Number(parsed.version) || 0) < 9) {
        if (merged.settings.dedupWindowSec === 120) {
          merged.settings.dedupWindowSec = 30;
        }
        ['抽取机会', '最高可抽取', '去抽取', '最高可领', '待领取', '立减金', '天天领'].forEach((kw) => {
          if (!merged.ignoreKeywords.includes(kw)) merged.ignoreKeywords.push(kw);
        });
        save(merged);
      }
      // v13 升级：自动将系统通话/拨号/联系人加入净屏白名单，减少打电话时触发 ColorOS 风控暂停无障碍
      if ((Number(parsed.version) || 0) < 13) {
        const callPkgs = [
          'com.android.incallui', 'com.oplus.dialer', 'com.coloros.dialer',
          'com.android.dialer', 'com.google.android.dialer', 'com.android.server.telecom',
          'com.android.contacts', 'com.oplus.contacts'
        ];
        callPkgs.forEach((p) => {
          if (!merged.adSkip.whitelistApps.includes(p)) merged.adSkip.whitelistApps.push(p);
        });
        save(merged);
      }
      // v14 升级：确保存在默认日常账本并继承原月度预算
      if ((Number(parsed.version) || 0) < 14) {
        if (!Array.isArray(merged.ledgers) || merged.ledgers.length === 0) {
          merged.ledgers = [{ id: 'default', name: '日常账本', emoji: '📒', monthlyBudget: Number(merged.settings.monthlyBudget || 3000) }];
        } else if (!merged.ledgers.some((l) => l.id === 'default')) {
          merged.ledgers.unshift({ id: 'default', name: '日常账本', emoji: '📒', monthlyBudget: Number(merged.settings.monthlyBudget || 3000) });
        }
        if (!merged.settings.activeLedgerId) merged.settings.activeLedgerId = 'default';
        save(merged);
      }
      syncActiveCategories(merged);
      return merged;
    } catch (e) {
      readFailed = true;
      console.warn('读取本地存储失败，使用默认数据', e);
      const fallback = createDefaultData();
      syncActiveCategories(fallback);
      return fallback;
    }
  }

  function save(data, recovery = false) {
    if (readFailed && !recovery) return false;
    try {
      syncActiveCategories(data);
      const value=JSON.stringify(data);
      try { localStorage.setItem(STORAGE_KEY,value); }
      catch (err) {
        // 空间不足时优先保住账本，诊断可降级到会话内存。
        if(err.name!=='QuotaExceededError'||!localStorage.getItem('ptRecognitionJournal3'))throw err;
        localStorage.removeItem('ptRecognitionJournal3');
        if(window.Toolbox.App)window.Toolbox.App.traceWarning='可用空间不足，诊断暂存于内存';
        localStorage.setItem(STORAGE_KEY,value);
      }
      readFailed = false;
      return true;
    } catch (e) {
      console.warn('保存本地存储失败', e);
      return false;
    }
  }

  function getExpenseCategory(id) {
    return EXPENSE_CATEGORIES.find((c) => c.id === id) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
  }

  function getAssetCategory(id) {
    return ASSET_CATEGORIES.find((c) => c.id === id) || ASSET_CATEGORIES[ASSET_CATEGORIES.length - 1];
  }

  window.Toolbox.Storage = {
    STORAGE_KEY,
    hasReadError: () => readFailed,
    DEFAULT_EXPENSE_CATEGORIES,
    EXPENSE_CATEGORIES,
    ASSET_CATEGORIES,
    syncActiveCategories,
    uid,
    pad,
    formatDateOffset,
    formatDateTimeOffset,
    createDefaultData,
    load,
    save,
    getExpenseCategory,
    getAssetCategory
  };
})();
