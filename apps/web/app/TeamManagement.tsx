"use client";

import { useEffect, useState } from "react";
import { History, KeyRound, MailPlus, ShieldCheck, XCircle } from "lucide-react";
import { dateLabel, Modal, Status, type AppProps, type Translate } from "./shared";
import type { Role } from "./client";

export const roles: Record<string, [string, string]> = {
  PLATFORM_ADMIN: ["Platform administrator", "Msimamizi wa mfumo"],
  OWNER: ["Owner", "Mmiliki"],
  COMPANY_ADMIN: ["Company administrator", "Msimamizi wa kampuni"],
  PROJECT_MANAGER: ["Project manager", "Meneja wa mradi"],
  SITE_ENGINEER: ["Site engineer", "Mhandisi wa eneo"],
  STOREKEEPER: ["Storekeeper", "Mtunza ghala"],
  ACCOUNTANT: ["Accountant", "Mhasibu"],
  SUPERVISOR: ["Supervisor", "Msimamizi wa eneo"],
  PROCUREMENT_OFFICER: ["Procurement officer", "Afisa ununuzi"],
};
export function roleName(role: string, t: Translate) {
  return roles[role] ? t(...roles[role]) : role;
}
export type Assignment = { projectId: string; siteId?: string | null };
type Profile = {
  id: string;
  email: string;
  role: Role;
  status: string;
  phone: string | null;
  createdAt: string;
};
export type Member = Profile & {
  userId: string;
  name: string;
  assignments: Assignment[];
  disabledActions: string[];
  version: number;
  lastLoginAt: string | null;
  invited: boolean;
};
export type Invitation = Profile & {
  name: string | null;
  expiresAt: string;
  invitationStatus: string;
};
type Activity = {
  id: string;
  action: string;
  targetType: string;
  createdAt: string;
  byMember: boolean;
};
const modules: Record<string, [string, string]> = {
  FINANCE: ["Finance", "Fedha"],
  INVENTORY: ["Inventory", "Ghala"],
  PLANNING: ["Planning", "Mipango"],
  REPORTS: ["Reports", "Ripoti"],
  PROGRESS: ["Site progress", "Maendeleo ya eneo"],
  PROCUREMENT: ["Procurement", "Ununuzi"],
  TASKS: ["Tasks", "Kazi"],
};

