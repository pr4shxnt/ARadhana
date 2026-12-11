import type { User, Admin } from '../model/Identity.js';

/** Deliberate allowlist: account credentials and recovery/session tokens never reach clients. */
export function accountDto(account: User | Admin) {
  return {
    id: account.id, name: account.name, email: account.email, role: account.role,
    isActive: account.isActive, createdAt: account.createdAt, updatedAt: account.updatedAt,
    ...('isVerified' in account ? { isVerified: account.isVerified, avatar: account.avatar ?? null, milestones: [] } : {}),
  };
}
