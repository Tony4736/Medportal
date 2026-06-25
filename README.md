# MedPortal — Full-Stack Hospital Doctor Portal
## Architecture, API Reference & Developer Guide

---

## 1. System Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         PRODUCTION DEPLOYMENT                           │
│                                                                         │
│  ┌──────────────┐   HTTPS/TLS 1.3    ┌────────────────────────────┐    │
│  │   Browser    │◄──────────────────►│   AWS ALB / Nginx          │    │
│  │  React/TS    │                    │   (SSL Termination)         │    │
│  └──────────────┘                    └─────────────┬──────────────┘    │
│                                                     │                   │
│                              ┌──────────────────────┴──────────────┐   │
│                              │                                      │   │
│                    ┌─────────▼─────────┐              ┌────────────▼─┐ │
│                    │  Frontend (Vite)   │              │  API (Node)  │ │
│                    │  React 18 + TS     │              │  Express 4   │ │
│                    │  Tailwind CSS      │              │  Port 4000   │ │
│                    │  React Query       │              └──────┬───────┘ │
│                    │  Zustand store     │                     │         │
│                    └───────────────────┘          ┌──────────▼──────┐  │
│                                                   │  PostgreSQL 16   │  │
│                                                   │  AES-256 cols    │  │
│                                                   │  RLS policies    │  │
│                                                   │  Partitioned     │  │
│                                                   │  audit_logs      │  │
│                                                   └──────────────────┘  │
│                                                            │            │
│                                                   ┌────────▼─────────┐  │
│                                                   │  Redis 7          │  │
│                                                   │  Rate limiting    │  │
│                                                   │  Session cache    │  │
│                                                   └──────────────────┘  │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Database Schema (ERD Summary)

```
users ──────────────────────────────────────────────
  id (UUID PK)
  employee_id (UNIQUE)
  email_encrypted (BYTEA)      ← AES-256-GCM
  name_encrypted (BYTEA)       ← AES-256-GCM
  password_hash (bcrypt/12)
  role (ENUM)
  department (ENUM)
  mfa_secret (BYTEA)           ← AES-256-GCM
  failed_login_attempts, locked_until

patients ───────────────────────────────────────────
  id (UUID PK)
  mrn (UNIQUE)
  name_encrypted (BYTEA)       ← AES-256-GCM
  dob_encrypted (BYTEA)        ← AES-256-GCM
  ssn_encrypted (BYTEA)        ← AES-256-GCM
  phone/address/emergency_encrypted
  blood_type, sex, department
  primary_doctor_id (FK→users)

medical_records ────────────────────────────────────
  id, patient_id, author_id
  record_type
  diagnosis_encrypted          ← AES-256-GCM
  notes_encrypted              ← AES-256-GCM
  medications_encrypted        ← AES-256-GCM
  lab_results_encrypted        ← AES-256-GCM
  imaging_url_encrypted        ← AES-256-GCM
  vitals (JSONB — not PHI)
  is_critical, version, previous_version_id

doctor_patient_access ──────────────────────────────
  patient_id (FK), granted_to (FK), granted_by (FK)
  access_level (ENUM)
  duration_type (ENUM)
  expires_at (TIMESTAMPTZ)
  purpose (TEXT — required)
  is_revoked, revoked_at, revoked_by

audit_logs (APPEND-ONLY, partitioned by month) ─────
  user_id, action (ENUM), resource_type, resource_id
  patient_id, ip_address, user_agent
  details (JSONB), success, created_at
  DELETE/UPDATE/TRUNCATE revoked for compliance

messages ───────────────────────────────────────────
  sender_id, recipient_id, patient_id
  subject_encrypted, body_encrypted (AES-256-GCM)
  status, parent_id (threaded)

alerts ─────────────────────────────────────────────
  user_id, patient_id, severity, title, body, is_read

refresh_tokens ─────────────────────────────────────
  user_id, token_hash (SHA-256), expires_at, revoked
```

---

## 3. Complete API Endpoint Reference

