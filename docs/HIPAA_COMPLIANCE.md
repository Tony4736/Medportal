# MedPortal — HIPAA Compliance Documentation

## 1. Protected Health Information (PHI) Data Map

| Table               | PHI Fields (Encrypted)                              | Non-PHI Fields                     |
|---------------------|-----------------------------------------------------|------------------------------------|
| `users`             | email, name, mfa_secret                             | employee_id, role, department      |
| `patients`          | name, dob, ssn, phone, address, emergency_contact  | blood_type, sex, department, mrn   |
| `medical_records`   | diagnosis, notes, medications, lab_results, imaging | vitals (JSONB), record_type        |
| `allergies`         | allergen, reaction                                  | severity                           |
| `messages`          | subject, body                                       | status, created_at                 |
| `audit_logs`        | (none — no PHI in logs)                             | user_id, action, ip, timestamp     |

All PHI fields are encrypted with **AES-256-GCM** at the application layer before being
written to the database. The encryption key is stored in AWS Secrets Manager (production)
or a `.env` file (development only, never committed).

---

## 2. HIPAA Technical Safeguards (§164.312)

### §164.312(a)(1) — Access Controls
- **Unique user identification**: Every user has a unique `employee_id` and `UUID`.
- **Automatic logoff**: Refresh token expires in 7 days; access token in 15 minutes.
  Frontend session idle timeout can be layered via React.
- **Encryption/decryption**: AES-256-GCM for all PHI at rest; TLS 1.3 in transit.

### §164.312(a)(2)(i) — Unique User Identification ✓
Every action is traceable to a specific `user_id` (UUID) in `audit_logs`.

### §164.312(a)(2)(iii) — Automatic Logoff ✓
- JWT access tokens expire after 15 minutes.
- Refresh tokens expire after 7 days.
- `sessionExpireJob` cleans up expired tokens every 15 minutes.
- Account lockout after 5 failed login attempts (15-min lock).

### §164.312(a)(2)(iv) — Encryption and Decryption ✓
- PHI columns: AES-256-GCM with random IV per record.
- Passwords: bcrypt (cost 12).
- Transport: TLS 1.3 (Nginx → client, inter-service).
- Database volume: AES-256 (RDS encryption / dm-crypt).

### §164.312(b) — Audit Controls ✓
The `audit_logs` table records:
- `user_id` — who performed the action
- `action` — what action (ENUM of 15+ action types)
- `resource_type` + `resource_id` — what was accessed
- `patient_id` — which patient was affected
- `ip_address` + `user_agent` — from where
- `success` — whether the action succeeded
- `created_at` — exact timestamp (TIMESTAMPTZ)
- `details` — JSONB with before/after for edits, error codes, etc.

**Immutability**: `DELETE`, `UPDATE`, and `TRUNCATE` are revoked from the
application role on the `audit_logs` table. Logs are partitioned monthly
for retention management without deletion of individual rows.

### §164.312(c)(1) — Integrity Controls ✓
- Medical records use **versioning** — edits archive the previous version as a
  new row (`previous_version_id`), making the full history queryable.
- AES-256-GCM includes an authentication tag that detects tampering.
- TLS provides integrity in transit.

### §164.312(d) — Person or Entity Authentication ✓
- Step 1: Employee ID + bcrypt password.
- Step 2: TOTP (RFC 6238) MFA code via authenticator app.
- JWT tokens signed with HS256; refresh token stored as SHA-256 hash.
- Token rotation on every refresh (prevents token reuse attacks).

### §164.312(e)(1) — Transmission Security ✓
- TLS 1.3 enforced at Nginx load balancer.
- HSTS header with `preload` and `includeSubDomains`.
- All API responses include security headers via `helmet`.

---

## 3. Administrative Safeguards (Procedural)

| Requirement                        | Implementation                                              |
|------------------------------------|-------------------------------------------------------------|
| Security Officer designation       | Assign at organization level                                |
| Workforce training                 | Annual HIPAA training + this system onboarding             |
| Access management procedures       | `doctor_patient_access` table with mandatory purpose field  |
| Contingency plan                   | RDS automated backups + point-in-time recovery             |
| Incident response plan             | CloudWatch alarms → SNS → on-call rotation                 |
| BAA with cloud providers           | Required before go-live (AWS HIPAA BAA available)          |

---

## 4. Access Grant Audit Trail Example

When Dr. Chen grants Dr. Patel access to PT-00341:

```json
{
  "id": 1847,
  "user_id": "dr-chen-uuid",
  "action": "ACCESS_GRANT",
  "resource_type": "doctor_patient_access",
  "resource_id": "grant-uuid",
  "patient_id": "pt-uuid-341",
  "ip_address": "10.0.1.44",
  "user_agent": "Mozilla/5.0 ...",
  "details": {
    "grantedTo": "dr-patel-uuid",
    "accessLevel": "full",
    "duration": "48h",
    "purpose": "STEMI — Urgent Cardiology Consult",
    "expiresAt": "2026-06-10T09:48:00Z"
  },
  "success": true,
  "created_at": "2026-06-08T07:48:00Z"
}
```

When Dr. Patel subsequently views the patient record:

```json
{
  "id": 1849,
  "user_id": "dr-patel-uuid",
  "action": "RECORD_VIEW",
  "resource_type": "patient",
  "resource_id": "pt-uuid-341",
  "patient_id": "pt-uuid-341",
  "ip_address": "10.0.2.18",
  "details": null,
  "success": true,
  "created_at": "2026-06-08T07:51:22Z"
}
```

---

## 5. Minimum Necessary Standard

The system implements the HIPAA Minimum Necessary standard through:

1. **Access levels**: `full | view_only | labs_only | imaging_only | notes_only`
2. **Role matrix**: Nurses cannot grant access; radiologists see imaging only
3. **Time-limited grants**: `shift | 24h | 48h | 7d | 30d | permanent`
4. **Required purpose**: Every grant requires a clinical reason (min 5 chars)
5. **Row-level security**: Database enforces access at query time
6. **Automatic expiry**: Background job revokes expired grants every 5 minutes

---

## 6. Breach Notification Readiness

In the event of a suspected breach, the audit log provides:
- Complete access history for any patient (`GET /audit?patientId=...`)
- All actions by a specific user (`GET /audit?userId=...`)
- Date-range filtering for forensic analysis
- Export to CSV for reporting to HHS Office for Civil Rights
- CloudTrail (AWS) provides infrastructure-level access logs

Breach notification timeline (HIPAA §164.412):
- Individual notification: within 60 days of discovery
- HHS notification: within 60 days (annually if <500 individuals)
- Media notification: if >500 individuals in a state/jurisdiction
