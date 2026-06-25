import React from "react";
import { clsx } from "clsx";

// ── LoadingSpinner ─────────────────────────────────────────────
export function LoadingSpinner({ fullScreen = false }: { fullScreen?: boolean }) {
  const spinner = (
    <svg className="animate-spin w-6 h-6 text-blue-400" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
  if (fullScreen)
    return (
      <div className="fixed inset-0 bg-gray-950 flex items-center justify-center z-50">
        {spinner}
      </div>
    );
  return <div className="flex items-center justify-center py-10">{spinner}</div>;
}

// ── Badge ──────────────────────────────────────────────────────
type BadgeVariant = "default" | "red" | "green" | "amber" | "blue" | "purple" | "teal";
const BADGE_STYLES: Record<BadgeVariant, string> = {
  default: "bg-gray-700/50 text-gray-300 border-gray-600/50",
  red:     "bg-red-500/15  text-red-400   border-red-500/25",
  green:   "bg-green-500/15 text-green-400 border-green-500/25",
  amber:   "bg-amber-500/15 text-amber-400 border-amber-500/25",
  blue:    "bg-blue-500/15  text-blue-400  border-blue-500/25",
  purple:  "bg-purple-500/15 text-purple-400 border-purple-500/25",
  teal:    "bg-teal-500/15  text-teal-400  border-teal-500/25",
};

export function Badge({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: BadgeVariant;
  className?: string;
}) {
  return (
    <span className={clsx(
      "inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium rounded-full border",
      BADGE_STYLES[variant], className
    )}>
      {children}
    </span>
  );
}

// ── Modal ──────────────────────────────────────────────────────
export function Modal({
  open, onClose, title, children, width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  width?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className={clsx("w-full bg-gray-900 border border-gray-700 rounded-2xl shadow-2xl", width)}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-800">
          <h2 className="text-base font-semibold text-white">{title}</h2>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

// ── Page layout with sidebar ───────────────────────────────────
import Sidebar from "./Sidebar";

export function PageLayout({
  title, subtitle, actions, children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-screen overflow-hidden bg-gray-950">
      <Sidebar />
      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="bg-gray-900 border-b border-gray-800 px-6 py-4 flex-shrink-0">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-lg font-semibold text-white">{title}</h1>
              {subtitle && <p className="text-sm text-gray-400 mt-0.5">{subtitle}</p>}
            </div>
            {actions && <div className="flex items-center gap-2">{actions}</div>}
          </div>
        </header>
        {/* Content */}
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  );
}

// ── Form field helpers ─────────────────────────────────────────
export function FormField({
  label, error, children, required,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-300 mb-1.5">
        {label}{required && <span className="text-red-400 ml-0.5">*</span>}
      </label>
      {children}
      {error && <p className="mt-1 text-xs text-red-400">{error}</p>}
    </div>
  );
}

export const inputClass =
  "w-full bg-gray-800 border border-gray-700 rounded-lg px-3.5 py-2.5 text-white text-sm " +
  "placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all";

export const selectClass = inputClass;

// ── Button ─────────────────────────────────────────────────────
export function Button({
  children, onClick, type = "button", variant = "primary",
  size = "md", disabled = false, loading = false, className,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  type?: "button" | "submit" | "reset";
  variant?: "primary" | "ghost" | "danger" | "success";
  size?: "sm" | "md";
  disabled?: boolean;
  loading?: boolean;
  className?: string;
}) {
  const base = "inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed";
  const sizes = { sm: "px-3 py-1.5 text-xs", md: "px-4 py-2 text-sm" };
  const variants = {
    primary: "bg-blue-600 hover:bg-blue-500 text-white",
    ghost:   "bg-transparent border border-gray-700 text-gray-300 hover:bg-gray-800 hover:text-white",
    danger:  "bg-red-600/20 border border-red-500/30 text-red-400 hover:bg-red-600/30",
    success: "bg-green-600/20 border border-green-500/30 text-green-400 hover:bg-green-600/30",
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      className={clsx(base, sizes[size], variants[variant], className)}
    >
      {loading && (
        <svg className="animate-spin w-3.5 h-3.5" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"/>
        </svg>
      )}
      {children}
    </button>
  );
}

// ── Not found ──────────────────────────────────────────────────
export default function NotFound() {
  return (
    <div className="min-h-screen bg-gray-950 flex items-center justify-center">
      <div className="text-center">
        <p className="text-6xl font-bold text-gray-700">404</p>
        <p className="text-lg text-gray-400 mt-2">Page not found</p>
      </div>
    </div>
  );
}
