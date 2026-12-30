/* ==========================================================================
   UPZ YBSAS — Cloudflare Worker Entrypoint (Static Assets + D1 API)
   Automatically handles /api/* with Cloudflare D1 and serves ./public assets
   ========================================================================== */

import { onRequest } from '../functions/api/[[route]].js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const subPath = url.pathname.replace(/^\/api\/?/, '');
      const route = subPath ? subPath.split('/').filter(Boolean) : [];
      return onRequest({ request, env, ctx, params: { route } });
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('UPZ YBSAS assets binding missing.', { status: 500 });
  }
};
