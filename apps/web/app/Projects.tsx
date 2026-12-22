"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Camera, ChevronRight, Download, MapPin, Pencil, Plus } from "lucide-react";
import {
  Modal,
  Status,
  dateLabel,
  money,
  today,
  type AppProps,
  type Api,
  type Project,
  type Translate,
} from "./shared";
import { ApiError } from "./client";

type Row = { id: string; version: number; status: string };
type Detail = Project & {
  progress: string | null;
  notes: string;
  blockers: string;
  whole: boolean;
  baselineStatus: string;
  baselineNote?: string;
  baselineSubmittedBy?: string;
  completionStatus: string;
  completionNote?: string;
  completionRequestedBy?: string;
};
type Proposal = Row & {
  siteId: string;
  authorId: string;
  name: string;
  description: string;
  unit: string;
  targetQty: string;
  requirements: string;
  estimatedCost: string;
  decisionNote?: string;
};
type Package = {
  siteId: string | null;
  name: string;
  status: string;
  plannedStart?: string;
  proposalId?: string;
  id: string;
  version: number;
  description: string;
  weight: string;
  unit: string;
  dueDate: string;
  ownerId: string;
  targetQty: string;
  approvedQty: string;
};
type Milestone = Row & {
  name: string;
  plannedDate: string;
  startedDate?: string;
  actualDate?: string;
  notes: string;
};
type Line = {
  rowId?: string;
  code: string;
  category: string;
  amount: string;
  siteId: string | null;
  description?: string;
  quantity?: string;
  unit?: string;
  unitCost?: string;
  evidenceId?: string;
};
// Currency has two decimal places and quantities have three. Work in integers
// in the preview and let the API repeat the calculation using Decimal.
function scaled(value: string, places: number) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(places, "0"));
}
function displayCents(value: bigint) {
  return (value / 100n).toString() + "." + (value % 100n).toString().padStart(2, "0");
}
function totalAmount(lines: Line[]) {
  return displayCents(
    lines.reduce(
      (sum, line) => sum + (/^[0-9]+([.][0-9]{1,2})?$/.test(line.amount) ? scaled(line.amount, 2) : 0n),
      0n,
    ),
  );
}
type Budget = Row & {
  revision: number;
  lines: Line[];
  reason: string;
  requesterId: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewDecision?: string;
  reviewNote?: string;
  decisionNote?: string;
};
type Daily = Row & {
  siteId: string;
  reportDate: string;
  revision: number;
  authorId: string;
  authorName: string;
  weather: string;
  workDone: string;
  materialsUsed: string;
  manpower: number;
  blockers: string;
  safetyNotes: string;
  supersededAt?: string;
  decisionNote?: string;
  entries: { workPackageId: string; qtyDelta: string }[];
  files: { id: string; mime: string }[];
};
type Bundle = {
  detail: Detail;
  proposals: Proposal[];
  packages: Package[];
  milestones: Milestone[];
  budgets: Budget[];
  finance?: {
    budget: string;
    spent: string;
    committed: string;
    remaining: string;
    available: string;
    cash: string;
  };
  reports: Daily[];
  owners: { id: string; name: string }[];
};
const transitions: Record<string, string[]> = {
  DRAFT: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["ON_HOLD", "CANCELLED"],
  ON_HOLD: ["ACTIVE", "CANCELLED"],
  COMPLETED: ["ARCHIVED"],
  CANCELLED: ["ARCHIVED"],
};
const statusNames: Record<string, [string, string]> = {
  ACTIVE: ["Active", "Hai"],
  DRAFT: ["Draft", "Rasimu"],
  ON_HOLD: ["On hold", "Imesitishwa"],
  CANCELLED: ["Cancelled", "Imeghairiwa"],
  COMPLETED: ["Completed", "Imekamilika"],
  ARCHIVED: ["Archived", "Imehifadhiwa"],
};
const actions: Record<string, [string, string]> = {
  ACTIVE: ["Activate", "Anzisha"],
  ON_HOLD: ["Put on hold", "Sitisha"],
  CANCELLED: ["Cancel project", "Ghairi mradi"],
  ARCHIVED: ["Archive", "Hifadhi"],
  approve: ["Approve", "Idhinisha"],
  reject: ["Reject", "Kataa"],
  submit: ["Submit for review", "Wasilisha kwa ukaguzi"],
  review: ["Review calculations", "Kagua hesabu"],
  withdraw: ["Withdraw draft", "Ondoa rasimu"],
  publish: ["Publish", "Chapisha"],
};

async function pages<T>(api: Api, path: string): Promise<T[]> {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const batch = await api<T[]>(path + (path.includes("?") ? "&" : "?") + "pageSize=100&page=" + page);
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
}

function explain(error: unknown, t: Translate) {
  const hints: Record<string, [string, string]> = {
    ENGINEER_PROPOSAL_REQUIRED: [
      "Accept a site engineer’s proposal as a work package first.",
      "Kubali pendekezo la mhandisi kama kazi kwanza.",
    ],
    BASELINE_REQUIRED: [
      "Approve the work package baseline first.",
      "Idhinisha mpango wa msingi wa kazi kwanza.",
    ],
    PENDING_PROPOSALS: [
      "Review all pending proposals before submitting the baseline.",
      "Kagua mapendekezo yote kabla ya kuwasilisha mpango.",
    ],
    BUDGET_REQUIRED: ["Approve the budget before activation.", "Idhinisha bajeti kabla ya kuanza mradi."],
    INCORRECT_ESTIMATE: [
      "The amount must equal quantity × unit cost.",
      "Kiasi cha fedha lazima kiwe idadi × bei ya kipimo.",
    ],
    INCOMPLETE_CALCULATION: [
      "Enter quantity, unit and unit cost together.",
      "Weka idadi, kipimo na bei ya kipimo pamoja.",
    ],
    BASELINE_FROZEN: ["The submitted plan is locked.", "Mpango uliowasilishwa umefungwa."],
    PENDING_TRANSACTIONS: [
      "Resolve open drafts, approvals and transfers first.",
      "Kamilisha rasimu, maombi na uhamisho kwanza.",
    ],
    WEIGHTS_NOT_100: ["Work package weights must total 100%.", "Jumla ya uzito wa kazi lazima iwe 100%."],
    SITE_REQUIRED: ["Add a site before activation.", "Ongeza eneo la kazi kwanza."],
    UNFINISHED_TASKS: ["Finish and verify all tasks first.", "Kamilisha na hakiki kazi zote kwanza."],
    UNFINISHED_MILESTONES: ["Finish all milestones first.", "Kamilisha hatua zote kwanza."],
    INCOMPLETE_PROGRESS: ["Verify all remaining quantities first.", "Hakiki kiasi kilichobaki kwanza."],
    TASK_DATE_RANGE: ["These dates exclude an assigned task.", "Tarehe hizi hazijumuishi kazi iliyopangwa."],
    ACCOUNTANT_REVIEW_REQUIRED: [
      "Wait for the accountant’s recommendation.",
      "Subiri mapendekezo ya mhasibu.",
    ],
    TARGET_EXCEEDED: [
      "Approval would exceed a target. Reject and request a correction.",
      "Kiasi kinazidi lengo. Kataa na omba marekebisho.",
    ],
    REPORT_EXISTS: [
      "Open the existing site report and start a revision.",
      "Fungua ripoti iliyopo ili uifanyie marekebisho.",
    ],
    BELOW_COMMITTED_BUDGET: [
      "A line is below posted spending and unpaid commitments.",
      "Kiasi cha bajeti ni kidogo kuliko matumizi na ahadi.",
    ],
    DATE_RANGE: ["Check the start and end dates.", "Kagua tarehe ya kuanza na kumaliza."],
    DUPLICATE_LINE: [
      "Use a unique code on each budget line.",
      "Tumia msimbo tofauti kwa kila kipengele cha bajeti.",
    ],
  };
  if (error instanceof ApiError && hints[error.code]) return t(...hints[error.code]);
  return error instanceof Error ? error.message : t("Try again.", "Jaribu tena.");
}

export default function Projects(props: AppProps) {
  return <Workspace key={[props.page, props.projectId, props.me.companyId].join("/")} {...props} />;
}

