'use strict';

const H = window.QuotaUIHelpers;
const mode = new URLSearchParams(location.search).get('mode') || 'card';
document.body.classList.add(mode);

let latest = null;
let noticeMessage = '';
let noticeDismissed = false;
let providerNotice = '';
window.setProviderNotice = message => {
  providerNotice = message;
  showNotice(latest?.codexOnly ? (latest?.note || '') : (providerNotice || latest?.note || ''));
};

function showNotice(message) {
  if (message !== noticeMessage) {
    noticeMessage = message;
    noticeDismissed = false;
    document.querySelector('#noticeText').textContent = message;
  }
  document.querySelector('#notice').hidden = !message || noticeDismissed;
}
document.querySelector('#noticeClose').onclick = () => {
  noticeDismissed = true;
  showNotice(noticeMessage);
};
let managedProvider = 'codex';
let settingsOpen = false;
let confirmingRemoveKey = null;
const scheduleDrafts = new Map();
const openDetailsKeys = new Set();

if (mode === 'card') {
  const controls = H.el('div', 'window-controls');
  for (const [action, label, title] of [
    ['minimize', '−', '最小化'],
    ['maximize', '□', '最大化或还原'],
    ['close', '×', '关闭窗口']
  ]) {
    const b = H.el('button', '', label);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.onclick = () => window.windowControls.invoke(action);
    controls.append(b);
  }
  document.querySelector('.surface').prepend(controls);
}

function initChrome() {
  const pin = document.querySelector('#pinBtn');
  pin.replaceChildren(H.svgIcon('pin'));
  const showPin = active => {
    pin.setAttribute('aria-pressed', String(active));
    pin.title = active ? '取消置顶' : '置顶窗口';
    pin.setAttribute('aria-label', pin.title);
  };
  if (mode === 'card') document.querySelector('.window-controls').prepend(pin);
  showPin(false);
  if (mode !== 'mini') window.windowControls.pin(false).then(showPin).catch(() => {});
  pin.onclick = () => window.windowControls.pin(true).then(showPin);

  const hide = document.querySelector('#hide');
  hide.replaceChildren(H.svgIcon('collapse'));
  hide.onclick = () => window.quota.hide();
}

function actionButton(text, fn, cls) {
  const b = H.el('button', cls || '', text);
  b.type = 'button';
  b.onclick = () => call(fn);
  return b;
}

async function call(fn) {
  try {
    const s = await fn();
    if (s && s.accounts) render(s);
  } catch {
    showNotice('操作未完成，请稍后检查。');
  }
}

function makeProgress(winInfo, compact) {
  const p = document.createElement('progress');
  p.className = 'quota-progress tone-' + winInfo.tone + (compact ? ' compact' : '');
  p.max = 100;
  p.value = winInfo.available ? winInfo.remaining : 0;
  p.setAttribute('aria-label', winInfo.available ? `剩余 ${winInfo.remaining}%` : '额度未提供');
  return p;
}

function creditsDetails(p, open, isCard) {
  const d = H.el('details', 'credits' + (isCard ? ' card-credits' : ''));
  d.dataset.key = 'credits-' + p.key;
  d.open = open;

  const r = p.resets;
  const count = r?.count ?? null;
  const dates = r?.items || [];
  const soon = dates.find(x => x.expiresAt);

  const summary = H.el('summary', '');
  const row = H.el('span', 'credits-summary-row');
  const sumLeft = H.el('span', 'credits-summary-text');
  if (isCard) {
    sumLeft.textContent = count === null ? '重置卡未读取' : `${count} 次重置机会`;
    const viewBtn = H.el('span', 'credits-view-btn', open ? '收起' : '查看');
    row.append(sumLeft, viewBtn);
  } else {
    sumLeft.textContent = `重置卡 ${count == null ? '未读取' : '×' + count}${soon ? ' · ' + H.formatDateShort(soon.expiresAt) + ' 到期' : ''}`;
    row.append(sumLeft);
  }
  summary.append(row);
  d.append(summary);

  d.addEventListener('toggle', () => {
    if (d.open) openDetailsKeys.add(d.dataset.key);
    else openDetailsKeys.delete(d.dataset.key);
    if (isCard) {
      const btn = d.querySelector('.credits-view-btn');
      if (btn) btn.textContent = d.open ? '收起' : '查看';
    }
  });

  const list = H.el('ul', 'credits-list');
  for (const item of dates) {
    const li = H.el('li', 'credits-item');
    const text = item.expiresAt ? `${H.formatDateShort(item.expiresAt)} 到期` : '到期日未提供';
    li.append(H.el('span', 'credits-date', text));
    if (!item.supported) {
      li.append(H.el('span', 'credits-unsupported', '（当前套餐不适用）'));
    }
    list.append(li);
  }
  if (!dates.length) {
    list.append(H.el('li', 'credits-item empty', count === 0 ? '暂无可用重置卡' : '暂无到期明细'));
  }
  d.append(list);
  return d;
}

