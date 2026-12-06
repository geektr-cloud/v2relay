import { env } from "cloudflare:workers";
import { HttpErr } from "@geektr.cloud/acrux-server";
import {
  CACHE_MANIFEST_VERSION,
  RULESET_CACHE_TTL_SECONDS,
  RULESET_PARSER_VERSION,
  cacher,
  cacheKeys,
  deleteCacheManifest,
  readCacheManifest,
  readVersionedCacheBody,
  sha256Hex,
  writeVersionedCache,
  type VersionedCacheManifest,
} from "@server/cache";
import { RuleCollection } from "@server/pkgs/rules";
import {
  fetchBounded,
  upstreamErrorCategory,
  UpstreamError,
  type UpstreamErrorCategory,
} from "@server/utils/bounded-fetch";
import { parsedRules, type ParsedRules, type RulesetCacheStatus } from "./schema";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36";

export const MAX_RULESET_BYTES = 8 * 1024 * 1024;

export type RulesetFailureCause = UpstreamErrorCategory | "kv-read-failed" | "invalid-json" | "schema-mismatch";

export type ParsedCacheStatus = {
  cachedAt: string;
  sourceFingerprint: string;
  counts: { classical: number; domain: number; ipcidr: number };
};

export type ParsedCacheVersion = { contentHash: string; expiresAt: string | null };

export type ParsedCollectionResult =
  | {
      ok: true;
      collection: RuleCollection;
      version: ParsedCacheVersion;
      parsedCopy:
        { status: "hit" } | { status: "miss"; cacheStatus: RulesetCacheStatus; parsedStatus: ParsedCacheStatus };
    }
  | {
      ok: false;
      diagnostic: {
        rulesetId: string;
        reason: "unavailable" | "corrupt-parsed-copy";
        cause: RulesetFailureCause | "refresh-failed";
      };
    };

export type ParsedVersionResult =
  { ok: true; version: ParsedCacheVersion } | Extract<ParsedCollectionResult, { ok: false }>;

type RulesetRef = { id: string; url: string; rules: string };
type StoredRulesetCacheStatus = RulesetCacheStatus & { sourceFingerprint: string };
type RawManifest = VersionedCacheManifest<StoredRulesetCacheStatus>;
type ParsedManifest = VersionedCacheManifest<ParsedCacheStatus> & {
  rawHash: string;
  parserVersion: string;
};
type RawSnapshot = { body: ArrayBuffer; cacheStatus: StoredRulesetCacheStatus; contentHash: string };
type RefreshResult = { response: Response; cacheStatus: RulesetCacheStatus; contentHash: string };
type ParsedResult = {
  parsed: ParsedRules;
  collection: RuleCollection;
  cacheStatus: RulesetCacheStatus;
  parsedStatus: ParsedCacheStatus;
  version: ParsedCacheVersion;
};

const parseRulesets = cacher<{ key: string; load: () => Promise<ParsedResult> }, ParsedResult>(
  (options) => options.key,
  (options) => options.load(),
);

const refreshRulesets = cacher<{ key: string; load: () => Promise<RawSnapshot> }, RawSnapshot>(
  (options) => options.key,
  (options) => options.load(),
);

function createRefreshResult(snapshot: RawSnapshot): RefreshResult {
  const { body, cacheStatus, contentHash } = snapshot;
  const response = new Response(body, {
    headers: {
      "content-type": cacheStatus.contentType,
      "content-length": String(cacheStatus.size),
    },
  });
  return { response, cacheStatus, contentHash };
}

function isExpired(expiresAt: string | null): boolean {
  if (expiresAt === null) return true;
  const expires = Date.parse(expiresAt);
  return !Number.isFinite(expires) || expires <= Date.now();
}

function absoluteExpiry(cachedAt: string): string {
  return new Date(Date.parse(cachedAt) + RULESET_CACHE_TTL_SECONDS * 1000).toISOString();
}

export async function rulesetSourceFingerprint(ref: Pick<RulesetRef, "url" | "rules">): Promise<string> {
  return sha256Hex(JSON.stringify({ url: ref.url, rules: ref.rules }));
}

export function rulesetErrorDiagnostic(error: unknown): {
  category: RulesetFailureCause | "refresh-failed";
  status?: number;
} {
  const category = upstreamErrorCategory(error);
  return error instanceof UpstreamError && error.status !== undefined
    ? { category, status: error.status }
    : { category };
}

export class RulesetManager {
  readonly id: string;
  readonly url: string;
  readonly rules: string;

  constructor(ref: RulesetRef);
  constructor(id: string, url: string, rules?: string);
  constructor(idOrRef: string | RulesetRef, url?: string, rules?: string) {
    if (typeof idOrRef === "string") {
      this.id = idOrRef;
      this.url = url ?? "";
      this.rules = rules ?? "";
    } else {
      this.id = idOrRef.id;
      this.url = idOrRef.url;
      this.rules = idOrRef.rules;
    }
  }

  private get inline(): boolean {
    return this.rules !== "";
  }

