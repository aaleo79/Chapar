/* ==========================================================================
   چاپار — وب‌اپ موبایل روزنامه‌ی قدیمی (Mobile-Only UX)
   ========================================================================== */

const STORAGE_KEYS = {
  theme: 'chapar_theme_v2',
  fontSize: 'chapar_reader_font_v2',
  likes: 'chapar_liked_ids_v2',
  bookmarks: 'chapar_bookmarks_v2',
  savedPostsCache: 'chapar_saved_posts_cache_v2',
  adminKey: 'chapar_admin_key_v1',
};

const THEMES = ['aged', 'ivory', 'ink'];
const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

const state = {
  posts: [],
  meta: null,
  view: 'feed',
  profileHandle: '',
  profileCategory: 'all',
  adminOpen: false,
  adminKey: (() => {
    try {
      return sessionStorage.getItem(STORAGE_KEYS.adminKey) || '';
    } catch {
      return '';
    }
  })(),
  adminBusy: false,
  filters: {
    category: 'all',
    channel: 'all',
    sort: 'newest',
    q: '',
  },
  favoritesTab: 'bookmarks',
  feedLimit: 12,
  likedIds: new Set(loadJson(STORAGE_KEYS.likes, [])),
  bookmarkedIds: new Set(loadJson(STORAGE_KEYS.bookmarks, [])),
  savedPostsCache: loadJson(STORAGE_KEYS.savedPostsCache, {}),
  readerPostId: null,
  readerList: [],
  readerFontSize: Number(localStorage.getItem(STORAGE_KEYS.fontSize) || 1.05),
  toastTimer: null,
  touchStartX: 0,
  touchStartY: 0,
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

function faDigits(input) {
  return String(input ?? '')
    .replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)])
    .replace(/[٠-٩]/g, (d) => PERSIAN_DIGITS[ARABIC_DIGITS.indexOf(d)]);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function safeUrl(url) {
  if (!url) return '';
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : '';
  } catch {
    return '';
  }
}

function getTimezone() {
  return state.meta?.site?.timezone || 'Asia/Tehran';
}

function formatJalali(iso, options = {}) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return faDigits(
      new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-arabext', {
        timeZone: getTimezone(),
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        ...options,
      }).format(date)
    );
  } catch {
    return faDigits(date.toLocaleDateString('fa-IR'));
  }
}

function formatRelativeTime(iso) {
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(diffSec) || diffSec < 0) return 'هم‌اکنون';
  if (diffSec < 60) return 'لحظاتی پیش';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${faDigits(mins)} دقیقه پیش`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${faDigits(hours)} ساعت پیش`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'دیروز';
  if (days < 7) return `${faDigits(days)} روز پیش`;
  return formatJalali(iso, { day: 'numeric', month: 'long' });
}

function getTehranHour(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 12;
  const h = new Intl.DateTimeFormat('en-US', {
    timeZone: getTimezone(),
    hour: 'numeric',
    hour12: false,
  }).format(date);
  return Number(h) % 24;
}

function getCategory(id) {
  return (
    state.meta?.categories?.find((c) => c.id === id) || {
      id: id || 'notes',
      label: 'یادداشت',
      shortLabel: 'یادداشت',
      ink: '#5b4c3a',
      total: 0,
    }
  );
}

function getAllKnownPosts() {
  const map = new Map();
  for (const p of Object.values(state.savedPostsCache || {})) {
    if (p?.id) map.set(p.id, p);
  }
  for (const p of state.posts) {
    if (p?.id) map.set(p.id, p);
  }
  return [...map.values()];
}

function findPost(id) {
  return state.posts.find((p) => p.id === id) || state.savedPostsCache[id] || null;
}

function cachePostIfSaved(post) {
  if (!post?.id) return;
  if (state.likedIds.has(post.id) || state.bookmarkedIds.has(post.id)) {
    state.savedPostsCache[post.id] = post;
    saveJson(STORAGE_KEYS.savedPostsCache, state.savedPostsCache);
  }
}

function showToast(message) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.hidden = false;
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2000);
}

function applyTheme(theme) {
  const valid = THEMES.includes(theme) ? theme : 'aged';
  document.documentElement.setAttribute('data-theme', valid);
  localStorage.setItem(STORAGE_KEYS.theme, valid);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', valid === 'ink' ? '#191511' : valid === 'ivory' ? '#faf7f0' : '#f3ead6');
  }
  const btn = document.getElementById('theme-cycle-btn');
  if (btn) {
    btn.textContent = valid === 'ink' ? '☀' : valid === 'ivory' ? '☾' : '◐';
    btn.title = valid === 'ink' ? 'کاغذ کهنه' : valid === 'ivory' ? 'جوهر شب' : 'کاغذ روشن';
  }
}

function cycleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') || 'aged';
  const next = THEMES[(THEMES.indexOf(cur) + 1) % THEMES.length];
  applyTheme(next);
  const labels = { aged: 'کاغذ کهنه', ivory: 'کاغذ روشن', ink: 'جوهر شب' };
  showToast(labels[next]);
}

function applyReaderFontSize(size) {
  const clamped = Math.min(1.46, Math.max(0.88, Number(size.toFixed(2))));
  state.readerFontSize = clamped;
  document.documentElement.style.setProperty('--reader-font-size', `${clamped}rem`);
  localStorage.setItem(STORAGE_KEYS.fontSize, String(clamped));
}

function toggleSearchDrawer(forceOpen) {
  const drawer = document.getElementById('search-drawer');
  const btn = document.getElementById('search-toggle-btn');
  const open = typeof forceOpen === 'boolean' ? forceOpen : drawer.hidden;
  drawer.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open) {
    document.getElementById('global-search-input')?.focus();
  }
}

