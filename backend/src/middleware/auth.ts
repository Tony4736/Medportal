import { Request, Response, NextFunction } from "express";
import { verifyAccessToken, AccessTokenPayload } from "../utils/jwt";
import { writeAuditLog } from "../utils/auditLog";
import { AppError } from "./errorHandler";

// Extend Express Request
declare global {
  namespace Express {
    interface Request {
      user?: AccessTokenPayload;
    }
  }
}

// ── Extract and verify access token ──────────────────────────
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  // Support both Authorization header and HttpOnly cookie
  const authHeader = req.headers.authorization;
  const cookieToken = req.cookies?.access_token;

  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice(7)
    : cookieToken;

  if (!token) throw new AppError(401, "Authentication required");

  try {
    req.user = verifyAccessToken(token);
    next();
  } catch (err: any) {
    throw new AppError(401, err.name === "TokenExpiredError" ? "Token expired" : "Invalid token");
  }
}

// ── Role-based access control ─────────────────────────────────
export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AppError(401, "Not authenticated");
    if (!roles.includes(req.user.role)) {
      writeAuditLog({
        userId: req.user.sub,
        action: "ACCESS_ATTEMPT_DENIED",
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        details: { requiredRoles: roles, userRole: req.user.role, path: req.path },
        success: false,
      });
      throw new AppError(403, "Insufficient permissions");
    }
    next();
  };
}

// ── Department guard (e.g. only Radiology can upload imaging) ─
export function requireDepartment(...depts: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) throw new AppError(401, "Not authenticated");
    if (!depts.includes(req.user.department)) {
      throw new AppError(403, "Department access denied");
    }
    next();
  };
}

// ── Validate patient access grant ────────────────────────────
import { getPool } from "../db/database";

export async function requirePatientAccess(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  const patientId = req.params.patientId || req.body.patientId;
  const userId = req.user!.sub;
  const role = req.user!.role;

  // Admins bypass
  if (role === "admin") return next();

  const { rows } = await getPool().query(
    `SELECT 1 FROM patients p
     WHERE p.id = $1
       AND (
         p.primary_doctor_id = $2
         OR EXISTS (
           SELECT 1 FROM doctor_patient_access dpa
           WHERE dpa.patient_id = p.id
             AND dpa.granted_to = $2
             AND dpa.is_revoked = FALSE
             AND (dpa.expires_at IS NULL OR dpa.expires_at > NOW())
         )
       )`,
    [patientId, userId]
  );

  if (rows.length === 0) {
    await writeAuditLog({
      userId,
      action: "ACCESS_ATTEMPT_DENIED",
      resourceType: "patient",
      resourceId: patientId,
      patientId,
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
      details: { reason: "no_access_grant" },
      success: false,
    });
    throw new AppError(403, "You do not have access to this patient's records");
  }

  next();
}