function subscriptionSection(p) {
  const data = p.subscription || {};
  const box = H.el('div', 'subscription');
  const expiry = data.expiresAt;
  const old = data.source === 'login' && (!data.checkedAt || Date.now() - data.checkedAt > 86400000 || expiry <= Date.now());
  const text = expiry ? H.formatDateFull(expiry) : '未提供';

  const head = H.el('div', 'meta-inline-row');
  head.append(
    H.el('div', 'subscription-date', '订阅到期 · ' + (old ? '待核实' : text)),
    H.el(
      'div',
      'subscription-source',
      data.source === 'manual'
        ? '本地手动记录' + (expiry <= Date.now() ? ' · 已到记录日期' : '')
        : data.source === 'login'
          ? old
            ? '登录记录较旧'
            : '登录记录'
          : '可手动设置'
    )
  );
  box.append(head);

  if (expiry && !old) {
    const delta = expiry - Date.now();
    if (delta <= 3 * 86400000) {
      box.append(
        H.el(
          'div',
          'expiry-alert',
          delta <= 0 ? '已到记录日期' : delta <= 86400000 ? '不足 1 天到期' : '不足 3 天到期'
        )
      );
    }
  }
  if (!expiry || old) {
    box.append(H.el('div', 'subscription-hint', '请设置确认后的到期日，才能启用提醒'));
  }

  const details = H.el('details', 'subscription-editor');
  details.dataset.key = 'subscription-' + p.key;
  details.open = openDetailsKeys.has(details.dataset.key);
  details.addEventListener('toggle', () => {
    if (details.open) openDetailsKeys.add(details.dataset.key);
    else openDetailsKeys.delete(details.dataset.key);
  });
  details.append(H.el('summary', '', '设置到期时间'));

  const body = H.el('div', 'editor-body');
  if (old) {
    body.append(H.el('div', 'subscription-source', '旧记录：' + text + '（不代表当前订阅状态）'));
  }
  const controls = H.el('div', 'subscription-controls');
  const input = document.createElement('input');
  input.type = 'datetime-local';
  input.setAttribute('aria-label', p.name + '订阅到期时间');
  if (expiry && !old) {
    input.value = H.formatLocalDatetimeInput(expiry);
  }
  const save = actionButton('保存', () => {
    if (!input.value || !input.reportValidity()) return;
    details.open = false;
    openDetailsKeys.delete(details.dataset.key);
    return window.quota.setSubscription(p.key, input.value);
  });
  const reset = actionButton('恢复自动', () => {
    details.open = false;
    openDetailsKeys.delete(details.dataset.key);
    return window.quota.setSubscription(p.key, '');
  });
  controls.append(input, save, reset);
  body.append(controls);
  details.append(body);
  box.append(details);
  return box;
}

