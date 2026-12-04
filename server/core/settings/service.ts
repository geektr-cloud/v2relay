import { and, eq } from "drizzle-orm";
import { db } from "@server/db";
import { setting } from "@server/schema";

/** Internal key/value storage. Authentication keys never use a public settings API. */
export const getSetting = async (key: string): Promise<string | null> => {
  const row = await db.select({ value: setting.value }).from(setting).where(eq(setting.key, key)).get();
  return row?.value ?? null;
};

export const setSetting = async (key: string, value: string): Promise<void> => {
  await db.insert(setting).values({ key, value }).onConflictDoUpdate({ target: setting.key, set: { value } });
};

/** Atomic compare-and-swap for singleton values; no interactive transaction is needed. */
export const updateSettingIfCurrent = async (
  key: string,
  currentValue: string,
  nextValue: string,
): Promise<boolean> => {
  const row = await db
    .update(setting)
    .set({ value: nextValue })
    .where(and(eq(setting.key, key), eq(setting.value, currentValue)))
    .returning({ key: setting.key })
    .get();
  return row !== undefined;
};

/** Insert-only initialization for internal secrets; concurrent callers keep the stored winner. */
export const insertSettingIfAbsent = async (key: string, value: string): Promise<void> => {
  await db.insert(setting).values({ key, value }).onConflictDoNothing();
};

export const deleteSetting = async (key: string): Promise<void> => {
  await db.delete(setting).where(eq(setting.key, key));
};
