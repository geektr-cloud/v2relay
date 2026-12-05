import { eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { db } from "@server/db";
import { node } from "@server/schema";
import type { Node } from "./schema";

// Node has eleven columns. Nine rows use at most 99 bindings per INSERT, below
// D1's limit of 100 bound parameters per statement.
const INSERT_CHUNK_SIZE = 9;

/**
 * 用 nodes 整体替换 subscriptionId 下的所有节点：
 *   1. 删除该订阅当前的全部 Node
 *   2. 分块插入 nodes；subscriptionId 强制覆盖为入参，appConfigId 强制清空。
 *      调用方应提供稳定 id（如 uuid v5 派生）以保证再次拉取同一订阅的幂等性。
 *
 * 删除 + 写入在同一个 D1 batch 里原子执行；任一步骤失败整体回滚。
 */
export async function batchUpdate(subscriptionId: string, nodes: Node[]): Promise<void> {
  const data = nodes.map((item) => ({ ...item, subscriptionId, appConfigId: null }));
  const statements: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    db.delete(node).where(eq(node.subscriptionId, subscriptionId)),
  ];

  for (let i = 0; i < data.length; i += INSERT_CHUNK_SIZE) {
    statements.push(db.insert(node).values(data.slice(i, i + INSERT_CHUNK_SIZE)));
  }

  await db.batch(statements);
}
