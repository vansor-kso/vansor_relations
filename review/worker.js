import { handleApi } from './api.js';
import assets from './generated-assets.js';

/** Static interface assets and the authenticated durable review API share one Worker. */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/v1/')) return handleApi(request, env, href => Object.hasOwn(assets, href));
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    const file = assets[url.pathname] || (url.pathname.includes('.') ? null : assets['/index.html']);
    if (!file) return new Response('Not found', { status: 404 });
    const headers = {
      'Content-Type': file.type,
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'Cache-Control': url.pathname.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'private, no-store',
      'Content-Security-Policy': `default-src 'self'; script-src 'self' ${(file.scriptHashes || []).join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`,
    };
    if (file.download) headers['Content-Disposition'] = `attachment; filename="${file.download}"`;
    if (request.method === 'HEAD') return new Response(null, { headers });
    const body = Uint8Array.from(atob(file.base64), char => char.charCodeAt(0));
    return new Response(body, { headers });
  },
};
