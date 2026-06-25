import { Request, Response } from "express";
import { getPool, withTransaction } from "../db/database";
import { writeAuditLog } from "../utils/auditLog";
import { AppError } from "../middleware/errorHandler";
import { sendAccessGrantEmail } from "../utils/mailer";
import { decrypt } from "../utils/encryption";

const DURATION_MAP: Record<string, number | null> = {
  shift: 12 * 60,
  "24h": 24 * 60,
  "48h": 48 * 60,
  "7d":  7 * 24 * 60,
  "30d": 30 * 24 * 60,
  permanent: null,
};

// ── Grant access ──────────────────────────────────────────────
export async function grantAccess(req: Request, res: Response): Promise<void> {
  const { patientId, grantedTo, accessLevel, duration, purpose } = req.body;
  const grantedBy = req.user!.sub;

  // Verify granting user owns the patient or is admin
  const { rows: ownership } = await getPool().query(
    `SELECT id FROM patients WHERE id=$1 AND (primary_doctor_id=$2 OR $3='admin')`,
    [patientId, grantedBy, req.user!.role]
  );
  if (ownership.length === 0)
    throw new AppError(403, "Only the primary doctor or admin can grant access");

  // Verify target user exists
  const { rows: targetUser } = await getPool().query(
    `SELECT id, name_encrypted, email_encrypted FROM users WHERE id=$1 AND is_active=TRUE`,
    [grantedTo]
  );
  if (targetUser.length === 0) throw new AppError(404, "Target user not found");

  const minutesOffset = DURATION_MAP[duration];
  const expiresAt = minutesOffset
    ? new Date(Date.now() + minutesOffset * 60 * 1000)
    : null;

  const result = await withTransaction(async (client) => {
    // Revoke any existing active grant for this pair first (upsert-like)
    await client.query(
      `UPDATE doctor_patient_access
       SET is_revoked=TRUE, revoked_at=NOW(), revoked_by=$1
       WHERE patient_id=$2 AND granted_to=$3 AND is_revoked=FALSE`,
      [grantedBy, patientId, grantedTo]
    );

    const { rows } = await client.query(
      `INSERT INTO doctor_patient_access
         (patient_id, granted_to, granted_by, access_level, duration_type, expires_at, purpose)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, created_at`,
      [patientId, grantedTo, grantedBy, accessLevel, duration, expiresAt, purpose]
    );
    return rows[0];
  });

  await writeAuditLog({
    userId: grantedBy,
    action: "ACCESS_GRANT",
    resourceType: "doctor_patient_access",
    resourceId: result.id,
    patientId,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
    details: { grantedTo, accessLevel, duration, purpose, expiresAt },
  });

  // Fire-and-forget notification email
  const targetName  = decrypt(targetUser[0].name_encrypted);
  const targetEmail = decrypt(targetUser[0].email_encrypted);
  sendAccessGrantEmail(targetEmail, targetName, patientId, purpose, expiresAt).catch(() => {});

  // Create in-app alert for the grantee
  await getPool().query(
    `INSERT INTO alerts (user_id, patient_id, severity, title, body)
     VALUES ($1,$2,'info',$3,$4)`,
    [
      grantedTo,
      patientId,
      "Record Access Granted",
      `You have been granted ${accessLevel} access to a patient record. Purpose: ${purpose}`,
    ]
  );

  res.status(201).json({
    id: result.id,
    expiresAt,
    message: "Access granted and notification sent",
  });
}

// ── Revoke access ─────────────────────────────────────────────
export async function revokeAccess(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const userId = req.user!.sub;

  const { rows } = await getPool().query(
    `UPDATE doctor_patient_access
     SET is_revoked=TRUE, revoked_at=NOW(), revoked_by=$1
     WHERE id=$2 AND is_revoked=FALSE
     RETURNING patient_id, granted_to`,
    [userId, id]
  );
  if (rows.length === 0) throw new AppError(404, "Active access grant not found");

  await writeAuditLog({
    userId,
    action: "ACCESS_REVOKE",
    resourceType: "doctor_patient_access",
    resourceId: id,
    patientId: rows[0].patient_id,
    ipAddress: req.ip,
    details: { revokedFrom: rows[0].granted_to },
  });

  res.json({ message: "Access revoked" });
}

// ── List active grants for a patient ─────────────────────────
export async function listPatientGrants(req: Request, res: Response): Promise<void> {
  const { patientId } = req.params;

  const { rows } = await getPool().query(
    `SELECT dpa.id, dpa.access_level, dpa.duration_type, dpa.expires_at,
            dpa.purpose, dpa.created_at,
            u.name_encrypted, u.role, u.department
     FROM doctor_patient_access dpa
     JOIN users u ON u.id = dpa.granted_to
     WHERE dpa.patient_id=$1 AND dpa.is_revoked=FALSE
     ORDER BY dpa.created_at DESC`,
    [patientId]
  );

  const grants = rows.map((r) => ({
    id:          r.id,
    accessLevel: r.access_level,
    duration:    r.duration_type,
    expiresAt:   r.expires_at,
    purpose:     r.purpose,
    grantedAt:   r.created_at,
    grantedTo: {
      name:       decrypt(r.name_encrypted),
      role:       r.role,
      department: r.department,
    },
  }));

  res.json({ data: grants });
}
