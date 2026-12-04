export type StaticFilePublicUrlOptions = {
  origin?: string;
  sha256?: boolean;
};

/** Build a public capability URL without letting name characters change its path or query. */
export function buildStaticFilePublicUrl(identifier: string, options: StaticFilePublicUrlOptions = {}): string {
  const path = identifier.split("/").map(encodeURIComponent).join("/");
  return `${options.origin ?? ""}/files/${path}${options.sha256 ? "/sha256" : ""}`;
}