function warmupScheduleSection(p) {
  const schedule = p.schedule || { enabled: false, time: '09:00' };
  const section = H.el('div', 'warmup-schedule');

  const topRow = H.el('div', 'meta-inline-row');
  const heading = H.el('div', 'schedule-heading');
  heading.append(
    H.el('strong', '', '自动预热'),
    H.el(
      'span',
      'schedule-state',
      schedule.enabled ? (schedule.mode === 'reset' ? '5 小时额度重置后' : '每天 ' + schedule.time) : '未开启'
    )
  );
  topRow.append(heading);
  section.append(topRow);

  section.append(
    H.el(
      'div',
      'schedule-next',
      schedule.enabled && schedule.nextAt
        ? '下次 ' + H.formatDateShort(schedule.nextAt) + (p.active && schedule.mode !== 'reset' ? ' · 到点仍为当前账号则跳过' : '')
        : schedule.mode === 'reset'
          ? '等待下一次额度重置时间'
          : '开启后按设定时间执行'
    )
  );
  if (schedule.lastText) {
    section.append(
      H.el(
        'div',
        'schedule-result ' + (schedule.lastStatus || ''),
        schedule.lastText + (schedule.lastAt ? ' · ' + H.formatDateShort(schedule.lastAt) : '')
      )
    );
  }

  const editor = H.el('details', 'schedule-editor');
  editor.dataset.key = 'schedule-' + p.key;
  editor.open = openDetailsKeys.has(editor.dataset.key);
  editor.addEventListener('toggle', () => {
    if (editor.open) openDetailsKeys.add(editor.dataset.key);
    else openDetailsKeys.delete(editor.dataset.key);
  });
  editor.append(H.el('summary', '', '设置自动预热'));

  const body = H.el('div', 'editor-body');
  const row = H.el('div', 'schedule-controls');
  const draft = scheduleDrafts.get(p.key) || { enabled: !!schedule.enabled, time: schedule.time || '09:00' };

  const label = H.el('label', 'schedule-toggle');
  const toggle = document.createElement('input');
  toggle.type = 'checkbox';
  toggle.checked = draft.enabled;
  toggle.setAttribute('aria-label', p.name + '开启自动预热');
  label.append(toggle, document.createTextNode('开启'));

  const time = document.createElement('input');
  time.className = 'schedule-time';
  time.type = 'time';
  time.value = draft.time;
  time.required = true;
  time.setAttribute('aria-label', p.name + '每天自动预热时间');

  const remember = () => scheduleDrafts.set(p.key, { enabled: toggle.checked, time: time.value });
  toggle.onchange = remember;
  time.oninput = remember;

  const save = actionButton('保存', async () => {
    if (!time.reportValidity()) return;
    const value = { enabled: toggle.checked, time: time.value };
    editor.open = false;
    openDetailsKeys.delete(editor.dataset.key);
    scheduleDrafts.delete(p.key);
    return window.warmupSchedule.save(p.key, value);
  });

  if (schedule.mode === 'reset') {
    row.append(label, save);
    body.append(row, H.el('div', 'schedule-hint', '面板运行时，5 小时额度重置后自动发送一次预热请求。'));
  } else {
    row.append(label, H.el('span', '', '每天'), time, save);
    body.append(row, H.el('div', 'schedule-hint', '面板需保持运行；时间按本机时区。当前账号到点跳过，失败不重复请求。'));
  }
  editor.append(body);
  section.append(editor);
  return section;
}

