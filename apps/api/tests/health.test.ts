import assert from "node:assert/strict";
import { test } from "node:test";
import request from "supertest";
import { app } from "../src/app.ts";

test("GET /healthz returns only the public liveness response", async () => {
  const response = await request(app)
    .get("/healthz")
    .expect(200)
    .expect("Content-Type", /application\/json/)
    .expect("Cache-Control", "no-store");

  assert.deepEqual(response.body, { data: { status: "ok" }, meta: {} });
  assert.equal(response.headers["x-powered-by"], undefined);
});

test("unknown routes return a JSON 404 without echoing request data", async () => {
  const response = await request(app)
    .get("/missing?token=sample-input")
    .set("X-Request-Id", "untrusted-id")
    .expect(404)
    .expect("Content-Type", /application\/json/);

  const { requestId } = response.body.error;
  assert.match(requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(response.body, {
    error: { code: "NOT_FOUND", message: "Resource not found.", fieldErrors: {}, requestId },
  });
});

test("POST /healthz falls through to the 404 handler with a fresh request ID", async () => {
  const first = await request(app).post("/healthz").expect(404);
  const second = await request(app).post("/healthz").expect(404);
  assert.equal(first.body.error.code, "NOT_FOUND");
  assert.notEqual(first.body.error.requestId, second.body.error.requestId);
});
