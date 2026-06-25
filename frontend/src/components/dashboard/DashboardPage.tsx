import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { format, formatDistanceToNow } from "date-fns";
import { patientsApi, alertsApi } from "../../api/client";
import { useAuthStore } from "../../context/authStore";
import { PageLayout, Badge, LoadingSpinner } from "../shared/LoadingSpinner";
import type { Patient, Alert } from "../../types";

function StatCard({
  label, value, sub, variant = "blue",
}: { label: string; value: string | number; sub?: string; variant?: string }) {
  const colors: Record<string, string> = {
    blue:   "bg-blue-500/10 border-blue-500/20 text-blue-400",
    red:    "bg-red-500/10  border-red-500/20  text-red-400",
    green:  "bg-green-500/10 border-green-500/20 text-green-400",
    amber:  "bg-amber-500/10 border-amber-500/20 text-amber-400",
  };
  return (
    <div className={`rounded-xl border p-5 ${colors[variant]}`}>
      <p className="text-xs font-medium uppercase tracking-wide opacity-70">{label}</p>
      <p className="text-3xl font-bold mt-1">{value}</p>
      {sub && <p className="text-xs opacity-60 mt-1">{sub}</p>}
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuthStore();

  const { data: patientsData, isLoading: pLoading } = useQuery({
    queryKey: ["patients", "dashboard"],
    queryFn: () => patientsApi.list({ status: "admitted", limit: 5 }).then((r) => r.data),
  });

  const { data: alertsData } = useQuery({
    queryKey: ["alerts"],
    queryFn: () => alertsApi.list().then((r) => r.data),
    refetchInterval: 30_000,
  });

  const patients: Patient[] = patientsData?.data ?? [];
  const alerts: Alert[]    = alertsData?.data ?? [];
  const unread: number     = alertsData?.unreadCount ?? 0;

  return (
    <PageLayout
      title={`Good morning, ${user?.name?.split(" ")[0]}`}
      subtitle={`${user?.role} · ${user?.department} · ${format(new Date(), "EEEE, MMMM d yyyy")}`}
    >
      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard label="Active Patients" value={patientsData?.meta?.total ?? "—"} variant="blue" />
        <StatCard label="Unread Alerts"   value={unread}  variant={unread > 0 ? "red" : "green"} />
        <StatCard label="Your Department" value={user?.department ?? "—"} variant="amber" />
        <StatCard label="Role"            value={user?.role ?? "—"} variant="green" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent patients */}
        <div className="lg:col-span-2 bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Admissions</h2>
            <Link to="/patients" className="text-xs text-blue-400 hover:text-blue-300 transition-colors">
              View all →
            </Link>
          </div>
          {pLoading ? (
            <LoadingSpinner />
          ) : patients.length === 0 ? (
            <p className="text-center text-sm text-gray-500 py-10">No active patients</p>
          ) : (
            <ul>
              {patients.map((p) => (
                <li key={p.id}>
                  <Link
                    to={`/patients/${p.id}`}
                    className="flex items-center gap-3 px-5 py-3.5 hover:bg-gray-800/60
                               border-b border-gray-800/50 last:border-0 transition-colors"
                  >
                    <div className="w-9 h-9 rounded-full bg-blue-600/20 border border-blue-500/30
                                    flex items-center justify-center text-xs font-bold text-blue-300 flex-shrink-0">
                      {p.name.split(" ").map((n) => n[0]).slice(0, 2).join("")}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white truncate">{p.name}</p>
                      <p className="text-xs text-gray-500">
                        {p.mrn} · {p.department}
                        {p.admittedAt ? ` · ${formatDistanceToNow(new Date(p.admittedAt), { addSuffix: true })}` : ""}
                      </p>
                    </div>
                    <Badge variant={p.dischargedAt ? "green" : "amber"}>
                      {p.dischargedAt ? "Discharged" : "Admitted"}
                    </Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Alerts panel */}
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">
              Alerts
              {unread > 0 && (
                <span className="ml-2 px-1.5 py-0.5 text-xs bg-red-500/20 text-red-400 rounded-full">
                  {unread}
                </span>
              )}
            </h2>
          </div>
          {alerts.length === 0 ? (
            <p className="text-center text-sm text-gray-500 py-10">No alerts</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto">
              {alerts.slice(0, 10).map((a) => (
                <li key={a.id} className={`px-4 py-3 border-b border-gray-800/50 last:border-0
                  ${!a.isRead ? "bg-blue-500/5" : ""}`}>
                  <div className="flex items-start gap-2">
                    <div className={`w-2 h-2 rounded-full mt-1.5 flex-shrink-0 ${
                      a.severity === "critical" ? "bg-red-400" :
                      a.severity === "warning"  ? "bg-amber-400" : "bg-blue-400"
                    }`} />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-white">{a.title}</p>
                      {a.body && <p className="text-xs text-gray-500 truncate">{a.body}</p>}
                      <p className="text-xs text-gray-600 mt-0.5">
                        {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </PageLayout>
  );
}
