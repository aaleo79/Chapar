/**
 * ابزار خط فرمان بررسی و اتصال تلگرام برای «چاپار»
 * - npm run telegram:check  → بررسی زنده‌ی دسترسی و ساختار هر ۱۰ کانال عمومی
 * - npm run telegram:setup  → اتصال و بررسی وب‌هوک بات (نیازمند BOT_TOKEN و WEBHOOK_SECRET در .dev.vars یا env)
 */

import fs from 'node:fs';
import path from 'node:path';
import { CHANNELS } from '../src/config.js';
import { fetchChannelMessages, getTelegramWebhookInfo, setupTelegramWebhook } from '../src/telegram.js';

function loadDevVars() {
  const envPath = path.resolve(process.cwd(), '.dev.vars');
  if (!fs.existsSync(envPath)) return {};
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  const result = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    result[key] = val;
  }
  return result;
}

const mode = process.argv[2] || 'check';

if (mode === 'check') {
  let okCount = 0;
  for (const ch of CHANNELS) {
    try {
      const { channelTitle, messages } = await fetchChannelMessages(ch.handle);
      const last = messages[messages.length - 1];
      okCount += 1;
      console.log(
        `${ch.approved ? '[ACTIVE] ' : '[PENDING]'} @${ch.handle} — ${channelTitle} | ${messages.length} msgs | last: ${last ? last.publishedAt.slice(0, 10) : '-'}`
      );
    } catch (err) {
      console.error(`${ch.approved ? '[ACTIVE] ' : '[PENDING]'} @${ch.handle} — ERROR: ${err.message}`);
    }
  }
  console.log(`\nResult: ${okCount}/${CHANNELS.length} channels reachable.`);
  process.exit(okCount === CHANNELS.length ? 0 : 1);
}

if (mode === 'setup') {
  const fileVars = loadDevVars();
  const env = {
    BOT_TOKEN: process.env.BOT_TOKEN || fileVars.BOT_TOKEN || '',
    WEBHOOK_SECRET: process.env.WEBHOOK_SECRET || fileVars.WEBHOOK_SECRET || '',
    SITE_URL: process.env.SITE_URL || fileVars.SITE_URL || 'https://chapar.ali-hasani1975.workers.dev',
  };

  if (!env.BOT_TOKEN || env.BOT_TOKEN.includes('REPLACE')) {
    console.error('Missing BOT_TOKEN. Set it in .dev.vars or environment variables first.');
    process.exit(1);
  }
  if (!env.WEBHOOK_SECRET || env.WEBHOOK_SECRET.includes('REPLACE')) {
    console.error('Missing WEBHOOK_SECRET. Set it in .dev.vars or environment variables first.');
    process.exit(1);
  }

  const setRes = await setupTelegramWebhook(env, env.SITE_URL);
  console.log('setWebhook:', JSON.stringify(setRes));
  const infoRes = await getTelegramWebhookInfo(env);
  console.log('getWebhookInfo:', JSON.stringify(infoRes));
  process.exit(setRes?.ok ? 0 : 1);
}

console.error(`Unknown mode: ${mode}. Use "check" or "setup".`);
process.exit(1);
