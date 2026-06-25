import { Request, Response } from "express";
import { getPool, withTransaction } from "../db/database";
import { encrypt, decrypt, encryptNullable, decryptNullable } from "../utils/encryption";
import { writeAuditLog } from "../utils/auditLog";
import { AppError } from "../middleware/errorHandler";

// ── List records for patient ──────────────────────────────────
export async function listRecords(req: Request, res: Response): Promise<void> {
  const { patientId } = req.params;
  const { type } = req.query;

  let query = `
    SELECT mr.id, mr.record_type, mr.vitals, mr.is_critical,
           mr.created_at, mr.updated_at, mr.version,
           u.name_encrypted AS author_name_encrypted, u.role AS author_role
    FROM medical_records mr
    JOIN users u ON u.id = mr.author_id
    WHERE mr.patient_id = $1
  `;
  const params: any[] = [patientId];
  if (type) { query += ` AND mr.record_type = $2`; params.push(type); }
  query += ` ORDER BY mr.created_at DESC`;

  const { rows } = await getPool().query(query, params);

  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_VIEW",
    resourceType: "medical_records",
    patientId,
    ipAddress: req.ip,
  });

  const records = rows.map((r) => ({
    id:         r.id,
    type:       r.record_type,
    vitals:     r.vitals,
    isCritical: r.is_critical,
    createdAt:  r.created_at,
    updatedAt:  r.updated_at,
    version:    r.version,
    author:     { name: decrypt(r.author_name_encrypted), role: r.author_role },
  }));

  res.json({ data: records });
}

// ── Get single record (full decryption) ───────────────────────
export async function getRecord(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const { rows } = await getPool().query(
    `SELECT mr.*, u.name_encrypted AS author_name_enc, u.role AS author_role
     FROM medical_records mr JOIN users u ON u.id = mr.author_id
     WHERE mr.id = $1`,
    [id]
  );
  if (rows.length === 0) throw new AppError(404, "Record not found");

  const r = rows[0];
  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_VIEW",
    resourceType: "medical_record",
    resourceId: id,
    patientId: r.patient_id,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
  });

  res.json({
    id:          r.id,
    patientId:   r.patient_id,
    type:        r.record_type,
    diagnosis:   decryptNullable(r.diagnosis_encrypted),
    notes:       decryptNullable(r.notes_encrypted),
    medications: decryptNullable(r.medications_encrypted),
    labResults:  decryptNullable(r.lab_results_encrypted),
    imagingUrl:  decryptNullable(r.imaging_url_encrypted),
    vitals:      r.vitals,
    isCritical:  r.is_critical,
    version:     r.version,
    createdAt:   r.created_at,
    author:      { name: decrypt(r.author_name_enc), role: r.author_role },
  });
}

// ── Create record ─────────────────────────────────────────────
export async function createRecord(req: Request, res: Response): Promise<void> {
  const {
    patientId, recordType, diagnosis, notes, medications,
    labResults, imagingUrl, vitals, isCritical,
  } = req.body;

  const { rows } = await withTransaction(async (client) => {
    return client.query(
      `INSERT INTO medical_records
         (patient_id, author_id, record_type, diagnosis_encrypted, notes_encrypted,
          medications_encrypted, lab_results_encrypted, imaging_url_encrypted,
          vitals, is_critical)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, created_at`,
      [
        patientId,
        req.user!.sub,
        recordType,
        encryptNullable(diagnosis),
        encryptNullable(notes),
        encryptNullable(medications),
        encryptNullable(labResults),
        encryptNullable(imagingUrl),
        vitals ? JSON.stringify(vitals) : null,
        isCritical ?? false,
      ]
    );
  });

  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_CREATE",
    resourceType: "medical_record",
    resourceId: rows[0].id,
    patientId,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
    details: { recordType, isCritical },
  });

  // Auto-alert primary doctor if record is critical
  if (isCritical) {
    const { rows: pt } = await getPool().query(
      `SELECT primary_doctor_id FROM patients WHERE id=$1`, [patientId]
    );
    if (pt[0]?.primary_doctor_id) {
      await getPool().query(
        `INSERT INTO alerts (user_id, patient_id, severity, title, body)
         VALUES ($1,$2,'critical',$3,$4)`,
        [pt[0].primary_doctor_id, patientId,
         "Critical Record Added",
         `A critical ${recordType} record has been added for your patient.`]
      );
    }
  }

  res.status(201).json({ id: rows[0].id, createdAt: rows[0].created_at });
}

// ── Update record (versioned) ─────────────────────────────────
export async function updateRecord(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { diagnosis, notes, medications, labResults, vitals, isCritical } = req.body;

  // Archive old version first
  await withTransaction(async (client) => {
    const { rows: existing } = await client.query(
      `SELECT * FROM medical_records WHERE id=$1`, [id]
    );
    if (existing.length === 0) throw new AppError(404, "Record not found");

    const old = existing[0];
    // Insert archived copy
    await client.query(
      `INSERT INTO medical_records
         (patient_id, author_id, record_type, diagnosis_encrypted, notes_encrypted,
          medications_encrypted, lab_results_encrypted, imaging_url_encrypted,
          vitals, is_critical, previous_version_id, version)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        old.patient_id, old.author_id, old.record_type,
        old.diagnosis_encrypted, old.notes_encrypted,
        old.medications_encrypted, old.lab_results_encrypted,
        old.imaging_url_encrypted, old.vitals, old.is_critical,
        old.previous_version_id, old.version,
      ]
    );

    // Update current
    const sets: string[] = [`version = version + 1`];
    const p: any[] = [];
    let i = 1;
    if (diagnosis !== undefined)   { sets.push(`diagnosis_encrypted=$${i++}`);   p.push(encryptNullable(diagnosis)); }
    if (notes !== undefined)       { sets.push(`notes_encrypted=$${i++}`);       p.push(encryptNullable(notes)); }
    if (medications !== undefined) { sets.push(`medications_encrypted=$${i++}`); p.push(encryptNullable(medications)); }
    if (labResults !== undefined)  { sets.push(`lab_results_encrypted=$${i++}`); p.push(encryptNullable(labResults)); }
    if (vitals !== undefined)      { sets.push(`vitals=$${i++}`);               p.push(JSON.stringify(vitals)); }
    if (isCritical !== undefined)  { sets.push(`is_critical=$${i++}`);          p.push(isCritical); }
    p.push(id);

    await client.query(
      `UPDATE medical_records SET ${sets.join(",")} WHERE id=$${i}`, p
    );
  });

  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_UPDATE",
    resourceType: "medical_record",
    resourceId: id,
    ipAddress: req.ip,
    details: { fields: Object.keys(req.body) },
  });

  res.json({ message: "Record updated", version: "incremented" });
}
