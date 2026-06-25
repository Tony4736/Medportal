// ════════════════════════════════════════════════════════════
// medicalRecords.ts
// ════════════════════════════════════════════════════════════
import { Router } from "express";
import { authenticate, requireRole, requirePatientAccess } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { body, param } from "express-validator";
import { listRecords, getRecord, createRecord, updateRecord } from "../controllers/records.controller";

const recordsRouter = Router();
recordsRouter.use(authenticate);

recordsRouter.get(
  "/patient/:patientId",
  param("patientId").isUUID(), validate,
  requirePatientAccess,
  listRecords
);
recordsRouter.get(
  "/:id",
  param("id").isUUID(), validate,
  getRecord
);
recordsRouter.post(
  "/",
  requireRole("admin", "doctor", "nurse", "radiologist"),
  [
    body("patientId").isUUID(),
    body("recordType").notEmpty(),
  ],
  validate,
  createRecord
);
recordsRouter.put(
  "/:id",
  requireRole("admin", "doctor"),
  param("id").isUUID(), validate,
  updateRecord
);

export default recordsRouter;