async function loadData({ silent = false } = {}) {
  const loadingEl = document.getElementById('loading-state');
  const errorEl = document.getElementById('error-state');
  const rootEl = document.getElementById('view-root');

  if (!silent && !state.posts.length) {
    loadingEl.hidden = false;
    errorEl.hidden = true;
    rootEl.innerHTML = '';
  }

  try {
    const res = await fetch('/api/posts?limit=200', { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.ok) throw new Error('پاسخ نامعتبر');

    state.posts = Array.isArray(data.posts) ? data.posts : [];
    state.meta = data.meta || null;

    loadingEl.hidden = true;
    errorEl.hidden = true;
    updateChrome();
    renderCurrentView();

    if (silent) showToast('به‌روزرسانی شد');

    const postParam = new URLSearchParams(window.location.search).get('post');
    if (postParam && !state.readerPostId && findPost(postParam)) {
      openReader(postParam, state.posts);
    }
  } catch (err) {
    loadingEl.hidden = true;
    if (!state.posts.length) {
      errorEl.hidden = false;
      document.getElementById('error-message').textContent = err.message;
    } else {
      showToast('به‌روزرسانی انجام نشد');
    }
  }
}

function updateChrome() {
  document.getElementById('meta-jalali-date').textContent = formatJalali(new Date(), {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  if (!state.meta) return;

  document.getElementById('demo-pill').hidden = !state.meta.demoMode;
  document.getElementById('masthead-issue').textContent = faDigits(state.meta.issue.number);

  const todayBadge = document.getElementById('badge-today');
  todayBadge.textContent = faDigits(state.meta.issue.todayCount);
  todayBadge.hidden = state.meta.issue.todayCount === 0;

  const favCount = new Set([...state.bookmarkedIds, ...state.likedIds]).size;
  const favBadge = document.getElementById('badge-favorites');
  favBadge.textContent = faDigits(favCount);
  favBadge.hidden = favCount === 0;
}

function updateNavActiveState() {
  const navView = state.view === 'profile' ? 'channels' : state.view;
  document.querySelectorAll('.bnav-btn').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.view === navView);
  });
}

function openProfile(handle) {
  if (!handle) return;
  if (state.readerPostId) closeReader();
  state.profileHandle = handle;
  state.profileCategory = 'all';
  state.view = 'profile';
  history.replaceState(null, '', `#profile/${encodeURIComponent(handle)}`);
  updateNavActiveState();
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function switchView(view, { resetFilters = false } = {}) {
  state.view = view;
  if (resetFilters) {
    state.filters = { category: 'all', channel: 'all', sort: 'newest', q: '' };
    const input = document.getElementById('global-search-input');
    if (input) input.value = '';
    toggleSearchDrawer(false);
  }
  state.feedLimit = 12;
  history.replaceState(null, '', view === 'feed' ? window.location.pathname : `#${view}`);
  updateNavActiveState();
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderArticleCard(post) {
  const cat = getCategory(post.category);
  const isLiked = state.likedIds.has(post.id);
  const isBookmarked = state.bookmarkedIds.has(post.id);

  return `
    <article class="article-card">
      <div class="card-meta">
        <button type="button" class="category-stamp" style="--stamp-ink:${escapeHtml(cat.ink)}" data-filter-category="${escapeHtml(cat.id)}">
          ${escapeHtml(cat.shortLabel)}
        </button>
        <span>${escapeHtml(formatRelativeTime(post.publishedAt))}</span>
        <span>• ${faDigits(post.readingMinutes || 1)} دقیقه</span>
      </div>
      <h3 class="card-headline">
        <button type="button" data-open-post="${escapeHtml(post.id)}">${escapeHtml(faDigits(post.headline))}</button>
      </h3>
      <p class="card-excerpt">${escapeHtml(faDigits(post.excerpt || post.text))}</p>
      <div class="card-footer">
        <button type="button" class="card-author" data-filter-channel="${escapeHtml(post.channel)}">
          ${escapeHtml(post.channelTitle)}
        </button>
        <div class="card-actions">
          <button type="button" class="mini-btn ${isLiked ? 'is-active' : ''}" data-like-post="${escapeHtml(post.id)}" aria-label="پسند">
            ${isLiked ? '♥' : '♡'} ${faDigits(post.likes || 0)}
          </button>
          <button type="button" class="mini-btn ${isBookmarked ? 'is-active' : ''}" data-bookmark-post="${escapeHtml(post.id)}" aria-label="نشان">
            ${isBookmarked ? '★' : '☆'}
          </button>
        </div>
      </div>
    </article>
  `;
}

function getFilteredPosts() {
  const { category, channel, sort, q } = state.filters;
  let list = [...state.posts];

  if (category !== 'all') list = list.filter((p) => p.category === category);
  if (channel !== 'all') list = list.filter((p) => p.channel === channel);
  if (q) {
    const qLow = q.toLowerCase();
    list = list.filter(
      (p) =>
        p.headline.toLowerCase().includes(qLow) ||
        p.text.toLowerCase().includes(qLow) ||
        p.channelTitle.toLowerCase().includes(qLow) ||
        p.channel.toLowerCase().includes(qLow)
    );
  }

  if (sort === 'popular') {
    list.sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0));
  } else if (sort === 'oldest') {
    list.sort((a, b) => new Date(a.publishedAt) - new Date(b.publishedAt));
  } else {
    list.sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
  }

  return list;
}

function hasActiveFilters() {
  return (
    state.filters.category !== 'all' ||
    state.filters.channel !== 'all' ||
    Boolean(state.filters.q) ||
    state.filters.sort !== 'newest'
  );
}

