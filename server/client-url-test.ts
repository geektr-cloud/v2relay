const COMMON_BLOCKED = new Set(["CN", "HK", "MO", "RU", "BY", "IR", "KP", "SY", "CU"]);
const AI_FEATURES = ["anthropic", "google", "openai"] as const;

type Feature = (typeof AI_FEATURES)[number];
type ClientUrlTestCf = { country?: string; city?: string; region?: string };

const FEATURES = new Set<string>(AI_FEATURES);
const EXTRA_BLOCKED: Record<Feature, ReadonlySet<string>> = {
  anthropic: new Set(["AF"]),
  google: new Set(),
  openai: new Set(["VE"]),
};
const QUERY_KEYS = ["feature", "country", "city", "region"] as const;

type QueryKey = (typeof QUERY_KEYS)[number];

function response(status: 204 | 403): Response {
  return new Response(null, {
    status,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Cache-Control": "no-store",
    },
  });
}

function queryValues(searchParams: URLSearchParams, key: QueryKey): string[] | null {
  const entries = searchParams.getAll(key);
  if (entries.length > 1) return null;
  const entry = entries[0];
  if (entry === undefined) return [];
  const values = entry.split(",").map(normalize).filter(Boolean);
  return values.length > 0 ? values : null;
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function matches(values: string[], actual: string | undefined): boolean {
  return actual !== undefined && values.includes(normalize(actual));
}

export function clientUrlTest(request: Request): Response {
  if (request.method === "OPTIONS") return response(204);
  const searchParams = new URL(request.url).searchParams;
  const values = Object.fromEntries(QUERY_KEYS.map((key) => [key, queryValues(searchParams, key)])) as Record<
    QueryKey,
    string[] | null
  >;
  if (QUERY_KEYS.some((key) => values[key] === null)) return response(403);
  const queries = values as Record<QueryKey, string[]>;

  const requiredFeatures = new Set<Feature>();
  for (const value of queries.feature) {
    if (value === "ai") {
      for (const feature of AI_FEATURES) requiredFeatures.add(feature);
    } else if (FEATURES.has(value)) {
      requiredFeatures.add(value as Feature);
    } else {
      return response(403);
    }
  }

  const cf = request.cf as ClientUrlTestCf | undefined;
  if (requiredFeatures.size > 0) {
    const country = cf?.country?.toUpperCase();
    if (!country || country === "T1") return response(403);
    for (const feature of requiredFeatures) {
      if (COMMON_BLOCKED.has(country) || EXTRA_BLOCKED[feature].has(country)) return response(403);
    }
  }

  const hasGeographyQuery = queries.country.length + queries.city.length + queries.region.length > 0;
  if (
    hasGeographyQuery &&
    !matches(queries.country, cf?.country) &&
    !matches(queries.city, cf?.city) &&
    !matches(queries.region, cf?.region)
  ) {
    return response(403);
  }

  return response(204);
}
