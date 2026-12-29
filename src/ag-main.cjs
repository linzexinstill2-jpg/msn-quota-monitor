'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { availableClients, getStatus, readCliGeminiUsage } = require('./ag-profile-switcher.cjs');
const { restartClient } = require('./ag-lifecycle.cjs');
const run = promisify(execFile);
const agy = path.join(os.homedir(), '.gemini', 'bin', 'agy.exe');

module.exports = function register(ipc, app, dialog, BrowserWindow) {
  const data = app.getPath('userData');
  const saved = path.join(data, 'gemini-accounts.json');
  const bindingsFile = path.join(data, 'antigravity-ide-bindings.json');
  let cache = [];
  let bindings = {};
  let pending;
  let busy = false;
  let loginController;
  let result;
  let checkedAt = 0;

  async function readFiles() {
    if (!cache.length) {
      try {
        const rows = JSON.parse(await fs.readFile(saved, 'utf8'));
        if (Array.isArray(rows)) cache = rows;
      } catch {}
    }
    if (!Object.keys(bindings).length) {
      try { bindings = JSON.parse(await fs.readFile(bindingsFile, 'utf8')); } catch {}
    }
  }

  async function snapshot(cli) {
    const activeSlot = [1, 2].find(slot => cli?.ok && cli.cliKey && cli.cliKey === bindings[slot]);
    const live = !!(activeSlot && (cli.gemini?.five || cli.gemini?.week));
    if (live) {
      const row = { key:cli.cliKey, gemini:cli.gemini, seen:cli.checkedAt };
      const index = cache.findIndex(entry => entry.key === row.key);
      if (index === -1) cache.push(row);
      else cache[index] = row;
      await fs.writeFile(saved + '.tmp', JSON.stringify(cache));
      await fs.rename(saved + '.tmp', saved);
    }
    result = {
      accounts:[1, 2].map(slot => {
        const key = bindings[slot];
        const entry = key && cache.find(row => row.key === key);
        return {
          slot, label:'账号 ' + slot + ' · Pro',
          identity:'账号 ' + slot,
          isActive:slot === activeSlot, loggedIn:!!key, live:live && slot === activeSlot,
          gemini:entry?.gemini, seen:entry?.seen
        };
      }),
      error:!cli?.ok ? 'Gemini 实时额度暂未读到，显示上次记录。' : !activeSlot ? '当前 Google 登录尚未关联到面板中的账号。' : null
    };
    checkedAt = Date.now();
    return result;
  }

  function refresh() {
    if (!pending) pending = (async () => {
      await readFiles();
      return snapshot(await readCliGeminiUsage());
    })().catch(() => {
      checkedAt = Date.now();
      return { accounts:(result?.accounts || []).map(a=>({...a,live:false})),error:'Gemini 实时额度暂未读到。' };
    }).finally(() => { pending = null; });
    return pending;
  }
  function current() { return result ?? { accounts:[] }; }
  ipc.handle('antigravity-quota', () => busy || Date.now() - checkedAt < 25000 ? current() : refresh());
  ipc.handle('antigravity-quota-refresh', () => busy ? current() : refresh());
  ipc.handle('antigravity-login-cancel', () => {
    if (!loginController || loginController.signal.aborted) return false;
    loginController.abort();
    return true;
  });

  ipc.handle('antigravity-login', async (event, slot) => {
    if (busy) return { snapshot:current(), message:'已有 Antigravity 切换正在进行。' };
    if (slot !== null && slot !== 1 && slot !== 2) return { snapshot:current(), message:'账号编号无效。' };
    busy = true;
    try {
      if (pending) await pending;
      await readFiles();
      const target = slot ?? [1, 2].find(index => !bindings[index]);
      if (!target) return { snapshot:current(), message:'两个账号已登记。要换号，请使用账号旁边的「切换」。' };
      if (slot && !bindings[slot]) return { snapshot:current(), message:'请先添加这个 Google 账号。' };
      const clients = availableClients();
      if (!clients.length) return { snapshot:current(), message:'没有找到 Antigravity 客户端。' };
      const options = {
        type:'question', title:'Antigravity Google 登录',
        message:(slot ? '切到账号 ' + slot : '添加账号 ' + target) + '，使用哪个客户端？',
        detail:'请先保存工作。选好客户端后，在 Google 页面选择' + (slot ? '账号 ' + slot + ' 对应的账号。' : '要添加的账号。') + '核对身份后才会重启客户端。',
        buttons:[...clients.map(client=>client.label),'取消'],
        defaultId:0,cancelId:clients.length
      };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const {response} = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
      const client = clients[response];
      if (!client) return { snapshot:current() };
      loginController = new AbortController();
      try {
        await run(agy, ['acp','--login'], {windowsHide:true,timeout:120000,signal:loginController.signal});
      } catch {
        return { snapshot:current(), message:loginController.signal.aborted ? '已取消 Google 登录。' : 'Google 登录未完成或已超时，客户端未重启。' };
      } finally {
        loginController = null;
      }
      const cli = await readCliGeminiUsage();
      if (!cli.ok || !cli.cliKey) return { snapshot:current(), message:'登录后未能核对 Google 账号，客户端未重启。' };
      if (slot && cli.cliKey !== bindings[slot]) {
        const actual = [1, 2].find(index=>bindings[index] === cli.cliKey);
        return { snapshot:await snapshot(cli), message:actual ? '浏览器选中了账号 ' + actual + '。请重新选择账号 ' + slot + '。' : '浏览器选中的 Google 账号与目标不符，客户端未重启。' };
      }
      if (!slot) {
        if (Object.values(bindings).includes(cli.cliKey)) return { snapshot:await snapshot(cli), message:'这个账号已经登记。' };
        bindings[target] = cli.cliKey;
        await fs.writeFile(bindingsFile + '.tmp', JSON.stringify(bindings));
        await fs.rename(bindingsFile + '.tmp', bindingsFile);
      }
      const fresh = await snapshot(cli);
      try { await restartClient(client); }
      catch { return { snapshot:fresh, message:'Google 登录已核对为账号 ' + target + '。请保存并关闭 ' + client.label + '，再重新打开。' }; }
      for (let attempt=0; attempt<4; attempt++) {
        await new Promise(resolve=>setTimeout(resolve,1800));
        const status = await getStatus({clientId:client.id,includeCliUsage:false}).catch(()=>null);
        const running = status?.profiles.filter(profile=>profile.running) ?? [];
        if (running.length === 1 && running[0].loggedIn && running[0].key === cli.cliKey) {
          return { snapshot:fresh,message:client.label + ' 已重启，已核对为账号 ' + target + '。' };
        }
      }
      return { snapshot:fresh, message:'Google 登录已核对为账号 ' + target + '，已启动 ' + client.label + '，客户端身份仍待确认。' };
    } catch {
      return { snapshot:current(), message:'Antigravity 登录未完成，请重试。' };
    } finally {
      busy = false;
    }
  });
};