function buildCodexHero(current, allAccounts) {
  const grid = H.el('section', 'hero-grid');
  const left = H.el('div', 'hero-left');

  const brandRow = H.el('div', 'hero-brand-row');
  const mark = H.el('span', 'hero-brand-mark');
  mark.append(H.svgIcon('codex'));
  brandRow.append(mark, H.el('span', 'hero-platform-name', 'Codex'));
  if (current) {
    brandRow.append(H.el('span', 'hero-account-tag', current.name));
  }
  left.append(brandRow);

  const primaryWin = current?.usage?.week || current?.usage?.five || null;
  const primaryTitle = current?.usage?.week ? '每周额度' : current?.usage?.five ? '5 小时额度' : '每周额度';
  const primaryInfo = H.formatQuotaWindow(primaryWin);
  const fiveInfo = H.formatQuotaWindow(current?.usage?.five || null);

  const qHeader = H.el('div', 'hero-quota-header');
  qHeader.append(
    H.el('span', 'hero-quota-title', primaryTitle),
    H.el('span', 'hero-reset-hint', primaryInfo.countdownText || primaryInfo.resetText)
  );
  left.append(qHeader);

  const pctRow = H.el('div', 'hero-percent-row');
  const pctMain = H.el('div', 'hero-percent-main');
  pctMain.append(H.el('span', 'hero-percent-value', primaryInfo.displayValue));
  if (primaryInfo.displayUnit) {
    pctMain.append(H.el('span', 'hero-percent-unit', primaryInfo.displayUnit));
  }
  pctMain.append(H.el('span', 'hero-percent-label', primaryInfo.statusText));
  pctRow.append(pctMain, H.el('span', 'hero-used-label', primaryInfo.usedText));
  left.append(pctRow);

  left.append(makeProgress(primaryInfo, false));

  // Borderless 3-column typographic stats (strictly matching Fig. 2 layout)
  const stats = H.el('div', 'hero-stats-grid');

  // Stat 1: 5h remaining (missing MUST show "—", never 0%)
  const s1 = H.el('div', 'hero-stat');
  s1.append(
    H.el('span', 'hero-stat-label', '5 小时剩余'),
    H.el(
      'span',
      'hero-stat-value' + (fiveInfo.available ? '' : ' muted'),
      fiveInfo.available ? `${fiveInfo.displayValue}%` : '—'
    ),
    H.el('span', 'hero-stat-sub', fiveInfo.available ? (fiveInfo.countdownText || fiveInfo.resetText) : '未提供')
  );

  // Stat 2: Auto warmup
  const sched = current?.schedule || { enabled: false };
  const s2 = H.el('div', 'hero-stat');
  s2.append(
    H.el('span', 'hero-stat-label', '自动预热'),
    H.el(
      'span',
      'hero-stat-value' + (sched.enabled ? '' : ' muted'),
      sched.enabled ? (sched.mode === 'reset' ? '重置后' : sched.time) : '未开启'
    ),
    H.el('span', 'hero-stat-sub', sched.enabled && sched.nextAt ? '下次 ' + H.formatDateShort(sched.nextAt) : '面板运行时生效')
  );

  // Stat 3: Subscription expiry (local manual record)
  const sub = current?.subscription || {};
  const subOld = sub.source === 'login' && (!sub.checkedAt || Date.now() - sub.checkedAt > 86400000 || sub.expiresAt <= Date.now());
  const subVal = sub.expiresAt && !subOld ? H.formatDateShort(sub.expiresAt).split(' ')[0] : '—';
  const s3 = H.el('div', 'hero-stat');
  s3.append(
    H.el('span', 'hero-stat-label', '订阅到期'),
    H.el('span', 'hero-stat-value' + (subVal === '—' ? ' muted' : ''), subVal),
    H.el('span', 'hero-stat-sub', sub.source === 'manual' ? '本地记录' : sub.source === 'login' && !subOld ? '登录记录' : '未设置')
  );

  stats.append(s1, s2, s3);
  left.append(stats);

  // Right: THE SINGLE Sculpted Liquid Glass Card (Border #2)
  const card = H.el('aside', 'hero-account-card');
  const cardTop = H.el('div', '');
  cardTop.append(
    H.el('div', 'card-kicker', '账户'),
    // STRICTLY read real backend plan field (e.g. Plus); NEVER hardcode Pro 5x
    H.el('div', 'card-plan-name', current?.plan || current?.name || '未识别')
  );
  card.append(cardTop);

  const metaRow = H.el('div', 'card-meta-row');
  metaRow.append(
    H.el('span', 'card-meta-key', '账号数'),
    H.el('span', 'card-meta-val', `${allAccounts.length} 个`)
  );
  card.append(metaRow);

  const bottomRow = H.el('div', 'card-bottom-row');
  const silver = H.el('div', 'silver-card-badge');
  silver.append(H.svgIcon('codex'));

  const resets = current?.resets;
  const resetCount = resets?.count ?? null;
  const soon = (resets?.items || []).find(x => x.expiresAt);
  const resetInfo = H.el('div', 'card-reset-info');
  resetInfo.append(
    H.el('span', 'card-reset-label', '额度重置'),
    H.el('span', 'card-reset-count', resetCount === null ? '未读取' : `${resetCount}次`),
    H.el('span', 'card-reset-expiry', soon ? H.formatDateShort(soon.expiresAt) + ' 到期' : '查看明细')
  );
  bottomRow.append(silver, resetInfo);
  card.append(bottomRow);

  grid.append(left, card);
  return grid;
}

function managedAccountRow(p) {
  const a = H.el('section', 'account' + (p.active ? ' active' : ''));
  const head = H.el('div', 'account-head');

  const idWrap = H.el('div', 'account-id');
  idWrap.append(H.el('span', 'account-dot'), H.el('strong', 'account-name', p.name));
  if (p.plan) {
    idWrap.append(H.el('span', 'plan-chip', p.plan));
  }

  const actions = H.el('div', 'actions');
  head.append(idWrap, actions);
  a.append(head);
  return { row: a, actions };
}
window.managedAccountRow = managedAccountRow;

function managedQuotaLine(usage, status) {
  // Quota line (weekly + 5h, missing strictly "—", never 0%)
  const weekInfo = H.formatQuotaWindow(usage?.week || null);
  const fiveInfo = H.formatQuotaWindow(usage?.five || null);
  const mainBarInfo = weekInfo.available ? weekInfo : fiveInfo;

  const qLine = H.el('div', 'row-quota-line');
  const metrics = H.el('div', 'row-quota-metrics');
  const mLeft = H.el('div', 'row-quota-left');

  const pairWeek = H.el('span', 'metric-pair');
  pairWeek.append(
    H.el('span', 'k', '每周'),
    H.el('span', 'v' + (weekInfo.available ? '' : ' missing'), weekInfo.available ? `${weekInfo.displayValue}%` : '—')
  );
  const pairFive = H.el('span', 'metric-pair');
  pairFive.append(
    H.el('span', 'k', '5小时'),
    H.el('span', 'v' + (fiveInfo.available ? '' : ' missing'), fiveInfo.available ? `${fiveInfo.displayValue}%` : '—')
  );
  mLeft.append(pairWeek, pairFive);

  const resetLabel = weekInfo.available
    ? weekInfo.resetText
    : fiveInfo.available
      ? fiveInfo.resetText
      : '等待官方额度数据';
  metrics.append(mLeft, H.el('span', 'row-reset-time', status || resetLabel));
  qLine.append(metrics, makeProgress(mainBarInfo, true));
  return qLine;
}
window.managedQuotaLine = managedQuotaLine;

