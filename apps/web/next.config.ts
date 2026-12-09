import type { NextConfig } from 'next';

// The browser only ever talks to this origin; the rewrite forwards API calls (TDD §7.2).
// API_ORIGIN is read on the server and is not a secret.
const apiOrigin = process.env['API_ORIGIN'] ?? 'http://127.0.0.1:4000';

const config: NextConfig = {
  poweredByHeader: false,
  // The repository root already holds the instructions for coding tools.
  agentRules: false,
  rewrites() {
    return Promise.resolve([{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }]);
  },
};

export default config;
