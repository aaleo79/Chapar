/**
 * تولید خوراک RSS 2.0 برای خوانندگانی که چاپار را در فیدخوان دنبال می‌کنند
 */

import { CATEGORY_MAP, SITE_META } from './config.js';
import { escapeXml } from './utils.js';

export function buildRssXml(posts, siteUrl) {
  const baseUrl = (siteUrl || 'https://chapar.ali-hasani1975.workers.dev').replace(/\/$/, '');
  const items = posts.slice(0, 50).map((post) => {
    const cat = CATEGORY_MAP.get(post.category);
    const link = post.url || `${baseUrl}/?post=${encodeURIComponent(post.id)}`;
    const pubDate = new Date(post.publishedAt).toUTCString();
    const bodyText = `${post.text}\n\n— منبع: ${post.channelTitle} (@${post.channel})`;

    return [
      '    <item>',
      `      <title>${escapeXml(post.headline)}</title>`,
      `      <link>${escapeXml(link)}</link>`,
      `      <guid isPermaLink="false">${escapeXml(post.id)}</guid>`,
      `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
      `      <author>${escapeXml(post.channelTitle)} (@${escapeXml(post.channel)})</author>`,
      cat ? `      <category>${escapeXml(cat.label)}</category>` : '',
      `      <description>${escapeXml(bodyText)}</description>`,
      '    </item>',
    ]
      .filter(Boolean)
      .join('\n');
  });

  const lastBuild = posts[0] ? new Date(posts[0].publishedAt).toUTCString() : new Date().toUTCString();

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(SITE_META.title)} — ${escapeXml(SITE_META.subtitle)}</title>`,
    `    <link>${escapeXml(baseUrl)}</link>`,
    `    <description>${escapeXml(SITE_META.manifesto)}</description>`,
    '    <language>fa</language>',
    `    <lastBuildDate>${escapeXml(lastBuild)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(baseUrl)}/rss.xml" rel="self" type="application/rss+xml" />`,
    ...items,
    '  </channel>',
    '</rss>',
  ].join('\n');
}
