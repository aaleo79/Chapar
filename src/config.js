/**
 * تنظیمات اصلی پروژه‌ی «چاپار»
 * به کوشش «جوانان میانجی خراسان»
 */

export const SITE_META = {
  title: 'چاپار',
  subtitle: 'دیوان نوشته‌ها و اندیشه‌های مردم‌مدار',
  publisher: 'به کوشش «جوانان میانجی خراسان»',
  motto: 'گفت‌وگو آغازِ آبادانی است',
  foundedYear: '۱۴۰۵',
  // متن معرفی دقیقاً مطابق بریف پروژه
  manifesto:
    'روزگاری چاپار، راه‌های دور را می‌پیمود تا سخنی ناشنیده نمانَد. ما نیز در خراسان، سرزمینِ خِرد و سخن، همان رسم را از سر گرفته‌ایم. چاپار دیوانی است از نوشته‌ها و اندیشه‌های کسانی که دل در گروِ مردم دارند؛ صداهایی پراکنده که این‌جا کنارِ هم می‌نشینند. نه آمده‌ایم که همه یک‌سخن شوند، و نه آن‌که داوری کنیم میانِ ایشان. میانجی‌ایم؛ پُلی می‌زنیم میانِ نویسنده و خواننده، و میانِ دیدگاهی و دیدگاهِ دیگر، که گفت‌وگو آغازِ آبادانی است. هر نوشته از آنِ نویسنده‌ی خویش است و به نامِ او می‌آید.',
  aiModel: '@cf/google/gemma-4-26b-a4b-it',
  maxPosts: 200,
  firstCrawlCount: 3,
  maxNewPerTick: 5,
  timezone: 'Asia/Tehran',
};

/**
 * فهرست کانال‌های تلگرام مطابق بریف
 * کانال‌هایی که permission آن «pending» است تا زمان تأیید توسط مدیر، به‌صورت خودکار خوانده نمی‌شوند.
 * مدیر می‌تواند از طریق مسیر مدیریتی یا کلید KV وضعیت تأیید را بدون دیپلوی مجدد تغییر دهد.
 */
export const CHANNELS = [
  {
    handle: 'Homa_hambastegima',
    displayName: 'هما',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#7a2e2e',
  },
  {
    handle: 'abbassheikholeslamii',
    displayName: 'کانال دکتر شیخ الاسلامی',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#2c4c5b',
  },
  {
    handle: 'yek_man',
    displayName: 'یکْ مَنْ',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#4a5d3f',
  },
  {
    handle: 'iranemana_official',
    displayName: 'ایرانِ مانا',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#6b4c2a',
  },
  {
    handle: 'AliRezAzizpour',
    displayName: 'علیرضا عزیزپور',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#4d3e5e',
  },
  {
    handle: 'hafezemoon',
    displayName: 'حافظ خلوت نشین',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#2d5a4c',
  },
  {
    handle: 'Shahnaz_Ramaram',
    displayName: 'شهناز رمارم',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#8a4a2b',
  },
  {
    handle: 'mohsenegharib',
    displayName: 'محسن قریب (عقل سرخ)',
    approved: true,
    permissionNote: 'تلفنی گرفته شده',
    accent: '#3e4c59',
  },
  {
    handle: 'faraayad_ir',
    displayName: 'فرایاد',
    approved: false,
    permissionNote: 'تأیید شود',
    accent: '#5b4c3a',
  },
  {
    handle: 'nedakhorasan',
    displayName: 'نبض میهن | ندای ایرانیان',
    approved: false,
    permissionNote: 'تأیید شود',
    accent: '#6e3a32',
  },
];

/**
 * سرویس‌های دسته‌بندی نوشته‌ها (با کلیدواژه‌های پشتیبان در صورت نبود یا خطای هوش مصنوعی)
 */
