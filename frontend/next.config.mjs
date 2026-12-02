import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

export default withNextIntl({
  images: {
    formats: ['image/webp'],
    deviceSizes: [640, 750, 828, 1080, 1200, 1440, 1920, 2400],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384, 512, 768],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      { protocol: 'https', hostname: 'images.pexels.com' },
      { protocol: 'https', hostname: 'upload.wikimedia.org' },
    ],
  },
  async redirects() {
    return [
      { source: '/cursos', destination: '/courses', permanent: true },
      { source: '/cursos/:slug', destination: '/courses/:slug', permanent: true },
      { source: '/consultoria', destination: '/consulting', permanent: true },
      { source: '/ayuda', destination: '/help', permanent: true },
      { source: '/privacidad', destination: '/privacy', permanent: true },
      { source: '/terminos', destination: '/terms', permanent: true },
      // UAT demo gallery served from public/uat/. Without this, visitors
      // typing /uat (no trailing slash) hit the Next 404.
      { source: '/uat', destination: '/uat/index.html', permanent: false },
      // User guide / manual served from public/guia/. Same directory-index
      // quirk: /guia (no trailing slash) would otherwise 404.
      { source: '/guia', destination: '/guia/index.html', permanent: false },
    ];
  },
});