### Authentication  `POST /api/v1/auth/`
| Method | Path            | Auth | Description                        |
|--------|-----------------|------|------------------------------------|
| POST   | /auth/login     | —    | Step 1: employee_id + password     |
| POST   | /auth/mfa-verify| JWT* | Step 2: TOTP 6-digit code          |
| POST   | /auth/refresh   | Cookie| Rotate refresh token              |
| POST   | /auth/logout    | JWT  | Revoke all tokens                  |

### Users  `GET /api/v1/users/`
| Method | Path            | Roles  | Description                     |
|--------|-----------------|--------|---------------------------------|
| GET    | /users/me       | All    | Current user profile            |
| GET    | /users/search   | All    | Search clinicians for access UI |

### Patients  `* /api/v1/patients/`
| Method | Path              | Roles              | Description          |
|--------|-------------------|--------------------|----------------------|
| GET    | /patients         | All                | List with filters    |
| POST   | /patients         | admin,doctor,nurse | Create patient       |
| GET    | /patients/:id     | Access-checked     | Get patient details  |
| PUT    | /patients/:id     | admin,doctor,nurse | Update patient       |
| PATCH  | /patients/:id/discharge | admin,doctor | Discharge patient  |

### Medical Records  `* /api/v1/records/`
| Method | Path                         | Roles                    | Description     |
|--------|------------------------------|--------------------------|-----------------|
| GET    | /records/patient/:patientId  | Access-checked           | List records    |
| GET    | /records/:id                 | Access-checked           | Get full record |
| POST   | /records                     | admin,doctor,nurse,rad.  | Create record   |
| PUT    | /records/:id                 | admin,doctor             | Update (versioned) |

### Access Control  `* /api/v1/access/`
| Method | Path                        | Roles         | Description              |
|--------|-----------------------------|---------------|--------------------------|
| POST   | /access                     | admin,doctor  | Grant access to clinician|
| DELETE | /access/:id                 | admin,doctor  | Revoke access grant      |
| GET    | /access/patient/:patientId  | Access-checked| List active grants       |

### Messages  `* /api/v1/messages/`
| Method | Path           | Roles | Description       |
|--------|----------------|-------|-------------------|
| GET    | /messages      | All   | Inbox             |
| GET    | /messages/:id  | All   | Read full message |
| POST   | /messages      | All   | Send message      |

### Audit  `GET /api/v1/audit/`
| Method | Path    | Roles         | Description                  |
|--------|---------|---------------|------------------------------|
| GET    | /audit  | admin,doctor  | Query audit log with filters |

### Alerts  `* /api/v1/alerts/`
| Method | Path                | Roles | Description              |
|--------|---------------------|-------|--------------------------|
| GET    | /alerts             | All   | Get unread alerts        |
| PATCH  | /alerts/:id/read    | All   | Mark single alert read   |
| PATCH  | /alerts/read-all    | All   | Mark all alerts read     |

---

## 4. ER Journey — Patient Record Shared in Under 2 Minutes

```
T+0:00  ─ Dr. Chen (ER Attending, DR-04821) logs in via MFA
           POST /auth/login → {mfa_required: true, mfa_token}
           POST /auth/mfa-verify → {access_token}  ✓

T+0:15  ─ Creates patient record for Marcus Webb
           POST /patients {mrn, name, dob, sex:"M", department:"ER", admittedAt}
           → {id: "pt-uuid-341", mrn:"PT-00341"}

T+0:28  ─ Nurse logs initial vitals
           POST /records {patientId, recordType:"vitals",
             vitals:{hr:142, bp:"158/96", spo2:93}}

T+0:45  ─ ECG uploaded — STEMI identified; auto-critical alert fires
           POST /records {patientId, recordType:"imaging",
             imagingUrl:"s3://...", diagnosis:"Inferior STEMI",
             isCritical:true}
           → Background job: alerts primary doctor immediately

T+1:05  ─ Dr. Chen searches for on-call cardiologist
           GET /users/search?q=patel&role=surgeon
           → [{id:"dr-patel-uuid", name:"Dr. Arjun Patel", dept:"Cardiology"}]

T+1:18  ─ Access granted to Dr. Patel (KEY STEP — under 2 minutes)
           POST /access {
             patientId: "pt-uuid-341",
             grantedTo: "dr-patel-uuid",
             accessLevel: "full",
             duration: "48h",
             purpose: "STEMI — Urgent Cardiology Consult"
           }
           → {id: "grant-uuid", expiresAt: "2026-06-10T08:18:00Z"}
           → Email notification sent to Dr. Patel
           → In-app alert pushed to Dr. Patel
           → Audit log entry written (immutable)

T+1:30  ─ Dr. Patel receives alert, logs in, accesses full record
           GET /patients/pt-uuid-341      (RLS + access check passes ✓)
           GET /records/patient/pt-uuid-341
           → Sees ECG findings, allergies, vitals, medications

T+1:50  ─ Dr. Patel adds consult note
           POST /records {patientId, recordType:"consult_note",
             notes:"Confirmed inferior STEMI. PCI indicated.", isCritical:true}

T+1:55  ─ Secure message sent to Dr. Chen
           POST /messages {recipientId:"dr-chen-uuid",
             patientId:"pt-uuid-341",
             body:"PCI team ready. Moving patient to cath lab."}

T=1:55  ─ HANDOFF COMPLETE ✓ (under 2 minutes)
           All actions logged: 7 audit entries, all encrypted
```

