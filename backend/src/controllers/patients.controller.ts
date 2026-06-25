import { Request, Response } from "express";
import { getPool, withTransaction } from "../db/database";
import { encrypt, decrypt, encryptNullable, decryptNullable } from "../utils/encryption";
import { writeAuditLog } from "../utils/auditLog";
import { AppError } from "../middleware/errorHandler";

// ── List patients accessible to current user ──────────────────
export async function listPatients(req: Request, res: Response): Promise<void> {
  const userId = req.user!.sub;
  const role   = req.user!.role;
  const { dept, status, search, page = 1, limit = 20 } = req.query;

  const offset = (Number(page) - 1) * Number(limit);

  // Admins see all; others see only their patients or granted ones
  const baseWhere = role === "admin"
    ? "WHERE p.is_active = TRUE"
    : `WHERE p.is_active = TRUE AND (
        p.primary_doctor_id = $1
        OR EXISTS (
          SELECT 1 FROM doctor_patient_access dpa
          WHERE dpa.patient_id = p.id AND dpa.granted_to = $1
            AND dpa.is_revoked = FALSE AND (dpa.expires_at IS NULL OR dpa.expires_at > NOW())
        )
      )`;

  const params: any[] = role === "admin" ? [] : [userId];
  let paramIdx = params.length + 1;

  let filterClause = "";
  if (dept) { filterClause += ` AND p.department = $${paramIdx++}`; params.push(dept); }
  if (status === "admitted") { filterClause += ` AND p.admitted_at IS NOT NULL AND p.discharged_at IS NULL`; }
  if (status === "discharged") { filterClause += ` AND p.discharged_at IS NOT NULL`; }

  const query = `
    SELECT p.id, p.mrn, p.name_encrypted, p.blood_type, p.sex,
           p.department, p.admitted_at, p.discharged_at,
           p.primary_doctor_id,
           u.name_encrypted AS doctor_name_encrypted,
           COUNT(*) OVER() AS total_count
    FROM patients p
    LEFT JOIN users u ON u.id = p.primary_doctor_id
    ${baseWhere}${filterClause}
    ORDER BY p.admitted_at DESC NULLS LAST
    LIMIT $${paramIdx++} OFFSET $${paramIdx++}
  `;
  params.push(Number(limit), offset);

  const { rows } = await getPool().query(query, params);

  const patients = rows.map((r) => ({
    id:           r.id,
    mrn:          r.mrn,
    name:         decrypt(r.name_encrypted),
    bloodType:    r.blood_type,
    sex:          r.sex,
    department:   r.department,
    admittedAt:   r.admitted_at,
    dischargedAt: r.discharged_at,
    primaryDoctor: r.doctor_name_encrypted ? decrypt(r.doctor_name_encrypted) : null,
  }));

  // Search client-side (after decryption) — for large datasets move to dedicated search service
  const filtered = search
    ? patients.filter((p) =>
        p.name.toLowerCase().includes((search as string).toLowerCase()) ||
        p.mrn.toLowerCase().includes((search as string).toLowerCase())
      )
    : patients;

  res.json({
    data: filtered,
    meta: { total: rows[0]?.total_count ?? 0, page: Number(page), limit: Number(limit) },
  });
}

// ── Get single patient ────────────────────────────────────────
export async function getPatient(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  const { rows } = await getPool().query(
    `SELECT p.*, u.name_encrypted AS doctor_name_encrypted
     FROM patients p
     LEFT JOIN users u ON u.id = p.primary_doctor_id
     WHERE p.id = $1`,
    [id]
  );
  if (rows.length === 0) throw new AppError(404, "Patient not found");

  const p = rows[0];
  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_VIEW",
    resourceType: "patient",
    resourceId: id,
    patientId: id,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
  });

  res.json({
    id:               p.id,
    mrn:              p.mrn,
    name:             decrypt(p.name_encrypted),
    dob:              decrypt(p.dob_encrypted),
    phone:            decryptNullable(p.phone_encrypted),
    address:          decryptNullable(p.address_encrypted),
    emergencyContact: decryptNullable(p.emergency_contact_encrypted),
    bloodType:        p.blood_type,
    sex:              p.sex,
    department:       p.department,
    admittedAt:       p.admitted_at,
    dischargedAt:     p.discharged_at,
    primaryDoctor:    p.doctor_name_encrypted ? decrypt(p.doctor_name_encrypted) : null,
    createdAt:        p.created_at,
  });
}

// ── Create patient ────────────────────────────────────────────
export async function createPatient(req: Request, res: Response): Promise<void> {
  const {
    mrn, name, dob, phone, address, emergencyContact,
    bloodType, sex, department, admittedAt, primaryDoctorId,
  } = req.body;

  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO patients
         (mrn, name_encrypted, dob_encrypted, phone_encrypted, address_encrypted,
          emergency_contact_encrypted, blood_type, sex, department, admitted_at,
          primary_doctor_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id, mrn, created_at`,
      [
        mrn,
        encrypt(name),
        encrypt(dob),
        encryptNullable(phone),
        encryptNullable(address),
        encryptNullable(emergencyContact),
        bloodType,
        sex,
        department,
        admittedAt || null,
        primaryDoctorId || req.user!.sub,
        req.user!.sub,
      ]
    );
    return rows[0];
  });

  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_CREATE",
    resourceType: "patient",
    resourceId: result.id,
    patientId: result.id,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
    details: { mrn },
  });

  res.status(201).json({ id: result.id, mrn: result.mrn, createdAt: result.created_at });
}

// ── Update patient ────────────────────────────────────────────
export async function updatePatient(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { name, phone, address, emergencyContact, department, dischargedAt } = req.body;

  const setClauses: string[] = [];
  const params: any[] = [];
  let idx = 1;

  if (name)             { setClauses.push(`name_encrypted=$${idx++}`);             params.push(encrypt(name)); }
  if (phone !== undefined) { setClauses.push(`phone_encrypted=$${idx++}`);         params.push(encryptNullable(phone)); }
  if (address !== undefined) { setClauses.push(`address_encrypted=$${idx++}`);     params.push(encryptNullable(address)); }
  if (emergencyContact !== undefined) { setClauses.push(`emergency_contact_encrypted=$${idx++}`); params.push(encryptNullable(emergencyContact)); }
  if (department)       { setClauses.push(`department=$${idx++}`);                 params.push(department); }
  if (dischargedAt !== undefined) { setClauses.push(`discharged_at=$${idx++}`);   params.push(dischargedAt); }

  if (setClauses.length === 0) throw new AppError(400, "No fields to update");

  params.push(id);
  const { rowCount } = await getPool().query(
    `UPDATE patients SET ${setClauses.join(",")} WHERE id=$${idx}`,
    params
  );
  if (rowCount === 0) throw new AppError(404, "Patient not found");

  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_UPDATE",
    resourceType: "patient",
    resourceId: id,
    patientId: id,
    ipAddress: req.ip,
    userAgent: req.headers["user-agent"],
    details: { fields: Object.keys(req.body) },
  });

  res.json({ message: "Patient updated" });
}

// ── Discharge patient ─────────────────────────────────────────
export async function dischargePatient(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  await getPool().query(
    `UPDATE patients SET discharged_at=NOW() WHERE id=$1`, [id]
  );
  await writeAuditLog({
    userId: req.user!.sub,
    action: "RECORD_UPDATE",
    resourceType: "patient",
    resourceId: id,
    patientId: id,
    ipAddress: req.ip,
    details: { action: "discharge" },
  });
  res.json({ message: "Patient discharged" });
}
