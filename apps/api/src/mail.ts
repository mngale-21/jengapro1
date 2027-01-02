import { createHash, createHmac } from "node:crypto";
import type { EmailDelivery } from "@prisma/client";
import nodemailer from "nodemailer";
import { z } from "zod";
import type { Tx } from "./core.ts";
import { db } from "./db.ts";
import { origin, testing, training, hosted, publicLogin } from "./env.ts";

export const subjects = {
  PAYMENT_CONFIRMED: ["Subscription payment confirmed", "Malipo ya huduma yamethibitishwa"],
  PAYMENT_REVERSED: ["Subscription payment reversed", "Malipo ya huduma yametenguliwa"],
  SUBSCRIPTION: ["Subscription updated", "Usajili wa huduma umesasishwa"],
  OWNER_INVITE: ["Activate your company owner account", "Washa akaunti ya mmiliki wa kampuni"],
  INVITE: ["Join your company on JengaPro", "Jiunge na kampuni yako"],
  RESET: ["Reset your password", "Weka nenosiri jipya"],
  ACTIVATED: ["Your account is active", "Akaunti yako imewashwa"],
  PROJECT: ["Your project assignments changed", "Miradi yako imebadilika"],
  TASK: ["Task assignment updated", "Kazi uliyopangiwa imesasishwa"],
  BUDGET: ["Budget review updated", "Mapitio ya bajeti yamesasishwa"],
  MATERIAL: ["Material request updated", "Ombi la vifaa limesasishwa"],
  PROCUREMENT: ["Purchase request updated", "Ombi la manunuzi limesasishwa"],
  SUSPENDED: ["Company access suspended", "Ruhusa ya kampuni imesitishwa"],
  REACTIVATED: ["Company access restored", "Ruhusa ya kampuni imerejeshwa"],
  COMPLETION: ["Project completion review", "Mapitio ya kukamilika kwa mradi"],
  EXPENSE: ["Expense review updated", "Mapitio ya matumizi yamesasishwa"],
  PROGRESS: ["Progress report updated", "Ripoti ya maendeleo imesasishwa"],
} as const;
export type Kind = keyof typeof subjects;
export function smtpConfig() {
  if (testing || training) return null;
  return mailConfig(process.env, origin);
}

function usesGmail(env: NodeJS.ProcessEnv) {
  return [env.GMAIL_USER, env.GMAIL_CLIENT_ID, env.GMAIL_CLIENT_SECRET, env.GMAIL_REFRESH_TOKEN].some(
    (value) => value?.trim(),
  );
}

export function mailConfig(env: NodeJS.ProcessEnv, appOrigin: string) {
  if (env.NODE_ENV === "test") return null;
  const hosted = env.JENGAPRO_TARGET === "preview" || env.JENGAPRO_TARGET === "public";
  try {
    const url = new URL(env.APP_URL || appOrigin);
    const local =
      !hosted &&
      env.NODE_ENV !== "production" &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.origin !== appOrigin || url.username || url.password || (url.protocol !== "https:" && !local))
      return null;
  } catch {
    return null;
  }
  // A partial Gmail setup must not route private links to a different provider.
  if (usesGmail(env)) {
    const user = env.GMAIL_USER?.trim();
    const clientId = env.GMAIL_CLIENT_ID?.trim();
    const clientSecret = env.GMAIL_CLIENT_SECRET?.trim();
    const refreshToken = env.GMAIL_REFRESH_TOKEN?.trim();
    if (!user || !z.email().safeParse(user).success || !clientId || !clientSecret || !refreshToken)
      return null;
    if (![clientId, clientSecret, refreshToken].every((value) => /^[!-~]+$/.test(value))) return null;
    return { transport: "gmail" as const, user, clientId, clientSecret, refreshToken };
  }
  if (hosted || env.RESEND_API_KEY?.trim() || env.RESEND_FROM?.trim()) {
    const key = env.RESEND_API_KEY?.trim();
    const from = env.RESEND_FROM?.trim();
    if (!key || !/^[!-~]+$/.test(key) || !from || /[\r\n]/.test(from)) return null;
    const address = from.match(/^[^<>,;]+<([^<>]+)>$/)?.[1] ?? from;
    if (!z.email().safeParse(address).success) return null;
    return { transport: "resend" as const, key, from };
  }
  const port = Number(env.SMTP_PORT || 587);
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS;
  const name = env.SMTP_FROM_NAME || "JengaPro";
  const host = env.SMTP_HOST?.trim();
  if (
    !host ||
    !user ||
    !z.email().safeParse(user).success ||
    !pass?.trim() ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !["true", "false"].includes(env.SMTP_SECURE ?? "false") ||
    /[\r\n]/.test(name)
  )
    return null;
  const secure = env.SMTP_SECURE === "true";
  return {
    transport: "smtp" as const,
    from: { name, address: user },
    options: {
      host,
      port,
      secure,
      requireTLS: !secure,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      disableFileAccess: true,
      disableUrlAccess: true,
    },
  };
}
// Re-create a single-use link only inside the worker. Neither the queue nor the audit log stores it.
export function linkToken(path: "invite" | "reset", id: string) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw Error("Missing session secret");
  return createHmac("sha256", secret)
    .update("jengapro/link/v1/" + path + "/" + id)
    .digest("hex");
}
export function localLink(path: string, raw: string) {
  return origin + "/" + path + (testing ? "/" : "#") + raw;
}
export const configError = usesGmail(process.env)
  ? "Gmail API settings or application URL missing or invalid"
  : hosted || process.env.RESEND_API_KEY || process.env.RESEND_FROM
    ? "Resend settings or application URL missing or invalid"
    : "SMTP settings or application URL missing or invalid";
