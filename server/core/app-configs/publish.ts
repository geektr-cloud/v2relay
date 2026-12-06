import { HttpErr } from "@geektr.cloud/acrux-server";
import { cacher } from "@server/cache/cacher";
import type { AppConfig } from "./schema";
import { ClashAppConfigPublisher } from "./publishing/clash";
import { D1AppConfigSnapshotAdapter } from "./publishing/d1-snapshot";
import { resolveAppConfigDependencies, type AppConfigDependencyState } from "./publishing/dependencies";
import {
  readAppConfigArtifact,
  writeAppConfigArtifact,
  type AppConfigCacheVisibility,
  type StoredAppConfigArtifact,
} from "./publishing/artifact-cache";
import { createAppConfigResponse, isNotModified } from "./publishing/response";

class DependenciesChanged extends Error {}

interface CompileOptions {
  appConfig: AppConfig;
  adapter: D1AppConfigSnapshotAdapter;
  dependencies: AppConfigDependencyState;
  visibility: AppConfigCacheVisibility;
}

// Only in-flight work is shared. Completed YAML values live in Cache API/R2,
// never in an isolate-retained result cache.
const compileArtifact = cacher<CompileOptions, StoredAppConfigArtifact>(
  (options) => `${options.visibility}:${options.appConfig.id}:${options.dependencies.hash}`,
  async (options) => {
    const body = new TextEncoder().encode(
      await new ClashAppConfigPublisher(options.appConfig, options.adapter).serialize(),
    );
    const freshDependencies = await resolveAppConfigDependencies(options.appConfig, new D1AppConfigSnapshotAdapter());
    if (freshDependencies.hash !== options.dependencies.hash) throw new DependenciesChanged();
    const digest = await crypto.subtle.digest("SHA-256", body);
    const sha256 = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return writeAppConfigArtifact({
      appConfigId: options.appConfig.id,
      dependencyHash: options.dependencies.hash,
      visibility: options.visibility,
      body: body.buffer as ArrayBuffer,
      sha256,
      // Dependencies are revalidated before every lookup. The immutable body
      // therefore needs no independent TTL and never bypasses Parsed expiry.
      expiresAt: null,
    });
  },
);

/** Publish an already authorized and loaded AppConfig through the Clash implementation. */
export async function publishAppConfig(item: AppConfig, request?: Request): Promise<Response> {
  const visibility: AppConfigCacheVisibility = request ? "public" : "preview";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const adapter = new D1AppConfigSnapshotAdapter();
    const dependencies = await resolveAppConfigDependencies(item, adapter);
    const includeBody = request?.method !== "HEAD" && !request?.headers.has("if-none-match");
    let artifact = await readAppConfigArtifact({
      appConfigId: item.id,
      dependencyHash: dependencies.hash,
      visibility,
      includeBody,
    });

    if (!artifact) {
      try {
        artifact = await compileArtifact({ appConfig: item, adapter, dependencies, visibility });
      } catch (error) {
        if (error instanceof DependenciesChanged && attempt === 0) continue;
        if (error instanceof DependenciesChanged) throw HttpErr(503, "AppConfig dependencies changed; retry");
        throw error;
      }
    }

    if (!artifact.body && request?.method !== "HEAD" && !isNotModified(request, artifact.sha256)) {
      artifact = await readAppConfigArtifact({
        appConfigId: item.id,
        dependencyHash: dependencies.hash,
        visibility,
        includeBody: true,
      });
    }
    if (!artifact && attempt === 0) continue;
    if (!artifact) throw HttpErr(503, "AppConfig artifact unavailable; retry");
    return createAppConfigResponse(
      item,
      { body: artifact.body ?? new ArrayBuffer(0), sha256: artifact.sha256 },
      request,
    );
  }
  throw HttpErr(503, "AppConfig dependencies changed; retry");
}