function buildAccountRow(p) {
  const { row: a, actions } = managedAccountRow(p);
  if (p.active) {
    actions.append(H.el('span', 'tag', '当前账号'));
    const cue = H.el('span', 'protected-cue');
    cue.title = '当前使用中账号受保护，不可直接移除';
    cue.append(H.svgIcon('lock'), H.el('span', '', '保护'));
    actions.append(cue);
  } else {
    const verify = p.status && p.status !== 'ready';
    actions.append(
      verify
        ? actionButton('核对账号', () => window.quota.verifyAccount(p.key))
        : actionButton('预热', () => window.quota.warmup([p.key]))
    );
    const change = actionButton('切换', () => window.quota.switchTo(p.key), 'btn-primary');
    change.dataset.statusBlocked = verify ? 'true' : 'false';
    const removeBtn = H.el('button', 'btn-danger', '移除');
    removeBtn.type = 'button';
    removeBtn.onclick = () => {
      confirmingRemoveKey = confirmingRemoveKey === p.key ? null : p.key;
      if (latest) render(latest);
    };
    actions.append(change, removeBtn);
  }

  if (confirmingRemoveKey === p.key && !p.active) {
    const bar = H.el('div', 'confirm-bar');
    bar.append(H.el('span', '', `确认将「${p.name}」移出列表？（凭据保留归档，不注销）`));
    const barActs = H.el('div', 'confirm-bar-actions');
    const cancelBtn = H.el('button', '', '取消');
    cancelBtn.type = 'button';
    cancelBtn.onclick = () => {
      confirmingRemoveKey = null;
      if (latest) render(latest);
    };
    const yesBtn = actionButton(
      '确认移除',
      () => {
        confirmingRemoveKey = null;
        return window.quota.remove(p.key);
      },
      'confirm-yes'
    );
    barActs.append(cancelBtn, yesBtn);
    bar.append(barActs);
    a.append(bar);
  }

  if (p.warmup) {
    a.append(
      H.el(
        'div',
        'warmup-status ' + p.warmup.status,
        p.warmup.text + (p.warmup.at ? ' · ' + H.formatTimeHHMM(p.warmup.at) : '')
      )
    );
  }

  a.append(managedQuotaLine(p.usage));

  const metaStack = H.el('div', 'account-meta-stack');
  metaStack.append(
    warmupScheduleSection(p),
    subscriptionSection(p),
    creditsDetails(p, openDetailsKeys.has('credits-' + p.key), false)
  );
  a.append(metaStack);

  if (p.error) a.append(H.el('p', 'error', p.error));

  a.append(
    H.el(
      'div',
      'stamp',
      (p.paused ? '查询已暂停' : p.active ? '约 30 秒更新' : '约 5 分钟更新') +
        (p.usage?.checkedAt ? ' · ' + H.formatTimeOnly(p.usage.checkedAt) : '')
    )
  );
  return a;
}

function renderSettingsDrawer(s) {
  const drawer = document.querySelector('#settingsDrawer');
  if (!drawer) return;
  drawer.replaceChildren();
  drawer.hidden = !settingsOpen || mode === 'mini';

  const header = H.el('div', 'drawer-header');
  header.append(H.el('span', 'drawer-title', '面板设置与账号操作'));
  const closeBtn = H.el('button', 'ghost-link', '关闭');
  closeBtn.type = 'button';
  closeBtn.onclick = () => {
    settingsOpen = false;
    drawer.hidden = true;
  };
  header.append(closeBtn);
  drawer.append(header);

  const grid = H.el('div', 'drawer-grid');

  const themeBtn = actionButton(s.theme === 'light' ? '切换深色玻璃' : '切换浅色玻璃', () => window.quota.theme(), 'drawer-btn');
  themeBtn.id = 'theme';
  themeBtn.prepend(H.svgIcon(s.theme === 'light' ? 'moon' : 'sun'));
  grid.append(themeBtn);

  const displayModeBtn = actionButton(s.codexOnly ? '显示模式：单 Codex' : '显示模式：Codex + Gemini', () => window.quota.toggleCodexOnly(), 'drawer-btn');
  displayModeBtn.id = 'displayModeToggle';
  displayModeBtn.title = '切换为单 Codex 后，迷你悬浮窗、卡片和管理界面均不再显示 Gemini 行';
  grid.append(displayModeBtn);

  if (mode === 'manager') {
    grid.append(
      actionButton('迷你胶囊', () => window.quota.show('mini'), 'drawer-btn'),
      actionButton('悬浮卡片', () => window.quota.show('card'), 'drawer-btn'),
      actionButton('到期提醒：' + (s.expiryReminders ? '开' : '关'), () => window.quota.toggleExpiryReminders(), 'drawer-btn'),
      actionButton('测试提醒', () => window.quota.testReminder(), 'drawer-btn'),
      actionButton(`开机自启：${s.autoStart ? '开' : '关'}`, () => window.quota.autostart(), 'drawer-btn'),
      actionButton('保存当前账号', () => window.quota.save(), 'drawer-btn'),
      actionButton('添加账号', () => window.quota.enroll(), 'drawer-btn')
    );
    if (s.recoveryRequired) {
      grid.append(actionButton('核对恢复', () => window.quota.recover(), 'drawer-btn'));
    }
    grid.append(actionButton('退出面板', () => window.quota.quit(), 'drawer-btn danger'));
  } else {
    grid.append(
      actionButton('打开账号管理', () => window.quota.show('manager'), 'drawer-btn'),
      actionButton('切换迷你胶囊', () => window.quota.show('mini'), 'drawer-btn')
    );
  }
  drawer.append(grid);
}