export async function enqueue(
  tx: Tx,
  input: { userId: string; companyId: string | null; kind: Kind; recipient: string; referenceId?: string },
) {
  const status = smtpConfig() ? "QUEUED" : "CONFIG_ERROR";
  await tx.emailDelivery.create({
    data: {
      ...input,
      status,
      subject: subjects[input.kind][0],
      failureReason: status === "CONFIG_ERROR" ? configError : null,
    },
  });
  return status;
}
export function reason(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (code === "EAUTH") return "SMTP authentication failed";
  if (code === "EENVELOPE") return "SMTP rejected sender or recipient";
  if (code === "ETIMEDOUT") return "SMTP timeout. Confirm delivery before retrying";
  if (code === "ETLS") return "TLS negotiation failed";
  return "SMTP connection or delivery failed";
}
type ResendConfig = Extract<NonNullable<ReturnType<typeof mailConfig>>, { transport: "resend" }>;
type Message = { to: string; subject: string; text: string; html: string };
type GmailConfig = Extract<NonNullable<ReturnType<typeof mailConfig>>, { transport: "gmail" }>;

// Verify OAuth without sending email. Only the sender's gmail.send permission is needed.
export async function gmailRequest(
  config: GmailConfig,
  request: typeof fetch,
  delivery?: { id: string; message: Message },
) {
  const uncertain = "Gmail delivery uncertain. Check Sent before retrying";
  let failure = "Gmail OAuth verification failed";
  try {
    const auth = await request("https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: config.refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const token = await auth.json();
    if (token?.error === "invalid_grant")
      return "Gmail authorization expired or revoked. Renew the refresh token";
    if (token?.error === "invalid_client") return "Gmail rejected the OAuth client ID or secret";
    if (!auth.ok || typeof token?.access_token !== "string" || !token.access_token) return failure;
    if (
      typeof token.scope === "string" &&
      !token.scope.split(" ").includes("https://www.googleapis.com/auth/gmail.send")
    )
      return "Authorize Gmail with the gmail.send scope";
    if (!delivery) return null;

    failure = "Gmail message preparation failed";
    if (!z.email().safeParse(delivery.message.to).success) return "Invalid Gmail recipient";
    // Nodemailer builds the UTF-8 MIME message in memory, without opening an SMTP socket.
    const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: "windows" });
    const { message } = await composer.sendMail({
      ...delivery.message,
      from: { name: "JengaPro", address: config.user },
      messageId: `<jengapro.${delivery.id}@${config.user.split("@")[1]}>`,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    if (!Buffer.isBuffer(message)) return failure;
    failure = uncertain;
    const response = await request("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${token.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ raw: message.toString("base64url") }),
    });
    const result = await response.json().catch(() => null);
    if (response.ok) return typeof result?.id === "string" && result.id ? null : uncertain;
    const reason = result?.error?.errors?.[0]?.reason;
    if (
      response.status === 429 ||
      ["rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded"].includes(reason)
    )
      return "Gmail sending limit reached. Retry later";
    if (response.status === 401) return "Gmail authorization failed. Renew the refresh token";
    if (response.status === 403) return "Gmail access denied. Check Gmail API and gmail.send permission";
    return response.status >= 500 ? uncertain : `Gmail rejected request (HTTP ${response.status})`;
  } catch {
    // Never persist Google response bodies, credentials, recipient addresses or private links.
    return failure;
  }
}