export const CATEGORIES = [
  {
    id: 'khorasan',
    label: 'خراسان و شهر',
    shortLabel: 'خراسان',
    description: 'رویدادها، مسائل بومی، محله‌ها و زیست شهری در خراسان',
    ink: '#7a2e2e',
    keywords: [
      'خراسان', 'مشهد', 'نیشابور', 'سبزوار', 'تربت', 'بجنورد', 'بیرجند', 'قوچان',
      'شهرداری', 'ترافیک', 'هوا', 'مترو', 'حرم', 'کشاورزی', 'خشکسالی', 'روستا', 'استان',
    ],
  },
  {
    id: 'society',
    label: 'جامعه و مردم',
    shortLabel: 'جامعه',
    description: 'زندگی روزمره، همدلی، آموزش، سلامت و دغدغه‌های اجتماعی',
    ink: '#2d5a4c',
    keywords: [
      'مردم', 'جامعه', 'جوانان', 'زنان', 'کودک', 'مدرسه', 'دانشگاه', 'بیمارستان',
      'بهداشت', 'آسیب', 'خانواده', 'همبستگی', 'مشارکت', 'مدنی', 'فقر', 'عدالت', 'شهروند',
    ],
  },
  {
    id: 'economy',
    label: 'اقتصاد و معیشت',
    shortLabel: 'اقتصاد',
    description: 'بازار، کار، تولید، معیشت خانوار و نگاه‌های توسعه اقتصادی',
    ink: '#6b4c2a',
    keywords: [
      'اقتصاد', 'تورم', 'گرانی', 'معیشت', 'دلار', 'بازار', 'حقوق', 'مزد', 'کارگر',
      'تولید', 'صنعت', 'بانک', 'سرمایه', 'بورس', 'مالیات', 'بودجه', 'تجارت', 'صادرات', 'اشتغال',
    ],
  },
  {
    id: 'politics',
    label: 'سیاست و حکمرانی',
    shortLabel: 'سیاست',
    description: 'امر عمومی، قانون، تصمیم‌گیری‌ها، اصلاح و گفت‌وگوی سیاسی',
    ink: '#3e4c59',
    keywords: [
      'سیاست', 'دولت', 'مجلس', 'قانون', 'انتخابات', 'حکمرانی', 'اصلاح', 'وزیر',
      'آزادی', 'قدرت', 'حاکمیت', 'دیپلماسی', 'تحریم', 'مذاکره', 'مشروعیت', 'شفافیت',
    ],
  },
  {
    id: 'culture',
    label: 'فرهنگ و ادب',
    shortLabel: 'فرهنگ',
    description: 'شعر، کتاب، تاریخ، هنر، سینما و میراث زبانی',
    ink: '#8a4a2b',
    keywords: [
      'شعر', 'ادب', 'کتاب', 'رمان', 'تاریخ', 'هنر', 'سینما', 'تئاتر', 'موسیقی',
      'فردوسی', 'خیام', 'عطار', 'حافظ', 'مولانا', 'میراث', 'زبان فارسی', 'نویسنده', 'فرهنگ',
    ],
  },
  {
    id: 'thought',
    label: 'اندیشه و گفت‌وگو',
    shortLabel: 'اندیشه',
    description: 'تأملات فکری، فلسفه، اخلاق عمومی و نقد دیدگاه‌ها',
    ink: '#4d3e5e',
    keywords: [
      'اندیشه', 'فلسفه', 'اخلاق', 'گفت‌وگو', 'گفتگو', 'مدارا', 'نقد', 'عقل',
      'خرد', 'آگاهی', 'هویت', 'معنا', 'حقیقت', 'روایت', 'دموکراسی', 'رواداری', 'مسئله',
    ],
  },
  {
    id: 'science',
    label: 'دانش و محیط زیست',
    shortLabel: 'دانش',
    description: 'فناوری، پژوهش، آب، انرژی و حفاظت از طبیعت',
    ink: '#2c4c5b',
    keywords: [
      'فناوری', 'هوش مصنوعی', 'علم', 'دانش', 'پژوهش', 'محیط زیست', 'آب', 'برق',
      'انرژی', 'اقلیم', 'درخت', 'طبیعت', 'دیجیتال', 'اینترنت', 'استارتاپ', 'نوآوری',
    ],
  },
  {
    id: 'notes',
    label: 'یادداشت و دل‌نوشته',
    shortLabel: 'یادداشت',
    description: 'روایت‌های کوتاه، خاطرات، نامه‌ها و نوشته‌های آزاد',
    ink: '#5b4c3a',
    keywords: [],
  },
];

export const CATEGORY_MAP = new Map(CATEGORIES.map((c) => [c.id, c]));

export const KV_KEYS = {
  POSTS: 'posts_v2',
  LEGACY_POSTS: 'posts',
  LIKES: 'likes_v1',
  STATE: 'state_v1',
  PENDING: 'pending_v1',
  CHANNEL_OVERRIDES: 'channels_v1',
};

export const AD_FALLBACK_PATTERNS = [
  /تبلیغ(?:ات)?\s*پذیرفته\s*می‌شود/i,
  /رزرو\s*تبلیغ/i,
  /برای\s*سفارش\s*(?:به|با)\s*آیدی/i,
  /کد\s*تخفیف\s*[:：]/i,
  /فروش\s*ویژه\s*با\s*تخفیف/i,
  /عضویت\s*در\s*کانال\s*(?:زیر|ما)\s*رایگان/i,
  /سود\s*تضمینی/i,
  /سیگنال\s*(?:ارز|فارکس|وی‌ای‌پی|vip)/i,
];
