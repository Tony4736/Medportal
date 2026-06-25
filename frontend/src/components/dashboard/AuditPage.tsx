import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { auditApi } from "../../api/client";
import { PageLayout, Badge, LoadingSpinner, Button, inputClass, selectClass } from "../shared/LoadingSpinner";
import type { AuditEntry } from "../../types";

const ACTION_VARIANTS: Record<string, any> = {
  LOGIN: "green", LOGOUT: "default", LOGIN_FAILED: "red", MFA_FAILED: "red",
  RECORD_VIEW: "blue", RECORD_CREATE: "green", RECORD_UPDATE: "amber",
  ACCESS_GRANT: "purple", ACCESS_REVOKE: "amber", ACCESS_ATTEMPT_DENIED: "red",
  MESSAGE_SEND: "teal", EXPORT_GENERATE: "blue",
};

export default function AuditPage() {
  const [patientId, setPatientId] = useState("");
  const [action, setAction]       = useState("");
  const [page, setPage]           = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ["audit", { patientId, action, page }],
    queryFn: () =>
      auditApi.list({
        patientId: patientId || undefined,
        action: action || undefined,
        page, limit: 50,
      }).then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const entries: AuditEntry[] = data?.data ?? [];
  const total: number = data?.meta?.total ?? 0;

  return (
    <PageLayout
      title="Audit Trail"
      subtitle="Immutable access log — HIPAA §164.312(b)"
      actions={
        <Button variant="ghost" size="sm">
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          Export CSV
        </Button>
      }
    >
      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-5">
        <input
          className={`${inputClass} w-64`}
          placeholder="Filter by Patient ID (UUID)…"
          value={patientId}
          onChange={(e) => { setPatientId(e.target.value); setPage(1); }}
        />
        <select
          className={`${selectClass} w-48`}
          value={action}
          onChange={(e) => { setAction(e.target.value); setPage(1); }}
        >
          <option value="">All Actions</option>
          {["LOGIN","LOGOUT","LOGIN_FAILED","RECORD_VIEW","RECORD_CREATE",
            "RECORD_UPDATE","ACCESS_GRANT","ACCESS_REVOKE","ACCESS_ATTEMPT_DENIED",
            "MESSAGE_SEND","EXPORT_GENERATE"].map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-800">
              {["Timestamp", "User", "Action", "Resource", "Patient", "IP", "Status"].map((h) => (
                <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={7}><LoadingSpinner /></td></tr>
            ) : entries.length === 0 ? (
              <tr><td colSpan={7} className="text-center text-gray-500 py-12 text-sm">No audit entries found</td></tr>
            ) : (
              entries.map((e) => (
                <tr key={e.id} className="border-b border-gray-800/50 last:border-0 hover:bg-gray-800/30 transition-colors">
                  <td className="px-4 py-2.5 text-xs text-gray-400 font-mono whitespace-nowrap">
                    {format(new Date(e.createdAt), "MM/dd HH:mm:ss")}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-400 font-mono">
                    {e.userId ? e.userId.slice(0, 8) + "…" : "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={ACTION_VARIANTS[e.action] ?? "default"}>
                      {e.action}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500">
                    {e.resourceType ?? "—"}
                    {e.resourceId ? <span className="ml-1 text-gray-600">{e.resourceId.slice(0, 6)}…</span> : ""}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500 font-mono">
                    {e.patientId ? e.patientId.slice(0, 8) + "…" : "—"}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-gray-500 font-mono">
                    {e.ipAddress ?? "—"}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={e.success ? "green" : "red"}>
                      {e.success ? "✓" : "✗"}
                    </Badge>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {total > 50 && (
          <div className="px-4 py-3 border-t border-gray-800 flex items-center justify-between text-sm">
            <span className="text-gray-500 text-xs">
              {(page-1)*50+1}–{Math.min(page*50, total)} of {total.toLocaleString()} entries
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={page<=1} onClick={() => setPage(p=>p-1)}>← Prev</Button>
              <Button variant="ghost" size="sm" disabled={page*50>=total} onClick={() => setPage(p=>p+1)}>Next →</Button>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