function renderFooter(s, current) {
  const tools = document.querySelector('#tools');
  if (!tools) return;
  tools.replaceChildren();
  if (mode === 'mini') return;

  const left = H.el('div', 'bottom-left');
  const latestTs = current?.usage?.checkedAt || s.accounts?.find(a => a.usage?.checkedAt)?.usage?.checkedAt;
  left.append(H.el('span', 'updated-stamp', latestTs ? `更新于 ${H.formatTimeHHMM(latestTs)}` : '等待同步'));

  if (mode === 'manager') {
    const resetStatus = H.el(
      'span',
      'quota-reset-reminder-status',
      s.quotaResetReminderEnabled ? '额度刷新提醒：已开启（支持自定义 Hook）' : '额度刷新提醒：未开启'
    );
    resetStatus.title = '支持监控周额度与 5 小时额度重置节点；可配置 QUOTA_REMINDER_HOOK 转发通知。';
    left.append(resetStatus);
  }

  const right = H.el('div', 'bottom-actions');
  const refreshBtn = H.el('button', 'icon-circle' + (s.busy ? ' spin' : ''));
  refreshBtn.type = 'button';
  refreshBtn.title = '立即刷新额度';
  refreshBtn.setAttribute('aria-label', '立即刷新额度');
  refreshBtn.append(H.svgIcon('refresh'));
  refreshBtn.onclick = () => {
    if (window.agView && typeof window.agView.refresh === 'function') {
      window.agView.refresh(true);
    }
    call(() => window.quota.refresh());
  };

  const settingsBtn = H.el('button', 'quick-action' + (settingsOpen ? ' active' : ''), '设置');
  settingsBtn.type = 'button';
  settingsBtn.title = '设置与操作';
  settingsBtn.setAttribute('aria-label', '设置与操作');
  settingsBtn.setAttribute('aria-expanded', String(settingsOpen));
  settingsBtn.onclick = () => {
    settingsOpen = !settingsOpen;
    if (latest) render(latest);
  };

  right.append(refreshBtn, settingsBtn);
  tools.append(left, right);
}

function renderMiniRow(name, five, week) {
  const row = H.el('span', 'quick-mini-line');
  const service = H.el('span', 'quick-mini-service');
  const tone = H.formatQuotaWindow(five || week).tone;
  const ring = H.el('span', 'mini-ring tone-' + tone);
  ring.setAttribute('aria-hidden', 'true');
  service.append(ring, H.el('strong', '', name));
  row.append(service);
  for (const [label, value] of [['5 小时', five], ['本周', week]]) {
    const quota = H.formatQuotaWindow(value);
    const cell = H.el('span', 'quick-mini-cell');
    cell.append(H.el('span', 'mini-kind', label), H.el('strong', 'mini-pct', quota.available ? quota.displayValue + '%' : '—'));
    row.append(cell);
  }
  return row;
}
window.renderMiniRow = renderMiniRow;

function renderQuickQuota(label, value, stale = false) {
  const cell = H.el('div', 'quick-quota');
  const info = H.formatQuotaWindow(value);
  cell.append(H.el('span', 'quick-muted', label));
  const number = H.el('strong', 'quick-number tone-' + info.tone, info.available ? info.displayValue + '%' : '—');
  const reset = H.el('span', 'quick-reset', stale ? '上次记录' : info.available && value?.resetAt ? info.resetText.replace(/重置$/, '') : '未提供');
  if (info.available && value?.resetAt) reset.title = info.resetText;
  cell.append(number, reset);
  if (info.available) cell.append(makeProgress(info, true));
  return cell;
}
window.renderQuickQuota = renderQuickQuota;