/* ۱. فید یکپارچه (موبایل) */
function renderFeedView() {
  if (!state.posts.length) {
    return `<div class="paper-state"><p class="state-title">هنوز نوشته‌ای منتشر نشده</p></div>`;
  }

  const filtered = getFilteredPosts();
  state.readerList = filtered;

  const chipsHtml = `
    <div class="chip-strip" role="tablist" aria-label="دسته‌بندی‌ها">
      <button type="button" class="cat-chip ${state.filters.category === 'all' ? 'is-active' : ''}" data-chip-category="all">همه</button>
      ${state.meta.categories
        .map(
          (c) =>
            `<button type="button" class="cat-chip ${state.filters.category === c.id ? 'is-active' : ''}" data-chip-category="${escapeHtml(c.id)}">${escapeHtml(c.shortLabel)}</button>`
        )
        .join('')}
    </div>
  `;

  const subfilterHtml = `
    <div class="subfilter-row">
      <select id="feed-channel-select" class="paper-select" aria-label="کانال">
        <option value="all" ${state.filters.channel === 'all' ? 'selected' : ''}>همه کانال‌ها</option>
        ${state.meta.channels
          .filter((c) => c.stats.total > 0 || c.approved)
          .map(
            (c) =>
              `<option value="${escapeHtml(c.handle)}" ${state.filters.channel === c.handle ? 'selected' : ''}>${escapeHtml(c.displayName)}</option>`
          )
          .join('')}
      </select>
      <select id="feed-sort-select" class="paper-select" aria-label="مرتب‌سازی">
        <option value="newest" ${state.filters.sort === 'newest' ? 'selected' : ''}>تازه‌ترین</option>
        <option value="popular" ${state.filters.sort === 'popular' ? 'selected' : ''}>محبوب‌ترین</option>
        <option value="oldest" ${state.filters.sort === 'oldest' ? 'selected' : ''}>قدیمی‌ترین</option>
      </select>
    </div>
  `;

  const pills = [];
  if (state.filters.q) {
    pills.push(
      `<span class="filter-pill">«${escapeHtml(state.filters.q)}» <button type="button" data-clear-filter="q">✕</button></span>`
    );
  }
  const activePillsHtml = pills.length ? `<div class="active-filters">${pills.join('')}</div>` : '';

  if (!filtered.length) {
    return `${chipsHtml}${subfilterHtml}${activePillsHtml}
      <div class="paper-state">
        <p class="state-title">نوشته‌ای یافت نشد</p>
        <button type="button" class="ghost-btn" data-clear-filter="all">نمایش همه</button>
      </div>`;
  }

  const visible = filtered.slice(0, state.feedLimit);
  let bodyHtml = '';

  if (!hasActiveFilters()) {
    const lead = visible[0];
    const rest = visible.slice(1);
    const leadCat = getCategory(lead.category);
    const leadLiked = state.likedIds.has(lead.id);
    const leadBm = state.bookmarkedIds.has(lead.id);

    bodyHtml = `
      <article class="lead-card">
        <div class="card-meta">
          <button type="button" class="category-stamp" style="--stamp-ink:${escapeHtml(leadCat.ink)}" data-filter-category="${escapeHtml(leadCat.id)}">
            ${escapeHtml(leadCat.label)}
          </button>
          <span>${escapeHtml(formatRelativeTime(lead.publishedAt))}</span>
          <span>• ${faDigits(lead.readingMinutes || 1)} دقیقه</span>
        </div>
        <h2 class="lead-headline">
          <button type="button" data-open-post="${escapeHtml(lead.id)}">${escapeHtml(faDigits(lead.headline))}</button>
        </h2>
        <p class="lead-excerpt">${escapeHtml(faDigits(lead.excerpt || lead.text))}</p>
        <div class="card-footer">
          <button type="button" class="card-author" data-filter-channel="${escapeHtml(lead.channel)}">
            ${escapeHtml(lead.channelTitle)}
          </button>
          <div class="card-actions">
            <button type="button" class="mini-btn ${leadLiked ? 'is-active' : ''}" data-like-post="${escapeHtml(lead.id)}" aria-label="پسند">
              ${leadLiked ? '♥' : '♡'} ${faDigits(lead.likes || 0)}
            </button>
            <button type="button" class="mini-btn ${leadBm ? 'is-active' : ''}" data-bookmark-post="${escapeHtml(lead.id)}" aria-label="نشان">
              ${leadBm ? '★' : '☆'}
            </button>
          </div>
        </div>
      </article>
      <div class="feed-list">${rest.map(renderArticleCard).join('')}</div>
    `;
  } else {
    bodyHtml = `<div class="feed-list">${visible.map(renderArticleCard).join('')}</div>`;
  }

  const moreHtml =
    filtered.length > state.feedLimit
      ? `<div class="load-more-wrap">
          <button type="button" id="load-more-btn" class="ink-btn">نمایش بیشتر (${faDigits(filtered.length - state.feedLimit)})</button>
        </div>`
      : '';

  return `${chipsHtml}${subfilterHtml}${activePillsHtml}${bodyHtml}${moreHtml}`;
}

