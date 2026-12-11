import type { NextConfig } from 'next';

// A fully static site (`out/`), so any static host can serve it: Netlify, S3 + CloudFront, Pages.
const config: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: true,
  poweredByHeader: false,
};

export default config;
