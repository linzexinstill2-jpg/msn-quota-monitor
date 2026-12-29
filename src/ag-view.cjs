'use strict';
(() => {
  const H = window.QuotaUIHelpers;
  let snapshot = null;
  let pending;
  let signingIn = false;
  let loginMessage = '';
  function loginButton(text, index, style = 'quick-action') {
    const button = H.el('button', style, signingIn ? '正在切换' : text);
    button.type = 'button';
    button.disabled = signingIn;
    button.dataset.statusBlocked = String(signingIn);
    button.onclick = async () => {
      signingIn = true;
      loginMessage = '请在 Google 页面选择账号。';
      paint();
      try {
        const outcome = await window.agQuota.login(index);
        snapshot = outcome.snapshot || snapshot;
        loginMessage = outcome.message || '';
      } catch {
        loginMessage = '无法启动 Antigravity 登录，请重试。';
      } finally {
        signingIn = false;
        paint();
      }
    };
    return button;
  }
  function addOrCancel() {
    if (!signingIn) return loginButton('添加账号', null);
    const button = H.el('button', 'quick-action', '取消登录');
    button.type = 'button';
    button.onclick = async () => {
      try {
        if (await window.agQuota.cancelLogin() && signingIn) {
          loginMessage = '正在取消 Google 登录。';
          paint();
        }
      } catch {}
    };
    return button;
  }
  const windows = [['5 小时', 'five', 'gemini-5h'], ['本周', 'week', 'gemini-weekly']];

  function quota(account, key, id) {
    const bucket = account?.gemini?.[key] ??
      account?.groups?.find(group => group.name === 'Gemini Models')?.buckets?.find(bucket => bucket.id === id);
    const value = bucket?.remaining ?? (typeof bucket?.remaining_fraction === 'number' ? Math.round(bucket.remaining_fraction * 100) : null);
    if (!Number.isFinite(value) || value < 0 || value > 100) return null;
    const resetAt = bucket.resetAt ?? Date.parse(bucket.reset_time);
    return { remaining: value, resetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : null };
  }

  function current() {
    return snapshot?.accounts?.find(account => account.isActive || account.available);
  }

  function miniWindows() {
    return windows.map(([, key, id]) => {
      const value = quota(current(), key, id);
      return !current()?.live || (value?.resetAt && value.resetAt <= Date.now()) ? null : value;
    });
  }

  function renderOverview(slot) {
    if (!slot) return;
    const title = H.el('div', 'quick-heading');
    title.append(window.providerHeading('antigravity', 'Antigravity'), addOrCancel());
    slot.replaceChildren(title);
    const accounts = snapshot?.accounts ?? [];
    for (let index = 0; index < Math.max(2, accounts.length); index++) {
      const account = accounts[index];
      const row = H.el('div', 'quick-account');
      const heading = H.el('div', 'quick-row');
      const name = H.el('strong', '', account?.label || '账号 ' + (index + 1) + ' · Pro');
      if (account?.identity) name.title = account.identity;
      heading.append(name);
      const active = account && account === current();
      const source = active ? '当前' : account ? '上次记录' : snapshot ? '待识别' : '读取中';
      heading.append(account?.loggedIn && !active ? loginButton('切换', index + 1) : H.el('span', 'quick-muted', source));
      const values = H.el('div', 'quick-values');
      for (const [label, key, id] of windows) {
        const value = quota(account, key, id);
        const expired = value?.resetAt && value.resetAt <= Date.now();
        values.append(window.renderQuickQuota(label, value, expired || (!account?.live && !!value)));
      }
      row.append(heading, values);
      slot.append(row);
    }


  }

  function renderManagement(slot) {
    if (!slot) return;
    const title = H.el('div', 'section-header');
    const button = H.el('button', 'quick-action', '刷新额度');
    button.type = 'button';
    button.onclick = () => refresh(true);
    const headerActions = H.el('div', 'section-actions');
    headerActions.append(addOrCancel(), button);
    title.append(H.el('strong', 'section-title', 'Antigravity 账号管理'), headerActions);
    const list = H.el('div', 'account-list');
    const accounts = snapshot?.accounts ?? [];
    for (let index = 0; index < Math.max(2, accounts.length); index++) {
      const account = accounts[index];
      const active = !!account?.isActive;
      const { row, actions } = window.managedAccountRow({ name: '账号 ' + (index + 1), plan: 'Pro', active });
      if (active) actions.append(H.el('span', 'tag', '当前账号'));
      else if (account?.loggedIn) actions.append(loginButton('切换', index + 1, 'btn-primary'));
      const usage = { week: quota(account, 'week', 'gemini-weekly'), five: quota(account, 'five', 'gemini-5h') };
      const expired = Object.values(usage).some(value => value?.resetAt && value.resetAt <= Date.now());
      const recorded = account?.seen ? '上次记录 · ' + H.formatDateShort(account.seen) : '待识别';
      row.append(window.managedQuotaLine(usage, account?.live && !expired ? null : recorded));
      if (active && usage.five?.resetAt > Date.now()) {
        row.append(H.el('div', 'stamp', '5 小时 · ' + H.formatQuotaWindow(usage.five).resetText));
      }
      list.append(row);
    }
    slot.replaceChildren(title, list);
  }

  function paint() {
    if (document.body.classList.contains('codex-only')) return;
    if (mode !== 'mini') window.setProviderNotice(loginMessage || snapshot?.error || '');
    renderManagement(document.querySelector('#antigravity-management'));

    renderOverview(document.querySelector('#agOverviewSlot'));
    const mini = document.querySelector('#geminiMini');
    if (mini) mini.replaceChildren(...window.renderMiniRow('Gemini', ...miniWindows()).childNodes);
  }

  function refresh(force) {
    if (pending) return pending;
    pending = (force ? window.agQuota.refresh() : window.agQuota.read())
      .then(result => { snapshot = result; })
      .catch(() => { if (snapshot) snapshot = { ...snapshot, accounts:snapshot.accounts.map(account => ({ ...account, isActive:false, available:false })) }; })
      .finally(() => { pending = null; paint(); });
    return pending;
  }

  window.agView = { refresh, renderOverview, renderManagement, miniWindows };
  refresh(false);
  setInterval(() => refresh(false), 30000);
})();