/* ۲. نوشته‌های امروز */
function renderTodayView() {
  const todayKey = state.meta.issue.todayKey;
  let list = state.posts.filter((p) => p.dateKey === todayKey);
  const isFallback = list.length === 0;
  if (isFallback && state.meta.archiveDates?.length) {
    const latestKey = state.meta.archiveDates[0].date;
    list = state.posts.filter((p) => p.dateKey === latestKey);
  }
  state.readerList = list;

  if (!list.length) {
    return `<div class="paper-state"><p class="state-title">هنوز نوشته‌ای ثبت نشده</p></div>`;
  }

  const morning = list.filter((p) => getTehranHour(p.publishedAt) < 12);
  const afternoon = list.filter((p) => {
    const h = getTehranHour(p.publishedAt);
    return h >= 12 && h < 18;
  });
  const evening = list.filter((p) => getTehranHour(p.publishedAt) >= 18);

  const group = (label, items) =>
    items.length
      ? `<h3 class="time-group-heading">${label} (${faDigits(items.length)})</h3><div class="feed-list">${items
          .map(renderArticleCard)
          .join('')}</div>`
      : '';

  return `
    <div class="section-header">
      <h2 class="section-title">${isFallback ? 'آخرین نوشته‌ها' : 'نوشته‌های امروز'}</h2>
      <span class="section-sub">${faDigits(list.length)} نوشته</span>
    </div>
    ${group('صبح', morning)}
    ${group('ظهر و عصر', afternoon)}
    ${group('شب', evening)}
  `;
}

/* ۳. دسته‌بندی‌ها */
function renderCategoriesView() {
  return `
    <div class="section-header">
      <h2 class="section-title">دسته‌بندی متن‌ها</h2>
    </div>
    <div class="desk-grid">
      ${state.meta.categories
        .map(
          (cat) => `
            <button type="button" class="desk-card" style="--stamp-ink:${escapeHtml(cat.ink)}" data-filter-category="${escapeHtml(cat.id)}">
              <h3>${escapeHtml(cat.label)}</h3>
              <span class="desk-count">${faDigits(cat.total)} نوشته</span>
            </button>
          `
        )
        .join('')}
    </div>
  `;
}

/* ۴. موردعلاقه‌ها */
function renderFavoritesView() {
  const known = getAllKnownPosts();
  const bookmarked = known.filter((p) => state.bookmarkedIds.has(p.id));
  const liked = known.filter((p) => state.likedIds.has(p.id));
  const list = (state.favoritesTab === 'likes' ? liked : bookmarked).sort(
    (a, b) => new Date(b.publishedAt) - new Date(a.publishedAt)
  );
  state.readerList = list;

  return `
    <div class="section-header">
      <h2 class="section-title">نشان‌شده</h2>
    </div>
    <div class="subtabs">
      <button type="button" class="ghost-btn ${state.favoritesTab === 'bookmarks' ? 'is-active' : ''}" data-fav-tab="bookmarks">
        ★ نشان‌شده (${faDigits(bookmarked.length)})
      </button>
      <button type="button" class="ghost-btn ${state.favoritesTab === 'likes' ? 'is-active' : ''}" data-fav-tab="likes">
        ♥ پسندیده (${faDigits(liked.length)})
      </button>
    </div>
    ${
      list.length
        ? `<div class="feed-list">${list.map(renderArticleCard).join('')}</div>`
        : `<div class="paper-state"><p class="state-title">هنوز موردی ذخیره نکرده‌اید</p></div>`
    }
  `;
}

/* ۵. کانال‌ها + پنل ادمین */
function renderAdminPanelHtml() {
  if (!state.adminOpen) return '';

  if (!state.adminKey) {
    return `
      <div class="admin-panel">
        <div class="admin-panel-head">
          <h3 class="admin-panel-title">ورود مدیریت کانال‌ها</h3>
          <button type="button" class="admin-mini-btn" id="admin-close-btn">بستن</button>
        </div>
        <form id="admin-login-form" class="admin-form">
          <input type="password" id="admin-key-input" class="admin-input" placeholder="رمز مدیریت (WEBHOOK_SECRET)" required autocomplete="current-password" />
          <button type="submit" class="ink-btn" ${state.adminBusy ? 'disabled' : ''}>ورود</button>
        </form>
      </div>
    `;
  }

  return `
    <div class="admin-panel">
      <div class="admin-panel-head">
        <h3 class="admin-panel-title">افزودن کانال جدید</h3>
        <div style="display:flex;gap:6px;">
          <button type="button" class="admin-mini-btn is-danger" id="admin-logout-btn">خروج</button>
          <button type="button" class="admin-mini-btn" id="admin-close-btn">بستن</button>
        </div>
      </div>
      <form id="admin-add-channel-form" class="admin-form">
        <input type="text" id="admin-ch-handle" class="admin-input" dir="ltr" placeholder="@channel_username" required />
        <input type="text" id="admin-ch-name" class="admin-input" placeholder="نام نمایشی (اختیاری — خودکار خوانده می‌شود)" />
        <input type="text" id="admin-ch-bio" class="admin-input" placeholder="معرفی کوتاه برای پروفایل (اختیاری)" />
        <label class="admin-check-row">
          <input type="checkbox" id="admin-ch-approved" checked />
          <span>کانال فعال باشد و خودکار خوانده شود</span>
        </label>
        <label class="admin-check-row">
          <input type="checkbox" id="admin-ch-crawl" checked />
          <span>همین الان آخرین نوشته‌ها خوانده شود</span>
        </label>
        <button type="submit" class="ink-btn" ${state.adminBusy ? 'disabled' : ''}>
          ${state.adminBusy ? 'در حال ثبت…' : '+ افزودن کانال'}
        </button>
      </form>
    </div>
  `;
}

