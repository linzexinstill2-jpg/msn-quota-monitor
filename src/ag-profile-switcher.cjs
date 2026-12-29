'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { execFile, spawn } = require('node:child_process');
const { promisify } = require('node:util');

const run = promisify(execFile);

const DEFAULT_BASE_DIR = process.env.QUOTA_MONITOR_BASE_DIR || path.join(os.homedir(), '.msn-quota-monitor', 'profiles');
const PROGRAMS_DIR = path.join(process.env.LOCALAPPDATA || '', 'Programs');
const APPDATA_DIR = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const AGY_EXE = path.join(os.homedir(), '.gemini', 'bin', 'agy.exe');
const PY311 = path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Python', 'Python311', 'python.exe');
const PYTHON = fs.existsSync(PY311) ? PY311 : 'python';

const CLIENTS = {
  ide: {
    id: 'ide',
    label: 'Antigravity IDE',
    processName: 'Antigravity IDE.exe',
    executable: path.join(PROGRAMS_DIR, 'Antigravity IDE', 'Antigravity IDE.exe'),
    defaultUserDataDir: path.join(APPDATA_DIR, 'Antigravity IDE'),
    slot1FolderName: 'Antigravity IDE 账号 1'
  },
  desktop: {
    id: 'desktop',
    label: 'Antigravity 桌面版',
    processName: 'Antigravity.exe',
    executable: path.join(PROGRAMS_DIR, 'antigravity', 'Antigravity.exe'),
    defaultUserDataDir: path.join(APPDATA_DIR, 'Antigravity'),
    slot1FolderName: 'Antigravity 桌面版 账号 1'
  }
};

function availableClients() {
  return Object.values(CLIENTS).filter(c => fs.existsSync(c.executable));
}

function getClient(clientId = 'ide') {
  return CLIENTS[clientId] || CLIENTS.ide;
}

/**
 * Two single-window slots per client:
 * - slot 1 ("账号 1"): isolated `--user-data-dir` under baseDir
 * - slot 2 ("账号 2"): existing default `%APPDATA%\Antigravity IDE` (or `Antigravity`), preserving all user settings/extensions/history
 */
function getSlots(clientId = 'ide', baseDir = DEFAULT_BASE_DIR) {
  const client = getClient(clientId);
  return [
    {
      slot: 1,
      id: 'account-1',
      label: '账号 1',
      clientId: client.id,
      isDefaultProfile: false,
      userDataDir: path.join(baseDir, client.slot1FolderName)
    },
    {
      slot: 2,
      id: 'account-2',
      label: '账号 2',
      clientId: client.id,
      isDefaultProfile: true,
      userDataDir: client.defaultUserDataDir
    }
  ];
}

function resolveSlot(slotOrId, clientId = 'ide', baseDir = DEFAULT_BASE_DIR) {
  const slots = getSlots(clientId, baseDir);
  if (typeof slotOrId === 'number') return slots.find(s => s.slot === slotOrId) || null;
  const s = String(slotOrId || '').trim().toLowerCase();
  if (s === '1' || s === 'account-1' || s === '账号 1' || s === '账号1') return slots[0];
  if (s === '2' || s === 'account-2' || s === '账号 2' || s === '账号2') return slots[1];
  return null;
}

