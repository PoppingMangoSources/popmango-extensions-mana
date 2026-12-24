/* SPDX-License-Identifier: GPL-3.0-or-later */

import { HttpClient, OutcomeKind, RateLimit } from "@mana-app/types";

import { IMAGE_ACCEPT, withDefaults, withQuery } from "../common/index.ts";

const TIMEOUT_MS = 20_000;

/**
 * Pages are plain images on hosts that come and go, each also on a few others that `parsePages`
 * names. One that fails is asked of the next, with the `r` the site's own reader counts its
 * tries with. No referer goes along: these hosts refuse a request that carries one.
 */
export function pageClient(): HttpClient {
  // The reader asks only a few pages ahead, so reading never waits on the limiter; a download
  // can ask for a chapter's pages together, and the mirrors are shared.
  return new HttpClient()
    .setRateLimiter(RateLimit.tokenBucket({ capacity: 10, refillTokens: 5, intervalMs: 1000 }))
    .setTimeoutMs(TIMEOUT_MS)
    .setRetry({
      maxRetries: 2,
      shouldRetry: ({ outcome }) => outcome.kind === OutcomeKind.Error || outcome.status >= 400,
    })
    .addRequestInterceptor((request, context) => {
      withDefaults(request.headers, { accept: IMAGE_ACCEPT });
      const tries = context.attempt - 1;
      const hosts = request.fragmentParams?.["alt"]?.split(",") ?? [];
      const host = hosts[(tries - 1) % hosts.length];
      if (tries > 0 && host) {
        request.url = withQuery(request.url.replace(/^(https?:\/\/)[^/]+/, `$1${host}`), {
          r: tries,
        });
      }
      return request;
    });
}