function quotaOverview(s) {
  const codexOnly = !!s.codexOnly;
  const grid = H.el('div', 'quick-grid' + (codexOnly ? ' single-provider' : ''));
  const codex = H.el('section', 'quick-card quick-codex');
  const heading = H.el('div', 'quick-heading');
  heading.append(window.providerHeading('codex', 'Codex'), actionButton('+ 添加账号', () => window.quota.enroll(), 'quick-action quick-add'));
  codex.append(heading);
  const accounts = s.accounts || [];
  if (!accounts.length) codex.append(actionButton('保存当前账号', () => window.quota.save(), 'quick-action'));
  for (const account of accounts) {
    const row = H.el('div', 'quick-account');
    const header = H.el('div', 'quick-row');
    header.append(H.el('strong', '', account.name + (account.plan ? ' · ' + account.plan : '')));
    if (account.active) header.append(H.el('span', 'quick-current', '当前'));
    else {
      const needsCheck = account.status && account.status !== 'ready';
      header.append(needsCheck
        ? actionButton('核对账号', () => window.quota.verifyAccount(account.key), 'quick-action')
        : actionButton('切换', () => window.quota.switchTo(account.key), 'quick-action'));
    }
    const values = H.el('div', 'quick-values');
    const stale = !!account.error || !!account.paused;
    values.append(renderQuickQuota('5 小时', account.usage?.five, stale), renderQuickQuota('本周', account.usage?.week, stale));
    row.append(header, values);
    codex.append(row);
  }
  grid.append(codex);
  if (!codexOnly) {
    const ag = H.el('section', 'quick-card quick-gemini');
    ag.id = 'agOverviewSlot';
    grid.append(ag);
    if (mode === 'manager') {
      for (const [card, provider] of [[codex, 'codex'], [ag, 'antigravity']]) {
        card.classList.add('provider-selectable');
        card.dataset.provider = provider;
        card.onclick = event => {
          if (!event.target.closest('button,summary,a,input')) selectProvider(provider);
        };
      }
    }
    window.agView?.renderOverview(ag);
  } else if (mode === 'manager') {
    codex.classList.add('provider-selectable', 'provider-selected');
    codex.dataset.provider = 'codex';
  }
  return grid;
}


function selectProvider(provider) {
  managedProvider = provider;
  for (const section of document.querySelectorAll('[data-manages]')) section.hidden = section.dataset.manages !== provider;
  for (const card of document.querySelectorAll('[data-provider]')) card.classList.toggle('provider-selected', card.dataset.provider === provider);
  for (const button of document.querySelectorAll('[data-manage-trigger]')) {
    button.setAttribute('aria-pressed', String(button.dataset.manageTrigger === provider));
  }
}

window.providerHeading = (provider, name) => {
  if (mode !== 'manager') return H.el('strong', '', name);
  const button = H.el('button', 'provider-heading', name);
  button.type = 'button';
  button.dataset.manageTrigger = provider;
  button.setAttribute('aria-pressed', String(managedProvider === provider));
  button.setAttribute('aria-controls', provider + '-management');
  button.onclick = () => selectProvider(provider);
  return button;
};