function renderChannelsView() {
  const isUnlocked = Boolean(state.adminKey);
  return `
    <div class="section-header">
      <h2 class="section-title">کانال‌ها</h2>
      <button type="button" class="ghost-btn" id="admin-toggle-btn" style="min-height:34px;font-size:0.76rem;padding:0 10px;">
        ${state.adminOpen ? 'بستن مدیریت' : '+ مدیریت'}
      </button>
    </div>
    ${renderAdminPanelHtml()}
    <div class="channels-list">
      ${state.meta.channels
        .map(
          (ch) => `
            <article class="channel-card ${ch.approved ? '' : 'is-pending'}" style="--ch-accent:${escapeHtml(ch.accent)}; flex-direction:column; align-items:stretch;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                <button type="button" class="channel-card-tap" data-open-profile="${escapeHtml(ch.handle)}">
                  <h3 class="channel-name">${escapeHtml(ch.displayName)}</h3>
                  <span class="channel-handle">@${escapeHtml(ch.handle)}</span>
                </button>
                <div class="channel-meta">
                  <span class="perm-badge ${ch.approved ? 'is-ok' : 'is-pending'}">${ch.approved ? 'فعال' : 'در انتظار تأیید'}</span>
                  <button type="button" class="ghost-btn" data-open-profile="${escapeHtml(ch.handle)}" style="min-height:32px;font-size:0.76rem;padding:0 10px;">
                    ${faDigits(ch.stats.total)} نوشته
                  </button>
                </div>
              </div>
              ${
                isUnlocked && state.adminOpen
                  ? `<div class="admin-ch-actions">
                      <button type="button" class="admin-mini-btn" data-admin-toggle-ch="${escapeHtml(ch.handle)}" data-approved="${ch.approved ? '1' : '0'}">${ch.approved ? 'غیرفعال کردن' : 'فعال کردن'}</button>
                      <button type="button" class="admin-mini-btn" data-admin-crawl-ch="${escapeHtml(ch.handle)}">خواندن</button>
                      ${ch.custom ? `<button type="button" class="admin-mini-btn is-danger" data-admin-delete-ch="${escapeHtml(ch.handle)}">حذف</button>` : ''}
                    </div>`
                  : ''
              }
            </article>
          `
        )
        .join('')}
    </div>
  `;
}

/* ۶. پروفایل نویسنده / کانال */
function renderProfileView() {
  const handle = state.profileHandle;
  const ch = state.meta.channels.find((c) => c.handle.toLowerCase() === handle.toLowerCase()) || {
    handle,
    displayName: `@${handle}`,
    approved: true,
    accent: '#7a2e2e',
    bio: '',
    stats: { total: 0, likes: 0, topCategory: null },
  };

  const authorPosts = state.posts.filter((p) => p.channel.toLowerCase() === handle.toLowerCase());
  const totalLikes = authorPosts.reduce((sum, p) => sum + Number(p.likes || 0), 0);
  const catCounts = new Map();
  for (const p of authorPosts) {
    catCounts.set(p.category, (catCounts.get(p.category) || 0) + 1);
  }
  const topCatId = [...catCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ch.stats.topCategory;
  const topCatLabel = topCatId ? getCategory(topCatId).shortLabel : '—';
  const filteredPosts =
    state.profileCategory === 'all'
      ? authorPosts
      : authorPosts.filter((p) => p.category === state.profileCategory);
  state.readerList = filteredPosts;

  const firstChar = String(ch.displayName || ch.handle).replace(/^@/, '').trim().charAt(0) || 'چ';

  return `
    <div class="profile-back-row">
      <button type="button" class="ghost-btn" data-view="channels" style="min-height:34px;font-size:0.78rem;">→ کانال‌ها</button>
    </div>

    <section class="profile-card" style="--ch-accent:${escapeHtml(ch.accent)}">
      <div class="profile-head">
        <div class="profile-avatar" aria-hidden="true">${escapeHtml(firstChar)}</div>
        <div class="profile-title-wrap">
          <h2 class="profile-name">${escapeHtml(ch.displayName)}</h2>
          <div class="profile-handle-row">
            <span class="channel-handle">@${escapeHtml(ch.handle)}</span>
            <span class="perm-badge ${ch.approved ? 'is-ok' : 'is-pending'}">${ch.approved ? 'فعال' : 'در انتظار تأیید'}</span>
          </div>
        </div>
      </div>
      ${ch.bio ? `<p class="profile-bio">${escapeHtml(ch.bio)}</p>` : ''}
      <div class="profile-stats">
        <div class="profile-stat">
          <strong>${faDigits(authorPosts.length)}</strong>
          <span>نوشته</span>
        </div>
        <div class="profile-stat">
          <strong>${faDigits(totalLikes)}</strong>
          <span>پسند</span>
        </div>
        <div class="profile-stat">
          <strong>${escapeHtml(topCatLabel)}</strong>
          <span>حوزه غالب</span>
        </div>
      </div>
      <div class="profile-actions">
        <a href="https://t.me/${encodeURIComponent(ch.handle)}" target="_blank" rel="noopener" class="ink-btn">کانال در تلگرام ↗</a>
        <button type="button" class="ghost-btn" data-feed-channel="${escapeHtml(ch.handle)}">نمایش در فید</button>
      </div>
    </section>

    ${
      catCounts.size > 1
        ? `<div class="chip-strip">
            <button type="button" class="cat-chip ${state.profileCategory === 'all' ? 'is-active' : ''}" data-profile-cat="all">همه (${faDigits(authorPosts.length)})</button>
            ${[...catCounts.entries()]
              .map(([cid, cnt]) => {
                const c = getCategory(cid);
                return `<button type="button" class="cat-chip ${state.profileCategory === cid ? 'is-active' : ''}" data-profile-cat="${escapeHtml(cid)}">${escapeHtml(c.shortLabel)} (${faDigits(cnt)})</button>`;
              })
              .join('')}
          </div>`
        : ''
    }

    ${
      filteredPosts.length
        ? `<div class="feed-list">${filteredPosts.map(renderArticleCard).join('')}</div>`
        : `<div class="paper-state"><p class="state-title">هنوز نوشته‌ای از این کانال ثبت نشده</p></div>`
    }
  `;
}

/* درباره چاپار */
function renderAboutView() {
  return `
    <div class="about-manifesto">
      <h2>چاپار</h2>
      <blockquote>${escapeHtml(state.meta.site.manifesto)}</blockquote>
      <div class="double-rule"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <a href="https://t.me/${encodeURIComponent(state.meta.site.botUsername)}" target="_blank" rel="noopener" class="ink-btn">
          بات تلگرام ↗
        </a>
        <a href="/rss.xml" target="_blank" rel="noopener" class="ghost-btn">RSS</a>
      </div>
    </div>
  `;
}

function renderCurrentView() {
  const root = document.getElementById('view-root');
  if (!root || !state.meta) return;
  updateNavActiveState();

  switch (state.view) {
    case 'today':
      root.innerHTML = renderTodayView();
      break;
    case 'categories':
      root.innerHTML = renderCategoriesView();
      break;
    case 'favorites':
      root.innerHTML = renderFavoritesView();
      break;
    case 'channels':
      root.innerHTML = renderChannelsView();
      break;
    case 'profile':
      root.innerHTML = renderProfileView();
      break;
    case 'about':
      root.innerHTML = renderAboutView();
      break;
    case 'feed':
    default:
      root.innerHTML = renderFeedView();
      break;
  }
}

async function handleLikeToggle(postId) {
  const post = findPost(postId);
  if (!post) return;

  const alreadyLiked = state.likedIds.has(postId);
  const delta = alreadyLiked ? -1 : 1;

  if (alreadyLiked) {
    state.likedIds.delete(postId);
  } else {
    state.likedIds.add(postId);
    cachePostIfSaved(post);
  }
  post.likes = Math.max(0, Number(post.likes || 0) + delta);
  saveJson(STORAGE_KEYS.likes, [...state.likedIds]);
  updateChrome();
  renderCurrentView();
  if (state.readerPostId === postId) syncReaderActions(post);

  try {
    const res = await fetch('/api/like', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ postId, delta }),
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data.likes === 'number') {
        post.likes = data.likes;
        const ref = state.posts.find((p) => p.id === postId);
        if (ref) ref.likes = data.likes;
        renderCurrentView();
        if (state.readerPostId === postId) syncReaderActions(post);
      }
    }
  } catch {
    // kept locally
  }
}

