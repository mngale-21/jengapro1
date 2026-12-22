"use client";

import { Building2, Check, Copy, MailPlus, Plus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { dateLabel, Modal, Status, type AppProps, type Translate } from "./shared";
import type { Role } from "./client";
import { PlatformOverview, type PlatformStats } from "./PlatformOverview";

import {
  roles,
  roleName,
  InvitationList,
  MemberList,
  Permissions,
  type Assignment,
  type Invitation,
  type Member,
} from "./TeamManagement";
export { roleName };
type DeliveryResult = { inviteUrl?: string; deliveryStatus: string };
type Company = {
  id: string;
  name: string;
  slug: string;
  plan: string;
  memberLimit?: number | null;
  projectLimit?: number | null;
  subscriptionStatus: string;
  ownerEmail?: string;
  subscriptionExpiresAt?: string;
  hasOwner: boolean;
  status: string;
  currency: string;
  timezone: string;
  version?: number;
};
type Audit = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  actorName: string;
  createdAt: string;
};

function InviteLink({ value, t }: { value: string; t: Translate }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="stack">
      <label>
        {t("Single-use invitation link", "Kiungo cha mwaliko cha mara moja")}
        <input type="text" readOnly value={value} onFocus={(e) => e.target.select()} />
      </label>
      <p className="muted small">
        {t(
          "Local testing only. Email delivery is not confirmed. Share privately with the invited person before closing.",
          "Kwa majaribio ya ndani pekee. Uwasilishaji wa barua haujathibitishwa. Mpe aliyealikwa pekee kwa njia salama kabla ya kufunga.",
        )}
      </p>
      <button
        type="button"
        className="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          } catch {
            document.querySelector<HTMLInputElement>("dialog input[readonly]")?.select();
          }
        }}
      >
        {copied ? <Check size={17} /> : <Copy size={17} />}
        {copied ? t("Copied", "Imenakiliwa") : t("Copy link", "Nakili kiungo")}
      </button>
    </div>
  );
}

