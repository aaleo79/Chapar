/**
 * توابع کمکی: امنیت، تاریخ شمسی، شمارگان فارسی، پاک‌سازی متن و دسته‌بندی پشتیبان
 */

import { AD_FALLBACK_PATTERNS, CATEGORIES, CATEGORY_MAP, SITE_META } from './config.js';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toPersianDigits(input) {
  return String(input ?? '').replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function logInfo(event, data = {}) {
  console.log(JSON.stringify({ level: 'info', event, ts: new Date().toISOString(), ...data }));
}

export function logError(event, error, data = {}) {
  console.error(
    JSON.stringify({
      level: 'error',
      event,
      ts: new Date().toISOString(),
      error: error instanceof Error ? error.message : String(error),
      ...data,
    })
  );
}

/**
 * مقایسه‌ی امن و ثابت‌زمانِ رمزها با SHA-256 + crypto.subtle.timingSafeEqual
 */
export async function verifySecret(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || !expected.length) {
    return false;
  }
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
  }
  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function htmlToCleanText(html) {
  if (!html) return '';
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return normalizeWhitespace(decodeHtmlEntities(withBreaks));
}

export function normalizeWhitespace(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function normalizeHandle(handle) {
  return String(handle ?? '')
    .trim()
    .replace(/^@+/, '')
    .replace(/^https?:\/\/t\.me\/s\//i, '')
    .replace(/^https?:\/\/t\.me\//i, '')
    .split(/[/?#]/)[0]
    .trim();
}

export function estimateReadingMinutes(text) {
  const words = String(text ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.max(1, Math.round(words / 185));
}

export function buildExcerpt(text, maxLength = 220) {
  const clean = normalizeWhitespace(text).replace(/\n+/g, ' ');
  if (clean.length <= maxLength) return clean;
  const slice = clean.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.65 ? slice.slice(0, lastSpace) : slice).trim()}…`;
}

export function deriveFallbackHeadline(text, maxLength = 76) {
  const lines = normalizeWhitespace(text)
    .split('\n')
    .map((line) =>
      line
        .replace(/^[\p{Extended_Pictographic}\uFE0F\u200D#•\-\*«»\s]+/gu, '')
        .trim()
    )
    .filter((line) => line.length >= 10 && !line.startsWith('@') && !line.startsWith('http'));

  const candidate = (lines[0] || normalizeWhitespace(text)).replace(/\s+/g, ' ').trim();
  if (!candidate) return 'یادداشت تازه';
  // اگر جمله‌ی اول کوتاه و مناسب بود، همان را بردار
  const sentenceMatch = candidate.match(/^[^.!؟\n]{12,82}[.!؟]?/);
  const base = sentenceMatch ? sentenceMatch[0].replace(/[.!]$/, '').trim() : candidate;
  if (base.length <= maxLength) return base;
  const sliced = base.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxLength * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

/**
 * دسته‌بندی کلیدواژه‌ای با مرز کلمهٔ فارسی (جلوگیری از مچ شدن «استان» داخل «داستان» یا «آب» داخل «جواب»)
 */
function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForMatch(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ');
}

export function categorizeByKeywords(text) {
  const haystack = normalizeForMatch(text);
  let bestId = 'notes';
  let bestScore = 0;

  for (const cat of CATEGORIES) {
    if (!cat.keywords.length) continue;
    let score = 0;
    for (const kw of cat.keywords) {
      const normalizedKw = normalizeForMatch(kw);
      const boundary = new RegExp(
        `(?:^|[\\s.,،؛:!?؟«»()\\[\\]{}\\-–—_/\\\\|#])(${escapeRegex(normalizedKw)})(?:ها|های|هایش|ان|ی|م|ت|ش|مان|تان|شان)?(?=[\\s.,،؛:!?؟«»()\\[\\]{}\\-–—_/\\\\|]|$)`,
        'u'
      );
      if (boundary.test(haystack)) {
        score += normalizedKw.includes(' ') ? 2 : 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = cat.id;
    }
  }

  return bestId;
}

export function isObviousAd(text) {
  const sample = String(text ?? '');
  return AD_FALLBACK_PATTERNS.some((pattern) => pattern.test(sample));
}

export function extractHashtags(text, max = 3) {
  const matches = String(text ?? '').match(/#([\u0600-\u06FF\w_]{2,24})/g) || [];
  const seen = new Set();
  const tags = [];
  for (const raw of matches) {
    const clean = raw.slice(1).replace(/_/g, ' ').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    tags.push(clean);
    if (tags.length >= max) break;
  }
  return tags;
}

export function sanitizeCategory(categoryId) {
  const id = String(categoryId ?? '').trim().toLowerCase();
  return CATEGORY_MAP.has(id) ? id : 'notes';
}

/**
 * تاریخ روز در منطقه زمانی تهران به فرمت YYYY-MM-DD (برای گروه‌بندی «نوشته‌های امروز» و آرشیو)
 */
export function getTehranDateKey(isoDate, timezone = SITE_META.timezone) {
  const date = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function formatJalaliDate(isoDate, options = {}, timezone = SITE_META.timezone) {
  const date = isoDate instanceof Date ? isoDate : new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      timeZone: timezone,
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...options,
    }).format(date);
  } catch {
    return date.toLocaleDateString('fa-IR');
  }
}

export function jsonResponse(data, { status = 200, cacheControl = 'no-store', headers = {} } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
