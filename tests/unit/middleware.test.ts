import "../setup";

// ── Mock the DB pool so middleware tests don't need a live DB ─
const mockQuery = jest.fn();
jest.mock("../../backend/src/db/database", () => ({
  getPool: () => ({ query: mockQuery }),
  withTransaction: jest.fn(),
  setRLSContext: jest.fn(),
}));

jest.mock("../../backend/src/utils/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn(), http: jest.fn(), debug: jest.fn() },
}));

import { requireRole } from "../../backend/src/middleware/auth";
import { writeAuditLog } from "../../backend/src/utils/auditLog";
import type { Request, Response, NextFunction } from "express";

// Helper to build a minimal Express-like request
function mockReq(user?: any, extras?: any): Partial<Request> {
  return { user, ip: "127.0.0.1", headers: {}, path: "/test", ...extras };
}
const mockRes = {} as Response;

// ── requireRole middleware ─────────────────────────────────────
describe("requireRole middleware", () => {
  it("calls next() when role matches", () => {
    const req = mockReq({ sub: "uuid-1", role: "doctor", department: "ER" });
    const next: NextFunction = jest.fn();
    requireRole("admin", "doctor")(req as Request, mockRes, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(); // no error
  });

  it("throws AppError 403 when role does not match", () => {
    const req = mockReq({ sub: "uuid-2", role: "nurse", department: "ICU" });
    const next: NextFunction = jest.fn();
    expect(() =>
      requireRole("admin", "doctor")(req as Request, mockRes, next)
    ).toThrow();
  });

  it("throws AppError 401 when user not set on request", () => {
    const req = mockReq(undefined);
    const next: NextFunction = jest.fn();
    expect(() =>
      requireRole("doctor")(req as Request, mockRes, next)
    ).toThrow();
  });
});

// ── writeAuditLog ──────────────────────────────────────────────
describe("writeAuditLog", () => {
  beforeEach(() => mockQuery.mockReset());

  it("inserts an audit row without throwing", async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await expect(
      writeAuditLog({
        userId: "user-uuid",
        action: "RECORD_VIEW",
        resourceType: "patient",
        resourceId: "pt-uuid",
        ipAddress: "10.0.0.1",
        success: true,
      })
    ).resolves.toBeUndefined();
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockQuery.mock.calls[0];
    expect(sql).toContain("INSERT INTO audit_logs");
    expect(params).toContain("RECORD_VIEW");
    expect(params).toContain("user-uuid");
  });

  it("silently swallows DB errors (audit must not block flow)", async () => {
    mockQuery.mockRejectedValueOnce(new Error("DB down"));
    await expect(
      writeAuditLog({ action: "LOGIN", success: true })
    ).resolves.toBeUndefined();
  });
});
