// robots.txt و sitemap.xml (ADR-0055). الاتنين بيتكتبوا وقت الـ build من قائمة الصفحات العامة الفعلية.
// دوال نقية للاختبار.

import type { SiteConfig } from './site-config.ts'

const xml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/**
 * sitemap.xml: الصفحات العامة اللي فهرستها مسموحة بس، بعناوين كاملة. `paths` مسارات أساسية (`/plans`).
 * null لو الفهرسة مقفولة أو عنوان الموقع مش متحدد: من غير عنوان مفيش sitemap صالح.
 */
export function buildSitemapXml(config: SiteConfig, paths: readonly string[]): string | null {
  if (!config.indexing || config.origin === null) return null
  const origin = config.origin
  const urls = [...new Set(paths)].sort().map((path) => `  <url><loc>${xml(origin + path)}</loc></url>`)
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n')
}

/**
 * robots.txt. الزحف مسموح لكل الصفحات في الحالتين: منع الفهرسة بيتعمل بوسم `noindex` جوه الصفحة (التطبيق
 * `/app` و404 دايماً، وكل الموقع لو الفهرسة مقفولة)، ومحرك البحث لازم يقدر يفتح الصفحة عشان يشوف الوسم.
 * الـ API مش صفحات، فممنوع الزحف عليه. سطر الـ sitemap بيتكتب بس لما يكون فيه sitemap.
 */
export function buildRobotsTxt(config: SiteConfig, hasSitemap: boolean): string {
  const lines = ['# AXOR']
  if (config.indexing && config.origin !== null) {
    lines.push('# Public pages may be indexed. The app (/app) and error pages carry <meta name="robots" content="noindex">;', '# crawling them stays allowed on purpose, so a crawler can see that tag.')
  } else {
    lines.push('# Indexing is switched off for this build: every page carries <meta name="robots" content="noindex">.', '# Crawling stays allowed on purpose: a crawler has to fetch a page to see that tag.')
  }
  lines.push('User-agent: *', 'Allow: /', 'Disallow: /api/')
  if (hasSitemap && config.origin !== null) lines.push('', `Sitemap: ${config.origin}/sitemap.xml`)
  return `${lines.join('\n')}\n`
}
