import type { node } from "@server/core/nodes";

export const NODE_PAGE_SIZE = 50;

export type NodeSource = "manual" | "subscription";

export const nodeSource = (item: Pick<node.Node, "subscriptionId">): NodeSource =>
  item.subscriptionId === null ? "manual" : "subscription";

export const filterNodesBySource = <T extends Pick<node.Node, "subscriptionId">>(items: T[], source: NodeSource): T[] =>
  items.filter((item) => nodeSource(item) === source);

export const nodePageCount = (total: number, pageSize = NODE_PAGE_SIZE): number =>
  Math.max(1, Math.ceil(total / pageSize));

export const clampNodePage = (page: number, total: number, pageSize = NODE_PAGE_SIZE): number =>
  Math.min(Math.max(1, Math.trunc(page) || 1), nodePageCount(total, pageSize));

export const paginateNodes = <T>(items: T[], page: number, pageSize = NODE_PAGE_SIZE): T[] => {
  const current = clampNodePage(page, items.length, pageSize);
  const start = (current - 1) * pageSize;
  return items.slice(start, start + pageSize);
};
