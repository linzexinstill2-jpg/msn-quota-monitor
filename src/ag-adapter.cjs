'use strict';

(function (root, factory) {
  const helpers =
    typeof module !== 'undefined' && module.exports
      ? require('./ui-helpers.cjs')
      : root.QuotaUIHelpers;
  const api = factory(helpers);
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AntigravityAdapter = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function (H) {
  const SOURCE_META = {
    live: {
      code: 'live',
      label: '实时本地读取',
      shortLabel: '实时本地',
      tone: 'live'
    },
    cache: {
      code: 'cache',
      label: '历史缓存',
      shortLabel: '历史缓存',
      tone: 'cache'
    },
    error: {
      code: 'error',
      label: '读取失败',
      shortLabel: '读取失败',
      tone: 'error'
    },
    unavailable: {
      code: 'unavailable',
      label: '不可用',
      shortLabel: '不可用',
      tone: 'unavailable'
    }
  };

  function resolveSourceCode(rawSource, available, hasModels, hasError) {
    if (rawSource === 'live' || rawSource === 'realtime' || rawSource === 'local') return 'live';
    if (rawSource === 'cache' || rawSource === 'cached' || rawSource === 'stale') return 'cache';
    if (rawSource === 'error' || rawSource === 'failed') return 'error';
    if (rawSource === 'unavailable' || rawSource === 'missing') return 'unavailable';
    if (hasError) return hasModels ? 'cache' : 'error';
    if (available === true) return 'live';
    if (available === false && hasModels) return 'cache';
    if (hasModels) return 'cache';
    return 'unavailable';
  }

  function getSourceMeta(code) {
    return SOURCE_META[code] || SOURCE_META.unavailable;
  }

  function normalizeModel(raw, now = Date.now()) {
    const rawPct = raw?.percent ?? raw?.remaining ?? raw?.remainingPercent;
    const percent = H.clampPercent(rawPct);
    const resetRaw = raw?.reset ?? raw?.resetAt ?? null;
    const resetAt = Number.isFinite(Number(resetRaw)) && Number(resetRaw) > 0 ? Number(resetRaw) : null;
    const expired = resetAt !== null && resetAt <= now;
    return {
      id: raw?.id || raw?.modelId || raw?.name || '',
      name: String(raw?.name || raw?.label || '未命名模型'),
      percent,
      available: percent !== null,
      displayValue: percent !== null ? String(percent) : '—',
      displayUnit: percent !== null ? '%' : '',
      statusText: percent !== null ? (expired ? '上次记录' : '剩余') : '未提供',
      resetAt,
      expired,
      resetText: expired
        ? '已过重置时间，等待 IDE 更新'
        : resetAt
          ? H.formatResetTime(resetAt)
          : '重置时间未提供',
      countdownText: !expired && resetAt ? H.formatCountdown(resetAt, now) : '',
      tone: percent === null ? 'missing' : expired ? 'cache' : H.toneForPercent(percent)
    };
  }

  function detectCapabilities(bridge, envelope) {
    const hasRead = typeof bridge?.read === 'function';
    const hasSwitchApi = typeof bridge?.switchTo === 'function';
    const envCaps = envelope && typeof envelope === 'object' && !Array.isArray(envelope)
      ? envelope.capabilities || null
      : null;

    const switchAllowedByBackend = envCaps ? envCaps.switchAccount !== false : true;
    const canSwitch = hasSwitchApi && switchAllowedByBackend;
    const switchReason = canSwitch
      ? ''
      : envCaps?.reason ||
        (hasSwitchApi
          ? '后端当前未启用 Antigravity 切号'
          : '当前为只读本地采集，待后端扩展契约接入切号');

    return {
      hasRead,
      hasSwitchApi,
      canSwitch,
      canRefresh: typeof bridge?.refresh === 'function' || hasRead,
      switchReason
    };
  }

  function normalizeAccount(raw, index, envelopeActiveId, now = Date.now()) {
    const models = Array.isArray(raw?.models) ? raw.models.map(m => normalizeModel(m, now)) : [];
    const accountId = raw?.accountId || raw?.key || raw?.id || null;
    const email = raw?.email || null;
    const label = raw?.label || raw?.name || `反重力 · 账号 ${index + 1}`;
    const explicitActive = raw?.isActive ?? raw?.active;
    const isActive =
      typeof explicitActive === 'boolean'
        ? explicitActive
        : Boolean(envelopeActiveId && accountId && envelopeActiveId === accountId);
    const seenRaw = raw?.seen ?? raw?.checkedAt ?? raw?.updatedAt ?? null;
    const seen = Number.isFinite(Number(seenRaw)) && Number(seenRaw) > 0 ? Number(seenRaw) : null;
    const error = raw?.error ? String(raw.error) : null;
    const sourceCode = resolveSourceCode(raw?.source, raw?.available, models.length > 0, Boolean(error));
    const sourceMeta = getSourceMeta(sourceCode);

    const validPercents = models.filter(m => m.available).map(m => m.percent);
    const minPercent = validPercents.length ? Math.min(...validPercents) : null;
    const avgPercent = validPercents.length
      ? Math.round(validPercents.reduce((a, b) => a + b, 0) / validPercents.length)
      : null;

    return {
      index,
      accountId,
      maskedId: H.maskAccountId(accountId, email),
      label,
      plan: raw?.plan || null,
      isActive,
      available: sourceCode === 'live',
      source: sourceCode,
      sourceMeta,
      seen,
      error,
      canSwitch: raw?.canSwitch !== false,
      models,
      minPercent,
      avgPercent
    };
  }

  function normalizeResponse(payload, bridge, previousSnapshot = null, now = Date.now()) {
    const isEnvelope = payload && typeof payload === 'object' && !Array.isArray(payload);
    const rawAccounts = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.accounts)
        ? payload.accounts
        : [];
    const activeAccountId = isEnvelope ? payload.activeAccountId || payload.active || null : null;
    const capabilities = detectCapabilities(bridge, isEnvelope ? payload : null);
    const topError = isEnvelope && payload.error ? String(payload.error) : null;

    const accounts = rawAccounts.map((item, idx) =>
      normalizeAccount(item, idx, activeAccountId, now)
    );

    const checkedAtRaw =
      (isEnvelope ? payload.checkedAt ?? payload.updatedAt ?? payload.seen : null) ??
      accounts.reduce((max, a) => (a.seen && a.seen > max ? a.seen : max), 0);
    const checkedAt = checkedAtRaw > 0 ? checkedAtRaw : now;

    let overallSource;
    if (isEnvelope && payload.source) {
      overallSource = resolveSourceCode(
        payload.source,
        payload.source === 'live',
        accounts.length > 0,
        Boolean(topError)
      );
    } else if (topError && !accounts.length) {
      overallSource = 'error';
    } else if (accounts.some(a => a.source === 'live')) {
      overallSource = 'live';
    } else if (accounts.some(a => a.source === 'cache')) {
      overallSource = 'cache';
    } else if (accounts.some(a => a.source === 'error')) {
      overallSource = 'error';
    } else {
      overallSource = 'unavailable';
    }

    // Preserve previous cached accounts if an error returned empty payload
    if (overallSource === 'error' && !accounts.length && previousSnapshot?.accounts?.length) {
      return {
        ok: false,
        source: 'error',
        sourceMeta: getSourceMeta('error'),
        error: topError || '读取 Antigravity 本地额度失败，以下保留上次缓存',
        checkedAt: previousSnapshot.checkedAt || checkedAt,
        accounts: previousSnapshot.accounts.map(a => ({
          ...a,
          available: false,
          source: 'cache',
          sourceMeta: getSourceMeta('cache')
        })),
        capabilities
      };
    }

    return {
      ok: overallSource !== 'error',
      source: overallSource,
      sourceMeta: getSourceMeta(overallSource),
      error: topError,
      checkedAt,
      accounts,
      capabilities
    };
  }

  function buildErrorSnapshot(err, bridge, previousSnapshot = null, now = Date.now()) {
    const message =
      (err && typeof err.message === 'string' && err.message.trim()) ||
      '无法读取 Antigravity 本地状态库';
    const capabilities = detectCapabilities(bridge, null);
    const cachedAccounts = previousSnapshot?.accounts?.length
      ? previousSnapshot.accounts.map(a => ({
          ...a,
          available: false,
          source: 'cache',
          sourceMeta: getSourceMeta('cache')
        }))
      : [];

    return {
      ok: false,
      source: 'error',
      sourceMeta: getSourceMeta('error'),
      error: message,
      checkedAt: previousSnapshot?.checkedAt || now,
      accounts: cachedAccounts,
      capabilities
    };
  }

  return {
    SOURCE_META,
    getSourceMeta,
    detectCapabilities,
    normalizeResponse,
    buildErrorSnapshot
  };
});
