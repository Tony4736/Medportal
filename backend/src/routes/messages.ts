import { Router, Request, Response } from "express";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { body, param } from "express-validator";
import { getPool } from "../db/database";
import { encrypt, decrypt, encryptNullable, decryptNullable } from "../utils/encryption";
import { writeAuditLog } from "../utils/auditLog";
import { AppError } from "../middleware/errorHandler";

const router = Router();
router.use(authenticate);

// GET /messages — inbox for current user
router.get("/", async (req: Request, res: Response) => {
  const userId = req.user!.sub;
  const { rows } = await getPool().query(
    `SELECT m.id, m.sender_id, m.patient_id, m.status, m.read_at,
            m.subject_encrypted, m.body_encrypted, m.created_at, m.parent_id,
            u.name_encrypted AS sender_name_enc, u.role AS sender_role, u.department AS sender_dept
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.recipient_id = $1
     ORDER BY m.created_at DESC
     LIMIT 50`,
    [userId]
  );

  const messages = rows.map((r) => ({
    id:         r.id,
    senderId:   r.sender_id,
    patientId:  r.patient_id,
    status:     r.status,
    readAt:     r.read_at,
    subject:    decryptNullable(r.subject_encrypted),
    preview:    decrypt(r.body_encrypted).slice(0, 120),
    createdAt:  r.created_at,
    parentId:   r.parent_id,
    sender: {
      name:       decrypt(r.sender_name_enc),
      role:       r.sender_role,
      department: r.sender_dept,
    },
  }));

  res.json({ data: messages });
});

// GET /messages/:id — full message with body
router.get("/:id", param("id").isUUID(), validate, async (req: Request, res: Response) => {
  const { id } = req.params;
  const userId = req.user!.sub;

  const { rows } = await getPool().query(
    `SELECT m.*, u.name_encrypted AS sender_name_enc, u.role, u.department
     FROM messages m JOIN users u ON u.id = m.sender_id
     WHERE m.id = $1 AND (m.recipient_id = $2 OR m.sender_id = $2)`,
    [id, userId]
  );
  if (rows.length === 0) throw new AppError(404, "Message not found");

  const r = rows[0];
  // Mark as read
  if (r.recipient_id === userId && r.status !== "read") {
    await getPool().query(
      `UPDATE messages SET status='read', read_at=NOW() WHERE id=$1`, [id]
    );
  }

  res.json({
    id:        r.id,
    senderId:  r.sender_id,
    subject:   decryptNullable(r.subject_encrypted),
    body:      decrypt(r.body_encrypted),
    patientId: r.patient_id,
    status:    r.status,
    createdAt: r.created_at,
    parentId:  r.parent_id,
    sender:    { name: decrypt(r.sender_name_enc), role: r.role, department: r.department },
  });
});

// POST /messages — send new message
router.post(
  "/",
  [
    body("recipientId").isUUID(),
    body("body").trim().notEmpty().isLength({ max: 5000 }),
    body("subject").optional().trim().isLength({ max: 255 }),
    body("patientId").optional().isUUID(),
    body("parentId").optional().isUUID(),
  ],
  validate,
  async (req: Request, res: Response) => {
    const { recipientId, body: msgBody, subject, patientId, parentId } = req.body;
    const senderId = req.user!.sub;

    const { rows } = await getPool().query(
      `INSERT INTO messages
         (sender_id, recipient_id, patient_id, subject_encrypted, body_encrypted, parent_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, created_at`,
      [
        senderId, recipientId,
        patientId || null,
        encryptNullable(subject),
        encrypt(msgBody),
        parentId || null,
      ]
    );

    // In-app alert for recipient
    await getPool().query(
      `INSERT INTO alerts (user_id, patient_id, severity, title)
       VALUES ($1,$2,'info','New secure message received')`,
      [recipientId, patientId || null]
    );

    await writeAuditLog({
      userId: senderId,
      action: "MESSAGE_SEND",
      resourceType: "message",
      resourceId: rows[0].id,
      patientId: patientId || undefined,
      ipAddress: req.ip,
    });

    res.status(201).json({ id: rows[0].id, createdAt: rows[0].created_at });
  }
);

export default router;
