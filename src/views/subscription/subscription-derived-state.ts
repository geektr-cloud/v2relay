export interface DerivedStateFailure {
  label: string;
  error: unknown;
}

interface DerivedStateResult {
  label: string;
  error: unknown;
  result: PromiseSettledResult<unknown>;
}

/** Store loaders may report failures through status.error without rejecting. */
export const collectDerivedStateFailures = (states: readonly DerivedStateResult[]): DerivedStateFailure[] =>
  states.flatMap(({ label, error, result }) => {
    if (error !== null && error !== undefined) return [{ label, error }];
    if (result.status === "rejected") return [{ label, error: result.reason }];
    return [];
  });
