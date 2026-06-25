-- =============================================================
-- MedPortal – Production PostgreSQL Schema
-- HIPAA-compliant | AES-256 column encryption | ACID compliant
-- =============================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";        -- gen_random_uuid(), AES helpers
CREATE EXTENSION IF NOT EXISTS "pg_trgm";         -- full-text patient search
CREATE EXTENSION IF NOT EXISTS "btree_gin";       -- composite GIN indexes

-- =============================================================
-- ENUMS
-- =============================================================
CREATE TYPE user_role AS ENUM (
    'admin', 'doctor', 'nurse', 'radiologist', 'surgeon', 'pharmacist'
);

CREATE TYPE department AS ENUM (
    'ER', 'ICU', 'Cardiology', 'Radiology', 'Surgery',
    'Neurology', 'Oncology', 'Pediatrics', 'Pharmacy', 'Admin'
);

CREATE TYPE access_level AS ENUM (
    'full', 'view_only', 'labs_only', 'imaging_only', 'notes_only'
);

CREATE TYPE access_duration AS ENUM (
    'shift', '24h', '48h', '7d', '30d', 'permanent'
);

CREATE TYPE audit_action AS ENUM (
    'LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'MFA_SUCCESS', 'MFA_FAILED',
    'RECORD_VIEW', 'RECORD_CREATE', 'RECORD_UPDATE', 'RECORD_DELETE',
    'ACCESS_GRANT', 'ACCESS_REVOKE', 'ACCESS_ATTEMPT_DENIED',
    'MESSAGE_SEND', 'EXPORT_GENERATE', 'PASSWORD_CHANGE', 'SESSION_EXPIRE'
);

CREATE TYPE message_status AS ENUM ('sent', 'delivered', 'read');

CREATE TYPE alert_severity AS ENUM ('info', 'warning', 'critical');

-- =============================================================
-- USERS
-- =============================================================
CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Encrypted with AES-256-GCM at application layer before INSERT
    employee_id     VARCHAR(20) UNIQUE NOT NULL,
    email_encrypted BYTEA NOT NULL,           -- AES-256 encrypted
    name_encrypted  BYTEA NOT NULL,           -- AES-256 encrypted
    password_hash   VARCHAR(255) NOT NULL,    -- bcrypt(12)
    role            user_role NOT NULL,
    department      department NOT NULL,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    is_mfa_enabled  BOOLEAN NOT NULL DEFAULT TRUE,
    mfa_secret      BYTEA,                    -- TOTP secret, AES encrypted
    last_login_at   TIMESTAMPTZ,
    failed_login_attempts INT NOT NULL DEFAULT 0,
    locked_until    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Partial index: only active users searched frequently
CREATE INDEX idx_users_employee_id  ON users (employee_id);
CREATE INDEX idx_users_role_dept    ON users (role, department) WHERE is_active = TRUE;

-- =============================================================
-- REFRESH TOKENS
-- =============================================================
CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash  VARCHAR(255) NOT NULL UNIQUE,  -- SHA-256 of actual token
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked     BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at  TIMESTAMPTZ,
    user_agent  TEXT,
    ip_address  INET,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user   ON refresh_tokens (user_id, revoked);
CREATE INDEX idx_refresh_tokens_expiry ON refresh_tokens (expires_at) WHERE revoked = FALSE;

