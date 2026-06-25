import { Router, Request, Response } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { query as qv, param } from "express-validator";
import { getPool } from "../db/database";
import { AppError } from "../middleware/errorHandler";

const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /audit:
 *   get:
 *     tags: [Audit]
 *     summary: Retrieve audit log entries (admin / doctor own-patient scope)
 *     parameters:
 *       - in: query
 *         name: patientId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: userId
 *         schema: { type: string, format: uuid }
 *       - in: query
 *         name: action
 *         schema: { type: string }
 *       - in: query
 *         name: from
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: to
 *         schema: { type: string, format: date-time }
 *       - in: query
 *         name: page
 *         schema: { type: integer, default: 1 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, default: 50, maximum: 200 }
 */
router.get(
  "/",
  requireRole("admin", "doctor"),
  [
    qv("patientId").optional().isUUID(),
    qv("userId").optional().isUUID(),
    qv("action").optional().isString(),
    qv("from").optional().isISO8601(),
    qv("to").optional().isISO8601(),
    qv("page").optional().isInt({ min: 1 }).toInt(),
    qv("limit").optional().isInt({ min: 1, max: 200 }).toInt(),
  ],
  validate,
  async (req: Request, res: Response) => {
    const {
      patientId, userId, action,
      from, to,
      page = 1, limit = 50,
    } = req.query as Record<string, any>;

    const isAdmin = req.user!.role === "admin";
    const conditions: string[] = [];
    const params: any[] = [];
    let idx = 1;

    // Non-admins can only query logs for their own user ID or their patients
    if (!isAdmin) {
      conditions.push(`(al.user_id = $${idx} OR al.patient_id IN (
        SELECT id FROM patients WHERE primary_doctor_id = $${idx}
      ))`);
      params.push(req.user!.sub); idx++;
    }

    if (patientId) { conditions.push(`al.patient_id = $${idx++}`); params.push(patientId); }
    if (userId && isAdmin) { conditions.push(`al.user_id = $${idx++}`); params.push(userId); }
    if (action)    { conditions.push(`al.action = $${idx++}`);    params.push(action); }
    if (from)      { conditions.push(`al.created_at >= $${idx++}`); params.push(from); }
    if (to)        { conditions.push(`al.created_at <= $${idx++}`); params.push(to); }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const offset = (page - 1) * limit;

    const { rows } = await getPool().query(
      `SELECT al.id, al.user_id, al.action, al.resource_type, al.resource_id,
              al.patient_id, al.ip_address, al.user_agent, al.details,
              al.success, al.created_at,
              COUNT(*) OVER() AS total_count
       FROM audit_logs al
       ${where}
       ORDER BY al.created_at DESC
       LIMIT $${idx++} OFFSET $${idx++}`,
      [...params, limit, offset]
    );

    res.json({
      data: rows.map((r) => ({
        id:           r.id,
        userId:       r.user_id,
        action:       r.action,
        resourceType: r.resource_type,
        resourceId:   r.resource_id,
        patientId:    r.patient_id,
        ipAddress:    r.ip_address,
        userAgent:    r.user_agent,
        details:      r.details,
        success:      r.success,
        createdAt:    r.created_at,
      })),
      meta: {
        total: rows[0]?.total_count ?? 0,
        page,
        limit,
      },
    });
  }
);

export default router;
