import type { AppConfig } from "../schema";

export interface AppConfigResponseArtifact {
  body: ArrayBuffer;
  sha256: string;
}

/** One external response contract for freshly compiled and cached artifacts. */
export function createAppConfigResponse(
  appConfig: AppConfig,
  artifact: AppConfigResponseArtifact,
  request?: Request,
  updateIntervalHours = 24,
): Response {
  const etag = `"${artifact.sha256}"`;
  const headers: Record<string, string> = {
    "content-type": "text/yaml; charset=utf-8",
    "profile-update-interval": String(updateIntervalHours),
    etag,
  };
  const displayName = appConfig.overrideName || appConfig.name;
  if (displayName) {
    const encoded = encodeURIComponent(displayName);
    headers["content-disposition"] = `attachment; filename="${encoded}"; filename*=UTF-8''${encoded}`;
  }

  if (isNotModified(request, artifact.sha256)) {
    return new Response(null, { status: 304, headers });
  }
  if (request?.method === "HEAD") return new Response(null, { headers });
  return new Response(artifact.body, { headers });
}

export function isNotModified(request: Request | undefined, sha256: string): boolean {
  const ifNoneMatch = request?.headers.get("if-none-match");
  return Boolean(ifNoneMatch && etagMatches(ifNoneMatch, `"${sha256}"`));
}

// Matches an `If-None-Match` header value (comma-separated list, `*`, or weak
// `W/` prefixed tags) against our strong ETag, ignoring the weak prefix.
function etagMatches(ifNoneMatch: string, etag: string): boolean {
  const strip = (tag: string) => tag.trim().replace(/^W\//, "");
  const target = strip(etag);
  return ifNoneMatch.split(",").some((tag) => tag.trim() === "*" || strip(tag) === target);
}
