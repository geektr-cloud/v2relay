import { createMiddleware } from "hono/factory";

export const baselineSecurityHeaders = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), geolocation=(), microphone=()",
  "content-security-policy": "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
  "strict-transport-security": "max-age=300",
} as const;

/** _headers only covers static assets; apply the same baseline to Worker responses. */
export const baselineSecurity = createMiddleware(async (c, next) => {
  await next();
  for (const [name, value] of Object.entries(baselineSecurityHeaders)) {
    // Mutate locally created responses instead of rebuilding streams and losing Content-Length.
    // Public StaticFile bodies deliberately replace CSP with a download sandbox.
    if (!c.res.headers.has(name)) c.res.headers.set(name, value);
  }
});
