function etagMatches(ifNoneMatch: string, etag: string): boolean {
  const stripWeak = (tag: string) => tag.trim().replace(/^W\//, "");
  const target = stripWeak(etag);
  return ifNoneMatch.split(",").some((tag) => tag.trim() === "*" || stripWeak(tag) === target);
}

/** Force active content to download while preserving the cached representation's metadata. */
export function createPublicStaticFileBodyResponse(response: Response, request?: Request): Response {
  const etag = response.headers.get("etag");
  const ifNoneMatch = request?.headers.get("if-none-match");
  if (etag && ifNoneMatch && etagMatches(ifNoneMatch, etag)) {
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    headers.delete("content-type");
    response = new Response(null, { status: 304, headers });
  }

  response.headers.set("content-disposition", "attachment");
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("content-security-policy", "sandbox; default-src 'none'");
  return response;
}
