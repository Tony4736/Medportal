import request from "supertest";
import app from "../../src/server";

// Uses a test DB — set DATABASE_URL to test DB in .env.test

describe("POST /api/v1/auth/login", () => {
  it("returns 400 if body is empty", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("Validation failed");
  });

  it("returns 401 for wrong credentials", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ employee_id: "DR-00000", password: "wrong" });
    expect(res.status).toBe(401);
  });
});

describe("POST /api/v1/auth/refresh", () => {
  it("returns 401 when no refresh token cookie", async () => {
    const res = await request(app).post("/api/v1/auth/refresh").send({});
    expect(res.status).toBe(401);
  });
});

describe("GET /health", () => {
  it("responds with ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });
});
