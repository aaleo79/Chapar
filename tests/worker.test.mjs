import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { parseTelegramChannelHtml } from '../src/telegram.js';
import { categorizeByKeywords, isObviousAd, verifySecret } from '../src/utils.js';
import { normalizePost } from '../src/storage.js';
import { PREVIEW_SEED_POSTS } from '../src/seed.js';
import { KV_KEYS } from '../src/config.js';

function createTestEnv(initialKv = {}) {
  const map = new Map(Object.entries(initialKv));
  return {
    POSTS: {
      async get(key) {
        return map.has(key) ? map.get(key) : null;
      },
      async put(key, val) {
        map.set(key, String(val));
      },
    },
    ASSETS: {
      async fetch() {
        return new Response('<html>chapar</html>', { headers: { 'Content-Type': 'text/html' } });
      },
    },
    AI: null,
    WEBHOOK_SECRET: 'test-secret-123',
    SITE_URL: 'https://chapar.ali-hasani1975.workers.dev',
    BOT_USERNAME: 'chaparnews_bot',
    TIMEZONE: 'Asia/Tehran',
  };
}

test('parseTelegramChannelHtml extracts text and skips short/service messages', () => {
  const sampleHtml = `
    <div class="tgme_channel_info_header_title"><span>هما همبستگی ما</span></div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message" data-post="Homa_hambastegima/10">
        <div class="tgme_widget_message_text js-message_text">این یک متن کامل درباره گفت‌وگو و همدلی میان مردم خراسان است.</div>
        <time datetime="2026-12-29T10:00:00+00:00"></time>
      </div>
    </div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message service_message" data-post="Homa_hambastegima/11">
        <div class="tgme_widget_message_text js-message_text">Pinned message with long enough text here</div>
      </div>
    </div>
    <div class="tgme_widget_message_wrap js-widget_message_wrap">
      <div class="tgme_widget_message" data-post="Homa_hambastegima/12">
        <div class="tgme_widget_message_text js-message_text">سلام!</div>
      </div>
    </div>
  `;

  const parsed = parseTelegramChannelHtml(sampleHtml, 'Homa_hambastegima');
  assert.equal(parsed.channelTitle, 'هما همبستگی ما');
  assert.equal(parsed.messages.length, 1);
  assert.equal(parsed.messages[0].msgId, 10);
  assert.equal(parsed.messages[0].url, 'https://t.me/Homa_hambastegima/10');
});

test('categorizeByKeywords and isObviousAd handle Persian content accurately', () => {
  assert.equal(categorizeByKeywords('مشکلات ترافیک مشهد و پروژه‌های شهرداری خراسان'), 'khorasan');
  assert.equal(categorizeByKeywords('تأثیر تورم و نرخ دلار بر معیشت کارگر و تولید'), 'economy');
  assert.equal(categorizeByKeywords('شعر فردوسی و خیام در تاریخ ادب فارسی'), 'culture');
  // مرز کلمه: «داستان» نباید «استان» (خراسان) تشخیص داده شود
  assert.equal(categorizeByKeywords('داستان کوتاه مون بلان را سال ۹۱ نوشتم'), 'culture');
  // مرز کلمه: «جواب» نباید «آب» (دانش و محیط زیست) تشخیص داده شود
  assert.equal(categorizeByKeywords('در جواب این پرسش کوتاه فقط یادداشت می‌نویسم'), 'notes');
  // سیاست: کودتا / ارتشیان / جنگ
  assert.equal(categorizeByKeywords('کودتای ایران‌گرایانه؛ آخرین گزینه پیش از جنگی ویرانگر؟'), 'politics');
  assert.equal(isObviousAd('رزرو تبلیغات پذیرفته می‌شود با کد تخفیف: 20'), true);
  assert.equal(isObviousAd('یادداشتی درباره همبستگی اجتماعی و گفت‌وگوی مدنی'), false);
});

test('verifySecret compares tokens safely', async () => {
  assert.equal(await verifySecret('test-secret-123', 'test-secret-123'), true);
  assert.equal(await verifySecret('wrong', 'test-secret-123'), false);
  assert.equal(await verifySecret('', 'test-secret-123'), false);
});

