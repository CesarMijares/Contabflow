import type { MetadataRoute } from 'next';
import { PRIVATE_PREFIXES, isIndexable, siteUrl } from '@/lib/site-url';

export default function robots(): MetadataRoute.Robots {
  if (!isIndexable()) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: { userAgent: '*', allow: '/', disallow: PRIVATE_PREFIXES },
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
