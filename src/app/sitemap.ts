import type { MetadataRoute } from 'next';
import { PUBLIC_PAGES, isIndexable, siteUrl } from '@/lib/site-url';

export default function sitemap(): MetadataRoute.Sitemap {
  if (!isIndexable()) return [];
  const base = siteUrl();
  return PUBLIC_PAGES.map((page) => ({
    url: `${base}${page.path === '/' ? '' : page.path}`,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