  async get(options: { maxAge?: number } = {}): Promise<RefreshResult> {
    if (this.inline) return this.buildInline();

    const cached = this.url && options.maxAge !== undefined && options.maxAge <= 0 ? null : await this.readCached();
    if (cached && RulesetManager.isFresh(cached.cacheStatus.cachedAt, options.maxAge)) return cached;

    if (!this.url) {
      if (cached) return cached;
      throw HttpErr(400, "Ruleset has neither url nor rules");
    }

    return this.refresh();
  }

  private async refresh(): Promise<RefreshResult> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    const snapshot = await refreshRulesets({
      key: JSON.stringify({ id: this.id, sourceFingerprint }),
      load: async () => {
        const upstream = await this.fetchUpstream();
        return this.write(upstream.body, upstream.contentType, this.url);
      },
    });
    return createRefreshResult(snapshot);
  }

  /**
   * maxAge is only an upstream age gate. The raw manifest independently expires
   * after 24 hours, even when maxAge is undefined.
   */
  private static isFresh(cachedAt: string, maxAge?: number): boolean {
    if (maxAge === undefined) return true;
    if (maxAge <= 0) return false;
    const ageSec = (Date.now() - new Date(cachedAt).getTime()) / 1000;
    return ageSec < maxAge;
  }

  /** Parse the selected raw generation and replace the independent 24-hour parsed pointer. */
  async getParsed(options: { maxAge?: number } = {}): Promise<ParsedResult> {
    const { response, cacheStatus, contentHash: rawHash } = await this.get(options);
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    return parseRulesets({
      key: JSON.stringify({ id: this.id, sourceFingerprint, rawHash, parserVersion: RULESET_PARSER_VERSION }),
      load: async () => {
        const text = await response.text();
        const collection = RuleCollection.fromRuleList(text);
        const parsed = { ...collection.toGroups(), match: collection.hasMatch };
        const body = collection.toJSON();
        const contentHash = await sha256Hex(body);
        const cachedAt = new Date().toISOString();
        const expiresAt = absoluteExpiry(cachedAt);

        const parsedStatus: ParsedCacheStatus = {
          cachedAt,
          sourceFingerprint,
          counts: {
            classical: parsed.classical.length,
            domain: parsed.domain.length,
            ipcidr: parsed.ipcidr.length,
          },
        };
        const manifest: ParsedManifest = {
          version: CACHE_MANIFEST_VERSION,
          contentHash,
          cacheStatus: parsedStatus,
          expiresAt,
          rawHash,
          parserVersion: RULESET_PARSER_VERSION,
        };
        await writeVersionedCache({
          body,
          contentType: "application/json",
          manifestKey: cacheKeys.rulesetParsed.manifest(this.id),
          blobKey: cacheKeys.rulesetParsed.blob(contentHash),
          manifest,
        });

        return { parsed, collection, cacheStatus, parsedStatus, version: { contentHash, expiresAt } };
      },
    });
  }

  /** Read only manifest identity for publication-cache lookups, not the parsed body. */
  async getParsedVersion(): Promise<ParsedVersionResult> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    try {
      const manifest = await this.currentParsedManifest(sourceFingerprint);
      if (manifest) {
        return { ok: true, version: { contentHash: manifest.contentHash, expiresAt: manifest.expiresAt } };
      }
    } catch {
      return this.parsedFailure("unavailable", "kv-read-failed");
    }

    try {
      const { version } = await this.getParsed();
      return { ok: true, version };
    } catch (error) {
      return this.parsedFailure("unavailable", rulesetErrorDiagnostic(error).category);
    }
  }

  /** Return only a parsed generation tied to the current source and raw snapshot. */
  async getParsedCollection(): Promise<ParsedCollectionResult> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    let storedText: string | null = null;
    let storedManifest: ParsedManifest | null = null;

    try {
      const manifest = await this.currentParsedManifest(sourceFingerprint);
      if (manifest) {
        const body = await readVersionedCacheBody({
          namespace: "ruleset-parsed",
          blobKey: cacheKeys.rulesetParsed.blob(manifest.contentHash),
          contentType: "application/json",
          cacheHash: await sha256Hex(
            JSON.stringify({
              sourceFingerprint,
              rawHash: manifest.rawHash,
              parsedContentHash: manifest.contentHash,
              parserVersion: manifest.parserVersion,
            }),
          ),
          manifest,
        });
        if (body) {
          storedText = new TextDecoder().decode(body);
          storedManifest = manifest;
        }
      }
    } catch {
      return this.parsedFailure("unavailable", "kv-read-failed");
    }

    if (storedText !== null && storedManifest) {
      try {
        const document: unknown = JSON.parse(storedText);
        if (!parsedRules.safeParse(document).success) {
          return this.parsedFailure("corrupt-parsed-copy", "schema-mismatch");
        }
        const contentHash = await sha256Hex(storedText);
        if (contentHash !== storedManifest.contentHash) {
          return this.parsedFailure("corrupt-parsed-copy", "schema-mismatch");
        }
        return {
          ok: true,
          collection: RuleCollection.fromJson(storedText),
          parsedCopy: { status: "hit" },
          version: { contentHash, expiresAt: storedManifest.expiresAt },
        };
      } catch (error) {
        if (error instanceof SyntaxError) return this.parsedFailure("corrupt-parsed-copy", "invalid-json");
        return this.parsedFailure("corrupt-parsed-copy", "schema-mismatch");
      }
    }

    try {
      const { collection, cacheStatus, parsedStatus, version } = await this.getParsed();
      return { ok: true, collection, parsedCopy: { status: "miss", cacheStatus, parsedStatus }, version };
    } catch (error) {
      return this.parsedFailure("unavailable", rulesetErrorDiagnostic(error).category);
    }
  }

  private async currentParsedManifest(sourceFingerprint: string): Promise<ParsedManifest | null> {
    const [rawHash, manifest] = await Promise.all([
      this.currentRawHash(sourceFingerprint),
      readCacheManifest<ParsedManifest>(cacheKeys.rulesetParsed.manifest(this.id)),
    ]);
    if (
      !rawHash ||
      manifest?.version !== CACHE_MANIFEST_VERSION ||
      manifest.cacheStatus.sourceFingerprint !== sourceFingerprint ||
      manifest.rawHash !== rawHash ||
      manifest.parserVersion !== RULESET_PARSER_VERSION ||
      isExpired(manifest.expiresAt)
    ) {
      return null;
    }
    return manifest;
  }

  private async currentRawHash(sourceFingerprint: string): Promise<string | null> {
    if (this.inline) return sha256Hex(this.rules);
    const manifest = await readCacheManifest<RawManifest>(cacheKeys.rulesetRaw.manifest(this.id));
    if (manifest?.version !== CACHE_MANIFEST_VERSION || manifest.cacheStatus.sourceFingerprint !== sourceFingerprint) {
      return null;
    }
    return manifest.contentHash;
  }

  private parsedFailure(
    reason: "unavailable" | "corrupt-parsed-copy",
    cause: RulesetFailureCause | "refresh-failed",
  ): ParsedCollectionResult {
    return { ok: false, diagnostic: { rulesetId: this.id, reason, cause } };
  }

  private async buildInline(): Promise<RefreshResult> {
    const body = new TextEncoder().encode(this.rules).buffer as ArrayBuffer;
    const contentType = "text/plain; charset=utf-8";
    const cacheStatus: StoredRulesetCacheStatus = {
      sourceUrl: "inline",
      sourceFingerprint: await rulesetSourceFingerprint(this),
      size: body.byteLength,
      cachedAt: new Date().toISOString(),
      contentType,
    };
    return createRefreshResult({ body, cacheStatus, contentHash: await sha256Hex(body) });
  }

  private async readCached(): Promise<RefreshResult | null> {
    const sourceFingerprint = await rulesetSourceFingerprint(this);
    const manifest = await readCacheManifest<RawManifest>(cacheKeys.rulesetRaw.manifest(this.id));
    if (
      manifest?.version !== CACHE_MANIFEST_VERSION ||
      manifest.cacheStatus.sourceFingerprint !== sourceFingerprint ||
      isExpired(manifest.expiresAt)
    ) {
      return null;
    }

    const body = await readVersionedCacheBody({
      namespace: "ruleset-raw",
      blobKey: cacheKeys.rulesetRaw.blob(manifest.contentHash),
      contentType: manifest.cacheStatus.contentType,
      cacheHash: await sha256Hex(JSON.stringify({ sourceFingerprint, rawHash: manifest.contentHash })),
      manifest,
    });
    return body
      ? createRefreshResult({ body, cacheStatus: manifest.cacheStatus, contentHash: manifest.contentHash })
      : null;
  }

  private async write(body: ArrayBuffer, contentType: string, sourceUrl: string): Promise<RawSnapshot> {
    const cachedAt = new Date().toISOString();
    const cacheStatus: StoredRulesetCacheStatus = {
      sourceUrl,
      sourceFingerprint: await rulesetSourceFingerprint(this),
      size: body.byteLength,
      cachedAt,
      contentType,
    };
    const contentHash = await sha256Hex(body);
    const manifest: RawManifest = {
      version: CACHE_MANIFEST_VERSION,
      contentHash,
      cacheStatus,
      expiresAt: absoluteExpiry(cachedAt),
    };
    await writeVersionedCache({
      body,
      contentType,
      manifestKey: cacheKeys.rulesetRaw.manifest(this.id),
      blobKey: cacheKeys.rulesetRaw.blob(contentHash),
      manifest,
    });

    // rawHash also guards against a new-raw/old-parsed race if this delete fails.
    await deleteCacheManifest(cacheKeys.rulesetParsed.manifest(this.id));
    return { body, cacheStatus, contentHash };
  }

  private async fetchUpstream(): Promise<{ body: ArrayBuffer; contentType: string }> {
    let url = this.url;
    if (env.GITHUB_PROXY && url.includes("github")) {
      url = `${env.GITHUB_PROXY}${url}`;
    }

    return fetchBounded(url, {
      maxBytes: MAX_RULESET_BYTES,
      headers: { "user-agent": USER_AGENT },
    });
  }
}
