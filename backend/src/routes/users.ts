import { Router, Request, Response } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { getPool } from "../db/database";
import { decrypt } from "../utils/encryption";

const router = Router();
router.use(authenticate);

// GET /users/search?q=patel&role=surgeon  — used by access grant modal
router.get("/search", async (req: Request, res: Response) => {
  const { q, role, dept } = req.query as Record<string, string>;

  const { rows } = await getPool().query(
    `SELECT id, employee_id, name_encrypted, role, department
     FROM users
     WHERE is_active = TRUE
       AND ($1::text IS NULL OR role = $1)
       AND ($2::text IS NULL OR department = $2)
     ORDER BY role, department
     LIMIT 30`,
    [role || null, dept || null]
  );

  const users = rows
    .map((r) => ({
      id:         r.id,
      employeeId: r.employee_id,
      name:       decrypt(r.name_encrypted),
      role:       r.role,
      department: r.department,
    }))
    .filter((u) =>
      !q || u.name.toLowerCase().includes(q.toLowerCase()) ||
      u.employeeId.toLowerCase().includes(q.toLowerCase())
    );

  res.json({ data: users });
});

// GET /users/me — current user profile
router.get("/me", async (req: Request, res: Response) => {
  const { rows } = await getPool().query(
    `SELECT id, employee_id, name_encrypted, email_encrypted,
            role, department, last_login_at, is_mfa_enabled
     FROM users WHERE id = $1`,
    [req.user!.sub]
  );
  if (!rows[0]) { res.status(404).json({ error: "Not found" }); return; }
  const u = rows[0];
  res.json({
    id:           u.id,
    employeeId:   u.employee_id,
    name:         decrypt(u.name_encrypted),
    email:        decrypt(u.email_encrypted),
    role:         u.role,
    department:   u.department,
    lastLoginAt:  u.last_login_at,
    mfaEnabled:   u.is_mfa_enabled,
  });
});

export default router;
