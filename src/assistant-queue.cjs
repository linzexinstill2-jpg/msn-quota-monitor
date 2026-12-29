'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');

/**
 * Optional external reminder hook.
 * Set QUOTA_REMINDER_HOOK to a Python script path (and optional QUOTA_REMINDER_PYTHON)
 * to forward quota-reset events JSON over stdin to your own notification bot/webhook.
 * When unset, events are accepted cleanly without sending external traffic.
 */
function enqueueAssistant(event) {
  const helper = process.env.QUOTA_REMINDER_HOOK;
  if (!helper || !fs.existsSync(helper)) {
    return Promise.resolve({ accepted: true, localOnly: true });
  }
  const py = process.env.QUOTA_REMINDER_PYTHON || 'python';
  return new Promise((resolve, reject) => {
    const p = spawn(py, [helper], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => { p.kill(); reject(Error('REMINDER_QUEUE_TIMEOUT')); }, 15000);
    p.on('error', e => { clearTimeout(timer); reject(e); });
    p.stdout.on('data', b => { out += b; if (out.length > 16384) p.kill(); });
    p.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(Error('REMINDER_QUEUE_FAILED'));
      try { resolve(JSON.parse(out)); } catch { reject(Error('REMINDER_QUEUE_INVALID_RESPONSE')); }
    });
    p.stdin.on('error', () => {});
    p.stdin.end(JSON.stringify(event));
  });
}

module.exports = { enqueueAssistant };
