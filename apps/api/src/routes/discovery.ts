import type { FeedSource } from '@degenguard/database';
import { feedQuerySchema, feedResponseSchema, screenerQuerySchema } from '@degenguard/validation';
import type { FastifyPluginCallbackZod } from 'fastify-type-provider-zod';

import { buildFeed } from '../discovery/feed.js';

export type DiscoveryDeps = {
  /** Published candidates with their latest scores and figures. Never simulated. */
  readSources: (now: Date) => Promise<FeedSource[]>;
  now: () => Date;
  /** How long a read is reused. The data changes every few minutes, so seconds are enough. */
  cacheMs?: number;
};

/** Feed and screener (TDD §6.6, FR-DISC-05, FR-DISC-06): open to guests and signed-in users. */
export const discoveryRoutes =
  (deps: DiscoveryDeps): FastifyPluginCallbackZod =>
  (app, _options, done) => {
    const cacheMs = deps.cacheMs ?? 30_000;
    let cached: { at: number; sources: FeedSource[] } | null = null;
    const sources = async (now: Date) => {
      if (cached && now.getTime() - cached.at < cacheMs) return cached.sources;
      const fresh = await deps.readSources(now);
      cached = { at: now.getTime(), sources: fresh };
      return fresh;
    };

    app.get(
      '/discovery/feed',
      { schema: { querystring: feedQuerySchema, response: { 200: feedResponseSchema } } },
      async (request) => {
        const now = deps.now();
        // The feed has no screener-only filters: they keep their defaults.
        return buildFeed(await sources(now), { ...request.query, launchpad: 'include' }, now);
      },
    );

    app.get(
      '/discovery/screener',
      { schema: { querystring: screenerQuerySchema, response: { 200: feedResponseSchema } } },
      async (request) => {
        const now = deps.now();
        return buildFeed(await sources(now), request.query, now);
      },
    );

    done();
  };
