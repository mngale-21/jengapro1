import assert from "node:assert/strict";
import { test } from "node:test";
import { gmailRequest, mailConfig, resendRequest, smtpConfig, verifyMail } from "../src/mail.ts";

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

const gmail = {
  ...preview,
  GMAIL_USER: "sender@example.test",
  GMAIL_CLIENT_ID: "app.example.test",
  GMAIL_CLIENT_SECRET: "mock-secret",
  GMAIL_REFRESH_TOKEN: "mock-refresh",
};
const tokenUrl = "https://oauth2.googleapis.com/token";
const token = { access_token: "mock-access", scope: "https://www.googleapis.com/auth/gmail.send" };
function gmailConfig() {
  const c = mailConfig(gmail, origin);
  assert.ok(c?.transport === "gmail");
  return c;
}

test("Gmail takes precedence and fails closed on partial settings or a mismatched application URL", () => {
  for (const key of ["GMAIL_USER", "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN"])
    assert.equal(mailConfig({ ...gmail, [key]: "" }, origin), null);
  assert.equal(mailConfig({ ...gmail, GMAIL_USER: "bad\r\nBcc:other@example.test" }, origin), null);
  assert.equal(mailConfig({ ...gmail, APP_URL: "https://other.example.test" }, origin), null);
  assert.equal(mailConfig({ ...gmail, NODE_ENV: "test" }, origin), null);
  assert.equal(gmailConfig().user, gmail.GMAIL_USER);
});

test("Gmail verification refreshes OAuth only and detects missing send permission", async () => {
  const calls: string[] = [];
  const result = await gmailRequest(gmailConfig(), async (url, init) => {
    calls.push(String(url));
    assert.equal(init?.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(new URLSearchParams(String(init.body)).get("refresh_token"), gmail.GMAIL_REFRESH_TOKEN);
    return Response.json(token);
  });
  assert.equal(result, null);
  assert.deepEqual(calls, [tokenUrl]);
  const error = await gmailRequest(gmailConfig(), async () => Response.json({ ...token, scope: "openid" }));
  assert.match(error ?? "", /gmail.send/);
});

test("Gmail sends one base64url MIME message, preserving HTML, text and the private link", async () => {
  const link = origin + "/invite#test-link";
  const message = {
    ...delivery.message,
    subject: "JengaPro · Invitation",
    text: link,
    html: `<a href="${link}">Open</a>`,
  };
  const calls: string[] = [];
  const result = await gmailRequest(
    gmailConfig(),
    async (url, init) => {
      calls.push(String(url));
      if (String(url) === tokenUrl) return Response.json(token);
      assert.equal(init?.method, "POST");
      assert.equal(init.redirect, "error");
      assert.equal(new Headers(init.headers).get("Authorization"), "Bearer " + token.access_token);
      const { raw } = JSON.parse(String(init.body));
      assert.match(raw, /^[\w-]+$/);
      const mime = Buffer.from(raw, "base64url").toString();
      assert.ok(mime.includes("From: JengaPro <sender@example.test>"));
      assert.ok(mime.includes("To: invitee@example.test"));
      assert.match(mime, /multipart\/alternative/);
      assert.match(mime, /text\/plain/);
      assert.match(mime, /text\/html/);
      assert.ok(mime.includes(link));
      assert.ok(!mime.includes(gmail.GMAIL_REFRESH_TOKEN));
      return Response.json({ id: "accepted" });
    },
    { ...delivery, message },
  );
  assert.equal(result, null);
  assert.deepEqual(calls, [tokenUrl, "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"]);
});

test("Gmail failures are redacted and uncertain sends are never automatically repeated", async () => {
  const rejected = await gmailRequest(
    gmailConfig(),
    async () => Response.json({ error: "invalid_grant", error_description: "private" }, { status: 400 }),
    delivery,
  );
  assert.match(rejected ?? "", /expired or revoked/);
  assert.ok(!rejected?.includes("private"));
  for (const status of [200, 401, 403, 429, 503]) {
    let sends = 0;
    const error = await gmailRequest(
      gmailConfig(),
      async (url) => {
        if (String(url) === tokenUrl) return Response.json(token);
        sends++;
        return Response.json({ error: { message: "private" } }, { status });
      },
      delivery,
    );
    assert.equal(sends, 1);
    assert.ok(error && !error.includes("private"));
    if (status === 503 || status === 200) assert.match(error, /uncertain/);
  }
});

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
