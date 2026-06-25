import React, { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format, formatDistanceToNow } from "date-fns";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import toast from "react-hot-toast";

import { patientsApi, recordsApi, accessApi, usersApi } from "../../api/client";
import { useAuthStore } from "../../context/authStore";
import {
  PageLayout, Badge, Modal, LoadingSpinner, Button,
  FormField, inputClass, selectClass,
} from "../shared/LoadingSpinner";
import type { MedicalRecord, AccessGrant, UserSearchResult } from "../../types";

// ── Tabs ───────────────────────────────────────────────────────
const TABS = ["Overview", "Records", "Access", "Audit"] as const;
type Tab = typeof TABS[number];

// ── Access grant form schema ───────────────────────────────────
const grantSchema = z.object({
  grantedTo:   z.string().uuid("Select a valid user"),
  accessLevel: z.enum(["full", "view_only", "labs_only", "imaging_only", "notes_only"]),
  duration:    z.enum(["shift", "24h", "48h", "7d", "30d", "permanent"]),
  purpose:     z.string().min(5, "Describe the clinical purpose (min 5 chars)").max(500),
});
type GrantForm = z.infer<typeof grantSchema>;

export default function PatientDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuthStore();

  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [grantModal, setGrantModal] = useState(false);
  const [userSearch, setUserSearch] = useState("");
  const [selectedUser, setSelectedUser] = useState<UserSearchResult | null>(null);

  // Queries
  const { data: patient, isLoading } = useQuery({
    queryKey: ["patient", id],
    queryFn: () => patientsApi.get(id!).then((r) => r.data),
    enabled: !!id,
  });

  const { data: recordsData } = useQuery({
    queryKey: ["records", id],
    queryFn: () => recordsApi.list(id!).then((r) => r.data),
    enabled: !!id && activeTab === "Records",
  });

  const { data: grantsData } = useQuery({
    queryKey: ["grants", id],
    queryFn: () => accessApi.listForPatient(id!).then((r) => r.data),
    enabled: !!id && activeTab === "Access",
  });

  const { data: userResults } = useQuery({
    queryKey: ["users-search", userSearch],
    queryFn: () => usersApi.search({ q: userSearch }).then((r) => r.data),
    enabled: userSearch.length >= 2,
  });

  // Mutations
  const grantMut = useMutation({
    mutationFn: (data: GrantForm) => accessApi.grant({ patientId: id, ...data }).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["grants", id] });
      toast.success("Access granted and notification sent");
      setGrantModal(false);
      resetGrant();
    },
    onError: (err: any) => toast.error(err?.response?.data?.error ?? "Failed to grant access"),
  });

  const revokeMut = useMutation({
    mutationFn: (grantId: string) => accessApi.revoke(grantId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["grants", id] });
      toast.success("Access revoked");
    },
  });

  const { register: registerGrant, handleSubmit: handleGrant,
          formState: { errors: grantErrors }, reset: resetGrant, setValue: setGrantVal } = useForm<GrantForm>({
    resolver: zodResolver(grantSchema),
    defaultValues: { accessLevel: "full", duration: "48h" },
  });

  if (isLoading) return <LoadingSpinner fullScreen />;
  if (!patient) return <div className="p-10 text-red-400">Patient not found</div>;

  const records: MedicalRecord[] = recordsData?.data ?? [];
  const grants: AccessGrant[]    = grantsData?.data ?? [];

  const canGrant = user?.role === "admin" || user?.role === "doctor";

  return (
    <PageLayout
      title={patient.name}
      subtitle={`${patient.mrn} · ${patient.sex === "M" ? "Male" : patient.sex === "F" ? "Female" : "Other"} · ${patient.department}`}
      actions={
        <div className="flex items-center gap-2">
          {canGrant && (
            <Button variant="primary" size="sm" onClick={() => setGrantModal(true)}>
              Share Record
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => navigate("/patients")}>← Back</Button>
        </div>
      }
    >
      {/* Tabs */}
      <div className="flex gap-1 border-b border-gray-800 mb-5">
        {TABS.map((t) => (
          <button
            key={t}
            onClick={() => setActiveTab(t)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px
              ${activeTab === t
                ? "border-blue-500 text-blue-400"
                : "border-transparent text-gray-500 hover:text-gray-300"}`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* ── Overview tab ────────────────────────────────────── */}
      {activeTab === "Overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Demographics */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-white mb-4">Demographics</h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {[
                ["MRN",          patient.mrn],
                ["Date of Birth", patient.dob ? format(new Date(patient.dob), "dd MMM yyyy") : "—"],
                ["Blood Type",    patient.bloodType ?? "—"],
                ["Sex",          patient.sex === "M" ? "Male" : patient.sex === "F" ? "Female" : "Other"],
                ["Department",    patient.department],
                ["Primary MD",    patient.primaryDoctor ?? "—"],
                ["Phone",         patient.phone ?? "—"],
                ["Emergency",     patient.emergencyContact ?? "—"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-gray-500 mb-0.5">{label}</dt>
                  <dd className="text-white font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Admission */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-white mb-4">Admission Status</h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-400">Status</span>
                <Badge variant={patient.dischargedAt ? "green" : "amber"}>
                  {patient.dischargedAt ? "Discharged" : "Admitted"}
                </Badge>
              </div>
              {patient.admittedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-400">Admitted</span>
                  <span className="text-sm text-white">
                    {format(new Date(patient.admittedAt), "MMM d, yyyy HH:mm")}
                    <span className="text-gray-500 ml-1">
                      ({formatDistanceToNow(new Date(patient.admittedAt), { addSuffix: true })})
                    </span>
                  </span>
                </div>
              )}
              {patient.dischargedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-sm text-gray-400">Discharged</span>
                  <span className="text-sm text-white">
                    {format(new Date(patient.dischargedAt), "MMM d, yyyy HH:mm")}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Records tab ─────────────────────────────────────── */}
      {activeTab === "Records" && (
        <div className="space-y-3">
          <div className="flex justify-between items-center mb-2">
            <p className="text-sm text-gray-400">{records.length} record(s)</p>
            <Button variant="primary" size="sm">+ Add Record</Button>
          </div>
          {records.length === 0 ? (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-500 text-sm">
              No clinical records yet
            </div>
          ) : (
            records.map((r) => (
              <div key={r.id} className="bg-gray-900 border border-gray-800 rounded-xl p-5">
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant="blue">{r.type}</Badge>
                      {r.isCritical && <Badge variant="red">⚠ Critical</Badge>}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">
                      By {r.author.name} · {format(new Date(r.createdAt), "MMM d, yyyy HH:mm")} · v{r.version}
                    </p>
                  </div>
                </div>
                {r.diagnosis && (
                  <div className="mb-2">
                    <p className="text-xs text-gray-500 mb-0.5">Diagnosis</p>
                    <p className="text-sm text-white">{r.diagnosis}</p>
                  </div>
                )}
                {r.notes && (
                  <div className="mb-2">
                    <p className="text-xs text-gray-500 mb-0.5">Notes</p>
                    <p className="text-sm text-gray-300 whitespace-pre-wrap">{r.notes}</p>
                  </div>
                )}
                {r.vitals && (
                  <div className="mt-3 grid grid-cols-4 gap-2">
                    {Object.entries(r.vitals).map(([k, v]) => v != null && (
                      <div key={k} className="bg-gray-800 rounded-lg px-3 py-2 text-center">
                        <p className="text-xs text-gray-500 uppercase">{k}</p>
                        <p className="text-sm font-bold text-white">{String(v)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ── Access tab ──────────────────────────────────────── */}
      {activeTab === "Access" && (
        <div className="space-y-3">
          <div className="flex justify-between items-center mb-2">
            <p className="text-sm text-gray-400">{grants.length} active grant(s)</p>
            {canGrant && (
              <Button variant="primary" size="sm" onClick={() => setGrantModal(true)}>+ Grant Access</Button>
            )}
          </div>
          {grants.length === 0 ? (
            <div className="bg-gray-900 border border-gray-800 rounded-xl p-10 text-center text-gray-500 text-sm">
              No active access grants
            </div>
          ) : (
            grants.map((g) => (
              <div key={g.id} className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-white">{g.grantedTo.name}</p>
                  <p className="text-xs text-gray-500">
                    {g.grantedTo.role} · {g.grantedTo.department}
                  </p>
                  <div className="flex items-center gap-2 mt-1.5">
                    <Badge variant="blue">{g.accessLevel}</Badge>
                    <Badge variant={g.expiresAt ? "amber" : "green"}>
                      {g.expiresAt
                        ? `Expires ${formatDistanceToNow(new Date(g.expiresAt), { addSuffix: true })}`
                        : "Permanent"}
                    </Badge>
                  </div>
                  <p className="text-xs text-gray-600 mt-1">Purpose: {g.purpose}</p>
                </div>
                {canGrant && (
                  <Button
                    variant="danger" size="sm"
                    onClick={() => revokeMut.mutate(g.id)}
                    loading={revokeMut.isPending}
                  >
                    Revoke
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* ── Audit tab ───────────────────────────────────────── */}
      {activeTab === "Audit" && (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <p className="text-sm text-gray-500 px-5 py-4 border-b border-gray-800">
            Full audit trail available on the <a href="/audit" className="text-blue-400 hover:underline">Audit Trail</a> page
          </p>
        </div>
      )}

      {/* ── Grant Access Modal ───────────────────────────────── */}
      <Modal open={grantModal} onClose={() => setGrantModal(false)} title="Grant Record Access" width="max-w-lg">
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
            <svg className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <p className="text-xs text-amber-300">
              This action is permanently logged with your user ID, timestamp, and IP address per HIPAA §164.312.
            </p>
          </div>

          <form onSubmit={handleGrant((d) => grantMut.mutate(d))} className="space-y-4">
            {/* User search */}
            <FormField label="Search Clinician" error={grantErrors.grantedTo?.message} required>
              <input
                className={inputClass}
                placeholder="Type name or employee ID…"
                value={selectedUser ? selectedUser.name : userSearch}
                onChange={(e) => {
                  setUserSearch(e.target.value);
                  setSelectedUser(null);
                  setGrantVal("grantedTo", "" as any);
                }}
              />
              {userResults?.data && !selectedUser && userSearch.length >= 2 && (
                <ul className="mt-1 bg-gray-800 border border-gray-700 rounded-lg overflow-hidden max-h-40 overflow-y-auto">
                  {userResults.data.map((u: UserSearchResult) => (
                    <li key={u.id}>
                      <button
                        type="button"
                        className="w-full text-left px-3 py-2 hover:bg-gray-700 text-sm transition-colors"
                        onClick={() => {
                          setSelectedUser(u);
                          setGrantVal("grantedTo", u.id);
                          setUserSearch("");
                        }}
                      >
                        <span className="text-white font-medium">{u.name}</span>
                        <span className="text-gray-400 ml-2 text-xs">
                          {u.role} · {u.department} · {u.employeeId}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FormField>

            <FormField label="Access Level" error={grantErrors.accessLevel?.message} required>
              <select className={selectClass} {...registerGrant("accessLevel")}>
                <option value="full">Full Record (view + edit)</option>
                <option value="view_only">View Only</option>
                <option value="labs_only">Lab Results Only</option>
                <option value="imaging_only">Imaging Only</option>
                <option value="notes_only">Notes Only</option>
              </select>
            </FormField>

            <FormField label="Duration" error={grantErrors.duration?.message} required>
              <select className={selectClass} {...registerGrant("duration")}>
                <option value="shift">Shift-based (~12 hours)</option>
                <option value="24h">24 hours</option>
                <option value="48h">48 hours</option>
                <option value="7d">7 days</option>
                <option value="30d">30 days</option>
                <option value="permanent">Permanent</option>
              </select>
            </FormField>

            <FormField label="Clinical Purpose" error={grantErrors.purpose?.message} required>
              <input
                className={inputClass}
                placeholder="e.g. STEMI — Urgent Cardiology Consult"
                {...registerGrant("purpose")}
              />
            </FormField>

            <div className="flex gap-3 pt-2">
              <Button type="submit" variant="primary" loading={grantMut.isPending} className="flex-1">
                Confirm & Grant Access
              </Button>
              <Button variant="ghost" onClick={() => setGrantModal(false)}>Cancel</Button>
            </div>
          </form>
        </div>
      </Modal>
    </PageLayout>
  );
}
