import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export async function connectDatabase(uri: string = env.MONGO_URI): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);
  // Request payloads are sanitized by `noSqlSanitizeMiddleware` + Zod schemas + explicit ObjectId casts.
  // Avoid global `sanitizeFilter: true` because it wraps legitimate server-side `$in`/`$gt`/`$gte`/`$ne` filters in `$eq`.

  const conn = await mongoose.connect(uri, {
    autoIndex: env.NODE_ENV !== 'production',
    maxPoolSize: 10,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 10000,
  });
  logger.info({ db: conn.connection.name }, 'Connected to MongoDB');
  return conn;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}

/**
 * Execute work inside a MongoDB ACID multi-document transaction.
 * Requires MongoDB replica set (enforced in Docker Compose & production).
 */
export async function withTransaction<T>(
  work: (session: mongoose.ClientSession) => Promise<T>,
): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(
      async () => {
        result = await work(session);
      },
      {
        readConcern: { level: 'snapshot' },
        writeConcern: { w: 'majority' },
      },
    );
    return result;
  } finally {
    await session.endSession();
  }
}

export function isMongoDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: number }).code === 11000
  );
}
