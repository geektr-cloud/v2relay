declare const __V2RELAY_COMPILER_VERSION__: string;

// Production builds inject a SHA-256 over compiler sources and lockfiles. The
// fallback is only for direct Vitest execution, where no artifact is deployed.
export const CLASH_COMPILER_VERSION =
  typeof __V2RELAY_COMPILER_VERSION__ === "string" ? __V2RELAY_COMPILER_VERSION__ : "clash-vitest-only";