-- =============================================================
-- PATIENTS
-- =============================================================
CREATE TABLE patients (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    mrn                 VARCHAR(30) UNIQUE NOT NULL,  -- Medical Record Number
    -- All PHI fields AES-256 encrypted at application layer
    name_encrypted      BYTEA NOT NULL,
    dob_encrypted       BYTEA NOT NULL,
    ssn_encrypted       BYTEA,               -- nullable; stored only if required
    phone_encrypted     BYTEA,
    address_encrypted   BYTEA,
    emergency_contact_encrypted BYTEA,
    -- Non-sensitive demographic hints (for search aggregates)
    blood_type          VARCHAR(5),          -- A+, O-, etc.
    sex                 CHAR(1),             -- M / F / O
    department          department NOT NULL,
    admitted_at         TIMESTAMPTZ,
    discharged_at       TIMESTAMPTZ,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    primary_doctor_id   UUID REFERENCES users(id),
    created_by          UUID NOT NULL REFERENCES users(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Trigram index for MRN / partial name search after decryption (app-side)
CREATE INDEX idx_patients_mrn          ON patients (mrn);
CREATE INDEX idx_patients_primary_dr   ON patients (primary_doctor_id) WHERE is_active = TRUE;
CREATE INDEX idx_patients_dept         ON patients (department, admitted_at DESC);
CREATE INDEX idx_patients_admitted     ON patients (admitted_at DESC) WHERE is_active = TRUE;

-- =============================================================
-- MEDICAL RECORDS (one per clinical encounter)
-- =============================================================
CREATE TABLE medical_records (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id      UUID NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
    author_id       UUID NOT NULL REFERENCES users(id),
    record_type     VARCHAR(40) NOT NULL,   -- 'admission_note','progress_note','discharge','labs','imaging','surgery'
    -- Encrypted clinical content
    diagnosis_encrypted     BYTEA,
    notes_encrypted         BYTEA,
    medications_encrypted   BYTEA,
    lab_results_encrypted   BYTEA,
    imaging_url_encrypted   BYTEA,         -- S3 presigned path, encrypted
    vitals                  JSONB,         -- {hr, bp, spo2, temp, rr} – not PHI per se
    is_critical             BOOLEAN NOT NULL DEFAULT FALSE,
    version                 INT NOT NULL DEFAULT 1,
    previous_version_id     UUID REFERENCES medical_records(id),
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_med_records_patient   ON medical_records (patient_id, created_at DESC);
CREATE INDEX idx_med_records_author    ON medical_records (author_id);
CREATE INDEX idx_med_records_critical  ON medical_records (patient_id) WHERE is_critical = TRUE;
CREATE INDEX idx_med_records_type      ON medical_records (record_type, created_at DESC);

-- =============================================================
-- ALLERGIES
-- =============================================================
CREATE TABLE allergies (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id      UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    allergen_encrypted  BYTEA NOT NULL,
    reaction_encrypted  BYTEA,
    severity        VARCHAR(20),    -- mild / moderate / severe / anaphylaxis
    recorded_by     UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_allergies_patient ON allergies (patient_id);

-- =============================================================
-- DOCTOR–PATIENT ACCESS GRANTS
-- =============================================================
CREATE TABLE doctor_patient_access (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id      UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
    granted_to      UUID NOT NULL REFERENCES users(id),
    granted_by      UUID NOT NULL REFERENCES users(id),
    access_level    access_level NOT NULL DEFAULT 'view_only',
    duration_type   access_duration NOT NULL DEFAULT '48h',
    expires_at      TIMESTAMPTZ,            -- NULL = permanent
    purpose         TEXT NOT NULL,          -- required clinical reason (HIPAA)
    is_revoked      BOOLEAN NOT NULL DEFAULT FALSE,
    revoked_at      TIMESTAMPTZ,
    revoked_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (patient_id, granted_to, is_revoked)  -- one active grant per pair
);

CREATE INDEX idx_dpa_grantee        ON doctor_patient_access (granted_to, is_revoked, expires_at);
CREATE INDEX idx_dpa_patient        ON doctor_patient_access (patient_id, is_revoked);
CREATE INDEX idx_dpa_expiry         ON doctor_patient_access (expires_at) WHERE is_revoked = FALSE;

-- =============================================================
-- AUDIT LOGS (append-only, never UPDATE/DELETE)
-- =============================================================
CREATE TABLE audit_logs (
    id              BIGSERIAL NOT NULL,
    user_id         UUID REFERENCES users(id),
    action          audit_action NOT NULL,
    resource_type   VARCHAR(40),    -- 'patient', 'medical_record', 'access_grant', etc.
    resource_id     UUID,
    patient_id      UUID REFERENCES patients(id),
    ip_address      INET,
    user_agent      TEXT,
    details         JSONB,          -- {previous_value, new_value, error_code, ...}
    success         BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (created_at, id)
) PARTITION BY RANGE (created_at);

-- Monthly partitions (auto-created by pg_partman in prod)
CREATE TABLE audit_logs_2026_06 PARTITION OF audit_logs
    FOR VALUES FROM ('2026-06-01') TO ('2026-07-01');
CREATE TABLE audit_logs_2026_07 PARTITION OF audit_logs
    FOR VALUES FROM ('2026-07-01') TO ('2026-08-01');

CREATE INDEX idx_audit_user        ON audit_logs (user_id, created_at DESC);
CREATE INDEX idx_audit_patient     ON audit_logs (patient_id, created_at DESC);
CREATE INDEX idx_audit_action      ON audit_logs (action, created_at DESC);
CREATE INDEX idx_audit_resource    ON audit_logs (resource_type, resource_id);

-- Revoke DELETE/UPDATE on audit_logs (HIPAA immutability)
REVOKE DELETE, UPDATE, TRUNCATE ON audit_logs FROM PUBLIC;

-- =============================================================
-- SECURE MESSAGES
-- =============================================================
CREATE TABLE messages (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id       UUID NOT NULL REFERENCES users(id),
    recipient_id    UUID NOT NULL REFERENCES users(id),
    patient_id      UUID REFERENCES patients(id),   -- optional case context
    subject_encrypted   BYTEA,
    body_encrypted      BYTEA NOT NULL,
    status          message_status NOT NULL DEFAULT 'sent',
    read_at         TIMESTAMPTZ,
    parent_id       UUID REFERENCES messages(id),   -- threaded replies
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_messages_recipient ON messages (recipient_id, status, created_at DESC);
CREATE INDEX idx_messages_sender    ON messages (sender_id, created_at DESC);
CREATE INDEX idx_messages_patient   ON messages (patient_id) WHERE patient_id IS NOT NULL;
CREATE INDEX idx_messages_thread    ON messages (parent_id) WHERE parent_id IS NOT NULL;

-- =============================================================
-- ALERTS / NOTIFICATIONS
-- =============================================================
CREATE TABLE alerts (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id         UUID NOT NULL REFERENCES users(id),
    patient_id      UUID REFERENCES patients(id),
    severity        alert_severity NOT NULL DEFAULT 'info',
    title           VARCHAR(200) NOT NULL,
    body            TEXT,
    is_read         BOOLEAN NOT NULL DEFAULT FALSE,
    read_at         TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_alerts_user ON alerts (user_id, is_read, created_at DESC);

-- =============================================================
-- AUTO-UPDATED updated_at TRIGGER
-- =============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_patients_updated_at
    BEFORE UPDATE ON patients FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_med_records_updated_at
    BEFORE UPDATE ON medical_records FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =============================================================
-- AUTO-EXPIRE ACCESS GRANTS (background job calls this)
-- =============================================================
CREATE OR REPLACE FUNCTION expire_access_grants()
RETURNS INT AS $$
DECLARE affected INT;
BEGIN
    UPDATE doctor_patient_access
    SET is_revoked = TRUE, revoked_at = NOW()
    WHERE is_revoked = FALSE
      AND expires_at IS NOT NULL
      AND expires_at < NOW();
    GET DIAGNOSTICS affected = ROW_COUNT;
    RETURN affected;
END;
$$ LANGUAGE plpgsql;

-- =============================================================
-- ROW-LEVEL SECURITY
-- =============================================================
ALTER TABLE patients          ENABLE ROW LEVEL SECURITY;
ALTER TABLE medical_records   ENABLE ROW LEVEL SECURITY;
ALTER TABLE messages          ENABLE ROW LEVEL SECURITY;

-- App connects as 'medportal_app' role; admins use 'medportal_admin'
-- Patients visible only if user is primary doctor OR has valid access grant
CREATE POLICY patient_access_policy ON patients
    USING (
        current_setting('app.current_user_id', TRUE)::UUID = primary_doctor_id
        OR EXISTS (
            SELECT 1 FROM doctor_patient_access dpa
            WHERE dpa.patient_id = patients.id
              AND dpa.granted_to = current_setting('app.current_user_id', TRUE)::UUID
              AND dpa.is_revoked = FALSE
              AND (dpa.expires_at IS NULL OR dpa.expires_at > NOW())
        )
    );