---

## 5. Security Architecture

### Encryption Layers
```
Transport:   TLS 1.3 (Nginx → Client, Nginx → Backend)
At Rest:     PostgreSQL data volume encrypted (AES-256 disk)
Column:      PHI fields encrypted with AES-256-GCM before INSERT
             - Format: [IV(16)] [AuthTag(16)] [Ciphertext(n)]
             - Random IV per encryption (prevents pattern analysis)
Passwords:   bcrypt with cost factor 12
TOTP secret: AES-256-GCM encrypted before storage
Token hash:  SHA-256 hash of refresh token stored (not plaintext)
```

### Authentication Flow
```
1. POST /auth/login → validate credentials → bcrypt.compare
2. If MFA enabled → issue short-lived "mfa_pending" JWT
3. POST /auth/mfa-verify → validate TOTP (±1 window) → issue real JWT
4. Access token: 15-min JWT in Authorization header or HttpOnly cookie
5. Refresh token: 7-day opaque token in HttpOnly cookie (rotated)
6. All tokens revocable → stored hashed in refresh_tokens table
```

### RBAC Matrix
```
                   Admin  Doctor  Nurse  Radiologist  Surgeon
Create patient       ✓      ✓       ✓        —           —
View patient         ✓    Own+Grant Own+Grant Grant      Grant
Edit patient         ✓      ✓       ✓        —           —
Grant access         ✓    Primary   —        —           —
Revoke access        ✓    Granter   —        —           —
View audit all       ✓      —       —        —           —
View audit own       ✓      ✓       —        —           —
Create record        ✓      ✓       ✓        ✓           ✓
Delete record        ✓      —       —        —           —
```

### HIPAA Compliance Checklist
- [x] AES-256 encryption at rest (column-level) and in transit (TLS 1.3)
- [x] Role-based access control (RBAC) with minimum necessary principle
- [x] Row-level security (RLS) enforced at database layer
- [x] Immutable audit log — DELETE/UPDATE revoked on audit_logs table
- [x] Every PHI access logged with: user ID, timestamp, IP, action, purpose
- [x] Account lockout after 5 failed attempts (15-min lock)
- [x] Automatic session expiry + refresh token rotation
- [x] MFA (TOTP) for all clinical staff
- [x] Time-limited access grants with required purpose statement
- [x] Access revocation with immediate effect
- [x] Email/in-app notification for access grants
- [x] All messages encrypted end-to-end (AES-256-GCM)
- [x] Automated access grant expiry (every 5 min background job)
- [x] Monthly partitioned audit logs for retention management
- [x] No PHI in application logs (Winston)

---

## 6. Project Structure

