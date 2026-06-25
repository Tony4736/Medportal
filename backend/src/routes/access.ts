import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { body, param } from "express-validator";
import { grantAccess, revokeAccess, listPatientGrants } from "../controllers/access.controller";

const router = Router();
router.use(authenticate);

/**
 * @openapi
 * /access:
 *   post:
 *     tags: [Access]
 *     summary: Grant a clinician access to a patient record
 *     security: [{ bearerAuth: [] }]
 */
router.post(
  "/",
  requireRole("admin", "doctor"),
  [
    body("patientId").isUUID(),
    body("grantedTo").isUUID(),
    body("accessLevel").isIn(["full", "view_only", "labs_only", "imaging_only", "notes_only"]),
    body("duration").isIn(["shift", "24h", "48h", "7d", "30d", "permanent"]),
    body("purpose").trim().isLength({ min: 5, max: 500 }),
  ],
  validate,
  grantAccess
);

/**
 * @openapi
 * /access/{id}:
 *   delete:
 *     tags: [Access]
 *     summary: Revoke an existing access grant
 */
router.delete(
  "/:id",
  requireRole("admin", "doctor"),
  param("id").isUUID(), validate,
  revokeAccess
);

/**
 * @openapi
 * /access/patient/{patientId}:
 *   get:
 *     tags: [Access]
 *     summary: List all active grants for a patient
 */
router.get(
  "/patient/:patientId",
  param("patientId").isUUID(), validate,
  listPatientGrants
);

export default router;