test('normalizePost migrates legacy v1 posts cleanly', () => {
  const legacy = {
    channel: '@Homa_hambastegima',
    msgId: 99,
    text: 'یادداشتی درباره گفت‌وگو و توسعه محلی در نیشابور و خراسان.',
    date: '2026-12-28T08:00:00Z',
    likes: 5,
  };
  const norm = normalizePost(legacy);
  assert.equal(norm.channel, 'Homa_hambastegima');
  assert.equal(norm.id, 'Homa_hambastegima_99');
  assert.equal(norm.category, 'khorasan');
  assert.equal(norm.likesSeed, 5);
  assert.ok(norm.headline.length > 5);
});

test('Worker API routes: /api/posts, /api/like, /rss.xml, and auth protection', async () => {
  const env = createTestEnv({
    [KV_KEYS.POSTS]: JSON.stringify(PREVIEW_SEED_POSTS),
    [KV_KEYS.LIKES]: JSON.stringify({ [PREVIEW_SEED_POSTS[0].id]: 10 }),
  });

  // 1. Health
  const healthRes = await worker.fetch(new Request('https://example.com/health'), env);
  assert.equal(healthRes.status, 200);
  const health = await healthRes.json();
  assert.equal(health.ok, true);

  // 2. Posts API
  const postsRes = await worker.fetch(new Request('https://example.com/api/posts'), env);
  assert.equal(postsRes.status, 200);
  const data = await postsRes.json();
  assert.equal(data.ok, true);
  assert.equal(data.posts.length, PREVIEW_SEED_POSTS.length);
  assert.equal(data.meta.channels.length, 10);
  assert.equal(data.meta.issue.approvedChannelsCount, 8);
  assert.equal(data.meta.issue.pendingChannelsCount, 2);

  // 3. Like API
  const likeRes = await worker.fetch(
    new Request('https://example.com/api/like', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId: PREVIEW_SEED_POSTS[0].id, delta: 1 }),
    }),
    env
  );
  assert.equal(likeRes.status, 200);
  const likeData = await likeRes.json();
  assert.equal(likeData.likes, 11);

  // 4. RSS Feed
  const rssRes = await worker.fetch(new Request('https://example.com/rss.xml'), env);
  assert.equal(rssRes.status, 200);
  const rssText = await rssRes.text();
  assert.match(rssText, /<rss version="2.0"/);
  assert.match(rssText, /چاپار/);

  // 5. Protected endpoints reject missing key
  const unauthRun = await worker.fetch(new Request('https://example.com/run'), env);
  assert.equal(unauthRun.status, 401);
  const unauthSetup = await worker.fetch(new Request('https://example.com/setup'), env);
  assert.equal(unauthSetup.status, 401);

  // 6. Admin channel approval override works without redeploy
  const approveRes = await worker.fetch(
    new Request('https://example.com/api/admin/channels?key=test-secret-123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'upsert', handle: 'faraayad_ir', approved: true }),
    }),
    env
  );
  assert.equal(approveRes.status, 200);
  const metaAfter = await (await worker.fetch(new Request('https://example.com/api/meta'), env)).json();
  assert.equal(metaAfter.meta.issue.approvedChannelsCount, 9);
  assert.equal(metaAfter.meta.issue.pendingChannelsCount, 1);

  // 7. Admin can add and delete a custom channel
  const addRes = await worker.fetch(
    new Request('https://example.com/api/admin/channels?key=test-secret-123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add',
        handle: 'new_test_channel',
        displayName: 'کانال آزمایشی',
        bio: 'معرفی کوتاه',
        approved: true,
      }),
    }),
    env
  );
  assert.equal(addRes.status, 200);
  const metaWithNew = await (await worker.fetch(new Request('https://example.com/api/meta'), env)).json();
  assert.equal(metaWithNew.meta.channels.length, 11);
  assert.equal(metaWithNew.meta.issue.approvedChannelsCount, 10);

  const delRes = await worker.fetch(
    new Request('https://example.com/api/admin/channels?key=test-secret-123', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'delete', handle: 'new_test_channel' }),
    }),
    env
  );
  assert.equal(delRes.status, 200);
  const metaAfterDel = await (await worker.fetch(new Request('https://example.com/api/meta'), env)).json();
  assert.equal(metaAfterDel.meta.channels.length, 10);
});
