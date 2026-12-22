import assert from "node:assert/strict";
import { test } from "node:test";
import { mailConfig, resendRequest, smtpConfig, verifyMail } from "../src/mail.ts";

const origin = "https://preview.example.test";
const local = { SMTP_HOST: "smtp.example.test", SMTP_USER: "sender@example.test", SMTP_PASS: "mock-only" };
const preview = {
  ...local,
  JENGAPRO_TARGET: "preview",
  NODE_ENV: "production",
  RESEND_API_KEY: "mock-only",
  RESEND_FROM: "JengaPro <team@example.test>",
  APP_URL: origin,
};
const delivery = {
  id: "example",
  message: { to: "invitee@example.test", subject: "Invitation", text: "Example", html: "<p>Example</p>" },
};

function config() {
  const c = mailConfig(preview, origin);
  assert.ok(c?.transport === "resend");
  return c;
}

test("preview requires valid HTTPS origin and explicit Resend settings, never SMTP", async () => {
  for (const change of [
    { RESEND_API_KEY: "" },
    { RESEND_FROM: "" },
    { RESEND_FROM: "not an email" },
    { RESEND_FROM: "sender@example.test\r\nBcc:other@example.test" },
    { APP_URL: "https://other.example.test" },
    { NODE_ENV: "test" },
  ])
    assert.equal(mailConfig({ ...preview, ...change }, origin), null);
  const localhost = "http://localhost:3000";
  assert.equal(mailConfig({ ...preview, APP_URL: localhost, NODE_ENV: "development" }, localhost), null);
  assert.equal(mailConfig({ ...preview, RESEND_FROM: "sender@example.test" }, origin)?.transport, "resend");
  assert.equal(mailConfig(local, localhost)?.transport, "smtp");
  assert.equal(smtpConfig(), null);
  assert.equal((await verifyMail()).ok, false);
});

test("preview sends one HTTPS request with a stable delivery key and requires provider acceptance", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const mock: typeof fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json({ id: "provider-id" });
  };
  assert.equal(await resendRequest(config(), mock, delivery), null);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, "https://api.resend.com/emails");
  assert.equal(init?.method, "POST");
  assert.equal(init.redirect, "error");
  const headers = new Headers(init.headers);
  assert.equal(headers.get("Idempotency-Key"), "jengapro/example");
  assert.ok(headers.get("Authorization") === "Bearer " + preview.RESEND_API_KEY);
  assert.deepEqual(JSON.parse(String(init.body)), {
    ...delivery.message,
    to: [delivery.message.to],
    from: preview.RESEND_FROM,
  });
});

test("verification never sends email and recognizes authenticated sending-only keys", async () => {
  let method: string | undefined;
  let url: string | undefined;
  let body: RequestInit["body"];
  const result = await resendRequest(config(), async (input, init) => {
    method = init?.method;
    url = String(input);
    body = init?.body;
    return Response.json({ name: "restricted_api_key" }, { status: 401 });
  });
  assert.equal(result, null);
  assert.equal(method, "GET");
  assert.equal(body, undefined);
  assert.equal(url, "https://api.resend.com/domains?limit=1");
  assert.ok(
    await resendRequest(config(), async () => Response.json({ name: "invalid_api_key" }, { status: 401 })),
  );
});

test("no provider error text or private link appears in persisted delivery failures", async () => {
  for (const status of [200, 401, 403, 422, 429, 500]) {
    const error = await resendRequest(
      config(),
      async () => Response.json({ message: "private" }, { status }),
      delivery,
    );
    assert.ok(error && !error.includes("private"));
  }
  assert.match(
    (await resendRequest(
      config(),
      async () => {
        throw Error("private");
      },
      delivery,
    )) ?? "",
    /uncertain/,
  );
});