function handleBookmarkToggle(postId) {
  const post = findPost(postId);
  if (!post) return;

  if (state.bookmarkedIds.has(postId)) {
    state.bookmarkedIds.delete(postId);
    showToast('از نشان‌شده‌ها حذف شد');
  } else {
    state.bookmarkedIds.add(postId);
    cachePostIfSaved(post);
    showToast('نشان شد');
  }
  saveJson(STORAGE_KEYS.bookmarks, [...state.bookmarkedIds]);
  updateChrome();
  renderCurrentView();
  if (state.readerPostId === postId) syncReaderActions(post);
}

function syncReaderActions(post) {
  const isLiked = state.likedIds.has(post.id);
  const isBookmarked = state.bookmarkedIds.has(post.id);

  document.getElementById('reader-like-btn').classList.toggle('is-active', isLiked);
  document.getElementById('reader-like-icon').textContent = isLiked ? '♥' : '♡';
  document.getElementById('reader-like-count').textContent = faDigits(post.likes || 0);

  document.getElementById('reader-bookmark-btn').classList.toggle('is-active', isBookmarked);
  document.getElementById('reader-bookmark-icon').textContent = isBookmarked ? '★' : '☆';
  document.getElementById('reader-bookmark-label').textContent = isBookmarked ? 'نشان‌شده' : 'نشان';
}

function openReader(postId, contextList = null) {
  const post = findPost(postId);
  if (!post) return;

  state.readerPostId = postId;
  if (Array.isArray(contextList) && contextList.length) state.readerList = contextList;

  const cat = getCategory(post.category);
  const catEl = document.getElementById('reader-category');
  catEl.textContent = cat.label;
  catEl.style.setProperty('--stamp-ink', cat.ink);
  catEl.dataset.filterCategory = cat.id;

  document.getElementById('reader-date').textContent = formatJalali(post.publishedAt, {
    day: 'numeric',
    month: 'long',
  });
  document.getElementById('reader-reading-time').textContent = `${faDigits(post.readingMinutes || 1)} دقیقه`;
  document.getElementById('reader-headline').textContent = faDigits(post.headline);
  document.getElementById('reader-channel-title').textContent = post.channelTitle;
  document.getElementById('reader-channel-handle').textContent = `@${post.channel}`;

  const paragraphs = String(post.text || '')
    .split(/\n{2,}|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  document.getElementById('reader-body').innerHTML = paragraphs
    .map((p) => `<p>${escapeHtml(faDigits(p))}</p>`)
    .join('');

  const sourceLink = document.getElementById('reader-source-link');
  const validSource = safeUrl(post.url);
  sourceLink.hidden = !validSource;
  if (validSource) sourceLink.href = validSource;

  syncReaderActions(post);

  const idx = state.readerList.findIndex((p) => p.id === postId);
  document.getElementById('reader-prev-btn').disabled = idx <= 0;
  document.getElementById('reader-next-btn').disabled = idx === -1 || idx >= state.readerList.length - 1;

  const modal = document.getElementById('reader-modal');
  modal.hidden = false;
  document.getElementById('reader-scroll').scrollTop = 0;
  document.body.style.overflow = 'hidden';
}

function closeReader() {
  const modal = document.getElementById('reader-modal');
  if (modal.hidden) return;
  modal.hidden = true;
  state.readerPostId = null;
  document.body.style.overflow = '';
}

function stepReader(offset) {
  if (!state.readerPostId) return;
  const idx = state.readerList.findIndex((p) => p.id === state.readerPostId);
  const next = state.readerList[idx + offset];
  if (next) openReader(next.id, state.readerList);
}

async function adminApiCall(path, options = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${path}${sep}key=${encodeURIComponent(state.adminKey)}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({ ok: false, error: 'پاسخ نامعتبر' }));
  if (res.status === 401) {
    state.adminKey = '';
    try { sessionStorage.removeItem(STORAGE_KEYS.adminKey); } catch {}
    renderCurrentView();
    throw new Error('رمز مدیریت نادرست است');
  }
  if (!res.ok || !data.ok) throw new Error(data.error || `خطا (${res.status})`);
  return data;
}