// Never propagate provider response text, which may include an address or private link.
export async function resendRequest(
  config: ResendConfig,
  request: typeof fetch,
  delivery?: { id: string; message: Message },
) {
  const uncertain = "Resend delivery uncertain. Confirm before retrying";
  try {
    const response = await request("https://api.resend.com/" + (delivery ? "emails" : "domains?limit=1"), {
      method: delivery ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: "Bearer " + config.key,
        "User-Agent": "JengaPro/1.0",
        ...(delivery && { "Content-Type": "application/json", "Idempotency-Key": "jengapro/" + delivery.id }),
      },
      body: delivery
        ? JSON.stringify({ ...delivery.message, from: config.from, to: [delivery.message.to] })
        : undefined,
    });
    const result = await response.json().catch(() => null);
    if (response.ok) {
      if (!delivery) return Array.isArray(result?.data) ? null : "Resend verification failed";
      return typeof result?.id === "string" && result.id.length > 0 ? null : uncertain;
    }
    // Sending-only keys authenticate but cannot read domains. Never require full account access.
    if (!delivery && [401, 403].includes(response.status) && result?.name === "restricted_api_key")
      return null;
    if (response.status === 429) return "Resend quota or rate limit reached";
    if (response.status === 401 || response.status === 403) return "Resend rejected the API key or sender";
    if (delivery && response.status >= 500) return uncertain;
    return "Resend rejected request (HTTP " + response.status + ")";
  } catch {
    return delivery ? uncertain : "Resend verification failed";
  }
}

