export type RouteRefMoveDirection = -1 | 1;

/** Return a new order for a valid one-step move, or null at a boundary. */
export const moveRouteRef = (
  values: readonly string[],
  index: number,
  direction: RouteRefMoveDirection,
): string[] | null => {
  const target = index + direction;
  if (!Number.isInteger(index) || index < 0 || index >= values.length || target < 0 || target >= values.length) {
    return null;
  }
  const next = [...values];
  const [id] = next.splice(index, 1);
  if (id === undefined) return null;
  next.splice(target, 0, id);
  return next;
};
