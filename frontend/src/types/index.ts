export type Role = "admin" | "doctor" | "nurse" | "radiologist" | "surgeon" | "pharmacist";
export type Department = "ER" | "ICU" | "Cardiology" | "Radiology" | "Surgery"
  | "Neurology" | "Oncology" | "Pediatrics" | "Pharmacy" | "Admin";
export type AccessLevel = "full" | "view_only" | "labs_only" | "imaging_only" | "notes_only";
export type AccessDuration = "shift" | "24h" | "48h" | "7d" | "30d" | "permanent";

export interface Patient {
  id: string;
  mrn: string;
  name: string;
  dob?: string;
  sex: "M" | "F" | "O";
  bloodType?: string;
  department: Department;
  admittedAt: string | null;
  dischargedAt: string | null;
  primaryDoctor: string | null;
  phone?: string;
  address?: string;
  emergencyContact?: string;
}

export interface MedicalRecord {
  id: string;
  patientId: string;
  type: string;
  diagnosis?: string;
  notes?: string;
  medications?: string;
  labResults?: string;
  imagingUrl?: string;
  vitals?: {
    hr?: number;
    bp?: string;
    spo2?: number;
    temp?: number;
    rr?: number;
  };
  isCritical: boolean;
  version: number;
  createdAt: string;
  author: { name: string; role: Role };
}

export interface AccessGrant {
  id: string;
  accessLevel: AccessLevel;
  duration: AccessDuration;
  expiresAt: string | null;
  purpose: string;
  grantedAt: string;
  grantedTo: { name: string; role: Role; department: Department };
}

export interface Message {
  id: string;
  senderId: string;
  patientId?: string;
  status: "sent" | "delivered" | "read";
  subject?: string;
  preview?: string;
  body?: string;
  createdAt: string;
  parentId?: string;
  sender: { name: string; role: Role; department: Department };
}

export interface AuditEntry {
  id: number;
  userId: string | null;
  action: string;
  resourceType: string | null;
  resourceId: string | null;
  patientId: string | null;
  ipAddress: string | null;
  details: Record<string, any> | null;
  success: boolean;
  createdAt: string;
}

export interface Alert {
  id: string;
  patientId?: string;
  severity: "info" | "warning" | "critical";
  title: string;
  body?: string;
  isRead: boolean;
  createdAt: string;
}

export interface UserSearchResult {
  id: string;
  employeeId: string;
  name: string;
  role: Role;
  department: Department;
}