function render(s) {
  latest = s;
  if (document.querySelector('.subscription-editor[open],.schedule-editor[open]')) return;

  document.body.classList.toggle('light', s.theme === 'light');
  document.body.classList.toggle('codex-only', !!s.codexOnly);
  if (s.codexOnly) managedProvider = 'codex';

  const accounts = s.accounts || [];
  const current = accounts.find(p => p.active) || accounts[0] || null;
  const activeAccount = accounts.find(p => p.active) || null;

  const accountTitle = document.querySelector('#accountTitle');
  if (accountTitle) {
    accountTitle.textContent = activeAccount ? `${activeAccount.name}${activeAccount.plan ? ' · ' + activeAccount.plan : ''}` : '用量与切号';
  }

  const indicator = document.querySelector('.live-pill');
  if (indicator) {
    const good = !!activeAccount?.usage && !activeAccount.error && !activeAccount.paused;
    indicator.classList.toggle('unavailable', !good);
    indicator.title = good ? '额度已读取' : '等待数据或查询异常';
  }

  const host = document.querySelector('#content');
  host.replaceChildren();

  if (mode === 'mini') {
    const w = activeAccount?.usage?.five || activeAccount?.usage?.week || null;
    const isFive = !!activeAccount?.usage?.five;
    const info = H.formatQuotaWindow(w);
    const pill = H.el('button', 'mini-pill');
    pill.type = 'button';
    pill.append(renderMiniRow('Codex', activeAccount?.usage?.five, activeAccount?.usage?.week));
    if (!s.codexOnly) {
      const geminiRow = renderMiniRow('Gemini', ...((window.agView?.miniWindows()) || [null, null]));
      geminiRow.id = 'geminiMini';
      pill.append(geminiRow);
    }
    pill.title = `${isFive ? '5 小时' : '每周'}额度 ${info.available ? info.displayValue + '%' : '未提供'} · ${info.resetText} · 重置卡 ×${activeAccount?.resets?.count ?? '—'}（按住拖动位置，单击展开卡片）`;
    pill.setAttribute('aria-label', '按住拖动位置，单击展开卡片和重置卡日期');

    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    let rafPending = false;

    pill.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      dragging = true;
      moved = false;
      startX = e.screenX;
      startY = e.screenY;
      try { pill.setPointerCapture(e.pointerId); } catch {}
      window.windowControls.dragStart();
    });

    pill.addEventListener('pointermove', e => {
      if (!dragging) return;
      const dist = Math.hypot(e.screenX - startX, e.screenY - startY);
      if (!moved && dist >= 4) {
        moved = true;
        pill.classList.add('dragging');
      }
      if (moved && !rafPending) {
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (dragging && moved) window.windowControls.dragMove();
        });
      }
    });

    const finishDrag = (e, triggerClick) => {
      if (!dragging) return;
      const wasMoved = moved;
      dragging = false;
      moved = false;
      pill.classList.remove('dragging');
      try { if (e && pill.hasPointerCapture(e.pointerId)) pill.releasePointerCapture(e.pointerId); } catch {}
      window.windowControls.dragEnd();
      if (triggerClick && !wasMoved) {
        call(() => window.quota.show('card'));
      }
    };

    pill.addEventListener('pointerup', e => finishDrag(e, true));
    pill.addEventListener('pointercancel', e => finishDrag(e, false));
    pill.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        call(() => window.quota.show('card'));
      }
    });

    host.append(pill);
  } else {
    host.append(quotaOverview(s));
    if (mode === 'card' && activeAccount) {
      const details = H.el('details', 'quick-details');
      details.open = openDetailsKeys.has('quick-details');
      details.ontoggle = () => { if (details.open) openDetailsKeys.add('quick-details'); else openDetailsKeys.delete('quick-details'); };
      details.append(H.el('summary', '', '当前账号的订阅与重置卡'));
      details.append(subscriptionSection(activeAccount), creditsDetails(activeAccount, openDetailsKeys.has('credits-' + activeAccount.key), true));
      if (activeAccount.error) details.append(H.el('p','error',activeAccount.error));
      host.append(details);
    }
    if (mode === 'manager') {
    const sec = H.el('section', 'section-block');
    sec.id = 'codex-management';
    sec.dataset.manages = 'codex';
    const secHead = H.el('div', 'section-header');
    secHead.append(H.el('span', 'section-title', `Codex 账号切换与预热 (${accounts.length})`));
    const secActs = H.el('div', 'section-actions');
    secActs.append(
      actionButton('保存当前', () => window.quota.save(), 'ghost-link'),
      actionButton('添加账号', () => window.quota.enroll(), 'ghost-link')
    );
    secHead.append(secActs);
    sec.append(secHead);

    const list = H.el('div', 'account-list');
    if (!accounts.length) {
      list.append(H.el('p', 'error', '暂无保存的账号。点击右上角「保存当前」即可录入。'));
    } else {
      for (const p of accounts) {
        list.append(buildAccountRow(p));
      }
    }
    sec.append(list);
    host.append(sec);
    if (!s.codexOnly) {
      const agManagement = H.el('section', 'section-block');
      agManagement.id = 'antigravity-management';
      agManagement.dataset.manages = 'antigravity';
      host.append(agManagement);
      window.agView?.renderManagement(agManagement);
    }
    selectProvider(s.codexOnly ? 'codex' : managedProvider);
    }
  }

  renderSettingsDrawer(s);
  renderFooter(s, activeAccount || current);

  showNotice(s.codexOnly ? (s.note || '') : (providerNotice || s.note || ''));

  for (const b of document.querySelectorAll('main button, #settingsDrawer button, footer button')) {
    b.disabled = !!s.busy || b.dataset.statusBlocked === 'true';
  }
}

initChrome();
window.quota.onState(render);
window.ready = window.quota.state().then(render);
setInterval(() => {
  if (latest) render(latest);
}, 30000);