export function Permissions({ member, t }: { member: Member; t: Translate }) {
  return (
    <fieldset className="stack compact">
      <legend>{t("Restrict access", "Punguza ruhusa")}</legend>
      <small>
        {t(
          "Select sections to block. Clearing a restriction restores only what the assigned role allows.",
          "Chagua sehemu za kuzuia. Ukiondoa kizuizi, ruhusa za nafasi yake pekee ndizo zitarudi.",
        )}
      </small>
      <div className="assignment">
        {Object.entries(modules).map(([code, label]) => (
          <label key={code}>
            <input
              type="checkbox"
              name="disabledActions"
              value={code}
              defaultChecked={member.disabledActions.includes(code)}
            />
            {t(...label)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

type Common = Pick<AppProps, "t" | "locale" | "me"> & { busy: boolean };

export function InvitationList({
  invites,
  act,
  busy,
  me,
  t,
  locale,
}: Common & {
  invites: Invitation[];
  act: (row: Invitation, action: "resend" | "revoke") => void;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>{t("Recipient", "Mpokeaji")}</th>
            <th>{t("Role", "Nafasi")}</th>
            <th>{t("Account", "Akaunti")}</th>
            <th>{t("Invitation", "Mwaliko")}</th>
            <th>{t("Actions", "Hatua")}</th>
          </tr>
        </thead>
        <tbody>
          {invites.map((row) => (
            <tr key={row.id}>
              <td>
                <b>{row.name || row.email}</b>
                {row.name && <small>{row.email}</small>}
                {row.phone && <small>{row.phone}</small>}
              </td>
              <td>{roleName(row.role, t)}</td>
              <td>{row.status === "REVOKED" ? "—" : <Status t={t} value={row.status} />}</td>
              <td>
                <Status t={t} value={row.invitationStatus} />
                <small>
                  {t("Created", "Umeundwa")} · {dateLabel(row.createdAt, locale)}
                </small>
                {row.invitationStatus !== "REVOKED" && (
                  <small>
                    {t("Expiry", "Mwisho")} · {dateLabel(row.expiresAt, locale)}
                  </small>
                )}
              </td>
              <td>
                {row.invitationStatus !== "REVOKED" &&
                  (row.role !== "COMPANY_ADMIN" || me.role === "OWNER") && (
                    <div className="actions">
                      <button
                        type="button"
                        className="link"
                        disabled={busy}
                        onClick={() => act(row, "resend")}
                      >
                        <MailPlus size={16} />
                        {t("Resend", "Tuma tena")}
                      </button>
                      <button
                        type="button"
                        className="link"
                        disabled={busy}
                        onClick={() => act(row, "revoke")}
                      >
                        <XCircle size={16} />
                        {t("Revoke", "Batilisha")}
                      </button>
                    </div>
                  )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MemberActivity({
  api,
  member,
  t,
  locale,
  close,
}: Pick<AppProps, "api" | "t" | "locale"> & { member: Member; close: () => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Activity[]; total: number }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    setData(undefined);
    api<{ rows: Activity[]; total: number }>("/members/" + member.id + "/activity?pageSize=10&page=" + page)
      .then((result) => {
        if (current) setData(result);
      })
      .catch((e) => {
        if (current) setError(e.message);
      });
    return () => {
      current = false;
    };
  }, [api, member.id, page]);
  return (
    <Modal title={t("Activity", "Matukio") + " · " + member.name} onClose={close}>
      <div className="stack">
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : !data ? (
          <p role="status">{t("Loading…", "Inapakia…")}</p>
        ) : (
          <>
            {!data.rows.length && (
              <p className="muted">{t("No recorded activity.", "Hakuna matukio yaliyorekodiwa.")}</p>
            )}
            {data.rows.map((row) => (
              <div key={row.id} className="between">
                <div>
                  <b>{row.action.replace(/[._]/g, " ")}</b>
                  <small>
                    {row.byMember ? member.name : t("Administration", "Usimamizi")} · {row.targetType}
                  </small>
                </div>
                <small>
                  {new Date(row.createdAt).toLocaleString(locale + "-TZ", {
                    timeZone: "Africa/Dar_es_Salaam",
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </small>
              </div>
            ))}
            {data.total > 10 && (
              <div className="between">
                <button
                  className="secondary"
                  type="button"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  {t("Previous", "Nyuma")}
                </button>
                <span>
                  {page} / {Math.ceil(data.total / 10)}
                </span>
                <button
                  className="secondary"
                  type="button"
                  disabled={page * 10 >= data.total}
                  onClick={() => setPage(page + 1)}
                >
                  {t("Next", "Mbele")}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export function MemberList({
  members,
  manage,
  reset,
  busy,
  me,
  t,
  locale,
  projects,
  sites,
  api,
}: Common &
  Pick<AppProps, "projects" | "sites" | "api"> & {
    members: Member[];
    manage: (row: Member) => void;
    reset: (row: Member) => void;
  }) {
  const [history, setHistory] = useState<Member>();
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const siteNames = new Map(sites.map((s) => [s.id, s.name]));
  return (
    <>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>{t("Member", "Mwanatimu")}</th>
              <th>{t("Role and projects", "Nafasi na miradi")}</th>
              <th>{t("Access", "Ruhusa")}</th>
              <th>{t("Last login", "Mara ya mwisho kuingia")}</th>
              <th>{t("Actions", "Hatua")}</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.id}>
                <td>
                  <b>{m.name}</b>
                  <small>{m.email}</small>
                  <small>{m.phone ?? t("No phone", "Simu haijawekwa")}</small>
                </td>
                <td>
                  {roleName(m.role, t)}
                  {["OWNER", "COMPANY_ADMIN"].includes(m.role) ? (
                    <small>{t("All projects", "Miradi yote")}</small>
                  ) : !m.assignments.length ? (
                    <small>{t("No projects", "Hakuna miradi")}</small>
                  ) : (
                    m.assignments.map((a) => (
                      <small key={a.projectId + "/" + a.siteId}>
                        {projectNames.get(a.projectId) ?? t("Project", "Mradi")} ·{" "}
                        {a.siteId
                          ? (siteNames.get(a.siteId) ?? t("Assigned site", "Eneo husika"))
                          : t("All sites", "Maeneo yote")}
                      </small>
                    ))
                  )}
                </td>
                <td>
                  <Status value={m.status} t={t} />
                  <small>
                    {m.invited
                      ? t("Invitation accepted", "Mwaliko umekubaliwa")
                      : t("No invitation on record", "Hakuna rekodi ya mwaliko")}
                  </small>
                  <small>
                    {t("Joined", "Amejiunga")} · {dateLabel(m.createdAt, locale)}
                  </small>
                </td>
                <td>
                  {m.lastLoginAt ? dateLabel(m.lastLoginAt, locale) : t("No login recorded", "Haijarekodiwa")}
                  {m.lastLoginAt && (
                    <small>
                      {new Date(m.lastLoginAt).toLocaleTimeString(locale + "-TZ", {
                        timeZone: "Africa/Dar_es_Salaam",
                        timeStyle: "short",
                      })}
                    </small>
                  )}
                </td>
                <td>
                  {m.userId === me.user.id ? (
                    t("You", "Wewe")
                  ) : m.role === "OWNER" || (me.role !== "OWNER" && m.role === "COMPANY_ADMIN") ? (
                    "—"
                  ) : (
                    <div className="stack compact">
                      <button type="button" className="link" disabled={busy} onClick={() => manage(m)}>
                        <ShieldCheck size={16} />
                        {t("Manage", "Simamia")}
                      </button>
                      <button type="button" className="link" disabled={busy} onClick={() => setHistory(m)}>
                        <History size={16} />
                        {t("Activity", "Matukio")}
                      </button>
                      {m.status === "ACTIVE" && (
                        <button type="button" className="link" disabled={busy} onClick={() => reset(m)}>
                          <KeyRound size={16} />
                          {t("Send reset link", "Tuma kiungo cha nenosiri")}
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {history && (
        <MemberActivity
          member={history}
          t={t}
          locale={locale}
          api={api}
          close={() => setHistory(undefined)}
        />
      )}
    </>
  );
}
