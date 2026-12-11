import { defineTable, type InferRecord } from 'express-file-cluster';

const credentials = {
  name: { type: 'string', required: true },
  email: { type: 'string', required: true, unique: true },
  password: { type: 'string', required: true },
  isActive: { type: 'boolean', required: true, default: true },
  resetToken: { type: 'string' }, resetTokenExpiry: { type: 'date' },
  refreshToken: { type: 'string' }, refreshTokenExpiry: { type: 'date' },
} as const;
export const User = defineTable('User', {
  ...credentials, role: { type: 'string', required: true, default: 'user' },
  avatar: { type: 'string' }, isVerified: { type: 'boolean', required: true, default: false },
  verifyToken: { type: 'string' },
  username: { type: 'string', unique: true },
  phone: { type: 'string' },
  onboardingCompletedAt: { type: 'date' },
});
export const Admin = defineTable('Admin', {
  ...credentials, role: { type: 'string', required: true, default: 'admin' },
  permissions: { type: 'array', of: 'string', required: true, default: [] },
});
export const Role = defineTable('Role', {
  name: { type: 'string', required: true, unique: true },
  description: { type: 'string', required: true },
  permissions: { type: 'array', of: 'string', required: true, default: [] },
});
export const Session = defineTable('Session', {
  user: { type: 'uuid', ref: 'User', onDelete: 'restrict' },
  admin: { type: 'uuid', ref: 'Admin', onDelete: 'restrict' },
  token: { type: 'string', required: true, unique: true },
  ip: { type: 'string', required: true }, userAgent: { type: 'string', required: true },
  expiresAt: { type: 'date', required: true },
  isActive: { type: 'boolean', required: true, default: true },
});
export type User = InferRecord<typeof User>;
export type Admin = InferRecord<typeof Admin>;
export type Role = InferRecord<typeof Role>;
export type Session = InferRecord<typeof Session>;
