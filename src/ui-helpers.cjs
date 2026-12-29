'use strict';

(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.QuotaUIHelpers = api;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function svgIcon(name, cls) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    if (cls) svg.setAttribute('class', cls);

    const add = (tag, attrs) => {
      const child = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, v);
      svg.appendChild(child);
    };

    switch (name) {
      case 'overview':
        add('path', { d: 'M4 7h16M4 12h11M4 17h7' });
        break;
      case 'codex':
        add('circle', { cx: '12', cy: '12', r: '8.5', 'stroke-width': '1.6' });
        add('path', { d: 'M12 6.5v11M7.3 9.2l9.4 5.6M16.7 9.2l-9.4 5.6', 'stroke-width': '1.5' });
        break;
      case 'antigravity':
        add('path', { d: 'M12 3.8L4.8 19.2c-.3.6.3 1.2.9.9L12 16.8l6.3 3.3c.6.3 1.2-.3.9-.9L12 3.8z' });
        add('path', { d: 'M8.8 13.8h6.4', 'stroke-width': '1.6' });
        break;
      case 'refresh':
        add('path', { d: 'M20 12a8 8 0 1 1-2.34-5.66L20 8.5' });
        add('path', { d: 'M20 4v4.5h-4.5' });
        break;
      case 'settings':
        add('circle', { cx: '12', cy: '12', r: '3' });
        add('path', {
          d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'
        });
        break;
      case 'pin':
        add('path', { d: 'M15 4.5l4.5 4.5-2 2-1.5-.5-3.5 3.5.5 3.5-1.5 1.5-4-4-4 4' });
        add('path', { d: 'M9 11l-4-4 1.5-1.5 3.5.5 3.5-3.5' });
        break;
      case 'collapse':
        add('path', { d: 'M6 14.5l6-6 6 6' });
        break;
      case 'sun':
        add('circle', { cx: '12', cy: '12', r: '4' });
        add('path', { d: 'M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' });
        break;
      case 'moon':
        add('path', { d: 'M20.2 14.4A8.5 8.5 0 1 1 9.6 3.8a6.8 6.8 0 0 0 10.6 10.6z' });
        break;
      case 'shield':
        add('path', { d: 'M12 3l7 3v5c0 4.6-3 8.5-7 10-4-1.5-7-5.4-7-10V6l7-3z' });
        add('path', { d: 'M9.2 12.2l1.9 1.9 3.8-4' });
        break;
      case 'bolt':
        add('path', { d: 'M13 2.5L5.5 13h5.5l-1 8.5L18.5 11H13l0-8.5z' });
        break;
      case 'switch':
        add('path', { d: 'M7 7h11l-3-3M17 17H6l3 3' });
        break;
      case 'trash':
        add('path', { d: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3' });
        break;
      case 'close':
        add('path', { d: 'M6 6l12 12M18 6l-12 12' });
        break;
      case 'minimize':
        add('path', { d: 'M5 12h14' });
        break;
      case 'back':
        add('path', { d: 'M14.5 6.5L9 12l5.5 5.5' });
        break;
      case 'lock':
        add('rect', { x: '5.5', y: '11', width: '13', height: '9', rx: '2' });
        add('path', { d: 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3' });
        break;
      case 'maximize':
        add('rect', { x: '5.5', y: '5.5', width: '13', height: '13', rx: '2' });
        break;
      default:
        add('circle', { cx: '12', cy: '12', r: '6' });
        break;
    }

    return svg;
  }

  function formatDateShort(ts) {
    if (!Number.isFinite(ts)) return '—';
    return new Date(ts).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  function formatDateFull(ts) {
    if (!Number.isFinite(ts)) return '未提供';
    return new Date(ts).toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  function formatTimeOnly(ts) {
    if (!Number.isFinite(ts)) return '—';
    return new Date(ts).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  }

  function formatTimeHHMM(ts) {
    if (!Number.isFinite(ts)) return '—';
    return new Date(ts).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  }

  function formatResetTime(ts) {
    if (!Number.isFinite(ts) || ts <= 0) return '重置时间未提供';
    const parts = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date(ts));
    const get = type => parts.find(p => p.type === type)?.value || '00';
    return `${get('month')}/${get('day')} ${get('hour')}:${get('minute')}重置`;
  }

  function formatCountdown(ts, now = Date.now()) {
    if (!Number.isFinite(ts) || ts <= 0) return '';
    const diff = ts - now;
    if (diff <= 0) return '已到重置时间';
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return '1分内重置';
    const days = Math.floor(mins / 1440);
    const hours = Math.floor((mins % 1440) / 60);
    const remMins = mins % 60;
    if (days > 0) return `${days}天${hours}时重置`;
    if (hours > 0) return `${hours}时${remMins}分重置`;
    return `${remMins}分后重置`;
  }

  function formatLocalDatetimeInput(ts) {
    if (!Number.isFinite(ts)) return '';
    const d = new Date(ts);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function clampPercent(val) {
    if (val === null || val === undefined || val === '') return null;
    const num = Number(val);
    if (!Number.isFinite(num)) return null;
    return Math.max(0, Math.min(100, Math.round(num)));
  }

  function toneForPercent(percent) {
    if (percent === null || percent === undefined) return 'missing';
    if (percent <= 15) return 'critical';
    if (percent <= 35) return 'warn';
    return 'healthy';
  }

  /**
   * Formats a quota window strictly: missing window or non-finite remaining
   * ALWAYS displays "— / 未提供" and NEVER falls back to "0%".
   */
  function formatQuotaWindow(win, now = Date.now()) {
    const remaining = win ? clampPercent(win.remaining) : null;
    if (remaining === null) {
      return {
        available: false,
        remaining: null,
        used: null,
        displayValue: '—',
        displayUnit: '',
        statusText: '未提供',
        usedText: '未提供',
        resetText: win && Number.isFinite(win.resetAt) ? formatResetTime(win.resetAt) : '重置时间未提供',
        countdownText: '',
        tone: 'missing'
      };
    }
    const used = Math.max(0, Math.min(100, 100 - remaining));
    return {
      available: true,
      remaining,
      used,
      displayValue: String(remaining),
      displayUnit: '%',
      statusText: '剩余',
      usedText: `已用 ${used}%`,
      resetText: formatResetTime(win.resetAt),
      countdownText: formatCountdown(win.resetAt, now),
      tone: toneForPercent(remaining)
    };
  }

  function maskAccountId(id, email) {
    if (email && typeof email === 'string' && email.includes('@')) {
      const [local, domain] = email.split('@');
      if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
      return `${local.slice(0, 2)}***@${domain}`;
    }
    if (id && typeof id === 'string') {
      return id.length > 12 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
    }
    return '';
  }

  return {
    el,
    svgIcon,
    formatDateShort,
    formatDateFull,
    formatTimeOnly,
    formatTimeHHMM,
    formatResetTime,
    formatCountdown,
    formatLocalDatetimeInput,
    clampPercent,
    toneForPercent,
    formatQuotaWindow,
    maskAccountId
  };
});