function bindEvents() {
  document.addEventListener('click', async (e) => {
    const profileBtn = e.target.closest('[data-open-profile]');
    if (profileBtn && !e.target.closest('.admin-ch-actions')) {
      return openProfile(profileBtn.dataset.openProfile);
    }

    const profCatBtn = e.target.closest('[data-profile-cat]');
    if (profCatBtn) {
      state.profileCategory = profCatBtn.dataset.profileCat;
      return renderCurrentView();
    }

    const openBtn = e.target.closest('[data-open-post]');
    if (openBtn) return openReader(openBtn.dataset.openPost);

    const likeBtn = e.target.closest('[data-like-post]');
    if (likeBtn) return handleLikeToggle(likeBtn.dataset.likePost);

    const bmBtn = e.target.closest('[data-bookmark-post]');
    if (bmBtn) return handleBookmarkToggle(bmBtn.dataset.bookmarkPost);

    const chipCat = e.target.closest('[data-chip-category]');
    if (chipCat) {
      state.filters.category = chipCat.dataset.chipCategory;
      state.feedLimit = 12;
      return renderCurrentView();
    }

    const catBtn = e.target.closest('[data-filter-category]');
    if (catBtn) {
      if (state.readerPostId) closeReader();
      state.filters.category = catBtn.dataset.filterCategory;
      state.filters.channel = 'all';
      return switchView('feed');
    }

    const feedChBtn = e.target.closest('[data-feed-channel]');
    if (feedChBtn) {
      state.filters.channel = feedChBtn.dataset.feedChannel;
      state.filters.category = 'all';
      return switchView('feed');
    }

    const chBtn = e.target.closest('[data-filter-channel]');
    if (chBtn) {
      return openProfile(chBtn.dataset.filterChannel);
    }

    if (e.target.id === 'admin-toggle-btn') {
      state.adminOpen = !state.adminOpen;
      return renderCurrentView();
    }

    if (e.target.id === 'admin-close-btn') {
      state.adminOpen = false;
      return renderCurrentView();
    }

    if (e.target.id === 'admin-logout-btn') {
      state.adminKey = '';
      try { sessionStorage.removeItem(STORAGE_KEYS.adminKey); } catch {}
      showToast('از حالت مدیریت خارج شدید');
      return renderCurrentView();
    }

    const toggleCh = e.target.closest('[data-admin-toggle-ch]');
    if (toggleCh) {
      const handle = toggleCh.dataset.adminToggleCh;
      const nextApproved = toggleCh.dataset.approved !== '1';
      try {
        await adminApiCall('/api/admin/channels', {
          method: 'POST',
          body: JSON.stringify({ action: 'upsert', handle, approved: nextApproved }),
        });
        showToast(nextApproved ? 'کانال فعال شد' : 'کانال غیرفعال شد');
        await loadData({ silent: false });
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const crawlCh = e.target.closest('[data-admin-crawl-ch]');
    if (crawlCh) {
      const handle = crawlCh.dataset.adminCrawlCh;
      showToast('در حال خواندن کانال…');
      try {
        const res = await adminApiCall(`/run?c=${encodeURIComponent(handle)}`);
        showToast(`${faDigits(res.added || 0)} نوشتهٔ تازه اضافه شد`);
        await loadData({ silent: false });
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const delCh = e.target.closest('[data-admin-delete-ch]');
    if (delCh) {
      const handle = delCh.dataset.adminDeleteCh;
      try {
        await adminApiCall('/api/admin/channels', {
          method: 'POST',
          body: JSON.stringify({ action: 'delete', handle }),
        });
        showToast('کانال حذف شد');
        await loadData({ silent: false });
      } catch (err) {
        showToast(err.message);
      }
      return;
    }

    const clearBtn = e.target.closest('[data-clear-filter]');
    if (clearBtn) {
      const target = clearBtn.dataset.clearFilter;
      if (target === 'all') {
        state.filters = { category: 'all', channel: 'all', sort: 'newest', q: '' };
        document.getElementById('global-search-input').value = '';
      } else {
        state.filters[target] = '';
        if (target === 'q') document.getElementById('global-search-input').value = '';
      }
      return renderCurrentView();
    }

    const favTab = e.target.closest('[data-fav-tab]');
    if (favTab) {
      state.favoritesTab = favTab.dataset.favTab;
      return renderCurrentView();
    }

    const viewBtn = e.target.closest('[data-view]');
    if (viewBtn) return switchView(viewBtn.dataset.view);

    if (e.target.id === 'load-more-btn') {
      state.feedLimit += 12;
      return renderCurrentView();
    }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'feed-channel-select') {
      state.filters.channel = e.target.value;
      renderCurrentView();
    } else if (e.target.id === 'feed-sort-select') {
      state.filters.sort = e.target.value;
      renderCurrentView();
    }
  });

  document.getElementById('brand-home-btn')?.addEventListener('click', () => {
    switchView('feed', { resetFilters: true });
  });
  document.getElementById('search-toggle-btn')?.addEventListener('click', () => toggleSearchDrawer());
  document.getElementById('theme-cycle-btn')?.addEventListener('click', cycleTheme);
  document.getElementById('refresh-btn')?.addEventListener('click', () => loadData({ silent: true }));
  document.getElementById('retry-btn')?.addEventListener('click', () => loadData());

  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'admin-login-form') {
      e.preventDefault();
      const key = document.getElementById('admin-key-input').value.trim();
      if (!key) return;
      state.adminBusy = true;
      renderCurrentView();
      try {
        const res = await fetch(`/api/admin/status?key=${encodeURIComponent(key)}`);
        if (!res.ok) throw new Error('رمز مدیریت نادرست است');
        state.adminKey = key;
        try { sessionStorage.setItem(STORAGE_KEYS.adminKey, key); } catch {}
        showToast('وارد پنل مدیریت شدید');
      } catch (err) {
        showToast(err.message);
      } finally {
        state.adminBusy = false;
        renderCurrentView();
      }
    } else if (e.target.id === 'admin-add-channel-form') {
      e.preventDefault();
      const handle = document.getElementById('admin-ch-handle').value.trim();
      const displayName = document.getElementById('admin-ch-name').value.trim();
      const bio = document.getElementById('admin-ch-bio').value.trim();
      const approved = document.getElementById('admin-ch-approved').checked;
      const crawlNow = document.getElementById('admin-ch-crawl').checked;
      state.adminBusy = true;
      renderCurrentView();
      try {
        const data = await adminApiCall('/api/admin/channels', {
          method: 'POST',
          body: JSON.stringify({ action: 'add', handle, displayName, bio, approved, crawlNow }),
        });
        const addedCount = data.crawl?.added || 0;
        showToast(crawlNow ? `کانال ثبت شد (${faDigits(addedCount)} نوشته)` : 'کانال ثبت شد');
        await loadData({ silent: false });
      } catch (err) {
        showToast(err.message);
      } finally {
        state.adminBusy = false;
        renderCurrentView();
      }
    }
  });

  document.getElementById('global-search-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    state.filters.q = document.getElementById('global-search-input').value.trim();
    toggleSearchDrawer(false);
    switchView('feed');
  });

  document.getElementById('reader-close-btn')?.addEventListener('click', closeReader);
  document.getElementById('reader-prev-btn')?.addEventListener('click', () => stepReader(-1));
  document.getElementById('reader-next-btn')?.addEventListener('click', () => stepReader(1));
  document.getElementById('reader-font-dec')?.addEventListener('click', () =>
    applyReaderFontSize(state.readerFontSize - 0.08)
  );
  document.getElementById('reader-font-inc')?.addEventListener('click', () =>
    applyReaderFontSize(state.readerFontSize + 0.08)
  );
  document.getElementById('reader-like-btn')?.addEventListener('click', () => {
    if (state.readerPostId) handleLikeToggle(state.readerPostId);
  });
  document.getElementById('reader-bookmark-btn')?.addEventListener('click', () => {
    if (state.readerPostId) handleBookmarkToggle(state.readerPostId);
  });
  document.getElementById('reader-copy-btn')?.addEventListener('click', async () => {
    const post = findPost(state.readerPostId);
    if (!post) return;
    const bundle = `${post.headline}\n\n${post.text}\n\n— ${post.channelTitle} (@${post.channel})${post.url ? `\n${post.url}` : ''}`;
    try {
      await navigator.clipboard.writeText(bundle);
      showToast('کپی شد');
    } catch {
      showToast('کپی انجام نشد');
    }
  });

  // پیمایش لمسی (Swipe) داخل میز مطالعه
  const scrollArea = document.getElementById('reader-scroll');
  scrollArea?.addEventListener(
    'touchstart',
    (e) => {
      state.touchStartX = e.changedTouches[0].clientX;
      state.touchStartY = e.changedTouches[0].clientY;
    },
    { passive: true }
  );
  scrollArea?.addEventListener(
    'touchend',
    (e) => {
      if (!state.readerPostId) return;
      const dx = e.changedTouches[0].clientX - state.touchStartX;
      const dy = e.changedTouches[0].clientY - state.touchStartY;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        // در RTL: کشیدن به راست یعنی نوشته بعدی، کشیدن به چپ یعنی قبلی
        if (dx > 0) stepReader(1);
        else stepReader(-1);
      }
    },
    { passive: true }
  );

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.readerPostId) return closeReader();
    if (state.readerPostId) {
      if (e.key === 'ArrowRight') stepReader(-1);
      if (e.key === 'ArrowLeft') stepReader(1);
    }
  });
}

function init() {
  applyTheme(localStorage.getItem(STORAGE_KEYS.theme) || 'aged');
  applyReaderFontSize(state.readerFontSize);

  const hashView = window.location.hash.replace(/^#/, '');
  if (hashView.startsWith('profile/')) {
    state.profileHandle = decodeURIComponent(hashView.slice('profile/'.length));
    state.view = 'profile';
  } else if (['feed', 'today', 'categories', 'favorites', 'channels', 'about'].includes(hashView)) {
    state.view = hashView;
  }

  bindEvents();
  loadData();

  if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

init();
