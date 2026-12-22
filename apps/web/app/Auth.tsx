"use client";
import { newPassword } from "@jengapro/contracts";

import { useState, type FormEvent } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  LoaderCircle,
} from "lucide-react";
import { Brand, ConstructionArt } from "./Brand";
import type { Api, Locale, Translate } from "./shared";
import type { Session } from "./client";

export function Language({ locale, change }: { locale: Locale; change: () => void }) {
  return (
    <button
      type="button"
      className="ghost language"
      onClick={change}
      aria-label={locale === "en" ? "Badili kwenda Kiswahili" : "Switch to English"}
    >
      <Languages size={17} aria-hidden="true" />
      {locale === "en" ? "Kiswahili" : "English"}
    </button>
  );
}

type AuthProps = {
  t: Translate;
  locale: Locale;
  changeLanguage: () => void;
  mode: "login" | "forgot" | "invite" | "reset";
  token: string;
  api: Api;
  go: (path: string) => void;
  signedIn: (session: Session) => void;
};

export default function Auth({ t, locale, changeLanguage, mode, token, api, go, signedIn }: AuthProps) {
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const needsNewPassword = mode === "invite" || mode === "reset";
  const invalidLink = needsNewPassword && !token;
  const title = {
    login: t("Welcome back", "Karibu tena"),
    invite: t("Join your team", "Jiunge na timu yako"),
    forgot: t("Recover your account", "Rejesha akaunti yako"),
    reset: t("Set a new password", "Weka nenosiri jipya"),
  }[mode];
  const button = {
    login: t("Sign in", "Ingia"),
    invite: t("Accept invitation", "Kubali mwaliko"),
    forgot: t("Request a reset link", "Omba kiungo cha kurejesha"),
    reset: t("Update password", "Sasisha nenosiri"),
  }[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    setError("");
    if (needsNewPassword && !newPassword.safeParse(password).success) {
      setError(
        t(
          "Use at least 12 characters and at most 72 bytes.",
          "Tumia angalau herufi 12 na baiti zisizozidi 72.",
        ),
      );
      return;
    }
    if (needsNewPassword && password !== data.get("repeat")) {
      setError(t("The passwords do not match.", "Manenosiri hayalingani."));
      return;
    }
    setBusy(true);
    try {
      if (mode === "login" || mode === "invite") {
        const session =
          mode === "login"
            ? await api<Session>("/auth/login", "POST", { email, password })
            : await api<Session>("/auth/invites/accept", "POST", { name, token, password });
        signedIn(session);
      } else {
        if (mode === "forgot") await api("/auth/reset/request", "POST", { email });
        else await api("/auth/reset/confirm", "POST", { token, password });
        setDone(true);
      }
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <section className="auth-hero">
        <Brand />
        <div className="auth-message">
          <div className="eyebrow">{t("Construction management", "Usimamizi wa ujenzi")}</div>
          <h2>
            {t("From the first delivery", "Kuanzia mzigo wa kwanza")}
            <br />
            <span>{t("to the final handover.", "hadi kukabidhi mradi.")}</span>
          </h2>
          <p>
            {t(
              "Keep site records, costs and progress together across your projects.",
              "Fuatilia kumbukumbu za maeneo ya ujenzi, gharama na maendeleo ya miradi yako.",
            )}
          </p>
        </div>
        <ConstructionArt />
      </section>
      <section className="auth-content">
        <Language locale={locale} change={changeLanguage} />
        <div className="auth-form">
          {done ? (
            <div className="stack">
              <CheckCircle2 size={36} className="teal" />
              <h1>
                {mode === "forgot"
                  ? t("Request received", "Ombi limepokelewa")
                  : t("Password updated", "Nenosiri limesasishwa")}
              </h1>
              <p role="status" className="muted">
                {mode === "forgot"
                  ? t(
                      "If your account exists, contact the workspace administrator to receive your private reset link.",
                      "Ikiwa akaunti yako ipo, wasiliana na msimamizi upate kiungo chako binafsi cha kurejesha nenosiri.",
                    )
                  : t("Sign in with your new password.", "Ingia ukitumia nenosiri lako jipya.")}
              </p>
            </div>
          ) : (
            <>
              <h1>{title}</h1>
              <p className="auth-hint">
                {mode === "login"
                  ? t("Sign in to your JengaPro workspace.", "Ingia kwenye akaunti yako ya JengaPro.")
                  : mode === "forgot"
                    ? t(
                        "Enter the email you use for JengaPro.",
                        "Weka barua pepe unayotumia kwenye JengaPro.",
                      )
                    : mode === "invite"
                      ? t(
                          "Set up your name and password to continue.",
                          "Weka jina na nenosiri ili kuendelea.",
                        )
                      : t(
                          "Choose a password you have not used before.",
                          "Chagua nenosiri ambalo hujawahi kutumia.",
                        )}
              </p>
              {invalidLink ? (
                <div role="alert" className="error">
                  {t(
                    "Open the full private link provided by your administrator.",
                    "Fungua kiungo kamili ulichotumiwa na msimamizi.",
                  )}
                </div>
              ) : (
                <form onSubmit={submit} className="stack">
                  {mode === "invite" && (
                    <label>
                      {t("Full name", "Jina kamili")}
                      <input name="name" autoComplete="name" required minLength={2} maxLength={100} />
                    </label>
                  )}
                  {!needsNewPassword && (
                    <label>
                      {t("Email address", "Barua pepe")}
                      <input
                        name="email"
                        type="email"
                        required
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                      />
                    </label>
                  )}
                  {mode !== "forgot" && (
                    <>
                      <div className="stack compact">
                        <div className="between">
                          <label htmlFor="password">{t("Password", "Nenosiri")}</label>
                          {mode === "login" && (
                            <button type="button" className="link" onClick={() => go("/forgot")}>
                              {t("Forgot password?", "Umesahau nenosiri?")}
                            </button>
                          )}
                        </div>
                        <div className="password-field">
                          <input
                            name="password"
                            id="password"
                            type={visible ? "text" : "password"}
                            required
                            minLength={needsNewPassword ? 12 : undefined}
                            autoComplete={needsNewPassword ? "new-password" : "current-password"}
                          />
                          <button
                            type="button"
                            className="ghost icon"
                            aria-pressed={visible}
                            aria-label={t("Show password", "Onyesha nenosiri")}
                            onClick={() => setVisible(!visible)}
                          >
                            {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                          </button>
                        </div>
                        {needsNewPassword && (
                          <span className="small muted">
                            {t(
                              "At least 12 characters, up to 72 bytes.",
                              "Angalau herufi 12, hadi baiti 72.",
                            )}
                          </span>
                        )}
                      </div>
                      {needsNewPassword && (
                        <label>
                          {t("Confirm password", "Rudia nenosiri")}
                          <input
                            name="repeat"
                            type={visible ? "text" : "password"}
                            required
                            autoComplete="new-password"
                          />
                        </label>
                      )}
                    </>
                  )}
                  {error && (
                    <div className="error" role="alert">
                      {error}
                    </div>
                  )}
                  <button type="submit" className="primary auth-submit" disabled={busy}>
                    {button}
                    {busy ? <LoaderCircle className="spin" size={19} /> : <ArrowRight size={18} />}
                  </button>
                </form>
              )}
            </>
          )}
          {mode === "login" ? (
            <p className="auth-note">
              <KeyRound size={16} />
              {t(
                "New to JengaPro? Ask your company administrator for an invitation.",
                "Mgeni JengaPro? Omba mwaliko kwa msimamizi wa kampuni yako.",
              )}
            </p>
          ) : (
            <button type="button" className="link auth-back" onClick={() => go("/login")}>
              <ArrowLeft size={16} />
              {t("Back to sign in", "Rudi kuingia")}
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
