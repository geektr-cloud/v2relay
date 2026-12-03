import type { appConfig } from "@server/core/app-configs";

const CLASH_UPDATE_INTERVAL_MINUTES = 1440;

type AppConfigLink = Pick<appConfig.AppConfig, "name" | "overrideName" | "apiToken">;

export const appConfigSubscriptionUrl = (origin: string, apiToken: string) =>
  apiToken ? `${origin}/sub/${apiToken}` : "";

export const appConfigClashImportUrl = (origin: string, item: AppConfigLink) => {
  const url = appConfigSubscriptionUrl(origin, item.apiToken);
  if (!url) return "";
  const query = new URLSearchParams({
    url,
    name: item.overrideName || item.name,
    "update-interval": String(CLASH_UPDATE_INTERVAL_MINUTES),
  });
  return `clash://install-config?${query.toString()}`;
};
