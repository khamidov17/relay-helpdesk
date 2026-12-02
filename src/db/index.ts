import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

const cached = globalThis as typeof globalThis & { relaySql?: ReturnType<typeof postgres> };
export const sqlClient =
  cached.relaySql ??
  postgres(process.env.DATABASE_URL ?? 'postgres://relay:relay@localhost:5432/relay', {
    max: Number(process.env.DB_POOL_SIZE || 8),
    prepare: false,
  });
if (process.env.NODE_ENV !== 'production') cached.relaySql = sqlClient;
export const db = drizzle(sqlClient, { schema });
