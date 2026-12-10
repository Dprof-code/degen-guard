import type { NextConfig } from 'next';

// The browser only ever talks to this origin; the rewrite forwards API calls (TDD §7.2).
// API_ORIGIN is read on the server and is not a secret.
// On Vercel the localhost default would make every /api call fail with DNS_HOSTNAME_RESOLVED_PRIVATE,
// so a missing value stops the build instead.
if (process.env['VERCEL'] !== undefined && !process.env['API_ORIGIN']) {
  throw new Error(
    'API_ORIGIN is not set for this build. Add it in Vercel (Production) and redeploy.',
  );
}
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
