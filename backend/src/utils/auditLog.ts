import { getPool } from "../db/database";
import { logger } from "./logger";

export type AuditAction =
  | "LOGIN" | "LOGOUT" | "LOGIN_FAILED" | "MFA_SUCCESS" | "MFA_FAILED"
  | "RECORD_VIEW" | "RECORD_CREATE" | "RECORD_UPDATE" | "RECORD_DELETE"
  | "ACCESS_GRANT" | "ACCESS_REVOKE" | "ACCESS_ATTEMPT_DENIED"
  | "MESSAGE_SEND" | "EXPORT_GENERATE" | "PASSWORD_CHANGE" | "SESSION_EXPIRE";

export interface AuditEntry {
  userId?: string;
  action: AuditAction;
  resourceType?: string;
  resourceId?: string;
  patientId?: string;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, unknown>;
  success?: boolean;
}

/**
 * Write an immutable audit log entry.
 * Failures are logged to Winston but never thrown — audit must never
 * interrupt the business flow.
 */
export async function writeAuditLog(entry: AuditEntry): Promise<void> {
  try {
    await getPool().query(
      `INSERT INTO audit_logs
         (user_id, action, resource_type, resource_id, patient_id,
          ip_address, user_agent, details, success)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        entry.userId ?? null,
        entry.action,
        entry.resourceType ?? null,
        entry.resourceId ?? null,
        entry.patientId ?? null,
        entry.ipAddress ?? null,
        entry.userAgent ?? null,
        entry.details ? JSON.stringify(entry.details) : null,
        entry.success ?? true,
      ]
    );
  } catch (err) {
    logger.error("Failed to write audit log", { entry, err });
  }
}
