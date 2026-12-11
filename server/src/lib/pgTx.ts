import { getDbClient } from 'express-file-cluster';

export interface PgResult<T = Record<string, unknown>> { rows: T[]; rowCount: number | null }
export interface PgConnection {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgResult<T>>;
  release(): void;
}
export interface PgPool {
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<PgResult<T>>;
  connect(): Promise<PgConnection>;
}
export const pgPool = (): PgPool => getDbClient() as unknown as PgPool;
/** All SQL in an operation uses this one checked-out connection. */
export async function withPgTransaction<T>(work: (client: PgConnection, checkpoint: (step: string) => void) => Promise<T>, options: { failAt?: string } = {}): Promise<T> {
  const client = await pgPool().connect();
  try {
    await client.query('BEGIN');
    const result = await work(client, step => { if (step === options.failAt) throw new Error(`Injected failure: ${step}`); });
    await client.query('COMMIT');
    return result;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
export function postgresCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  if ('code' in error && typeof error.code === 'string') return error.code;
  return 'cause' in error ? postgresCode(error.cause) : undefined;
}
