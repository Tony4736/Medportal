import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { patientsApi } from "../../api/client";
import { PageLayout, Badge, LoadingSpinner, Button, inputClass, selectClass } from "../shared/LoadingSpinner";
import type { Patient } from "../../types";

const DEPT_OPTIONS = ["", "ER", "ICU", "Cardiology", "Radiology", "Surgery", "Neurology", "Oncology", "Pediatrics"];

export default function PatientsPage() {
  const [search, setSearch] = useState("");
  const [dept, setDept]     = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage]     = useState(1);

  const { data, isLoading, error } = useQuery({
    queryKey: ["patients", { search, dept, status, page }],
    queryFn: () =>
      patientsApi
        .list({ search: search || undefined, dept: dept || undefined, status: status || undefined, page, limit: 20 })
        .then((r) => r.data),
    placeholderData: (prev) => prev,
  });

  const patients: Patient[] = data?.data ?? [];
  const total: number = data?.meta?.total ?? 0;

  return (
    <PageLayout
      title="Patients"
      subtitle={`${total} total patients`}
      actions={
        <Link to="/patients/new">
          <Button variant="primary" size="sm">+ New Patient</Button>
        </Link>
      }
    >
      {/* Filters */}
      <div className="flex flex-wrap gap-3 mb-5">
        <div className="relative flex-1 min-w-48">
          <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500"
            fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <input
            className={`${inputClass} pl-9`}
            placeholder="Search by name, MRN, diagnosis…"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <select
          className={`${selectClass} w-40`}
          value={dept}
          onChange={(e) => { setDept(e.target.value); setPage(1); }}
        >
          <option value="">All Departments</option>
          {DEPT_OPTIONS.filter(Boolean).map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select
          className={`${selectClass} w-36`}
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
        >
          <option value="">All Status</option>
          <option value="admitted">Admitted</option>
          <option value="discharged">Discharged</option>
        </select>
      </div>

      {/* Table */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-800 text-left">
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Patient</th>
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">MRN</th>
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Department</th>
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Admitted</th>
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Status</th>
              <th className="px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">Primary MD</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr><td colSpan={6}><LoadingSpinner /></td></tr>
            ) : error ? (
              <tr><td colSpan={6} className="text-center text-red-400 py-10 text-sm">
                Failed to load patients
              </td></tr>
            ) : patients.length === 0 ? (
              <tr><td colSpan={6} className="text-center text-gray-500 py-12 text-sm">
                No patients found
              </td></tr>
            ) : (
              patients.map((p) => (
                <tr key={p.id}
                  className="border-b border-gray-800/50 last:border-0 hover:bg-gray-800/40 transition-colors">
                  <td className="px-4 py-3">
                    <Link to={`/patients/${p.id}`} className="flex items-center gap-2 group">
                      <div className="w-8 h-8 rounded-full bg-blue-600/20 border border-blue-500/25
                                      flex items-center justify-center text-xs font-bold text-blue-300 flex-shrink-0">
                        {p.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
                      </div>
                      <span className="font-medium text-white group-hover:text-blue-300 transition-colors">
                        {p.name}
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-gray-400 font-mono text-xs">{p.mrn}</td>
                  <td className="px-4 py-3">
                    <Badge variant="blue">{p.department}</Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs">
                    {p.admittedAt
                      ? formatDistanceToNow(new Date(p.admittedAt), { addSuffix: true })
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={p.dischargedAt ? "green" : "amber"}>
                      {p.dischargedAt ? "Discharged" : "Admitted"}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-400 text-xs">{p.primaryDoctor ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination */}
        {total > 20 && (
          <div className="px-4 py-3 border-t border-gray-800 flex items-center justify-between text-sm">
            <span className="text-gray-500 text-xs">
              Showing {(page - 1) * 20 + 1}–{Math.min(page * 20, total)} of {total}
            </span>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</Button>
              <Button variant="ghost" size="sm" disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)}>Next →</Button>
            </div>
          </div>
        )}
      </div>
    </PageLayout>
  );
}
