/* 双引擎可选 AI 文本兜底解析器（仅发送脱敏文本，绝不传图，API Key 仅存本机）
 * - 参考 GitHub 上 moneymore / BeeCount / AutoAccounting 的严格 JSON Schema 思路
 * - 支持 DeepSeek / 通义千问 / Gemini / 自定义 OpenAI 兼容接口
 */
(function () {
  window.Toolbox = window.Toolbox || {};

  const PROVIDERS = {
    deepseek: {
      id: 'deepseek',
      label: 'DeepSeek',
      kind: 'openai',
      defaultBaseUrl: 'https://api.deepseek.com/chat/completions',
      defaultModel: 'deepseek-chat'
    },
    qwen: {
      id: 'qwen',
      label: '通义千问 (Qwen)',
      kind: 'openai',
      defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
      defaultModel: 'qwen-turbo'
    },
    gemini: {
      id: 'gemini',
      label: 'Google Gemini',
      kind: 'gemini',
      defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      defaultModel: 'gemini-2.0-flash'
    },
    openai: {
      id: 'openai',
      label: '自定义 OpenAI 兼容',
      kind: 'openai',
      defaultBaseUrl: 'https://api.openai.com/v1/chat/completions',
      defaultModel: 'gpt-4o-mini'
    }
  };

  function getProviderConfig(settings) {
    const pid = settings && PROVIDERS[settings.aiProvider] ? settings.aiProvider : 'deepseek';
    const preset = PROVIDERS[pid];
    return {
      id: pid,
      label: preset.label,
      kind: preset.kind,
      baseUrl: String((settings && settings.aiBaseUrl) || '').trim() || preset.defaultBaseUrl,
      model: String((settings && settings.aiModel) || '').trim() || preset.defaultModel,
      apiKey: String((settings && settings.aiApiKey) || '').trim()
    };
  }

  function isConfigured(settings) {
    return Boolean(settings && settings.aiParserEnabled && String(settings.aiApiKey || '').trim());
  }

  function buildPrompt(maskedText, categories, hints) {
    const catList = (categories || []).map((c) => `${c.id}:${c.name}`).join(', ');
    const hintParts = [];
    if (hints && hints.channel) hintParts.push(`支付渠道=${hints.channel}`);
    if (hints && Number(hints.amount) > 0) hintParts.push(`已知金额=${Number(hints.amount).toFixed(2)}`);
    return [
      '你是记账账单结构化解析器。只返回合法 JSON 对象，不要 markdown 代码块，不要任何解释文字。',
      `可选分类 id: [${catList}]`,
      '输出字段（缺省用空字符串/0/null）：',
      '{"type":"expense|income|refund|ignore","amount":0,"shopName":"平台或店铺名(不超过20字)","shopItem":"具体商品名或用途(不超过28字，不要含广告词)","category":"分类id","creditAccount":"|huabei|baitiao|credit_card","installments":0,"feeTotal":null,"isInterestFree":false,"confidence":0.0}',
      '规则：',
      '1. 如果能看出具体店铺或平台，优先填 shopName，不要笼统填"微信支付"或"支付宝"。',
      '2. 如果能看出买了什么具体商品/餐品/服务，填 shopItem；过滤"去领取/红包/满减/积分/广告"等噪音。',
      '3. 花呗/白条/信用卡还款属于 type="ignore"，不是 expense。',
      '4. confidence 范围 0~1，表示你对 shopName/shopItem 准确度的把握。',
      hintParts.length ? `已知线索：${hintParts.join('，')}` : '',
      `原始文本：${maskedText}`
    ].filter(Boolean).join('\n');
  }

  function extractJsonObject(raw) {
    const s = String(raw || '').trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('AI 未返回有效 JSON');
    }
    return JSON.parse(s.slice(start, end + 1));
  }

  async function callModel(cfg, promptText, timeoutMs) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 15000) : null;
    try {
      let url = cfg.baseUrl;
      let options = {};
      if (cfg.kind === 'gemini') {
        const cleanBase = cfg.baseUrl.replace(/\/+$/, '');
        url = `${cleanBase}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
        options = {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: promptText }] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 320 }
          })
        };
      } else {
        options = {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${cfg.apiKey}`
          },
          body: JSON.stringify({
            model: cfg.model,
            temperature: 0.1,
            max_tokens: 320,
            messages: [
              { role: 'system', content: '你只输出严格的 JSON 对象，不含任何多余文字。' },
              { role: 'user', content: promptText }
            ]
          })
        };
      }
      if (controller) options.signal = controller.signal;
      const res = await fetch(url, options);
      if (!res.ok) {
        let errText = '';
        try { errText = (await res.text()).slice(0, 120); } catch (_) {}
        throw new Error(`AI 接口请求失败（HTTP ${res.status}）${errText ? `: ${errText}` : ''}`);
      }
      const data = await res.json();
      if (cfg.kind === 'gemini') {
        return data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts
          ? data.candidates[0].content.parts.map((p) => p.text || '').join('')
          : '';
      }
      return data && data.choices && data.choices[0] && data.choices[0].message
        ? (data.choices[0].message.content || '')
        : '';
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function normalizeResult(obj, state, fallbackAmount) {
    const validTypes = new Set(['expense', 'income', 'refund', 'ignore']);
    const type = validTypes.has(obj.type) ? obj.type : 'expense';
    const amountRaw = Number(obj.amount);
    const amount = Number.isFinite(amountRaw) && amountRaw > 0
      ? Math.round(amountRaw * 100) / 100
      : (Number(fallbackAmount) > 0 ? Math.round(Number(fallbackAmount) * 100) / 100 : 0);

    const shopName = String(obj.shopName || obj.merchant || '').trim().slice(0, 24);
    const shopItem = String(obj.shopItem || obj.goods || obj.note || '').trim().slice(0, 40);

    const cats = (window.Toolbox.Storage && window.Toolbox.Storage.EXPENSE_CATEGORIES) || [];
    const validCatIds = new Set(cats.map((c) => c.id));
    const category = validCatIds.has(obj.category) ? obj.category : ((state && state.settings && state.settings.defaultCategory) || 'other');

    const validCredits = new Set(['', 'huabei', 'baitiao', 'credit_card']);
    const creditAccount = validCredits.has(String(obj.creditAccount || '')) ? String(obj.creditAccount || '') : '';
    const instRaw = Number(obj.installments || 0);
    const installments = Number.isFinite(instRaw) && instRaw >= 2 && instRaw <= 60 ? Math.round(instRaw) : 0;
    const feeTotal = obj.feeTotal === null || obj.feeTotal === undefined || obj.feeTotal === ''
      ? null
      : (Number.isFinite(Number(obj.feeTotal)) ? Math.max(0, Math.round(Number(obj.feeTotal) * 100) / 100) : null);
    const confRaw = Number(obj.confidence);
    const confidence = Number.isFinite(confRaw) ? Math.min(1, Math.max(0, confRaw)) : 0.85;

    return {
      type,
      amount,
      shopName,
      shopItem,
      merchant: shopName,
      note: shopItem,
      category,
      creditAccount,
      installments,
      feeTotal,
      isInterestFree: Boolean(obj.isInterestFree) || (installments >= 2 && feeTotal === 0),
      confidence,
      confidenceLevel: confidence >= 0.8 ? 'high' : (confidence >= 0.55 ? 'medium' : 'low'),
      aiEnhanced: true
    };
  }

  async function parseText(rawText, state, hints) {
    const settings = (state && state.settings) || {};
    const cfg = getProviderConfig(settings);
    if (!cfg.apiKey) {
      throw new Error('请先在「设置 → 双引擎 AI 文本兜底」填写 API Key');
    }
    const mask = (window.Toolbox.Cloud && window.Toolbox.Cloud.maskSensitive)
      ? window.Toolbox.Cloud.maskSensitive
      : (t) => String(t || '').slice(0, 260);
    const maskedText = mask(rawText);
    if (!maskedText.trim()) throw new Error('没有可供 AI 分析的原始文本');

    const cats = (window.Toolbox.Storage && window.Toolbox.Storage.EXPENSE_CATEGORIES) || [];
    const prompt = buildPrompt(maskedText, cats, hints || {});
    const reply = await callModel(cfg, prompt, 15000);
    const parsedJson = extractJsonObject(reply);
    return normalizeResult(parsedJson, state, hints && hints.amount);
  }

  async function testConnection(settings) {
    const cfg = getProviderConfig(settings);
    if (!cfg.apiKey) throw new Error('请先填写 API Key');
    const reply = await callModel(
      cfg,
      '只返回 {"ok":true,"msg":"ready"}',
      12000
    );
    const obj = extractJsonObject(reply);
    return { ok: true, provider: cfg.label, model: cfg.model, raw: obj };
  }

  window.Toolbox.AiParser = {
    PROVIDERS,
    getProviderConfig,
    isConfigured,
    parseText,
    testConnection
  };
})();
