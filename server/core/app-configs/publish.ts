import type { AppConfig } from "./schema";
import { ClashAppConfigPublisher } from "./publishing/clash";
import { D1AppConfigSnapshotAdapter } from "./publishing/d1-snapshot";

/** Publish an already authorized and loaded AppConfig through the Clash implementation. */
export async function publishAppConfig(item: AppConfig, request?: Request): Promise<Response> {
  return new ClashAppConfigPublisher(item, new D1AppConfigSnapshotAdapter()).send(request);
}