```
medportal/
├── docker-compose.yml           # All services: pg, redis, api, web, nginx, mailhog
├── .env.example                 # Environment template
├── .docker/
│   └── nginx.conf               # Reverse proxy + rate limiting
│
├── database/
│   └── migrations/
│       └── 001_schema.sql       # Full PostgreSQL schema, RLS, indexes
│
├── backend/                     # Node.js + Express + TypeScript
│   ├── Dockerfile               # Multi-stage: dev / builder / production
│   ├── package.json
│   └── src/
│       ├── server.ts            # Bootstrap, middleware chain
│       ├── config/
│       │   ├── env.ts           # Zod-validated environment
│       │   └── swagger.ts       # OpenAPI 3.0 spec
│       ├── db/
│       │   ├── database.ts      # pg Pool, withTransaction, RLS context
│       │   └── redis.ts         # ioredis client
│       ├── middleware/
│       │   ├── auth.ts          # JWT verify, requireRole, requirePatientAccess
│       │   ├── rateLimiter.ts   # Global + auth + export limiters
│       │   ├── errorHandler.ts  # AppError class + global handler
│       │   ├── validate.ts      # express-validator result handler
│       │   └── requestLogger.ts # X-Request-ID, response time
│       ├── controllers/
│       │   ├── auth.controller.ts      # login, mfaVerify, refresh, logout
│       │   ├── patients.controller.ts  # CRUD with AES encryption
│       │   ├── records.controller.ts   # Versioned medical records
│       │   └── access.controller.ts    # Grant/revoke/list
│       ├── routes/
│       │   ├── auth.ts, patients.ts, medicalRecords.ts
│       │   ├── access.ts, messages.ts, audit.ts
│       │   ├── alerts.ts, users.ts
│       ├── utils/
│       │   ├── encryption.ts    # AES-256-GCM encrypt/decrypt
│       │   ├── jwt.ts           # Issue, verify, rotate tokens
│       │   ├── auditLog.ts      # Append-only audit writer
│       │   ├── mailer.ts        # Nodemailer + HTML templates
│       │   └── logger.ts        # Winston with daily rotation
│       └── jobs/
│           └── sessionExpire.ts # Access grant expiry, token cleanup
│
├── frontend/                    # React 18 + TypeScript + Vite
│   ├── Dockerfile
│   ├── vite.config.ts
│   └── src/
│       ├── App.tsx              # Router, QueryClient, Toaster
│       ├── api/client.ts        # Axios + auto token refresh
│       ├── context/authStore.ts # Zustand auth state
│       ├── types/index.ts       # Domain TypeScript types
│       └── components/
│           ├── auth/            # LoginPage, MfaPage
│           ├── dashboard/       # DashboardPage, MessagesPage, AuditPage
│           ├── patients/        # PatientsPage, PatientDetail (tabs + grant modal)
│           └── shared/          # PageLayout, Sidebar, Badge, Modal, Button, etc.
│
└── tests/
    ├── unit/crypto.test.ts       # Encryption + JWT unit tests (no DB)
    └── integration/auth.test.ts  # Supertest API integration tests
```

---

## 7. Quick Start

```bash
# 1. Clone and configure
cp .env.example .env
# Fill in strong secrets (see comments in .env.example)

# 2. Generate secrets
openssl rand -hex 32  # → JWT_ACCESS_SECRET
openssl rand -hex 32  # → JWT_REFRESH_SECRET
openssl rand -base64 24 | tr -d '\n' | head -c 32  # → AES_ENCRYPTION_KEY

# 3. Start all services
docker-compose up --build

# 4. Run database migrations (automatic via docker-entrypoint-initdb.d)
# Or manually:
docker exec medportal_db psql -U medportal_user -d medportal -f /migrations/001_schema.sql

# 5. Access
#   Frontend:      http://localhost:3000
#   API:           http://localhost:4000
#   Swagger docs:  http://localhost:4000/api-docs
#   MailHog UI:    http://localhost:8025

# 6. Run tests
cd backend && npm test
```

---

## 8. Environment Separation

| Config              | Development       | Staging           | Production        |
|---------------------|-------------------|-------------------|-------------------|
| DB SSL              | disabled          | enabled           | enabled (verify)  |
| Swagger UI          | enabled           | enabled           | **disabled**      |
| Log level           | debug             | info              | info              |
| Cookie secure       | false             | true              | true              |
| CORS origin         | localhost:3000    | staging.domain    | app.domain        |
| Bcrypt rounds       | 12                | 12                | 12                |
| SMTP                | MailHog           | SES sandbox       | SES production    |
| Error details       | full              | sanitised         | **sanitised**     |