function Workspace(props: AppProps) {
  const { t, api, me, locale, projects, projectId, go, upload, version, reload, notify } = props;
  const admin = ["OWNER", "COMPANY_ADMIN"].includes(me.role);
  const reviewer = admin || me.role === "PROJECT_MANAGER";
  const financeAccess = !me.disabledActions?.includes("FINANCE") && (reviewer || me.role === "ACCOUNTANT");
  const planner = !me.disabledActions?.includes("PLANNING");
  const daily = props.page === "progress";
  const siteList = props.sites.filter((s) => s.projectId === projectId);
  const siteName = (id: string | null) =>
    id ? (siteList.find((s) => s.id === id)?.name ?? "—") : t("All sites", "Maeneo yote");
  const [data, setData] = useState<Bundle>();
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(Boolean(projectId));
  const [loadError, setLoadError] = useState("");
  const [selectedTab, setTab] = useState(
    props.section === "budget" ? "budgets" : props.section || "overview",
  );
  const [reportSite, setReportSite] = useState("");
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState("");
  const [editId, setEditId] = useState("");
  const [action, setAction] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const base = "/projects/" + projectId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision counter triggers an explicit server refresh after writes
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setLoading(true);
    setLoadError("");
    (async () => {
      const detail = await api<Detail>(base);
      const [packages, milestones, budgets, reports, owners, proposals, finance] = await Promise.all([
        pages<Package>(api, base + "/work-packages"),
        pages<Milestone>(api, base + "/milestones"),
        !daily && detail.whole && financeAccess ? pages<Budget>(api, base + "/budgets") : [],
        daily ? pages<Daily>(api, "/daily-reports?projectId=" + projectId) : [],
        !daily && detail.whole && reviewer ? pages<{ id: string; name: string }>(api, base + "/owners") : [],
        !daily &&
        planner &&
        (me.role === "SITE_ENGINEER" || (detail.whole && (reviewer || me.role === "ACCOUNTANT")))
          ? pages<Proposal>(api, base + "/proposals")
          : [],
        !daily && detail.whole && financeAccess
          ? api<Bundle["finance"]>("/finance/summary?projectId=" + projectId)
          : undefined,
      ]);
      if (live) setData({ detail, packages, milestones, budgets, reports, owners, proposals, finance });
    })()
      .catch((e) => {
        if (live) {
          setLoadError(explain(e, t));
          setData(undefined);
        }
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, base, daily, me.role, projectId, reviewer, retry, t, version, financeAccess, planner]);

  const p = data?.detail;
  const canManage = reviewer && p?.whole && planner;
  const budgetEditor = financeAccess && p?.whole && reviewer && me.role !== "OWNER";
  const planning = p?.status === "DRAFT" && ["DRAFT", "REJECTED"].includes(p.baselineStatus);
  const manager = me.role === "PROJECT_MANAGER" && p?.whole && planner;
  const proposed = data?.proposals.find((proposal) => proposal.id === editId);
  const canViewEstimates =
    planner && (me.role === "SITE_ENGINEER" || canManage || (p?.whole && me.role === "ACCOUNTANT"));
  const canActivate =
    admin && p?.baselineStatus === "APPROVED" && data?.budgets.some((b) => b.status === "APPROVED");
  const closed = p && ["COMPLETED", "ARCHIVED", "CANCELLED"].includes(p.status);
  const editing = data?.packages.find((w) => w.id === editId);
  const report = data?.reports.find((r) => r.id === editId);
  const revision = data?.budgets.find((b) => b.id === editId);
  const approved = data?.budgets.find((b) => b.status === "APPROVED");
  const original = data?.budgets.findLast((b) => ["APPROVED", "SUPERSEDED"].includes(b.status));
  const toRevise = data?.budgets.find((b) => ["REJECTED", "CORRECTIONS", "APPROVED"].includes(b.status));
  const milestone = data?.milestones.find((m) => m.id === editId);
  const weight = (data?.packages.reduce((sum, w) => sum + Math.round(Number(w.weight) * 100), 0) ?? 0) / 100;
  const blankLine = (): Line => ({
    rowId: crypto.randomUUID(),
    code: "",
    category: "",
    siteId: null,
    amount: "",
  });
  const open = (mode: string, id = "", act = "") => {
    setError("");
    setAction(act);
    setDialog(mode);
    setEditId(id);
    if (mode === "daily") setReportSite(data?.reports.find((r) => r.id === id)?.siteId ?? filter);
    pending.current = null;
    if (mode === "budget")
      setLines(
        toRevise?.lines.map(({ code, category, siteId, amount, description, quantity, unit, unitCost }) => ({
          rowId: crypto.randomUUID(),
          code,
          category,
          siteId,
          amount,
          description,
          quantity,
          unit,
          unitCost,
        })) ?? [blankLine()],
      );
  };
  const pendingUploads = useRef(new WeakMap<File, { scope: string; id: string }>());
  const close = () => {
    if (!running.current) setDialog("");
  };
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (running.current) return;
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) ?? "").trim();
    const decision = { reason: value("reason") };
    const send = async (path: string, body: unknown, method = "POST") => {
      const signature = JSON.stringify([path, body]);
      if (pending.current?.body !== signature)
        pending.current = { body: signature, key: crypto.randomUUID() };
      return api<Row>(path, method, body, pending.current.key);
    };
    setError("");
    running.current = true;
    setBusy(true);
    try {
      let created = "";
      if ((editId || dialog !== "project") && (!p || !data))
        throw new Error(t("Reload the project.", "Pakia mradi tena."));
      if (dialog === "project") {
        const input = Object.fromEntries(form);
        if (editId) await send(base, { ...input, expectedVersion: p?.version }, "PATCH");
        else created = (await send("/projects", input)).id;
      } else if (dialog === "transition") {
        await send(
          base,
          { status: action, expectedVersion: p?.version, ...(action === "CANCELLED" ? decision : {}) },
          "PATCH",
        );
      } else if (dialog === "site") {
        await send(base + "/sites", { name: value("name"), location: value("location") || undefined });
      } else if (dialog === "proposal") {
        await send(base + "/proposals", Object.fromEntries(form));
      } else if (dialog === "proposalDecision" && proposed) {
        await send(base + "/proposals/" + proposed.id + "/reject", {
          ...decision,
          expectedVersion: proposed.version,
        });
      } else if (dialog === "baseline" || dialog === "completion") {
        await send(base + "/" + dialog + "/" + action, {
          expectedVersion: p?.version,
          ...(decision.reason ? decision : {}),
        });
      } else if (dialog === "work") {
        const input = Object.fromEntries(form);
        if (editing)
          await send(
            base + "/work-packages/" + editing.id,
            { ...input, expectedVersion: editing.version },
            "PATCH",
          );
        else
          await send(base + "/work-packages", {
            ...input,
            siteId: proposed?.siteId || value("siteId") || null,
            proposalId: proposed?.id,
          });
        setTab("packages");
      } else if (dialog === "milestone") {
        if (milestone)
          await send(
            base + "/milestones/" + milestone.id,
            { expectedVersion: milestone.version, ...Object.fromEntries(form) },
            "PATCH",
          );
        else await send(base + "/milestones", Object.fromEntries(form));
      } else if (dialog === "budget") {
        const entries = [];
        for (const {
          rowId,
          code,
          category,
          siteId,
          amount,
          description,
          quantity,
          unit,
          unitCost,
        } of lines) {
          const f = form.get("proof-" + rowId);
          let evidenceId: string | undefined;
          if (f instanceof File && f.size) {
            const scope = projectId + "/" + (siteId ?? "all");
            const cached = pendingUploads.current.get(f);
            if (cached?.scope === scope) evidenceId = cached.id;
            else {
              evidenceId = (await upload(f, { kind: "BUDGET", projectId, ...(siteId && { siteId }) })).id;
              pendingUploads.current.set(f, { scope, id: evidenceId });
            }
          }
          entries.push({
            code,
            category,
            siteId,
            amount,
            description,
            quantity: quantity || undefined,
            unit: unit || undefined,
            unitCost: unitCost || undefined,
            evidenceId,
          });
        }
        await send(base + "/budgets", {
          ...decision,
          lines: entries,
          previousId: approved?.id,
        });
      } else if (dialog === "budgetDecision" && revision) {
        await send("/budgets/" + revision.id + "/" + action, {
          ...(action === "review" && { decision: value("decision") }),
          ...(decision.reason ? decision : {}),
          expectedVersion: revision.version,
        });
      } else if (dialog === "daily") {
        const entries = (data?.packages ?? []).flatMap((w) =>
          value(w.id) ? [{ workPackageId: w.id, qtyDelta: value(w.id) }] : [],
        );
        const siteId = value("siteId");
        const uploads = form.getAll("photos").filter((f): f is File => f instanceof File && !!f.name);
        if (
          uploads.length > 8 ||
          uploads.some((f) => f.size > 10 * 1024 * 1024 || !["image/jpeg", "image/png"].includes(f.type))
        )
          throw new Error(
            t(
              "Choose up to 8 JPG or PNG photos, 10 MB each.",
              "Chagua picha 8 au chache za JPG au PNG, kila moja isizidi MB 10.",
            ),
          );
        const fileIds: string[] = [];
        for (const f of uploads) {
          const cached = pendingUploads.current.get(f);
          if (cached?.scope === siteId) {
            fileIds.push(cached.id);
            continue;
          }
          const file = await upload(f, { projectId, siteId, kind: "REPORT" });
          pendingUploads.current.set(f, { scope: siteId, id: file.id });
          fileIds.push(file.id);
        }
        await send("/daily-reports", {
          projectId,
          siteId,
          reportDate: value("reportDate"),
          weather: value("weather"),
          workDone: value("workDone"),
          materialsUsed: value("materialsUsed"),
          manpower: Number(value("manpower")),
          safetyNotes: value("safetyNotes"),
          blockers: value("blockers"),
          entries,
          fileIds,
          previousId: report?.id,
        });
      } else if (dialog === "reportDecision" && report) {
        await send("/daily-reports/" + report.id + "/" + action, {
          expectedVersion: report.version,
          ...(decision.reason ? decision : {}),
        });
      } else throw new Error(t("Reload to get the current version.", "Pakia upya kupata toleo jipya."));
      setDialog("");
      notify(t("Changes saved.", "Mabadiliko yamehifadhiwa."));
      setRetry((n) => n + 1);
      if (!daily) await reload();
      if (created) go("/app/projects/" + created);
    } catch (e) {
      setError(explain(e, t));
    } finally {
      setBusy(false);
      running.current = false;
    }
  }
  const match = (...parts: string[]) =>
    parts.join(" ").toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
  const rows = projects.filter(
    (row) => (!filter || row.status === filter) && match(row.name, row.code, row.location, row.clientRef),
  );
  const detailTabs = [
    ["overview", t("Overview", "Muhtasari")],
    ...(canViewEstimates ? [["proposals", t("Technical proposals", "Mapendekezo ya kiufundi")]] : []),
    ["packages", t("Work packages", "Vifurushi vya kazi")],
    ["milestones", t("Milestones", "Hatua kuu")],
    ...(financeAccess && p?.whole ? [["budgets", t("Budget", "Bajeti")]] : []),
  ];
  const tab = detailTabs.some(([id]) => id === selectedTab) ? selectedTab : "overview";
  const add = (label: string, mode: string) => (
    <button type="button" className="primary" onClick={() => open(mode)}>
      <Plus size={16} />
      {label}
    </button>
  );
  const empty = (msg: string) => <p className="empty">{msg}</p>;
  const progress = (
    <div className="stack compact">
      <div className="between">
        <span className="small muted">
          {p?.whole
            ? t("Project progress", "Maendeleo ya mradi")
            : t("Assigned site contribution", "Mchango wa maeneo yako")}
        </span>
        <strong className="teal">
          {p?.progress != null
            ? Number(p.progress).toLocaleString(locale + "-TZ") + "%"
            : t("Not configured", "Bado haijawekwa")}
        </strong>
      </div>
      {p?.progress != null && (
        <progress
          max="100"
          value={Number(p.progress)}
          style={{ width: "100%", accentColor: "#087f79" }}
          aria-label={t("Progress", "Maendeleo")}
        />
      )}
    </div>
  );
  const titles: Record<string, string> = {
    completion:
      t("Project completion", "Ukamilishaji wa mradi") +
      " · " +
      (actions[action] ? t(...actions[action]) : ""),
    project: editId ? t("Edit project", "Hariri mradi") : t("New project", "Mradi mpya"),
    site: t("Add a site", "Ongeza eneo"),
    work: proposed
      ? t("Accept as work package", "Kubali kama kazi")
      : editId
        ? t("Edit work package", "Hariri kazi")
        : t("Add work package", "Ongeza kazi"),
    proposal: t("Propose work package", "Pendekeza kazi"),
    budget: approved
      ? t("Revise budget", "Rekebisha bajeti")
      : t("Propose baseline budget", "Pendekeza bajeti ya msingi"),
    milestone: editId ? t("Update milestone", "Sasisha hatua") : t("Add milestone", "Ongeza hatua"),
    daily: editId
      ? t("New report revision", "Toleo jipya la ripoti")
      : t("New daily report", "Ripoti mpya ya siku"),
  };
  const title = titles[dialog] ?? (actions[action] ? t(...actions[action]) : "");
  const header = (
    <section className="panel stack">
      <div className="between">
        <h2>
          {t("Project directory", "Orodha ya miradi")} · {projects.length}
        </h2>
        {admin && add(t("New project", "Mradi mpya"), "project")}
      </div>
      {projects.length ? (
        <>
          <div className="row">
            <input
              style={{ flex: "1 1 180px", width: "auto" }}
              type="search"
              aria-label={t("Search projects", "Tafuta miradi")}
              value={search}
              placeholder={t("Search by name, code or location", "Tafuta jina, msimbo au eneo")}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              style={{ width: "auto" }}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              aria-label={t("Filter by status", "Chuja kwa hali")}
            >
              <option value="">{t("All statuses", "Hali zote")}</option>
              {Object.entries(statusNames).map(([key, label]) => (
                <option key={key} value={key}>
                  {t(...label)}
                </option>
              ))}
            </select>
          </div>
          {rows.length ? (
            <div className="stack compact" style={{ maxHeight: 240, overflowY: "auto" }}>
              {rows.map((row) => (
                <button
                  type="button"
                  key={row.id}
                  aria-pressed={row.id === projectId}
                  className="between secondary"
                  style={{
                    whiteSpace: "normal",
                    textAlign: "left",
                    padding: 12,
                    background: row.id === projectId ? "#e7f6f4" : "",
                    borderColor: row.id === projectId ? "#087f79" : "",
                  }}
                  onClick={() => go("/app/projects/" + row.id)}
                >
                  <span>
                    {row.name}
                    <span className="small muted" style={{ display: "block" }}>
                      {row.code} · {row.location}
                    </span>
                  </span>
                  <span className="row">
                    <Status value={row.status} t={t} />
                    <ChevronRight size={16} />
                  </span>
                </button>
              ))}
            </div>
          ) : (
            empty(t("No matching projects.", "Hakuna miradi inayolingana."))
          )}
        </>
      ) : (
        empty(
          admin
            ? t("Create a project to add sites and work packages.", "Unda mradi ili uongeze maeneo na kazi.")
            : t("You have no assigned projects.", "Hujapangiwa mradi."),
        )
      )}
    </section>
  );
  const overview = p && data && (
    <>
      {p.status === "DRAFT" && (
        <section className="panel stack">
          <div className="between">
            <h2>{t("Plan before activation", "Mpango kabla ya kuanza")}</h2>
            <Status value={p.baselineStatus} t={t} />
          </div>
          <p className="muted">
            {me.role === "SITE_ENGINEER"
              ? t(
                  "Propose a work package with quantities, site requirements and cost estimates for the project manager.",
                  "Pendekeza kazi yenye vipimo, mahitaji ya eneo na gharama kwa meneja.",
                )
              : manager
                ? t(
                    "Review technical proposals, prepare packages totaling 100%, then submit the baseline and budget to the owner.",
                    "Kagua mapendekezo, panga kazi zenye jumla ya 100%, kisha wasilisha mpango na bajeti kwa mmiliki.",
                  )
                : admin
                  ? t(
                      "Add sites and assign the team. Review the submitted baseline and budget before activating.",
                      "Ongeza maeneo na upange timu. Kagua mpango na bajeti kabla ya kuanzisha mradi.",
                    )
                  : me.role === "ACCOUNTANT"
                    ? t(
                        "Review submitted budget calculations and record your findings for the owner.",
                        "Kagua hesabu za bajeti na andika maoni kwa mmiliki.",
                      )
                    : t(
                        "Review your assigned sites and schedule. Site operations open after activation.",
                        "Kagua maeneo na ratiba yako. Kazi zitaanza mradi ukiidhinishwa.",
                      )}
          </p>
          <div className="row">
            {canViewEstimates && (
              <button className="secondary" type="button" onClick={() => setTab("proposals")}>
                {t("Technical proposals", "Mapendekezo ya kiufundi")} · {data.proposals.length}
              </button>
            )}
            <button className="secondary" type="button" onClick={() => setTab("packages")}>
              {t("Baseline", "Mpango wa msingi")} · {weight}%
            </button>
            {financeAccess && p.whole && (
              <button type="button" className="secondary" onClick={() => setTab("budgets")}>
                {t("Budget", "Bajeti")} {data.budgets[0] && <Status value={data.budgets[0].status} t={t} />}
              </button>
            )}
          </div>
        </section>
      )}
      <div className="grid-two">
        <div className="panel stack">
          <div className="between">
            <h2>{t("Project details", "Taarifa za mradi")}</h2>
            {canManage && !closed && (
              <button type="button" className="secondary" onClick={() => open("project", p.id)}>
                <Pencil size={15} />
                {t("Edit", "Hariri")}
              </button>
            )}
          </div>
          <p>
            <strong>{t("Client reference", "Rejea ya mteja")}</strong> · {p.clientRef}
          </p>
          <p>
            {dateLabel(p.plannedStart, locale)} – {dateLabel(p.plannedEnd, locale)}
          </p>
          <p>
            {t("Notes", "Maelezo")} · {p.notes || "—"}
          </p>
          <p>
            {t("Blockers", "Vikwazo")} · {p.blockers || "—"}
          </p>
          {canManage && p.status === "ACTIVE" && (
            <div className="stack compact">
              <strong>{t("Project completion", "Ukamilishaji wa mradi")}</strong>
              {p.completionStatus !== "OPEN" && (
                <>
                  <div>
                    <Status t={t} value={p.completionStatus} />
                  </div>
                  <p>{p.completionNote}</p>
                </>
              )}
              {manager && p.completionStatus !== "SUBMITTED" && (
                <>
                  <p className="muted small">
                    {t(
                      "Verify all quantities, finish tasks and milestones, then resolve open transactions.",
                      "Hakiki kiasi chote, kamilisha kazi na hatua, kisha maliza miamala iliyo wazi.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="secondary"
                    disabled={p.progress !== "100.00"}
                    onClick={() => open("completion", p.id, "submit")}
                  >
                    {t("Request completion", "Omba ukamilishaji")}
                  </button>
                </>
              )}
              {p.completionStatus === "SUBMITTED" &&
                me.role === "OWNER" &&
                p.completionRequestedBy !== me.user.id && (
                  <div className="row">
                    {["approve", "reject"].map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={a === "approve" ? "primary" : "secondary"}
                        onClick={() => open("completion", p.id, a)}
                      >
                        {t(...actions[a])}
                      </button>
                    ))}
                  </div>
                )}
            </div>
          )}
          {admin && p.completionStatus !== "SUBMITTED" && (
            <div className="row">
              {transitions[p.status]
                ?.filter((s) => s !== "ACTIVE" || p.status !== "DRAFT" || canActivate)
                .map((s) => (
                  <button
                    type="button"
                    key={s}
                    className={s === "CANCELLED" ? "danger" : "secondary"}
                    onClick={() => open("transition", p.id, s)}
                  >
                    {t(...actions[s])}
                  </button>
                ))}
            </div>
          )}
        </div>
        <div className="panel stack">
          <div className="between">
            <h2>{t("Construction sites", "Maeneo ya ujenzi")}</h2>
            {canManage &&
              !closed &&
              (p.status !== "DRAFT" || planning) &&
              add(t("Add site", "Ongeza eneo"), "site")}
          </div>
          {siteList.length
            ? siteList.map((s) => (
                <div className="row" key={s.id}>
                  <MapPin size={16} />
                  {s.name}
                </div>
              ))
            : empty(t("No sites yet.", "Hakuna eneo bado."))}
          {!me.disabledActions?.includes("TASKS") && (
            <button type="button" className="link" onClick={() => go("/app/tasks")}>
              {t("Tasks and site team", "Kazi na timu ya eneo")}
            </button>
          )}
          {admin && (
            <button type="button" className="link" onClick={() => go("/app/settings")}>
              {t("Manage team assignments", "Pangia timu maeneo")}
            </button>
          )}
        </div>
      </div>
      {["OWNER", "COMPANY_ADMIN", "PROJECT_MANAGER", "SITE_ENGINEER", "SUPERVISOR"].includes(me.role) && (
        <div className="row">
          <button type="button" className="secondary" onClick={() => go("/app/progress")}>
            {t("Open daily reports", "Fungua ripoti za siku")}
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </>
  );

  const proposals = canViewEstimates && data && (
    <section className="panel stack">
      <div className="between">
        <h2>{t("Technical proposals", "Mapendekezo ya kiufundi")}</h2>
        {planning &&
          me.role === "SITE_ENGINEER" &&
          siteList.length > 0 &&
          add(t("Propose work package", "Pendekeza kazi"), "proposal")}
      </div>
      {!data.proposals.length &&
        empty(
          siteList.length
            ? t("No technical proposals submitted.", "Hakuna pendekezo lililowasilishwa.")
            : t(
                "A site assignment is needed before proposing work.",
                "Unahitaji kupangiwa eneo kabla ya kupendekeza kazi.",
              ),
        )}
      {data.proposals.map((item) => (
        <article key={item.id} className="stack compact">
          <div className="between">
            <strong>
              {item.name} · {siteName(item.siteId)}
            </strong>
            {item.status === "ACCEPTED" ? (
              <span className="badge">{t("Accepted", "Imekubaliwa")}</span>
            ) : (
              <Status value={item.status} t={t} />
            )}
          </div>
          <p>
            {item.description} · {item.targetQty} {item.unit}
          </p>
          <p>
            {t("Material requirements", "Mahitaji ya vifaa")} · {item.requirements}
          </p>
          <strong className="teal">
            {t("Estimate", "Makadirio")} · {money(item.estimatedCost, locale)}
          </strong>
          {item.decisionNote && (
            <p>
              {t("Review note", "Maoni ya ukaguzi")} · {item.decisionNote}
            </p>
          )}
          {planning && manager && item.status === "SUBMITTED" && item.authorId !== me.user.id && (
            <div className="row">
              <button type="button" className="primary" onClick={() => open("work", item.id)}>
                {t("Accept as work package", "Kubali kama kazi")}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => open("proposalDecision", item.id, "reject")}
              >
                {t("Reject", "Kataa")}
              </button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
  const packages = p && data && (
    <section className="panel stack">
      <div className="between">
        <h2>{t("Work packages", "Vifurushi vya kazi")}</h2>
        {canManage && planning && !daily && add(t("Add work package", "Ongeza kazi"), "work")}
      </div>
      <p className="muted small">
        {t("Baseline weight", "Uzito wa msingi")} · {weight}% / 100%
        {p.status === "DRAFT" &&
          t(
            ". Complete the baseline to activate this project.",
            ". Kamilisha mpango wa msingi ili uanze mradi.",
          )}
      </p>
      {!data.packages.length && empty(t("No work packages.", "Hakuna kazi bado."))}
      {data.packages.map((w) => (
        <article className="stack compact" key={w.id}>
          <div className="between">
            <strong>
              {w.name || w.description} · {siteName(w.siteId)}
            </strong>
            <Status value={w.status} t={t} />
            <span>
              {w.weight}% {t("weight", "uzito")}
            </span>
          </div>
          {w.name && w.name !== w.description && <p>{w.description}</p>}
          <progress
            max={Number(w.targetQty)}
            value={Number(w.approvedQty)}
            aria-label={w.description}
            style={{ width: "100%", accentColor: "#087f79" }}
          />
          <div className="between">
            <span className="muted small">
              {w.approvedQty} / {w.targetQty} {w.unit} · {dateLabel(w.plannedStart || p.plannedStart, locale)}{" "}
              – {dateLabel(w.dueDate, locale)}
              {data.owners.find((o) => o.id === w.ownerId) &&
                " · " + data.owners.find((o) => o.id === w.ownerId)?.name}
            </span>
            {canManage && planning && !daily && (
              <button type="button" className="link" onClick={() => open("work", w.id)}>
                {t("Edit", "Hariri")}
              </button>
            )}
          </div>
        </article>
      ))}
      {!daily && p.status === "DRAFT" && canManage && (
        <div className="stack compact">
          <div className="between">
            <strong>{t("Baseline decision", "Uamuzi wa mpango")}</strong>
            <Status value={p.baselineStatus} t={t} />
          </div>
          {p.baselineNote && <p>{p.baselineNote}</p>}
          {manager &&
            planning &&
            (data.proposals.some((q) => q.status === "SUBMITTED") ||
            !data.packages.some((w) => w.proposalId) ? (
              <button type="button" className="link" onClick={() => setTab("proposals")}>
                {t(
                  "Review technical proposals and accept at least one as a package.",
                  "Kagua mapendekezo na ukubali angalau pendekezo moja kama kazi.",
                )}
              </button>
            ) : (
              <button
                type="button"
                className="primary"
                disabled={weight !== 100}
                onClick={() => open("baseline", p.id, "submit")}
              >
                {t("Submit baseline for approval", "Wasilisha mpango kwa idhini")}
              </button>
            ))}
          {admin && p.baselineStatus === "SUBMITTED" && p.baselineSubmittedBy !== me.user.id && (
            <div className="row">
              <button type="button" className="primary" onClick={() => open("baseline", p.id, "approve")}>
                {t("Approve baseline", "Idhinisha mpango")}
              </button>
              <button type="button" className="secondary" onClick={() => open("baseline", p.id, "reject")}>
                {t("Request changes", "Omba marekebisho")}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
  const milestones = p && data && (
    <section className="panel stack">
      <div className="between">
        <h2>{t("Milestones", "Hatua kuu")}</h2>
        {canManage && !closed && add(t("Add milestone", "Ongeza hatua"), "milestone")}
      </div>
      {!data.milestones.length && empty(t("No milestones.", "Hakuna hatua bado."))}
      {data.milestones.map((m) => (
        <article className="stack compact" key={m.id}>
          <div className="between">
            <strong>{m.name}</strong>
            <Status value={m.status} t={t} />
          </div>
          <div className="between">
            <div className="muted small">
              {t("Planned", "Imepangwa")} · {dateLabel(m.plannedDate, locale)}
              {m.startedDate && (
                <p>
                  {t("Started", "Imeanza")} · {dateLabel(m.startedDate, locale)}
                </p>
              )}
              {m.actualDate && (
                <p>
                  {t("Completed", "Imekamilika")} · {dateLabel(m.actualDate, locale)}
                </p>
              )}
              {m.notes && <p>{m.notes}</p>}
            </div>
            {canManage && p.status === "ACTIVE" && !m.actualDate && (
              <button type="button" className="secondary" onClick={() => open("milestone", m.id)}>
                {m.startedDate ? t("Finish", "Kamilisha") : t("Start", "Anza")}
              </button>
            )}
          </div>
        </article>
      ))}
    </section>
  );
  const budgets = p && data && (
    <section className="panel stack">
      <div className="between">
        <h2>{t("Budget history", "Historia ya bajeti")}</h2>
        {budgetEditor &&
          !closed &&
          !data.budgets.some((b) => ["DRAFT", "SUBMITTED"].includes(b.status)) &&
          add(
            approved ? t("Revise budget", "Rekebisha bajeti") : t("Propose budget", "Pendekeza bajeti"),
            "budget",
          )}
      </div>
      {data.finance && (
        <div className="grid-two">
          {[
            [t("Original budget", "Bajeti ya mwanzo"), original ? totalAmount(original.lines) : undefined],
            [t("Approved budget", "Bajeti iliyoidhinishwa"), data.finance.budget],
            [t("Actual expenditure", "Matumizi halisi"), data.finance.spent],
            [t("Committed expenditure", "Matumizi yanayosubiri malipo"), data.finance.committed],
            [
              t("Remaining budget (variance vs actual)", "Bajeti iliyobaki (tofauti na matumizi)"),
              data.finance.remaining,
            ],
            [t("Available to commit", "Salio baada ya ahadi"), data.finance.available],
            [t("Available cash", "Fedha zilizopo"), data.finance.cash],
          ].map(([label, value]) => (
            <div key={label} className="stack compact">
              <span className="small muted">{label}</span>
              <strong>{money(value, locale)}</strong>
            </div>
          ))}
        </div>
      )}
      {!data.budgets.length && empty(t("No budget proposals.", "Hakuna pendekezo la bajeti."))}
      {data.budgets.map((b) => (
        <article className="stack compact" key={b.id}>
          <div className="between">
            <strong>
              {t("Revision", "Toleo")} {b.revision}
            </strong>
            {b.status === "SUPERSEDED" ? (
              <span className="badge">{t("Replaced", "Imebadilishwa")}</span>
            ) : (
              <Status value={b.status} t={t} />
            )}
          </div>
          <p>{b.reason}</p>
          {b.status === "SUBMITTED" && (
            <p>
              {b.reviewDecision === "RECOMMEND"
                ? t("Recommended for owner approval", "Imependekezwa kwa idhini ya mmiliki")
                : t("Awaiting accountant review", "Inasubiri ukaguzi wa mhasibu")}
            </p>
          )}
          {b.status === "CORRECTIONS" && (
            <p>
              {t(
                "Corrections requested. Revise the estimate and reattach supporting documents.",
                "Marekebisho yameombwa. Rekebisha makadirio na uambatishe nyaraka tena.",
              )}
            </p>
          )}
          {b.reviewNote && (
            <p>
              {t("Accountant review", "Ukaguzi wa mhasibu")} · {b.reviewNote}
            </p>
          )}
          {b.decisionNote && (
            <p className="muted small">
              {t("Review note", "Maoni ya ukaguzi")} · {b.decisionNote}
            </p>
          )}
          {b.lines.map((l) => (
            <div key={l.code} className="between">
              <span>
                {l.category}
                <span className="muted small" style={{ display: "block" }}>
                  {l.code} · {siteName(l.siteId)}
                  {l.description && " · " + l.description}
                  {l.quantity && " · " + l.quantity + " " + l.unit + " × " + money(l.unitCost, locale)}
                </span>
                {l.evidenceId && (
                  <a href={download(l.evidenceId)} className="link">
                    {t("Supporting evidence", "Ushahidi")}
                  </a>
                )}
              </span>
              <strong>{money(l.amount, locale)}</strong>
            </div>
          ))}
          <div className="between">
            <strong>{t("Total", "Jumla")}</strong>
            <strong className="teal">{money(totalAmount(b.lines), locale)}</strong>
          </div>
          {!closed && (
            <div className="row">
              {b.status === "DRAFT" && budgetEditor && b.requesterId === me.user.id && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => open("budgetDecision", b.id, "submit")}
                >
                  {t("Submit budget", "Wasilisha bajeti")}
                </button>
              )}
              {b.status === "DRAFT" && (admin || b.requesterId === me.user.id) && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => open("budgetDecision", b.id, "withdraw")}
                >
                  {t(...actions.withdraw)}
                </button>
              )}
              {b.status === "SUBMITTED" &&
                b.requesterId !== me.user.id &&
                me.role === "OWNER" &&
                b.reviewedBy !== me.user.id &&
                (b.reviewDecision === "RECOMMEND" ? ["approve", "reject"] : ["reject"]).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={a === "approve" ? "primary" : "secondary"}
                    onClick={() => open("budgetDecision", b.id, a)}
                  >
                    {t(...actions[a])}
                  </button>
                ))}
              {b.status === "SUBMITTED" &&
                b.requesterId !== me.user.id &&
                me.role === "ACCOUNTANT" &&
                !b.reviewDecision && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => open("budgetDecision", b.id, "review")}
                  >
                    {t(...actions.review)}
                  </button>
                )}
            </div>
          )}
        </article>
      ))}
    </section>
  );
  const reports =
    data?.reports.filter(
      (r) =>
        (!filter || r.siteId === filter) &&
        match(r.reportDate, r.workDone, r.authorName || "", r.blockers, siteName(r.siteId)),
    ) ?? [];
  const recentPhotos = data?.reports
    .filter((r) => r.status === "PUBLISHED" && !r.supersededAt)
    .flatMap((r) => r.files.map((f) => ({ ...f, site: r.siteId, date: r.reportDate })))
    .slice(0, 4);
  const history = p && data && (
    <>
      {recentPhotos?.length ? (
        <section className="panel stack">
          <h2>{t("Published photos", "Picha zilizochapishwa")}</h2>
          <div className="row">
            {recentPhotos.map((f) => (
              <a key={f.id} href={download(f.id)} className="stack compact" style={{ maxWidth: "100%" }}>
                <Photo id={f.id} label={siteName(f.site) + " · " + dateLabel(f.date, locale)} />
                <span className="small">
                  {siteName(f.site)} · {dateLabel(f.date, locale)}
                </span>
              </a>
            ))}
          </div>
        </section>
      ) : null}
      <section className="panel stack">
        <div className="between">
          <h2>{t("Daily site reports", "Ripoti za kila siku")}</h2>
          {p.status === "ACTIVE" ? (
            add(t("New report", "Ripoti mpya"), "daily")
          ) : (
            <span className="small muted">
              {t("Reports require an active project.", "Ripoti zinahitaji mradi ulio hai.")}
            </span>
          )}
        </div>
        <div className="row">
          <input
            style={{ flex: "1 1 180px", width: "auto" }}
            type="search"
            aria-label={t("Find reports", "Tafuta ripoti")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("Find a report", "Tafuta ripoti")}
          />
          <select
            style={{ width: "auto" }}
            aria-label={t("Filter by site", "Chuja kwa eneo")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="">{siteName(null)}</option>
            {siteList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        {!reports.length && empty(t("No reports for this selection.", "Hakuna ripoti kwa chaguo hili."))}
        {reports.map((r) => {
          const latest =
            data.reports.find((item) => item.siteId === r.siteId && item.reportDate === r.reportDate)?.id ===
            r.id;
          const own = r.authorId === me.user.id;
          const canReview = reviewer && !own;
          const next =
            r.status === "DRAFT" && own
              ? ["submit"]
              : r.status === "SUBMITTED" && canReview
                ? ["approve", "reject"]
                : r.status === "APPROVED" && canReview
                  ? ["publish"]
                  : [];
          return (
            <article
              className="stack compact"
              style={{ borderTop: "1px solid #dae3e9", paddingTop: 20 }}
              key={r.id}
            >
              <div className="between">
                <strong>
                  {siteName(r.siteId)} · {dateLabel(r.reportDate, locale)}
                </strong>
                {r.supersededAt ? (
                  <span className="badge">{t("Replaced", "Imebadilishwa")}</span>
                ) : (
                  <Status value={r.status} t={t} />
                )}
              </div>
              <span className="muted small">
                {r.authorName} · {t("Revision", "Toleo")} {r.revision} · {r.manpower}{" "}
                {t("workers", "wafanyakazi")} {r.weather && " · " + r.weather}
              </span>
              <p style={{ whiteSpace: "pre-line" }}>{r.workDone}</p>
              {r.materialsUsed && (
                <p>
                  {t("Materials used", "Vifaa vilivyotumika")} · {r.materialsUsed}
                </p>
              )}
              {r.entries.map((e) => {
                const w = data.packages.find((x) => x.id === e.workPackageId);
                return (
                  <div key={e.workPackageId} className="row small">
                    <strong className="teal">
                      +{e.qtyDelta} {w?.unit}
                    </strong>
                    {w?.description}
                  </div>
                );
              })}
              {r.blockers && (
                <p>
                  {t("Blockers", "Vikwazo")} · {r.blockers}
                </p>
              )}
              {r.safetyNotes && (
                <p>
                  {t("Safety", "Usalama")} · {r.safetyNotes}
                </p>
              )}
              {r.decisionNote && (
                <p className="muted">
                  {t("Review note", "Maoni ya ukaguzi")} · {r.decisionNote}
                </p>
              )}
              <div className="row">
                {r.files.map((f, i) => (
                  <a className="row link" key={f.id} href={download(f.id)}>
                    <Download size={15} />
                    {t("Photo", "Picha")} {i + 1}
                  </a>
                ))}
              </div>
              {p.status === "ACTIVE" && latest && (
                <div className="row">
                  {next.map((a) => (
                    <button
                      type="button"
                      className={a === "reject" ? "secondary" : "primary"}
                      key={a}
                      onClick={() => open("reportDecision", r.id, a)}
                    >
                      {t(...actions[a])}
                    </button>
                  ))}
                  {r.status !== "SUBMITTED" && (r.status !== "DRAFT" || own) && (
                    <button type="button" className="secondary" onClick={() => open("daily", r.id)}>
                      {t("Revise", "Rekebisha")}
                    </button>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </>
  );

  const reason = (
    <label className="full">
      {t("Reason", "Sababu")}
      <textarea name="reason" required maxLength={1000} />
    </label>
  );
  const siteOptions = siteList.map((s) => (
    <option key={s.id} value={s.id}>
      {s.name}
    </option>
  ));
  function changeLine(index: number, change: Partial<Line>) {
    setLines((values) =>
      values.map((item, i) => {
        if (i !== index) return item;
        const next = { ...item, ...change };
        if (next.quantity && next.unitCost) {
          const valid =
            /^[0-9]+([.][0-9]{1,3})?$/.test(next.quantity) && /^[0-9]+([.][0-9]{1,2})?$/.test(next.unitCost);
          next.amount = valid
            ? displayCents((scaled(next.quantity, 3) * scaled(next.unitCost, 2) + 500n) / 1000n)
            : "";
        }
        return next;
      }),
    );
  }
  const modal = dialog && (
    <Modal title={title} wide={["budget", "daily", "project"].includes(dialog)} onClose={close}>
      <form className="stack" onSubmit={save}>
        <div className="form-grid">
          {dialog === "project" && (
            <>
              {(!editId || planning) && (
                <>
                  <label>
                    {t("Project name", "Jina la mradi")}
                    <input name="name" defaultValue={editId ? p?.name : ""} required maxLength={160} />
                  </label>
                  <label>
                    {t("Client reference", "Rejea ya mteja")}
                    <input
                      name="clientRef"
                      required
                      defaultValue={editId ? p?.clientRef : ""}
                      maxLength={160}
                    />
                  </label>
                  <label className="full">
                    {t("Location", "Mahali")}
                    <input
                      name="location"
                      required
                      defaultValue={editId ? p?.location : ""}
                      maxLength={160}
                    />
                  </label>
                  <label>
                    {t("Planned start", "Mwanzo uliopangwa")}
                    <input
                      name="plannedStart"
                      type="date"
                      required
                      defaultValue={editId ? p?.plannedStart.slice(0, 10) : today()}
                    />
                  </label>
                  <label>
                    {t("Planned finish", "Mwisho uliopangwa")}
                    <input
                      name="plannedEnd"
                      type="date"
                      required
                      defaultValue={editId ? p?.plannedEnd.slice(0, 10) : ""}
                    />
                  </label>
                </>
              )}
              <label>
                {t("Notes", "Maelezo")}
                <textarea name="notes" maxLength={2000} defaultValue={editId ? p?.notes : ""} />
              </label>
              <label>
                {t("Blockers", "Vikwazo")}
                <textarea name="blockers" maxLength={2000} defaultValue={editId ? p?.blockers : ""} />
              </label>
            </>
          )}
          {dialog === "completion" && (
            <>
              <p className="full">
                {p?.name} · {p?.progress}%
              </p>
              {reason}
            </>
          )}
          {dialog === "transition" && (
            <>
              <p className="full">
                {t("Change project status for", "Badilisha hali ya mradi wa")} <strong>{p?.name}</strong>?
              </p>
              {p?.status === "DRAFT" && action === "ACTIVE" && (
                <p className="full muted">
                  {t(
                    "Activation freezes package targets and weights. Verify the baseline first.",
                    "Kuanzisha mradi huzuia mabadiliko ya malengo na uzito. Hakiki mpango kwanza.",
                  )}
                </p>
              )}
              {action === "CANCELLED" && reason}
            </>
          )}
          {dialog === "site" && (
            <>
              <label className="full">
                {t("Site name", "Jina la eneo")}
                <input name="name" required maxLength={160} />
              </label>
              <label className="full">
                {t("Location (optional)", "Mahali (si lazima)")}
                <input name="location" maxLength={160} />
              </label>
            </>
          )}
          {dialog === "proposal" && (
            <>
              <label>
                {t("Site", "Eneo")}
                <select name="siteId" required>
                  {siteOptions}
                </select>
              </label>
              <label>
                {t("Work package name", "Jina la kazi")}
                <input name="name" required maxLength={160} />
              </label>
              <label className="full">
                {t("Technical description", "Maelezo ya kiufundi")}
                <textarea name="description" required maxLength={160} />
              </label>
              <label>
                {t("Target quantity", "Kiasi lengwa")}
                <input name="targetQty" type="number" required min="0.001" step="0.001" />
              </label>
              <label>
                {t("Measurement unit", "Kipimo")}
                <input name="unit" required maxLength={160} />
              </label>
              <label className="full">
                {t("Materials, quantities and specifications", "Vifaa, idadi na sifa zake")}
                <textarea name="requirements" required maxLength={2000} />
              </label>
              <label className="full">
                {t("Estimated total (TZS)", "Jumla iliyokadiriwa (TZS)")}
                <input name="estimatedCost" type="number" min="0.01" step="0.01" required />
              </label>
            </>
          )}
          {dialog === "proposalDecision" && (
            <>
              <strong className="full">{proposed?.name}</strong>
              {reason}
            </>
          )}
          {dialog === "baseline" && (
            <>
              <p className="full">
                {p?.name} · {data?.packages.length} {t("work packages", "kazi")} · {weight}%
              </p>
              {action === "submit" ? (
                <p className="full">
                  {t(
                    "Submitting locks package details for owner review.",
                    "Kuwasilisha hufunga taarifa za kazi kwa ukaguzi wa mmiliki.",
                  )}
                </p>
              ) : (
                reason
              )}
            </>
          )}
          {dialog === "work" && (
            <>
              <label className="full">
                {t("Work package name", "Jina la kazi")}
                <input
                  name="name"
                  required
                  defaultValue={proposed?.name || editing?.name || editing?.description}
                  maxLength={160}
                />
              </label>
              <label className="full">
                {t("Description", "Maelezo")}
                <input
                  name="description"
                  required
                  defaultValue={proposed?.description || editing?.description}
                  maxLength={160}
                />
              </label>
              {!editing && !proposed && (
                <label className="full">
                  {t("Site", "Eneo")}
                  <select name="siteId">
                    <option value="">{siteName(null)}</option>
                    {siteOptions}
                  </select>
                </label>
              )}
              {proposed && (
                <p className="full">
                  {siteName(proposed.siteId)} · {proposed.requirements} ·{" "}
                  {money(proposed.estimatedCost, locale)}
                </p>
              )}
              {!editing && (
                <label className="full">
                  {t("Responsible member", "Msimamizi")}
                  <select name="ownerId" required>
                    {data?.owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                {t("Unit", "Kipimo")}
                <input name="unit" required maxLength={160} defaultValue={proposed?.unit || editing?.unit} />
              </label>
              <label>
                {t("Target quantity", "Kiasi lengwa")}
                <input
                  name="targetQty"
                  required
                  inputMode="decimal"
                  pattern="[0-9]+([.][0-9]{1,3})?"
                  defaultValue={proposed?.targetQty || editing?.targetQty}
                />
              </label>
              <label>
                {t("Weight (%)", "Uzito (%)")}
                <input
                  type="number"
                  name="weight"
                  step="0.01"
                  min="0.01"
                  max="100"
                  required
                  defaultValue={editing?.weight}
                />
              </label>
              <label>
                {t("Planned start", "Mwanzo uliopangwa")}
                <input
                  name="plannedStart"
                  type="date"
                  required
                  min={p?.plannedStart.slice(0, 10)}
                  max={p?.plannedEnd.slice(0, 10)}
                  defaultValue={(editing?.plannedStart || p?.plannedStart)?.slice(0, 10)}
                />
              </label>
              <label>
                {t("Due date", "Tarehe ya mwisho")}
                <input
                  name="dueDate"
                  type="date"
                  min={p?.plannedStart.slice(0, 10)}
                  max={p?.plannedEnd.slice(0, 10)}
                  required
                  defaultValue={(editing?.dueDate ?? p?.plannedEnd)?.slice(0, 10)}
                />
              </label>
            </>
          )}
          {dialog === "milestone" && (
            <>
              {!milestone && (
                <label className="full">
                  {t("Name", "Jina")}
                  <input name="name" required maxLength={160} />
                </label>
              )}
              <label className="full">
                {milestone
                  ? milestone.startedDate
                    ? t("Actual finish", "Mwisho halisi")
                    : t("Actual start", "Mwanzo halisi")
                  : t("Planned date", "Tarehe iliyopangwa")}
                <input
                  name={milestone ? (milestone.startedDate ? "actualDate" : "startedDate") : "plannedDate"}
                  type="date"
                  defaultValue={today()}
                  required
                />
              </label>
              <label className="full">
                {t("Notes", "Maelezo")}
                <textarea name="notes" maxLength={2000} defaultValue={milestone?.notes} />
              </label>
            </>
          )}

          {dialog === "budget" && (
            <>
              {reason}
              {data?.proposals.some((q) => q.status === "ACCEPTED") && (
                <details className="full">
                  <summary>{t("Engineer estimates", "Makadirio ya mhandisi")}</summary>
                  {data.proposals
                    .filter((q) => q.status === "ACCEPTED")
                    .map((q) => (
                      <p key={q.id}>
                        {q.name} · {q.requirements} · {money(q.estimatedCost, locale)}
                      </p>
                    ))}
                </details>
              )}
              {lines.map((line, i) => {
                const locked = i < (approved?.lines.length ?? 0);
                return (
                  <div className="form-grid panel full" key={line.rowId ?? line.code}>
                    <div className="between full">
                      <strong>
                        {t("Budget line", "Kipengele")} {i + 1}
                      </strong>
                      {!locked && lines.length > 1 && (
                        <button
                          type="button"
                          className="link"
                          onClick={() => setLines((items) => items.filter((_, j) => i !== j))}
                        >
                          {t("Remove", "Ondoa")}
                        </button>
                      )}
                    </div>
                    <label>
                      {t("Line code", "Msimbo")}
                      <input
                        value={line.code}
                        required
                        pattern="[a-zA-Z0-9_\-]{1,40}"
                        readOnly={locked}
                        onChange={(e) => changeLine(i, { code: e.target.value.toUpperCase() })}
                      />
                    </label>
                    <label>
                      {t("Category", "Aina")}
                      <input
                        value={line.category}
                        required
                        maxLength={160}
                        onChange={(e) => changeLine(i, { category: e.target.value })}
                      />
                    </label>
                    <label>
                      {t("Site", "Eneo")}
                      <select
                        value={line.siteId ?? ""}
                        disabled={locked}
                        onChange={(e) => changeLine(i, { siteId: e.target.value || null })}
                      >
                        <option value="">{siteName(null)}</option>
                        {siteOptions}
                      </select>
                    </label>
                    <label>
                      {t("Description", "Maelezo")}
                      <input
                        value={line.description ?? ""}
                        maxLength={2000}
                        onChange={(e) => changeLine(i, { description: e.target.value })}
                      />
                    </label>
                    <p className="muted small full">
                      {t(
                        "For a measured estimate, fill all three fields. For a lump sum, enter only the amount.",
                        "Kwa makadirio ya kipimo, jaza sehemu zote tatu. Kwa mkupuo, weka kiasi pekee.",
                      )}
                    </p>
                    <label>
                      {t("Quantity", "Idadi")}
                      <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        required={!!(line.unit || line.unitCost)}
                        value={line.quantity ?? ""}
                        onChange={(e) => changeLine(i, { quantity: e.target.value })}
                      />
                    </label>
                    <label>
                      {t("Unit", "Kipimo")}
                      <input
                        required={!!(line.quantity || line.unitCost)}
                        value={line.unit ?? ""}
                        maxLength={160}
                        onChange={(e) => changeLine(i, { unit: e.target.value })}
                      />
                    </label>
                    <label>
                      {t("Unit cost (TZS)", "Bei ya kipimo (TZS)")}
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        required={!!(line.quantity || line.unit)}
                        value={line.unitCost ?? ""}
                        onChange={(e) => changeLine(i, { unitCost: e.target.value })}
                      />
                    </label>
                    <label>
                      {t("Amount (TZS)", "Kiasi (TZS)")}
                      <input
                        value={line.amount}
                        readOnly={!!(line.quantity && line.unitCost)}
                        required
                        inputMode="decimal"
                        pattern="[0-9]+([.][0-9]{1,2})?"
                        onChange={(e) => changeLine(i, { amount: e.target.value })}
                      />
                    </label>
                    <label className="full">
                      {t("Supporting document (optional)", "Nyaraka (si lazima)")}
                      <input
                        type="file"
                        name={"proof-" + line.rowId}
                        accept="image/jpeg,image/png,application/pdf"
                      />
                    </label>
                  </div>
                );
              })}
              <strong className="full">
                {t("Total", "Jumla")} · {money(totalAmount(lines), locale)}
              </strong>
              {lines.length < 100 && (
                <button
                  type="button"
                  className="link full"
                  onClick={() => setLines((old) => [...old, blankLine()])}
                >
                  <Plus size={15} />
                  {t("Add line", "Ongeza kipengele")}
                </button>
              )}
            </>
          )}
          {dialog === "budgetDecision" && (
            <>
              <p className="full">
                {p?.name} · {t("Revision", "Toleo")} {revision?.revision}
              </p>
              {revision && <strong className="full">{money(totalAmount(revision.lines), locale)}</strong>}
              {action === "review" && (
                <label className="full">
                  {t("Financial assessment", "Tathmini ya kifedha")}
                  <select name="decision" required>
                    <option value="RECOMMEND">{t("Recommend approval", "Pendekeza idhini")}</option>
                    <option value="CORRECTIONS">{t("Request corrections", "Omba marekebisho")}</option>
                    <option value="REJECT">{t("Reject", "Kataa")}</option>
                  </select>
                </label>
              )}
              {action === "submit" ? (
                <p className="full">
                  {t(
                    "Send this budget for independent approval?",
                    "Wasilisha bajeti hii kwa idhini ya mtu mwingine?",
                  )}
                </p>
              ) : (
                reason
              )}
            </>
          )}
          {dialog === "reportDecision" && report && (
            <>
              <p className="full">
                {siteName(report.siteId)} · {dateLabel(report.reportDate, locale)}
              </p>
              <p className="full">{report.workDone}</p>
              {action === "reject" ? (
                reason
              ) : action === "approve" ? (
                <label className="full">
                  {t("Review note", "Maoni ya ukaguzi")}
                  <textarea name="reason" maxLength={1000} />
                </label>
              ) : (
                <p className="full muted">
                  {action === "publish"
                    ? t(
                        "Mark as published for approved sharing. Files stay private.",
                        "Weka ripoti kuwa iliyochapishwa. Faili zitabaki za faragha.",
                      )
                    : t("Submitting locks the draft for review.", "Kuwasilisha hufunga rasimu kwa ukaguzi.")}
                </p>
              )}
            </>
          )}
          {dialog === "daily" && (
            <>
              {report && (
                <p className="full muted">
                  {t(
                    "This revision replaces the whole day after approval. Reattach any photos you want to include.",
                    "Toleo hili likiidhinishwa litachukua nafasi ya ripoti ya siku nzima. Ambatisha tena picha zinazohitajika.",
                  )}
                </p>
              )}
              <label>
                {t("Site", "Eneo")}
                <select
                  name="siteId"
                  value={reportSite}
                  onChange={(e) => setReportSite(e.target.value)}
                  required
                >
                  {report ? (
                    <option value={report.siteId}>{siteName(report.siteId)}</option>
                  ) : (
                    <>
                      <option value="">{t("Choose a site", "Chagua eneo")}</option>
                      {siteOptions}
                    </>
                  )}
                </select>
              </label>
              <label>
                {t("Report date", "Tarehe ya ripoti")}
                <input
                  type="date"
                  name="reportDate"
                  defaultValue={report?.reportDate.slice(0, 10) ?? today()}
                  readOnly={!!report}
                  required
                />
              </label>
              <label>
                {t("Workers on site", "Idadi ya wafanyakazi")}
                <input
                  type="number"
                  name="manpower"
                  min="0"
                  max="100000"
                  required
                  defaultValue={report?.manpower}
                />
              </label>
              <label>
                {t("Weather", "Hali ya hewa")}
                <input name="weather" maxLength={2000} defaultValue={report?.weather} />
              </label>
              <label className="full">
                {t("Work done", "Kazi iliyofanyika")}
                <textarea name="workDone" required maxLength={2000} defaultValue={report?.workDone} />
              </label>
              <label className="full">
                {t("Materials used and quantities", "Vifaa vilivyotumika na kiasi")}
                <textarea name="materialsUsed" maxLength={2000} defaultValue={report?.materialsUsed} />
              </label>
              <label>
                {t("Safety notes", "Maelezo ya usalama")}
                <textarea name="safetyNotes" maxLength={2000} defaultValue={report?.safetyNotes} />
              </label>
              <label>
                {t("Blockers", "Vikwazo")}
                <textarea name="blockers" maxLength={2000} defaultValue={report?.blockers} />
              </label>
              <div className="full">
                <strong>{t("Quantities completed today", "Kiasi kilichokamilika leo")}</strong>
                <p className="small muted">
                  {t("Leave unworked packages empty.", "Acha kazi ambazo hazijafanywa zikiwa wazi.")}
                </p>
              </div>
              {data?.packages
                .filter((w) => !w.siteId || w.siteId === reportSite)
                .map((w) => (
                  <label key={w.id}>
                    {w.description} ({w.unit})
                    <input
                      inputMode="decimal"
                      pattern="[0-9]+([.][0-9]{1,3})?"
                      name={w.id}
                      defaultValue={report?.entries.find((x) => x.workPackageId === w.id)?.qtyDelta}
                    />
                  </label>
                ))}
              <label className="full">
                <span className="row">
                  <Camera size={16} />
                  {t(
                    "Up to 8 photos · JPG or PNG · 10 MB each",
                    "Picha hadi 8 · JPG au PNG · MB 10 kila moja",
                  )}
                </span>
                <input type="file" name="photos" multiple accept="image/jpeg,image/png" />
              </label>
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            {t("Cancel", "Ghairi")}
          </button>
          <button className="primary" disabled={busy} type="submit">
            {busy
              ? t("Saving…", "Inahifadhi…")
              : action
                ? title
                : dialog === "proposal"
                  ? t("Submit proposal", "Wasilisha pendekezo")
                  : dialog === "budget"
                    ? t("Save draft", "Hifadhi rasimu")
                    : t("Save", "Hifadhi")}
          </button>
        </div>
      </form>
    </Modal>
  );

  return (
    <div className="stack">
      {!daily && header}
      {daily && !projectId && (
        <section className="panel">
          {empty(t("Select a project to view its reports.", "Chagua mradi ili uone ripoti."))}
        </section>
      )}
      {loading && (
        <p role="status" className="muted">
          {t("Loading project…", "Inapakia mradi…")}
        </p>
      )}
      {loadError && (
        <section className="panel stack">
          <p role="alert" className="error">
            {loadError}
          </p>
          <button type="button" className="secondary" onClick={() => setRetry((n) => n + 1)}>
            {t("Retry", "Jaribu tena")}
          </button>
        </section>
      )}
      {p && (
        <>
          <section className="panel stack">
            <div className="between">
              <div>
                <div className="small muted">
                  {p.code} · {p.location}
                </div>
                <h2>{p.name}</h2>
              </div>
              <Status value={p.status} t={t} />
            </div>
            {progress}
            {!daily && (
              <div className="tabs">
                {detailTabs.map(([key, label]) => (
                  <button
                    type="button"
                    aria-pressed={tab === key}
                    className={tab === key ? "active" : ""}
                    key={key}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </section>
          {daily
            ? history
            : tab === "proposals"
              ? proposals
              : tab === "overview"
                ? overview
                : tab === "packages"
                  ? packages
                  : tab === "milestones"
                    ? milestones
                    : budgets}
          {daily && packages}
        </>
      )}
      {modal}
    </div>
  );
}

function download(id: string) {
  return "/api/v1/attachments/" + id + "/download";
}

function Photo({ id, label }: { id: string; label: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let src = "";
    fetch(download(id), { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return;
        const image = await response.blob();
        if (controller.signal.aborted) return;
        src = URL.createObjectURL(image);
        setUrl(src);
      })
      .catch(() => {
        /* Keep the authorized download link available. */
      });
    return () => {
      controller.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [id]);
  return url ? (
    <img
      src={url}
      width={168}
      height={108}
      alt={label}
      style={{ objectFit: "cover", borderRadius: 10, maxWidth: "100%" }}
    />
  ) : (
    <Download size={19} />
  );
}