function normalizePathKey(p) {
  return path.resolve(p).replace(/\//g, '\\').toLowerCase();
}

async function readProfileSnapshots(dirs) {
  const script = fs.readFileSync(path.join(__dirname, 'ag-profile-read.py'), 'utf8').replace(/^\uFEFF/, '');
  const { stdout } = await run(PYTHON, ['-I', '-c', script, ...dirs], { windowsHide: true, timeout: 10000 });
  return JSON.parse(stdout.replace(/^\uFEFF/, ''));
}

/**
 * Lists root processes for the given client (`ide` or `desktop`) and classifies
 * whether each root process is running the isolated slot 1 profile or the default slot 2 profile.
 */
async function listClientRootProcesses(clientId = 'ide', baseDir = DEFAULT_BASE_DIR) {
  const client = getClient(clientId);
  const slots = getSlots(clientId, baseDir);
  const slot1Key = normalizePathKey(slots[0].userDataDir);
  const slot2Key = normalizePathKey(slots[1].userDataDir);

  const ps = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference='Stop'
$exe = $env:AG_CLIENT_EXE
$name = $env:AG_CLIENT_PROC
$procs = @(Get-CimInstance Win32_Process -Filter ("Name='" + $name + "'") | Where-Object {
  $_.ExecutablePath -eq $exe -and $_.CommandLine -notmatch '--type='
} | ForEach-Object {
  @{ pid=$_.ProcessId; cmd=$_.CommandLine }
})
$procs | ConvertTo-Json -Compress
`;
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
    env: { ...process.env, AG_CLIENT_EXE: client.executable, AG_CLIENT_PROC: client.processName },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10000
  });
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  const parsed = JSON.parse(trimmed);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.map(r => {
    const raw = String(r.cmd || '');
    const flag = raw.match(/(?:^|\s)--user-data-dir(?:=|\s+)(?:"([^"]+)"|([^\s]+))/i);
    const profileKey = flag ? normalizePathKey(flag[1] || flag[2]) : null;
    return {
      pid: r.pid,
      slot: profileKey === slot1Key ? 1 : !profileKey || profileKey === slot2Key ? 2 : null,
      cmd: r.cmd
    };
  });
}

/**
 * Gracefully closes running root windows for a client (or a specific slot only).
 * Uses WM_CLOSE (CloseMainWindow) on exact PIDs resolved by listClientRootProcesses —
 * NEVER force-kills unsaved user work and NEVER touches unrelated profiles.
 */
async function closeClientGracefully(clientId = 'ide', { onlySlot = null, baseDir = DEFAULT_BASE_DIR, timeoutMs = 15000 } = {}) {
  const client = getClient(clientId);
  const rows = await listClientRootProcesses(clientId, baseDir);
  const targetPids = rows
    .filter(r => (onlySlot ? r.slot === onlySlot : r.slot === 1 || r.slot === 2))
    .map(r => r.pid);

  if (!targetPids.length) {
    return { ok: true, status: 'NONE', closedPids: [] };
  }

  const ps = `
$ErrorActionPreference='SilentlyContinue'
$pids = @($env:AG_TARGET_PIDS.Split(',') | Where-Object { $_ } | ForEach-Object { [int]$_ })
foreach ($id in $pids) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.Path -eq $env:AG_CLIENT_EXE -and $p.MainWindowHandle -ne 0) {
    [void]$p.CloseMainWindow()
  }
}
$deadline = (Get-Date).AddMilliseconds([int]$env:AG_CLOSE_TIMEOUT)
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Milliseconds 400
  $alive = @($pids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
  if (-not $alive.Count) { Write-Output 'CLOSED'; exit 0 }
}
Write-Output 'TIMEOUT'
exit 2
`;
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      env: {
        ...process.env,
        AG_CLIENT_EXE: client.executable,
        AG_TARGET_PIDS: targetPids.join(','),
        AG_CLOSE_TIMEOUT: String(timeoutMs)
      },
      encoding: 'utf8',
      windowsHide: true,
      timeout: timeoutMs + 5000
    });
    return { ok: true, status: stdout.trim() || 'CLOSED', closedPids: targetPids };
  } catch {
    return {
      ok: false,
      status: 'CLOSE_TIMEOUT',
      targetPids,
      error: `请先保存并关闭正在运行的 ${client.label} 窗口后重试（不会强制结束未保存工作）。`
    };
  }
}

async function launchSlot(slotObj, { workspacePath } = {}) {
  const client = getClient(slotObj.clientId);
  if (!fs.existsSync(client.executable)) {
    throw new Error(`CLIENT_NOT_FOUND: ${client.executable}`);
  }
  const args = [];
  if (!slotObj.isDefaultProfile) {
    await fsp.mkdir(slotObj.userDataDir, { recursive: true });
    args.push('--user-data-dir', slotObj.userDataDir);
  }
  if (workspacePath && fs.existsSync(workspacePath)) {
    args.push(workspacePath);
  }
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(client.executable, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env
  });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.once('error', reject);
  });
  child.unref();
  return { pid: child.pid, clientId: client.id, slot: slotObj.slot, userDataDir: slotObj.userDataDir };
}

async function readCliGeminiUsage() {
  if (!fs.existsSync(AGY_EXE)) return { ok: false, error: 'AGY_CLI_NOT_FOUND' };
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ag-quota-check-'));
  const logFile = path.join(tmpDir, 'agy.log');
  try {
    const { stdout } = await run(AGY_EXE, ['--log-file', logFile, 'usage', '--json'], {
      windowsHide: true,
      timeout: 30000
    });
    const parsed = JSON.parse(stdout.replace(/^\uFEFF/, ''));
    const groups = parsed?.command?.data?.groups || [];
    const geminiGroup = groups.find(g => g.name === 'Gemini Models');
    const buckets = geminiGroup?.buckets || [];
    const extract = id => {
      const b = buckets.find(item => item.id === id);
      if (!b || !Number.isFinite(b.remaining_fraction) || b.remaining_fraction < 0 || b.remaining_fraction > 1) return null;
      const resetAt = Date.parse(b.reset_time);
      return {
        remaining: Math.round(b.remaining_fraction * 100),
        resetAt: Number.isFinite(resetAt) && resetAt > 0 ? resetAt : null,
        resetTime: b.reset_time || null
      };
    };
    const logText = await fsp.readFile(logFile, 'utf8').catch(() => '');
    const emails = [...new Set(
      Array.from(logText.matchAll(/applyAuthResult:\s*email=([^\s@,]+@[^\s@,]+)/gi), m => m[1].toLowerCase())
    )];
    const email = emails.length === 1 ? emails[0] : null;
    const key = email ? createHash('sha256').update(email).digest('hex') : null;
    const maskedEmail = email
      ? (() => {
          const [l, d] = email.split('@');
          return (l.length <= 2 ? (l[0] || '*') + '*' : l.slice(0, 2) + '***') + '@' + d;
        })()
      : null;
    return {
      ok: true,
      cliKey: key,
      cliMaskedEmail: maskedEmail,
      gemini: {
        five: extract('gemini-5h'),
        week: extract('gemini-weekly')
      },
      checkedAt: Date.now()
    };
  } catch (err) {
    return { ok: false, error: err.message || 'AGY_USAGE_FAILED' };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function getStatus({ clientId = 'ide', baseDir = DEFAULT_BASE_DIR, includeCliUsage = true } = {}) {
  const client = getClient(clientId);
  const slots = getSlots(clientId, baseDir);
  const dirs = slots.map(s => s.userDataDir);
  const [snapshots, running, cli] = await Promise.all([
    readProfileSnapshots(dirs),
    listClientRootProcesses(clientId, baseDir),
    includeCliUsage ? readCliGeminiUsage() : Promise.resolve(null)
  ]);

  const runningSlots = new Set(running.map(r => r.slot).filter(Boolean));
  const profiles = slots.map((slot, idx) => {
    const snap = snapshots[idx] || {};
    return {
      slot: slot.slot,
      id: slot.id,
      label: slot.label,
      clientId: client.id,
      isDefaultProfile: slot.isDefaultProfile,
      userDataDir: slot.userDataDir,
      exists: !!snap.exists,
      loggedIn: !!snap.loggedIn,
      hasAuthSync: !!snap.hasAuthSync,
      key: snap.key || null,
      maskedEmail: snap.maskedEmail || null,
      plan: snap.plan || null,
      modelsCount: Array.isArray(snap.models) ? snap.models.length : 0,
      running: runningSlots.has(slot.slot),
      cliMatchesProfile: Boolean(cli?.cliKey && snap.key && cli.cliKey === snap.key)
    };
  });

  const duplicateLogin =
    profiles[0].loggedIn &&
    profiles[1].loggedIn &&
    profiles[0].key &&
    profiles[0].key === profiles[1].key;

  return {
    ok: true,
    checkedAt: Date.now(),
    client: { id: client.id, label: client.label, executable: client.executable, installed: fs.existsSync(client.executable) },
    availableClients: availableClients().map(c => ({ id: c.id, label: c.label, executable: c.executable })),
    profiles,
    duplicateLogin,
    cliUsage: cli
  };
}

/**
 * Single-window profile switcher for Antigravity IDE or Antigravity Desktop.
 * Closes the currently running slot for that client cleanly, then launches ONLY the target slot.
 * Zero token copying/tampering — 100% official `--user-data-dir` isolation.
 */
async function switchTo(slotOrId, { clientId = 'ide', baseDir = DEFAULT_BASE_DIR, workspacePath, includeCliUsage = true } = {}) {
  const target = resolveSlot(slotOrId, clientId, baseDir);
  if (!target) return { ok: false, error: `INVALID_SLOT: ${slotOrId}` };
  const otherSlot = target.slot === 1 ? 2 : 1;

  // 1. Close the other slot cleanly so only ONE client window runs
  const closed = await closeClientGracefully(clientId, { onlySlot: otherSlot, baseDir });
  if (!closed.ok) {
    return { ok: false, stage: 'close_other', clientId, target: target.id, error: closed.error };
  }

  // 2. Launch target slot if not already running
  const runningNow = await listClientRootProcesses(clientId, baseDir);
  const alreadyRunning = runningNow.some(r => r.slot === target.slot);
  let launchInfo = null;
  if (!alreadyRunning) {
    launchInfo = await launchSlot(target, { workspacePath });
    await new Promise(r => setTimeout(r, 3000));
  }

  const status = await getStatus({ clientId, baseDir, includeCliUsage });
  const targetProfile = status.profiles.find(p => p.slot === target.slot);
  return {
    ok: Boolean(targetProfile?.running),
    stage: 'switched',
    clientId,
    target: target.id,
    alreadyRunning,
    launched: Boolean(launchInfo),
    profile: targetProfile,
    cliUsage: status.cliUsage,
    duplicateLogin: status.duplicateLogin
  };
}

module.exports = {
  DEFAULT_BASE_DIR,
  CLIENTS,
  availableClients,
  getSlots,
  getStatus,
  switchTo,
  closeClientGracefully,
  launchSlot,
  readCliGeminiUsage
};

if (require.main === module) {
  const [, , cmd, arg1, arg2] = process.argv;
  const clientId = arg2 === 'desktop' ? 'desktop' : 'ide';
  (async () => {
    if (cmd === 'status') {
      const cid = arg1 === 'desktop' ? 'desktop' : 'ide';
      console.log(JSON.stringify(await getStatus({ clientId: cid }), null, 2));
    } else if (cmd === 'switch') {
      console.log(JSON.stringify(await switchTo(arg1, { clientId }), null, 2));
    } else if (cmd === 'close') {
      const slot = resolveSlot(arg1, clientId);
      console.log(JSON.stringify(await closeClientGracefully(clientId, { onlySlot: slot?.slot || null }), null, 2));
    } else {
      console.log('Usage: node ag-profile-switcher.cjs <status [ide|desktop] | switch <1|2> [ide|desktop] | close <1|2> [ide|desktop]>');
      process.exit(1);
    }
  })().catch(err => {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  });
}
