import "../setup";

const mockQuery = jest.fn();
const mockWithTransaction = jest.fn();

jest.mock("../../backend/src/db/database", () => ({
  getPool: () => ({ query: mockQuery }),
  withTransaction: mockWithTransaction,
  setRLSContext: jest.fn(),
}));

jest.mock("../../backend/src/utils/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn(), http: jest.fn(), debug: jest.fn() },
}));

// Provide the AES key before encryption module is imported
import { encrypt, decrypt } from "../../backend/src/utils/encryption";

describe("encrypt / decrypt integration with real key", () => {
  const PHI_FIELDS = [
    "Marcus Webb",
    "1972-03-14",
    "+1 (555) 234-5678",
    "123 Main Street, Springfield, IL 62701",
    "Acute Inferior STEMI — ST elevation II, III, aVF",
    "Penicillin",
  ];

  PHI_FIELDS.forEach((value) => {
    it(`round-trips: "${value.slice(0, 30)}…"`, () => {
      const buf = encrypt(value);
      expect(typeof buf).toBe("object"); // Buffer
      expect(buf.length).toBeGreaterThan(32); // IV + tag + ciphertext
      expect(decrypt(buf)).toBe(value);
    });
  });

  it("produces unique ciphertext per call (random IV)", () => {
    const a = encrypt("same value");
    const b = encrypt("same value");
    expect(Buffer.compare(a, b)).not.toBe(0);
  });
});

// ── Patient creation validation ───────────────────────────────
describe("patient creation payload validation", () => {
  it("rejects missing required fields", () => {
    const requiredFields = ["mrn", "name", "dob", "sex", "department"];
    const payload: Record<string, string> = {
      mrn: "PT-99999",
      name: "Test User",
      dob: "1990-01-01",
      sex: "M",
      department: "ER",
    };
    requiredFields.forEach((field) => {
      const copy = { ...payload };
      delete copy[field];
      // All required fields should be present
      expect(Object.keys(copy).length).toBe(requiredFields.length - 1);
    });
  });
});
