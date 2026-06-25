// ─── patients.ts ─────────────────────────────────────────────
import { Router } from "express";
import { authenticate, requireRole, requirePatientAccess } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { body, param, query as qv } from "express-validator";
import {
  listPatients, getPatient, createPatient, updatePatient, dischargePatient,
} from "../controllers/patients.controller";

const router = Router();
router.use(authenticate);

router.get("/",        listPatients);
router.get("/:id",     param("id").isUUID(), validate, requirePatientAccess, getPatient);
router.post(
  "/",
  requireRole("admin", "doctor", "nurse"),
  [
    body("mrn").trim().notEmpty(),
    body("name").trim().notEmpty(),
    body("dob").isISO8601(),
    body("sex").isIn(["M", "F", "O"]),
    body("department").notEmpty(),
  ],
  validate,
  createPatient
);
router.put(
  "/:id",
  requireRole("admin", "doctor", "nurse"),
  param("id").isUUID(), validate,
  requirePatientAccess,
  updatePatient
);
router.patch(
  "/:id/discharge",
  requireRole("admin", "doctor"),
  param("id").isUUID(), validate,
  requirePatientAccess,
  dischargePatient
);

export default router;
