import { ADMIN_CAPABILITY } from "./schema";

export { ADMIN_CAPABILITY };

/** 只接受唯一的管理能力身份，其他历史或未来身份均不能管理 Passkey。 */
export const isAdminIdentity = (identity: string | undefined): boolean => identity === ADMIN_CAPABILITY;