export async function verifyMail() {
  const config = smtpConfig();
  if (!config) return { ok: false, error: configError };
  if (config.transport !== "smtp") {
    const error =
      config.transport === "gmail" ? await gmailRequest(config, fetch) : await resendRequest(config, fetch);
    return error ? { ok: false, error } : { ok: true };
  }
  try {
    await nodemailer.createTransport(config.options).verify();
    return { ok: true };
  } catch (e) {
    return { ok: false, error: reason(e) };
  }
}
async function destination(row: EmailDelivery) {
  const id = row.referenceId;
  if (["SUBSCRIPTION", "PAYMENT_CONFIRMED", "PAYMENT_REVERSED"].includes(row.kind))
    return origin + "/app/subscription";
  if (!id)
    return ["INVITE", "OWNER_INVITE", "RESET"].includes(row.kind) ? null : origin + "/login";
  const reset = row.kind === "RESET";
  const raw = linkToken(reset ? "reset" : "invite", id);
  const where = {
    id,
    usedAt: null,
    expiresAt: { gt: new Date() },
    tokenHash: createHash("sha256").update(raw).digest("hex"),
  };
  if (reset) {
    const link = await db.reset.findFirst({
      where: { ...where, userId: row.userId, user: { status: "ACTIVE", email: row.recipient } },
      select: { user: { select: { platform: true } } },
    });
    if (!link) return null;
    return localLink(publicLogin && link.user.platform ? "platform/reset" : "reset", raw);
  }
  const valid = row.companyId &&
      (await db.invite.findFirst({
        where: {
          ...where,
          companyId: row.companyId,
          email: row.recipient,
          revokedAt: null,
          company: { status: "ACTIVE" },
        },
      }));
  return valid ? localLink("invite", raw) : null;
}
async function deliver(row: EmailDelivery) {
  const config = smtpConfig();
  const where = { id: row.id, status: "SENDING" };
  const failure = (failureReason: string, status = "FAILED") =>
    db.emailDelivery.updateMany({ where, data: { status, failureReason } });
  if (!config) return failure(configError, "CONFIG_ERROR");
  const url = await destination(row);
  if (!url) return failure("Expired or revoked link. Request a new link.", "EXPIRED");
  const subtitle = subjects[row.kind as Kind][1];
  const invitation = row.kind === "INVITE" || row.kind === "OWNER_INVITE";
  const action = invitation ? "Accept invitation · Kubali mwaliko" : "Open JengaPro · Fungua";
  // The fallback is the same single-use proof as the link, never a second credential.
  const code = invitation ? url.split(/[\/#]/).pop() : undefined;
  const fallback = code
    ? "If you see Welcome back, select I have an invitation and paste this private code. Ukiona Karibu tena, chagua Nina mwaliko na ubandike msimbo huu wa siri."
    : "";
  const note =
    row.kind === "RESET"
      ? "Valid for 15 minutes. Ignore this message if you did not request it."
      : ["INVITE", "OWNER_INVITE"].includes(row.kind)
        ? "New members create a password here. Existing members use their current password. Accept within 48 hours. Mwanatimu mpya atengeneze nenosiri hapa. Mwenye akaunti atumie nenosiri lake. Kubali ndani ya saa 48."
        : row.kind === "PAYMENT_CONFIRMED"
          ? "We have confirmed your payment. New owners should open the separate invitation first. Sign in to view your receipt. Risiti inapatikana kwenye ukurasa wa usajili."
          : ["SUBSCRIPTION", "PAYMENT_REVERSED"].includes(row.kind)
            ? "Sign in to review your plan, expiry and payment history. Ingia ukague usajili na historia ya malipo."
            : "Sign in to view your current access and updates.";
  const subject = "JengaPro · " + row.subject;
  try {
    const message = {
      to: row.recipient,
      subject,
      text: [subject, subtitle, note, url, fallback, code].filter(Boolean).join("\n\n"),
      html: `<div style="max-width:540px;margin:auto;padding:28px;font:16px/1.6 Arial;color:#13342e;border-top:6px solid #118161"><strong>JengaPro</strong><h2>${row.subject}</h2><p>${subtitle}</p><p>${note}</p><a style="background:#10604c;color:white;padding:12px 20px;display:inline-block;border-radius:8px" href="${url}">${action}</a>${code ? `<p>${fallback}</p><code style="word-break:break-all">${code}</code>` : ""}<p style="color:#667;font-size:12px">Evodi Technologies</p></div>`,
    };
    if (config.transport !== "smtp") {
      const delivery = { id: row.id, message };
      const error =
        config.transport === "gmail"
          ? await gmailRequest(config, fetch, delivery)
          : await resendRequest(config, fetch, delivery);
      if (error) return failure(error);
    } else {
      const result = await nodemailer
        .createTransport(config.options)
        .sendMail({ ...message, from: config.from });
      if (!result.accepted.length) return failure("SMTP rejected recipient");
    }
  } catch (e) {
    return failure(reason(e));
  }
  await db.emailDelivery.updateMany({
    where,
    data: { status: "ACCEPTED", acceptedAt: new Date(), failureReason: null },
  });
}
export function startMailWorker() {
  if (testing || !smtpConfig()) return;
  const poll = async () => {
    try {
      // Ambiguous outcomes require an administrator to inspect before retrying.
      await db.emailDelivery.updateMany({
        where: { status: "SENDING", updatedAt: { lt: new Date(Date.now() - 600000) } },
        data: { status: "FAILED", failureReason: "Delivery uncertain. Confirm before retrying" },
      });
      const batch = await db.emailDelivery.findMany({
        where: { status: "QUEUED" },
        orderBy: { createdAt: "asc" },
        take: 5,
      });
      for (const row of batch) {
        const claim = await db.emailDelivery.updateMany({
          where: { id: row.id, status: "QUEUED" },
          data: { status: "SENDING", attempts: { increment: 1 } },
        });
        if (claim.count) await deliver(row);
      }
    } catch {
      console.error("Mail queue unavailable");
    }
    setTimeout(poll, 5000).unref();
  };
  void poll();
}
