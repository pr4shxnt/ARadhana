import { HttpError } from 'express-file-cluster';

export function normalizeUsername(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-z0-9_]{3,30}$/i.test(value.trim())) {
    throw new HttpError(400, 'Username must contain 3–30 letters, numbers or underscores');
  }
  return value.trim().toLowerCase();
}
export function normalizePhone(value: unknown): string {
  if (typeof value !== 'string' || !/^\+[0-9\s-]+$/.test(value.trim())) {
    throw new HttpError(400, 'Enter an international phone number with a country code, such as +9779801234567');
  }
  const phone = value.trim().replace(/[\s-]/g, '');
  if (!/^\+[0-9]{7,15}$/.test(phone)) throw new HttpError(400, 'Phone number must contain 7–15 digits with a leading +');
  return phone;
}
export function profileDetails(body: Record<string, unknown>, required = false) {
  return {
    ...(required || body.username !== undefined ? { username: normalizeUsername(body.username) } : {}),
    ...(required || body.phone !== undefined ? { phone: normalizePhone(body.phone) } : {}),
  };
}
