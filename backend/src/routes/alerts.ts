import { Router, Request, Response } from "express";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { param } from "express-validator";
import { getPool } from "../db/database";

const router = Router();
router.use(authenticate);

// GET /alerts — unread alerts for current user
router.get("/", async (req: Request, res: Response) => {
  const { rows } = await getPool().query(
    `SELECT id, patient_id, severity, title, body, is_read, read_at, created_at
     FROM alerts
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [req.user!.sub]
  );
  const unread = rows.filter((r) => !r.is_read).length;
  res.json({ data: rows, unreadCount: unread });
});

// PATCH /alerts/:id/read — mark single alert read
router.patch(
  "/:id/read",
  param("id").isUUID(), validate,
  async (req: Request, res: Response) => {
    await getPool().query(
      `UPDATE alerts SET is_read=TRUE, read_at=NOW()
       WHERE id=$1 AND user_id=$2`,
      [req.params.id, req.user!.sub]
    );
    res.json({ message: "Marked as read" });
  }
);

// PATCH /alerts/read-all
router.patch("/read-all", async (req: Request, res: Response) => {
  await getPool().query(
    `UPDATE alerts SET is_read=TRUE, read_at=NOW()
     WHERE user_id=$1 AND is_read=FALSE`,
    [req.user!.sub]
  );
  res.json({ message: "All alerts marked as read" });
});

export default router;
