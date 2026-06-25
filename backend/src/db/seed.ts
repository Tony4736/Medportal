/**
 * Seed script — creates demo users and one sample patient for local dev.
 * Run: npm run seed
 *
 * NEVER run in production. Demo credentials are well-known.
 */

import "dotenv/config";
import bcrypt from "bcrypt";
import { encrypt } from "../utils/encryption";
import { logger } from "../utils/logger";

// Patch env for standalone execution
process.env.NODE_ENV           ??= "development";
process.env.DATABASE_URL       ??= "postgres://postgres:chinobi@06@localhost:5432/medportal";
process.env.AES_ENCRYPTION_KEY ??= "dev_key_32_bytes_long_exactly!!";
process.env.JWT_ACCESS_SECRET  ??= "dev_access_secret_must_be_32_chars!";
process.env.JWT_REFRESH_SECRET ??= "dev_refresh_secret_must_be_32_char";
process.env.SMTP_HOST          ??= "localhost";
process.env.REDIS_URL          ??= "redis://localhost:6379";

import { connectDatabase, getPool } from "./database";

const BCRYPT_ROUNDS = 12;

interface SeedUser {
  employee_id: string;
  plainEmail:  string;
  plainName:   string;
  password:    string;
  role:        string;
  department:  string;
}

const DEMO_USERS: SeedUser[] = [
  {
    employee_id: "DR-04821",
    plainEmail:  "sarah.chen@medportal.dev",
    plainName:   "Dr. Sarah Chen",
    password:    "Demo@1234!",
    role:        "doctor",
    department:  "ER",
  },
  {
    employee_id: "DR-07140",
    plainEmail:  "arjun.patel@medportal.dev",
    plainName:   "Dr. Arjun Patel",
    password:    "Demo@1234!",
    role:        "surgeon",
    department:  "Cardiology",
  },
  {
    employee_id: "NR-00291",
    plainEmail:  "diana.rivera@medportal.dev",
    plainName:   "Nurse Diana Rivera",
    password:    "Demo@1234!",
    role:        "nurse",
    department:  "ICU",
  },
  {
    employee_id: "DR-09034",
    plainEmail:  "thi.nguyen@medportal.dev",
    plainName:   "Dr. Thi Nguyen",
    password:    "Demo@1234!",
    role:        "radiologist",
    department:  "Radiology",
  },
  {
    employee_id: "AD-00001",
    plainEmail:  "admin@medportal.dev",
    plainName:   "System Administrator",
    password:    "Admin@5678!",
    role:        "admin",
    department:  "Admin",
  },
];

async function seed(): Promise<void> {
  await connectDatabase();
  const pool = getPool();

  logger.info("Starting seed…");

  // ── Users ─────────────────────────────────────────────────
  const userIds: Record<string, string> = {};

  for (const u of DEMO_USERS) {
    const hash = await bcrypt.hash(u.password, BCRYPT_ROUNDS);

    const { rows } = await pool.query(
      `INSERT INTO users
         (employee_id, email_encrypted, name_encrypted, password_hash, role,
          department, is_mfa_enabled)
       VALUES ($1, $2, $3, $4, $5, $6, FALSE)
       ON CONFLICT (employee_id) DO UPDATE
         SET password_hash = EXCLUDED.password_hash
       RETURNING id`,
      [
        u.employee_id,
        encrypt(u.plainEmail),
        encrypt(u.plainName),
        hash,
        u.role,
        u.department,
      ]
    );

    userIds[u.employee_id] = rows[0].id;
    logger.info(`  ✓ User seeded: ${u.employee_id} (${u.role})`);
  }

  // ── Sample patient ────────────────────────────────────────
  const primaryDrId = userIds["DR-04821"];

  const { rows: ptRows } = await pool.query(
    `INSERT INTO patients
       (mrn, name_encrypted, dob_encrypted, blood_type, sex,
        department, admitted_at, primary_doctor_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7,$7)
     ON CONFLICT (mrn) DO NOTHING
     RETURNING id`,
    [
      "PT-00341",
      encrypt("Marcus Webb"),
      encrypt("1972-03-14"),
      "A+",
      "M",
      "ER",
      primaryDrId,
    ]
  );

  if (ptRows.length > 0) {
    const ptId = ptRows[0].id;
    logger.info(`  ✓ Sample patient seeded: PT-00341 (id: ${ptId})`);

    // Allergy
    await pool.query(
      `INSERT INTO allergies (patient_id, allergen_encrypted, reaction_encrypted, severity, recorded_by)
       VALUES ($1,$2,$3,'severe',$4)`,
      [ptId, encrypt("Penicillin"), encrypt("Anaphylaxis"), primaryDrId]
    );

    // Admission note
    await pool.query(
      `INSERT INTO medical_records
         (patient_id, author_id, record_type, diagnosis_encrypted,
          notes_encrypted, vitals, is_critical)
       VALUES ($1,$2,'admission_note',$3,$4,$5,TRUE)`,
      [
        ptId,
        primaryDrId,
        encrypt("Acute Inferior STEMI"),
        encrypt(
          "54M presenting with acute chest pain radiating to jaw, onset 1h ago. " +
          "Diaphoretic. ECG shows ST elevation in II, III, aVF. Activating cath lab."
        ),
        JSON.stringify({ hr: 142, bp: "158/96", spo2: 93, temp: 37.4 }),
      ]
    );

    logger.info("  ✓ Sample records seeded");
  }

  logger.info("\n✅ Seed complete!");
  logger.info("\nDemo credentials (MFA disabled for dev convenience):");
  DEMO_USERS.forEach((u) =>
    logger.info(`  ${u.employee_id.padEnd(10)} | ${u.role.padEnd(12)} | ${u.department.padEnd(12)} | pw: ${u.password}`)
  );

  process.exit(0);
}

seed().catch((err) => {
  logger.error("Seed failed:", err);
  process.exit(1);
});
