"use client";
import { useState, useEffect } from "react";
import type { AppProps } from "./shared";
type Notice = {
  id: string;
  projectId: string | null;
  title: string;
  sw: string;
  readAt: string | null;
  createdAt: string;
};
type Mail = {
  id: string;
  recipient: string;
  subject: string;
  failureReason: string | null;
  status: string;
  createdAt: string;
  attempts: number;
};
export default function Messages({ me, t, api, locale, version, projects, notify }: AppProps) {
  const admin = me.platform || ["OWNER", "COMPANY_ADMIN"].includes(me.role);
  const [mail, showMail] = useState(me.platform);
  const [page, paginate] = useState(1);
  const [tick, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ rows: Mail[]; configured: boolean }>();
  const [notices, setNotices] = useState<Notice[]>();
  const [error, setError] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: tick and version explicitly refresh the current inbox
  useEffect(() => {
    let current = true;
    setError("");
    setNotices(undefined);
    setLog(undefined);
    async function load() {
      try {
        if (mail) {
          const data = await api<{ rows: Mail[]; configured: boolean }>("/mail?page=" + page);
          if (current) setLog(data);
        } else {
          const data = await api<Notice[]>("/notifications");
          if (current) setNotices(data);
        }
      } catch (e) {
        if (current) setError((e as Error).message);
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [api, mail, page, tick, version]);
  async function send(path: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api<{ ok?: boolean; error?: string }>(path, "POST", {});
      if (result.error) setError(result.error);
      else {
        if (path.startsWith("/mail"))
          notify(
            path.endsWith("verify")
              ? t("Email service verified", "Huduma ya barua pepe imethibitishwa")
              : t("Queued for retry", "Imewekwa kwenye foleni"),
          );
        refresh((n) => n + 1);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const date = (value: string) => new Date(value).toLocaleString(locale === "sw" ? "sw-TZ" : "en-GB");
  return (
    <section className="panel" style={{ padding: 20, overflowWrap: "anywhere" }}>
      <div className="between">
        <h2>{mail ? t("Email delivery", "Uwasilishaji wa barua") : t("Notifications", "Taarifa")}</h2>
        {admin && !me.platform && (
          <button type="button" className="secondary" onClick={() => showMail(!mail)}>
            {mail ? t("Inbox", "Taarifa") : t("Email log", "Rekodi za barua")}
          </button>
        )}
        {mail && (
          <button type="button" className="secondary" disabled={busy} onClick={() => send("/mail/verify")}>
            {process.env.NEXT_PUBLIC_PREVIEW === "1"
              ? t("Check email service", "Kagua huduma ya barua pepe")
              : t("Verify SMTP", "Thibitisha SMTP")}
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!log && !notices && !error && <p role="status">{t("Loading…", "Inapakia…")}</p>}
      {log && !log.configured && (
        <p role="alert" className="error">
          {t(
            "Email configuration is missing or invalid. Email cannot be sent.",
            "Mipangilio ya barua pepe haijakamilika. Barua haiwezi kutumwa.",
          )}
        </p>
      )}
      {(notices || log?.rows)?.length === 0 && <p>{t("No messages here.", "Hakuna ujumbe hapa.")}</p>}
      {notices?.map((n) => (
        <article key={n.id} className="between" style={{ borderTop: "1px solid #ddd", paddingBlock: 16 }}>
          <div>
            <strong>{locale === "sw" ? n.sw : n.title}</strong>
            <p>
              {projects.find((p) => p.id === n.projectId)?.name} · {date(n.createdAt)}
            </p>
          </div>
          {!n.readAt ? (
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => send("/notifications/" + n.id + "/read")}
            >
              {t("Mark as read", "Weka kama imesomwa")}
            </button>
          ) : (
            <small>{t("Read", "Imesomwa")}</small>
          )}
        </article>
      ))}
      {log?.rows.map((m) => (
        <article key={m.id} className="between" style={{ borderTop: "1px solid #ddd", paddingBlock: 16 }}>
          <div>
            <strong>
              {m.subject} · {m.status}
            </strong>
            <p>
              {m.recipient} · {date(m.createdAt)} · {t("Attempts", "Majaribio")} {m.attempts}
            </p>
            <small>{m.failureReason}</small>
          </div>
          {["FAILED", "CONFIG_ERROR"].includes(m.status) && (
            <button
              type="button"
              className="secondary"
              disabled={!log.configured || busy}
              onClick={() => {
                if (
                  window.confirm(
                    t(
                      "Retry this email? Check for previous delivery first.",
                      "Utume tena? Kagua kama ilitumwa awali.",
                    ),
                  )
                )
                  void send("/mail/" + m.id + "/retry");
              }}
            >
              {t("Retry", "Jaribu tena")}
            </button>
          )}
        </article>
      ))}
      {mail && log && (
        <div className="between">
          <button
            type="button"
            className="secondary"
            disabled={page === 1}
            onClick={() => paginate(page - 1)}
          >
            {t("Previous", "Nyuma")}
          </button>
          {page}
          <button
            type="button"
            className="secondary"
            disabled={log.rows.length < 25}
            onClick={() => paginate(page + 1)}
          >
            {t("Next", "Mbele")}
          </button>
        </div>
      )}
    </section>
  );
}