export function Administration({
  api,
  t,
  locale,
  me,
  projects,
  sites,
  version,
  notify,
  confirm,
  go,
}: AppProps) {
  const [stats, setStats] = useState<PlatformStats>();
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [more, setMore] = useState(false);
  const [companies, setCompanies] = useState<Company[]>([]);
  const [company, setCompany] = useState<Company>();
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [total, setTotal] = useState(0);
  const [members, setMembers] = useState<Member[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [tab, setTab] = useState(me.platform ? "companies" : "team");
  const [modal, setModal] = useState("");
  const [edit, setEdit] = useState<Company>();
  const [member, setMember] = useState<Member>();
  const [role, setRole] = useState<Role>("SITE_ENGINEER");
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [failure, setFailure] = useState("");
  const [formError, setFormError] = useState("");
  const [query, setQuery] = useState("");
  const [invite, setInvite] = useState("");

  const team = tab === "team" || tab === "invites";
  const search = me.platform || team ? query.trim() : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision counter triggers an explicit server refresh after writes
  useEffect(() => {
    let current = true;
    setFailure("");
    setLoading(true);
    void (async () => {
      if (me.platform) {
        const params = new URLSearchParams({ page: String(page), pageSize: "12" });
        if (search) params.set("q", search);
        if (filter) params.set("status", filter);
        const [list, summary] = await Promise.all([
          api<Company[]>("/platform/companies?" + params),
          api<PlatformStats>("/platform/overview"),
        ]);
        if (current) {
          setStats(summary);
          setCompanies(list);
          setMore(list.length === 12);
        }
      } else if (tab === "audit") {
        const entries = await api<Audit[]>("/audit?pageSize=25&page=" + page);
        if (current) setMore(entries.length === 25);
        if (current) setAudit(entries);
      } else if (tab === "company") {
        const item = await api<Company>("/company");
        if (current) setCompany(item);
      } else {
        const params = new URLSearchParams({ page: String(page), pageSize: "12", withTotal: "1" });
        if (search) params.set("q", search);
        if (filter) params.set("status", filter);
        if (roleFilter) params.set("role", roleFilter);
        if (tab === "invites") {
          const list = await api<{ rows: Invitation[]; total: number }>("/invites?" + params);
          if (current) {
            setInvitations(list.rows);
            setTotal(list.total);
            setMore(list.total > page * 12);
          }
        } else {
          const list = await api<{ rows: Member[]; total: number }>("/members?" + params);
          if (current) {
            setMembers(list.rows);
            setTotal(list.total);
            setMore(list.total > page * 12);
          }
        }
      }
    })()
      .catch((err) => {
        if (current) setFailure(err.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [version, api, tab, me.platform, refresh, page, filter, roleFilter, search]);
  const field = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
  const close = () => {
    setModal("");
    setEdit(undefined);
    setMember(undefined);
    setInvite("");
    setFormError("");
    setRole("SITE_ENGINEER");
    setAssignments([]);
  };
  const delivery = (result: DeliveryResult) => {
    if (result.inviteUrl) {
      setInvite(result.inviteUrl);
      setModal("renew");
      return;
    }
    close();
    if (result.deliveryStatus === "CONFIG_ERROR")
      notify(
        t(
          "Email is not configured. Ask the platform administrator to configure the email service, then try again.",
          "Barua pepe haijasanidiwa. Wasiliana na msimamizi wa mfumo kusanidi huduma ya barua pepe kisha jaribu tena.",
        ),
        "error",
      );
    else if (result.deliveryStatus === "FAILED")
      notify(
        t(
          "Email failed. Check delivery history before retrying.",
          "Barua pepe haijatumwa. Kagua historia kabla ya kujaribu tena.",
        ),
        "error",
      );
    else
      notify(
        result.deliveryStatus === "ACCEPTED"
          ? t("Email accepted by the mail server.", "Seva ya barua pepe imepokea ujumbe.")
          : t(
              "Email queued. Check delivery history for updates.",
              "Barua imewekwa kwenye foleni. Kagua historia kuona hali yake.",
            ),
      );
  };
  async function invitationAction(row: Invitation, action: "resend" | "revoke") {
    const message =
      action === "resend"
        ? t(
            "Send a replacement invitation and invalidate the old link?",
            "Tuma mwaliko mpya na kubatilisha kiungo cha zamani?",
          )
        : t(
            "Revoke this invitation? The link will stop working immediately.",
            "Batilisha mwaliko huu? Kiungo kitakoma kutumika mara moja.",
          );
    if (busy || !(await confirm(row.email + " · " + message))) return;
    setBusy(true);
    try {
      const result = await api<DeliveryResult>("/invites/" + row.id + "/" + action, "POST");
      if (action === "resend") delivery(result);
      else notify(t("Invitation revoked.", "Mwaliko umebatilishwa."));
      setPage(1);
      setFilter("");
      setRefresh((n) => n + 1);
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function reset(row: Member) {
    if (
      busy ||
      !(await confirm(
        t("Send a password reset link to ", "Tuma kiungo cha kubadili nenosiri kwa ") + row.email + "?",
      ))
    )
      return;
    setBusy(true);
    try {
      delivery(await api<DeliveryResult>("/members/" + row.id + "/reset", "POST"));
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const isGlobal = role === "COMPANY_ADMIN" || role === "OWNER";
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const name = field(data, "name");
    const email = field(data, "email");
    const status = field(data, "status");
    const terms = {
      projectLimit: Number(field(data, "projectLimit")) || null,
      memberLimit: Number(field(data, "memberLimit")) || null,
    };
    setFormError("");
    setBusy(true);
    try {
      let result: DeliveryResult | undefined;
      if (modal === "create") {
        const created = await api<{ companyId: string }>("/platform/companies", "POST", {
          plan: field(data, "plan"),
          name,
          email,
          slug: field(data, "slug"),
          ...terms,
        });
        setModal("");
        notify(
          t(
            "Company saved. Confirm payment to invite its owner.",
            "Kampuni imehifadhiwa. Thibitisha malipo ili kumwalika mmiliki.",
          ),
        );
        go("/platform/payments/" + created.companyId);
        return;
      } else if (modal === "invite") {
        result = await api("/invites", "POST", { email, role, name, phone: field(data, "phone") || null });
      } else if (modal === "access" && member) {
        if (
          !(await confirm(
            status !== member.status && status !== "ACTIVE"
              ? t(
                  "Remove access immediately? Current sessions in this company will end. History is retained.",
                  "Ondoa ruhusa mara moja? Mtumiaji atatolewa kwenye kampuni hii. Historia itahifadhiwa.",
                )
              : t(
                  "Apply these profile and permission changes?",
                  "Tumia mabadiliko ya taarifa na ruhusa hizi?",
                ),
          ))
        )
          return;
        await api("/members/" + member.id, "PATCH", {
          role,
          status,
          displayName: name,
          phone: field(data, "phone") || null,
          disabledActions: data.getAll("disabledActions"),
          assignments: isGlobal ? [] : assignments,
          ...(member.version != null && { expectedVersion: member.version }),
        });
      } else if (modal === "edit" && edit) {
        if (!(await confirm(t("Apply the plan and access status?", "Tumia mpango na hali hii ya ufikiaji?"))))
          return;
        await api("/platform/companies/" + edit.id, "PATCH", {
          ...terms,
          status,
          ...(edit.version != null && { expectedVersion: edit.version }),
        });
      } else if (tab === "company") {
        await api("/company", "PATCH", {
          name,
          ...(company?.version != null && { expectedVersion: company.version }),
        });
        window.location.reload();
        return;
      }
      if (result) {
        if (modal === "invite") setTab("invites");
        delivery(result);
        setRoleFilter("");
        setPage(1);
        setFilter("");
        setQuery("");
      } else {
        close();
        notify(t("Saved changes.", "Mabadiliko yamehifadhiwa."));
      }
      setRefresh((n) => n + 1);
    } catch (error) {
      setFormError((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (
    <div className="actions">
      {modal && (
        <button className="secondary" type="button" disabled={busy} onClick={close}>
          {t("Cancel", "Ghairi")}
        </button>
      )}
      <button className="primary" type="submit" disabled={busy}>
        {busy
          ? t("Saving…", "Inahifadhi…")
          : modal === "invite"
            ? t("Create invitation", "Unda mwaliko")
            : modal === "create"
              ? t("Create company", "Unda kampuni")
              : t("Save changes", "Hifadhi")}
      </button>
    </div>
  );

  function setScope(projectId: string, siteId: string | undefined, on: boolean) {
    setAssignments((items) => {
      if (!siteId) return [...items.filter((a) => a.projectId !== projectId), ...(on ? [{ projectId }] : [])];
      const others = items.filter((a) => a.projectId !== projectId || (a.siteId && a.siteId !== siteId));
      return on ? [...others, { projectId, siteId }] : others;
    });
  }
  const matches = (text: string) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

  const matchesCompany = companies;
  async function renew(c: Company) {
    if (
      busy ||
      !(await confirm(
        t(
          "Replace the original owner invitation? The old link will expire.",
          "Badilisha mwaliko wa mmiliki? Kiungo cha zamani kitakoma.",
        ),
      ))
    )
      return;
    setBusy(true);
    try {
      const result = await api<DeliveryResult>("/platform/companies/" + c.id + "/owner-invite", "POST");
      delivery(result);
      setRefresh((n) => n + 1);
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  const matchesAudit = audit.filter((a) =>
    matches([a.action, a.actorName, a.targetType, a.targetId].join(" ")),
  );
  const noRows = <div className="empty">{t("No matching records.", "Hakuna rekodi zinazolingana.")}</div>;
  return (
    <>
      {me.platform && stats && <PlatformOverview stats={stats} t={t} locale={locale} />}
      {!me.platform && (
        <div className="tabs">
          {Object.entries({
            team: t("Team", "Timu"),
            invites: t("Invitations", "Mialiko"),
            company: t("Company", "Kampuni"),
            audit: t("Audit log", "Kumbukumbu za ukaguzi"),
          }).map(([id, label]) => (
            <button
              type="button"
              key={id}
              className={id === tab ? "active" : ""}
              aria-pressed={id === tab}
              onClick={() => {
                setPage(1);
                setTab(id);
                setFilter("");
                setRoleFilter("");
                setQuery("");
                setFormError("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <section className="panel stack">
        {tab !== "company" && (
          <div className="between">
            <input
              className="filter-search"
              type="search"
              aria-label={t("Filter records", "Chuja rekodi")}
              placeholder={
                me.platform
                  ? t("Search companies or plans…", "Tafuta kampuni au mpango…")
                  : team
                    ? t("Search names, email or phone…", "Tafuta jina, barua pepe au simu…")
                    : t("Filter this page…", "Chuja ukurasa huu…")
              }
              value={query}
              onChange={(e) => {
                if (me.platform || team) setPage(1);
                setQuery(e.target.value);
              }}
            />
            {me.platform && (
              <select
                aria-label={t("Access status", "Hali ya ufikiaji")}
                style={{ width: "auto" }}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">{t("All companies", "Kampuni zote")}</option>
                <option value="ACTIVE">{t("Active", "Hai")}</option>
                <option value="SUSPENDED">{t("Suspended", "Imesimamishwa")}</option>
              </select>
            )}
            {team && (
              <>
                <select
                  aria-label={t("Role", "Nafasi")}
                  style={{ width: "auto" }}
                  value={roleFilter}
                  onChange={(e) => {
                    setRoleFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">{t("All roles", "Nafasi zote")}</option>
                  {Object.keys(roles)
                    .filter((r) => r !== "PLATFORM_ADMIN" && (tab !== "invites" || r !== "OWNER"))
                    .map((r) => (
                      <option value={r} key={r}>
                        {roleName(r, t)}
                      </option>
                    ))}
                </select>
                <select
                  aria-label={t("Status", "Hali")}
                  style={{ width: "auto" }}
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">{t("All statuses", "Hali zote")}</option>
                  {tab === "team" ? (
                    <>
                      <option value="ACTIVE">{t("Active", "Hai")}</option>
                      <option value="SUSPENDED">{t("Suspended", "Imesimamishwa")}</option>
                      <option value="ARCHIVED">{t("Archived", "Imehifadhiwa")}</option>
                    </>
                  ) : (
                    <>
                      <option value="PENDING">{t("Pending", "Inasubiri")}</option>
                      <option value="EXPIRED">{t("Expired", "Muda umekwisha")}</option>
                    </>
                  )}
                  <option value="REVOKED">{t("Revoked", "Imebatilishwa")}</option>
                </select>
                {tab === "team" && !me.disabledActions?.includes("TASKS") && (
                  <button type="button" className="secondary" onClick={() => go("tasks")}>
                    {t("Assign tasks", "Gawa kazi")}
                  </button>
                )}
              </>
            )}
            {team && (
              <button type="button" className="primary" onClick={() => setModal("invite")}>
                <MailPlus size={17} />
                {t("Invite member", "Alika mwanatimu")}
              </button>
            )}
            {tab === "companies" && (
              <button type="button" className="primary" onClick={() => setModal("create")}>
                <Plus size={17} />
                {t("New company", "Kampuni mpya")}
              </button>
            )}
          </div>
        )}
        {loading ? (
          <p role="status">{t("Loading…", "Inapakia…")}</p>
        ) : failure ? (
          <div className="error" role="alert">
            {failure}
          </div>
        ) : tab === "team" ? (
          !members.length ? (
            noRows
          ) : (
            <MemberList
              members={members}
              locale={locale}
              t={t}
              me={me}
              api={api}
              projects={projects}
              sites={sites}
              busy={busy}
              reset={reset}
              manage={(m) => {
                setMember(m);
                setAssignments(
                  m.assignments.map(({ projectId, siteId }) => ({ projectId, ...(siteId && { siteId }) })),
                );
                setRole(m.role);
                setModal("access");
              }}
            />
          )
        ) : tab === "invites" ? (
          !invitations.length ? (
            noRows
          ) : (
            <InvitationList
              invites={invitations}
              t={t}
              locale={locale}
              me={me}
              busy={busy}
              act={invitationAction}
            />
          )
        ) : tab === "companies" ? (
          !matchesCompany.length ? (
            noRows
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>{t("Company", "Kampuni")}</th>
                    <th>{t("Plan", "Mpango")}</th>
                    <th>{t("Subscription", "Usajili")}</th>
                    <th>{t("Owner", "Mmiliki")}</th>
                    <th>{t("Status", "Hali")}</th>
                    <th>{t("Action", "Hatua")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matchesCompany.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <b>{c.name}</b>
                        <small>{c.slug}</small>
                        <small>{c.ownerEmail}</small>
                      </td>
                      <td>
                        {c.plan}
                        <small>
                          {c.memberLimit ?? "∞"} {t("members", "wanatimu")} · {c.projectLimit ?? "∞"}{" "}
                          {t("projects", "miradi")}
                        </small>
                      </td>
                      <td>
                        <Status t={t} value={c.subscriptionStatus} />
                        <small>
                          <button
                            type="button"
                            className="link"
                            onClick={() => go("/platform/payments/" + c.id)}
                          >
                            {t("Payments", "Malipo")}
                          </button>
                        </small>
                      </td>
                      <td>
                        {c.hasOwner ? (
                          t("Joined", "Amejiunga")
                        ) : c.status === "ACTIVE" &&
                          !["PENDING", "EXPIRED"].includes(c.subscriptionStatus) ? (
                          <button
                            className="link"
                            disabled={busy}
                            type="button"
                            onClick={() => void renew(c)}
                          >
                            {t("Reissue invite", "Alika tena")}
                          </button>
                        ) : (
                          t("Pending", "Inasubiri")
                        )}
                      </td>
                      <td>
                        <Status value={c.status} t={t} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link"
                          onClick={() => {
                            setEdit(c);
                            setModal("edit");
                          }}
                        >
                          {t("Manage", "Simamia")}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : tab === "audit" ? (
          !matchesAudit.length ? (
            noRows
          ) : (
            <div className="table-wrap">
              <table>
                <caption>{t("Latest company activity", "Matukio ya hivi karibuni ya kampuni")}</caption>
                <thead>
                  <tr>
                    <th>{t("When", "Muda")}</th>
                    <th>{t("Actor", "Mtendaji")}</th>
                    <th>{t("Action", "Kitendo")}</th>
                    <th>{t("Resource", "Rekodi")}</th>
                  </tr>
                </thead>
                <tbody>
                  {matchesAudit.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {dateLabel(a.createdAt, locale)}
                        <small>
                          {new Date(a.createdAt).toLocaleTimeString(locale + "-TZ", {
                            timeZone: "Africa/Dar_es_Salaam",
                          })}
                        </small>
                      </td>
                      <td>{a.actorName}</td>
                      <td>{a.action}</td>
                      <td>
                        {a.targetType}
                        <small>{a.targetId}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          company && (
            <form className="stack" onSubmit={save}>
              <h2 className="row">
                <Building2 size={19} />
                {t("Company profile", "Taarifa za kampuni")}
              </h2>
              <label>
                {t("Name", "Jina")}
                <input required name="name" minLength={2} maxLength={100} defaultValue={company.name} />
              </label>
              <p className="muted">
                {company.slug} · {company.currency} · {company.timezone}
              </p>
              {formError && (
                <p className="error" role="alert">
                  {formError}
                </p>
              )}
              {submit}
            </form>
          )
        )}
        {tab !== "company" && !loading && (page > 1 || more) && (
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
              {t("Page", "Ukurasa")} {page}{" "}
              {team && (
                <>
                  / {Math.max(1, Math.ceil(total / 12))} · {total} {t("records", "rekodi")}
                </>
              )}
            </span>
            <button className="secondary" type="button" disabled={!more} onClick={() => setPage(page + 1)}>
              {t("Next", "Mbele")}
            </button>
          </div>
        )}
      </section>
      {modal && (
        <Modal
          title={
            invite
              ? t("Invitation created", "Mwaliko umeundwa")
              : modal === "create"
                ? t("New company", "Kampuni mpya")
                : modal === "invite"
                  ? t("Invite member", "Alika mwanatimu")
                  : edit?.name || member?.name || ""
          }
          onClose={() => {
            if (!busy) close();
          }}
        >
          {invite ? (
            <InviteLink value={invite} t={t} />
          ) : (
            <form className="stack" onSubmit={save}>
              {modal === "create" && (
                <>
                  <label>
                    {t("Company name", "Jina la kampuni")}
                    <input name="name" required minLength={2} maxLength={100} />
                  </label>
                  <label>
                    {t("Short identifier", "Kitambulisho kifupi")}
                    <input
                      name="slug"
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      minLength={3}
                      maxLength={50}
                    />
                    <small>
                      {t("Lowercase letters, digits and hyphens", "Herufi ndogo, tarakimu na vistari")}
                    </small>
                  </label>
                </>
              )}
              {me.platform && (
                <div className="form-grid">
                  <label>
                    {t("Plan", "Mpango")}
                    <input
                      name="plan"
                      required
                      readOnly={!!edit}
                      defaultValue={edit?.plan || "Standard"}
                      maxLength={50}
                    />
                  </label>
                  <div>
                    {t("Subscription", "Usajili wa huduma")}
                    <small>
                      {t(
                        "Payment confirmation activates the plan and invites the owner.",
                        "Uthibitisho wa malipo huanzisha huduma na kumwalika mmiliki.",
                      )}
                    </small>
                  </div>
                  <label>
                    {t("Member limit", "Kikomo cha wanatimu")}
                    <input
                      type="number"
                      name="memberLimit"
                      min="1"
                      max="1000000"
                      placeholder={t("Unlimited", "Bila kikomo")}
                      defaultValue={edit?.memberLimit ?? ""}
                    />
                  </label>
                  <label>
                    {t("Project limit", "Kikomo cha miradi")}
                    <input
                      type="number"
                      name="projectLimit"
                      min="1"
                      max="1000000"
                      placeholder={t("Unlimited", "Bila kikomo")}
                      defaultValue={edit?.projectLimit ?? ""}
                    />
                  </label>
                  <small>
                    {t(
                      "Expired subscriptions limit access to owner billing history.",
                      "Usajili ukiisha, mmiliki anaweza kuona historia ya malipo pekee.",
                    )}
                  </small>
                </div>
              )}
              {(modal === "create" || modal === "invite") && (
                <label>
                  {modal === "create" ? t("Owner email", "Barua pepe ya mmiliki") : t("Email", "Barua pepe")}
                  <input name="email" type="email" required maxLength={254} />
                </label>
              )}
              {!me.platform && (
                <div className="form-grid">
                  <label>
                    {t("Full name", "Jina kamili")}
                    <input name="name" required minLength={2} maxLength={100} defaultValue={member?.name} />
                  </label>
                  <label>
                    {t("Phone (optional)", "Simu (si lazima)")}
                    <input
                      type="tel"
                      name="phone"
                      minLength={7}
                      maxLength={30}
                      defaultValue={member?.phone ?? ""}
                    />
                  </label>
                  {member && (
                    <label>
                      {t("Sign-in email", "Barua pepe ya kuingia")}
                      <input readOnly value={member.email} />
                    </label>
                  )}
                </div>
              )}
              {!me.platform && (
                <label>
                  {t("Role", "Nafasi")}
                  <select
                    value={role}
                    onChange={(e) => {
                      setRole(e.target.value as Role);
                      setAssignments([]);
                    }}
                  >
                    {Object.keys(roles)
                      .filter(
                        (r) =>
                          r !== "PLATFORM_ADMIN" &&
                          r !== "OWNER" &&
                          (me.role === "OWNER" || r !== "COMPANY_ADMIN" || member?.role === r),
                      )
                      .map((r) => (
                        <option key={r} value={r}>
                          {roleName(r, t)}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              {(member || edit) && (
                <label>
                  {t("Status", "Hali")}
                  <select name="status" defaultValue={member?.status ?? edit?.status}>
                    <option value="ACTIVE">{t("Active", "Hai")}</option>
                    <option value="SUSPENDED">{t("Suspend", "Simamisha")}</option>
                    {member && (
                      <>
                        <option value="ARCHIVED">
                          {t("Archive and remove access", "Hifadhi na uondoe ruhusa")}
                        </option>
                        {member.status === "REVOKED" && (
                          <option value="REVOKED">{t("Revoked", "Imebatilishwa")}</option>
                        )}
                      </>
                    )}
                  </select>
                </label>
              )}
              {member && <Permissions member={member} t={t} />}
              {member && !isGlobal && (
                <fieldset className="stack compact">
                  <legend>{t("Project and site access", "Ruhusa za miradi na maeneo")}</legend>
                  {!projects.length && (
                    <small>
                      {t("Create a project before assigning access.", "Unda mradi kabla ya kutoa ruhusa.")}
                    </small>
                  )}
                  <small>
                    {["PROJECT_MANAGER", "ACCOUNTANT"].includes(role)
                      ? t(
                          "Choose all sites for project-wide responsibilities.",
                          "Chagua maeneo yote kwa majukumu ya mradi mzima.",
                        )
                      : t(
                          "Select specific sites or the whole project where available.",
                          "Chagua maeneo husika au mradi mzima inapowezekana.",
                        )}
                  </small>
                  {projects.map((p) => {
                    const full = assignments.some((a) => a.projectId === p.id && !a.siteId);
                    return (
                      <div key={p.id} className="assignment">
                        <label>
                          <input
                            type="checkbox"
                            disabled={["STOREKEEPER", "SUPERVISOR"].includes(role)}
                            checked={full}
                            onChange={(e) => setScope(p.id, undefined, e.target.checked)}
                          />
                          <b>{p.name}</b> <Status value={p.status} t={t} /> · {t("All sites", "Maeneo yote")}
                        </label>
                        {sites
                          .filter((s) => s.projectId === p.id)
                          .map((s) => (
                            <label key={s.id}>
                              <input
                                type="checkbox"
                                checked={full || assignments.some((a) => a.siteId === s.id)}
                                disabled={full || ["PROJECT_MANAGER", "ACCOUNTANT"].includes(role)}
                                onChange={(e) => setScope(p.id, s.id, e.target.checked)}
                              />
                              {s.name}
                            </label>
                          ))}
                      </div>
                    );
                  })}
                </fieldset>
              )}
              {formError && (
                <div className="error" role="alert">
                  {formError}
                </div>
              )}
              {submit}
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
