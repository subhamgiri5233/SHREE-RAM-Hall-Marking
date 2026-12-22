import type { ClientSession, Types } from 'mongoose';
import { AuditLogModel } from '../database/models/index.js';
import { sanitizeAuditChanges } from '../utils/http.js';
import { logger } from '../config/logger.js';

export interface AuditEntryInput {
  userId?: string | Types.ObjectId | null;
  userSnapshot?: string;
  action: string;
  entityType: string;
  entityId?: string;
  changes?: unknown;
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
  session?: ClientSession;
}

export async function recordAudit(input: AuditEntryInput): Promise<void> {
  try {
    await AuditLogModel.create(
      [
        {
          userId: input.userId ?? null,
          userSnapshot: input.userSnapshot ?? '',
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId ?? '',
          sanitizedChanges: sanitizeAuditChanges(input.changes),
          ipAddress: input.ipAddress ?? '',
          userAgent: input.userAgent ?? '',
          requestId: input.requestId ?? '',
          timestamp: new Date(),
        },
      ],
      input.session ? { session: input.session } : undefined,
    );
  } catch (err) {
    logger.error({ err, action: input.action }, 'Failed to write audit log entry');
  }
}
