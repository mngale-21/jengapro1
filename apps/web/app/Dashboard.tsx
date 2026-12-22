"use client";

import {
  ArrowRight,
  Boxes,
  ChevronRight,
  CircleCheckBig,
  Clock3,
  FolderKanban,
  HardHat,
  Layers,
  ReceiptText,
  Wallet,
  Users,
  ClipboardList,
  ArrowDownToLine,
  ArrowUpFromLine,
  CalendarDays,
  FileCheck2,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { dateLabel, money, Status, type AppProps, type Locale, type Translate } from "./shared";

type Work = {
  id: string;
  name: string;
  siteId: string | null;
  assigned: boolean;
  status: string;
  scheduled: boolean;
  dueDate: string;
  unit: string;
  target: string;
  completed: string;
  percent: string;
};
type Report = {
  id: string;
  siteId: string;
  reportDate: string;
  workDone: string;
  manpower: number;
  status: string;
  decisionNote?: string;
};
type Overview = {
  asOf: string;
  projects: {
    id: string;
    name: string;
    code: string;
    status: string;
    progress: string | null;
    blockers?: string;
    baselineStatus?: string;
    budget?: string;
    spent?: string;
    cash?: string;
    funding?: string;
    commitments?: string;
    available?: string;
    remaining?: string;
  }[];
  portfolio?: {
    active: number;
    completed: number;
    team: number;
    budget: string;
    spent: string;
    projects: {
      id: string;
      name: string;
      status: string;
      budget: string;
      spent: string;
      late: boolean;
      blocked: boolean;
      over: boolean;
    }[];
    activity: { id: string; createdAt: string; action: string; targetType: string }[];
  };
  manager?: {
    budget?: { status: string; revision: number };
    milestones: { id: string; name: string; status: string; plannedDate: string }[];
  };
  work?: Work[];
  observations?: { id: string; siteId: string; reportDate: string; blockers: string }[];
  reports?: Report[];
  today?: number;
  pendingReports?: number;
  engineer?: {
    proposals: { id: string; name: string; requirements: string; status: string; decisionNote?: string }[];
    requirements: { id: string; reason: string; status: string; decisionReason?: string }[];
    expenses: { id: string; description: string; status: string }[];
    pendingRequests: number;
  };
  history?: { id: string; kind: string; date: string; reference: string | null; amount: string }[];
  stock?: {
    received: number;
    issued: number;
    inTransit: number;
    transactions: {
      id: string;
      date: string;
      kind: string;
      quantity: string;
      siteId: string;
      product: { name: string; unit: string };
    }[];
  };
  balances?: Overview["lowStock"];
  lowStock: { site: string; material: string; onHand: string; unit: string }[];
  pending: { id: string; projectId: string; kind: string; title: string; createdAt: string }[];
  recent: { id: string; site: string; workDone: string; reportDate: string }[];
  categories: { name: string; budget: string; spent: string }[];
  trend: { date: string; amount: string }[];
};

type Labels = Record<string, [string, string]>;
const responsibilities: Labels = {
  OWNER: ["Review approvals and track company performance.", "Kagua maombi na fuatilia utendaji wa kampuni."],
  COMPANY_ADMIN: [
    "Manage team access, approve plans and monitor company projects.",
    "Simamia ruhusa, idhinisha mipango na fuatilia miradi ya kampuni.",
  ],
  PROJECT_MANAGER: [
    "Build the schedule, review requests and clear site blockers.",
    "Panga ratiba, kagua maombi na tatua vikwazo vya eneo.",
  ],
  SITE_ENGINEER: [
    "Propose work, request materials and record site progress.",
    "Pendekeza kazi, omba vifaa na rekodi maendeleo ya eneo.",
  ],
  ACCOUNTANT: [
    "Check budgets, record funding and settle approved payments.",
    "Hakiki bajeti, weka mapato na lipa maombi yaliyoidhinishwa.",
  ],
  STOREKEEPER: [
    "Check stock, receive deliveries and issue approved requests.",
    "Kagua akiba, pokea vifaa na toa vilivyoidhinishwa.",
  ],
  SUPERVISOR: [
    "Record today’s work, site conditions and quantities for review.",
    "Rekodi kazi ya leo, hali ya eneo na kiasi ili vikaguliwe.",
  ],
};

const taskLabels: Record<string, [string, string, string]> = {
  completion: ["Review completion", "Kagua ukamilishaji", "projects/{project}/overview"],
  myTask: ["My task", "Kazi yangu", "tasks"],
  overdueTask: ["Overdue task", "Kazi iliyochelewa", "tasks"],
  reviewTask: ["Verify task", "Hakiki kazi", "tasks"],
  baseline: ["Review baseline", "Kagua mpango", "projects/{project}/overview"],
  proposal: ["Review proposal", "Kagua pendekezo", "projects/{project}/proposals"],
  budget: ["Decide budget", "Amua kuhusu bajeti", "projects/{project}/budget"],
  checkBudget: ["Verify calculations", "Hakiki hesabu", "projects/{project}/budget"],
  submitBudget: ["Submit budget", "Wasilisha bajeti", "projects/{project}/budget"],
  expense: ["Review expense", "Kagua ombi la matumizi", "finance"],
  pay: ["Verify and pay", "Hakiki na ulipe", "finance"],
  submitExpense: ["Submit expense", "Wasilisha ombi la matumizi", "finance"],
  funding: ["Post funding", "Thibitisha mapato", "finance/funding"],
  material: ["Review materials", "Kagua ombi la vifaa", "inventory/requests"],
  issue: ["Check stock for issue", "Kagua akiba kabla ya kutoa", "inventory/requests"],
  count: ["Review count", "Kagua hesabu", "inventory/movements"],
  postCount: ["Post adjustment", "Thibitisha marekebisho", "inventory/movements"],
  receive: ["Receive transfer", "Pokea uhamisho", "inventory/transfers"],
  report: ["Review report", "Kagua ripoti", "progress"],
  submitReport: ["Submit report", "Wasilisha ripoti", "progress"],
};
const financeKinds: Labels = {
  EXPENSE: ["Payment", "Malipo"],
  FUNDING: ["Funding", "Mapato"],
  EXPENSE_REVERSAL: ["Payment reversed", "Malipo yaliyobatilishwa"],
  FUNDING_REVERSAL: ["Funding reversed", "Mapato yaliyobatilishwa"],
};

function Queue({ items, app }: { items: Overview["pending"]; app: AppProps }) {
  const { t, locale, projects, selectProject, go } = app;
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const matches = items.filter((r) => !filter || r.projectId === filter);
  const index = Math.min(page, Math.max(0, Math.ceil(matches.length / 5) - 1));
  return (
    <section className="panel stack">
      <div className="between">
        <h2 className="row">
          <ClipboardList size={18} />
          {t("Your next actions", "Hatua zako zinazofuata")}
          <span className="badge warn">{matches.length}</span>
        </h2>
        {projects.length > 1 && (
          <select
            style={{ width: "auto", maxWidth: "100%" }}
            aria-label={t("Filter actions by project", "Chuja hatua kwa mradi")}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(0);
            }}
          >
            <option value="">{t("All projects", "Miradi yote")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div>
        {matches.slice(index * 5, index * 5 + 5).map((row) => {
          const [en, sw, path] = taskLabels[row.kind];
          return (
            <button
              className="list-button"
              type="button"
              key={row.kind + row.id}
              onClick={() => {
                selectProject(row.projectId);
                go(path.replace("{project}", row.projectId));
              }}
            >
              <span>
                <b className="teal">{t(en, sw)}</b> · {row.title}
                <small>
                  {names.get(row.projectId)} · {dateLabel(row.createdAt, locale)}
                </small>
              </span>
              <ChevronRight size={16} />
            </button>
          );
        })}
      </div>
      {!matches.length && (
        <p className="muted">{t("You have no actions waiting.", "Huna hatua zinazosubiri.")}</p>
      )}
      {matches.length > 5 && (
        <div className="between">
          <button
            className="secondary"
            type="button"
            disabled={index === 0}
            onClick={() => setPage(index - 1)}
          >
            {t("Previous", "Iliyopita")}
          </button>
          <span>
            {index + 1} / {Math.ceil(matches.length / 5)}
          </span>
          <button
            className="secondary"
            type="button"
            disabled={(index + 1) * 5 >= matches.length}
            onClick={() => setPage(index + 1)}
          >
            {t("Next", "Ijayo")}
          </button>
        </div>
      )}
    </section>
  );
}

function Panel({
  title,
  children,
  empty,
  t,
  action,
}: {
  title: string;
  children?: ReactNode;
  empty?: boolean;
  t: Translate;
  action?: () => void;
}) {
  return (
    <section className="panel">
      <div className="between">
        <h2>{title}</h2>
        {action && (
          <button type="button" className="link" onClick={action} aria-label={t("Open ", "Fungua ") + title}>
            {t("Open", "Fungua")} <ArrowRight size={15} />
          </button>
        )}
      </div>
      {empty ? <p className="empty">{t("No records yet.", "Bado hakuna rekodi.")}</p> : children}
    </section>
  );
}

function Progress({ value, t }: { value: string | null; t: Translate }) {
  return value == null ? (
    <span className="muted small">{t("Not configured", "Haijawekwa")}</span>
  ) : (
    <div className="stack compact">
      <strong>{value}%</strong>
      <progress max={100} value={Number(value)} aria-label={t("Progress", "Maendeleo")} />
    </div>
  );
}

function ExpenseChart({ points, locale, t }: { points: Overview["trend"]; locale: Locale; t: Translate }) {
  // Only the SVG coordinates use floating point. Labels show amounts from the ledger.
  if (!points.length)
    return <div className="empty">{t("No posted expenses yet.", "Bado hakuna matumizi yaliyoingizwa.")}</div>;
  const max = Math.max(1, ...points.map((p) => Math.abs(Number(p.amount))));
  const min = points.some((p) => Number(p.amount) < 0) ? -max : 0;
  const y = (n: number) => 127 - (120 * (n - min)) / (max - min);
  const coords = points.map((p, i) => [
    points.length === 1 ? 175 : 6 + (338 * i) / (points.length - 1),
    y(Number(p.amount)),
  ]);
  const line = coords.map(([x, value]) => x + "," + value).join(" ");
  return (
    <>
      <div className="trend-head">
        <b>{money(points[points.length - 1].amount, locale)}</b>
        <small>{t("Latest period", "Kipindi cha mwisho")}</small>
      </div>
      <svg className="trend" viewBox="0 0 350 140" aria-hidden="true">
        <defs>
          <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#0a988d" stopOpacity=".26" />
            <stop offset="1" stopColor="#0a988d" stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[7, 37, 67, 97, 127].map((pos) => (
          <line key={pos} y1={pos} y2={pos} x1={2} x2={348} stroke="#d4e0e6" strokeDasharray="3 5" />
        ))}
        <line y1={y(0)} y2={y(0)} x1={2} x2={348} stroke="#aebfc5" />
        <polygon
          fill="url(#trendFill)"
          points={coords[0][0] + "," + y(0) + " " + line + " " + coords[coords.length - 1][0] + "," + y(0)}
        />
        <polyline fill="none" stroke="#087f79" strokeWidth={3} strokeLinejoin="round" points={line} />
        {coords.map(([x, v], i) => (
          <circle key={points[i].date} cx={x} cy={v} r={3.5} stroke="#087f79" strokeWidth={2} fill="white" />
        ))}
      </svg>
      <div className="between small muted">
        <span>{dateLabel(points[0].date, locale)}</span>
        <span>{dateLabel(points[points.length - 1].date, locale)}</span>
      </div>
      <details>
        <summary>{t("View figures", "Angalia takwimu")}</summary>
        <table>
          <thead>
            <tr>
              <th>{t("Date", "Tarehe")}</th>
              <th>{t("Spent", "Matumizi")}</th>
            </tr>
          </thead>
          <tbody>
            {points.map((p) => (
              <tr key={p.date}>
                <td>{dateLabel(p.date, locale)}</td>
                <td>{money(p.amount, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

export default function Dashboard(app: AppProps) {
  const { api, projectId, projects, sites, version, t, locale, me, go, reload, selectProject } = app;
  const [data, setData] = useState<Overview>();
  const [error, setError] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision counter triggers an explicit server refresh after writes
  useEffect(() => {
    if (!projectId) return;
    let current = true;
    setError("");
    api<Overview>("/dashboard?projectId=" + projectId)
      .then((next) => {
        if (current) setData(next);
      })
      .catch((reason) => {
        if (current) setError(reason.message);
      });
    return () => {
      current = false;
    };
  }, [api, projectId, version]);
  const admin = ["OWNER", "COMPANY_ADMIN"].includes(me.role);
  if (!projects.length)
    return (
      <section className="panel empty stack">
        <FolderKanban size={34} />
        <h2>{t("No projects yet", "Bado hakuna miradi")}</h2>
        <p>
          {admin
            ? t(
                "Create your first project, then add a site and a work package.",
                "Unda mradi wa kwanza kisha ongeza eneo na kifurushi cha kazi.",
              )
            : t(
                "Ask your administrator to assign you to a project or site.",
                "Muombe msimamizi akupangie mradi au eneo.",
              )}
        </p>
        {admin && (
          <button type="button" className="primary" onClick={() => go("projects")}>
            {t("Open projects", "Fungua miradi")}
            <ArrowRight size={16} />
          </button>
        )}
      </section>
    );
  if (error)
    return (
      <div role="alert" className="error between">
        {error}
        <button type="button" onClick={() => void reload()}>
          {t("Retry", "Jaribu tena")}
        </button>
      </div>
    );
  if (!data)
    return (
      <div className="panel loading" role="status">
        {t("Loading project…", "Inapakia mradi…")}
      </div>
    );
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) return <div className="empty panel">{t("Project unavailable.", "Mradi haupatikani.")}</div>;
  const { portfolio, manager, stock, engineer } = data;
  const daily = ["SUPERVISOR", "SITE_ENGINEER"].includes(me.role);
  const store = me.role === "STOREKEEPER";
  const accountant = me.role === "ACCOUNTANT";
  const financial = project.budget != null;
  const inCash = (value: string | undefined) => money(value, locale);
  const date = (value: string) => dateLabel(value, locale);
  const mySites = sites.filter((s) => s.projectId === projectId);
  const siteName = (id: string | null) => mySites.find((s) => s.id === id)?.name;
  const work = data.work ?? [];
  const mine = work.filter((w) => w.assigned);
  const planned = work.filter((w) => w.scheduled);
  const overdue = work.filter((w) => w.status === "OVERDUE");
  const pending = data.pending.filter((p) => p.projectId === projectId);
  const inventory = !["SUPERVISOR", "ACCOUNTANT"].includes(me.role);
  const goPlan = (tab: string) => go("projects/" + projectId + "/" + tab);
  const draft = project.status === "DRAFT";
  const nextActions = <Queue items={data.pending} app={app} />;
  const figures: [LucideIcon, string, string | number][] = portfolio
    ? [
        [FolderKanban, t("Active projects", "Miradi inayoendelea"), portfolio.active],
        [CircleCheckBig, t("Completed projects", "Miradi iliyokamilika"), portfolio.completed],
        [Layers, t("Total approved budgets", "Jumla ya bajeti"), inCash(portfolio.budget)],
        [ReceiptText, t("Total posted spend", "Jumla ya matumizi"), inCash(portfolio.spent)],
      ]
    : manager
      ? [
          [FolderKanban, t("Assigned projects", "Miradi uliyopangiwa"), projects.length],
          [Layers, t("Work packages", "Vifurushi vya kazi"), work.length],
          [Clock3, t("Due for action", "Zinazohitaji hatua"), pending.length],
          [TriangleAlert, t("Overdue packages", "Kazi zilizochelewa"), overdue.length],
        ]
      : accountant
        ? financial
          ? [
              [ArrowDownToLine, t("Received funding", "Fedha zilizopokelewa"), inCash(project.funding)],
              [ReceiptText, t("Posted expenses", "Matumizi yaliyolipwa"), inCash(project.spent)],
              [Wallet, t("Available cash", "Salio la fedha"), inCash(project.cash)],
              [Clock3, t("Approved, unpaid", "Yaliyoidhinishwa bila kulipwa"), inCash(project.commitments)],
            ]
          : []
        : stock
          ? [
              [
                Boxes,
                t("In-stock items", "Vifaa vilivyopo"),
                data.balances?.filter((b) => Number(b.onHand) > 0).length ?? 0,
              ],
              [ArrowDownToLine, t("Receipts posted", "Mapokezi yaliyothibitishwa"), stock.received],
              [ArrowUpFromLine, t("Issues posted", "Utoaji uliothibitishwa"), stock.issued],
              [TriangleAlert, t("Low stock alerts", "Tahadhari za upungufu"), data.lowStock.length],
            ]
          : engineer
            ? [
                [HardHat, t("Assigned sites", "Maeneo uliyopangiwa"), mySites.length],
                [Layers, t("My work packages", "Vifurushi vyangu"), mine.length],
                [Clock3, t("Requests in review", "Maombi yanayokaguliwa"), engineer.pendingRequests],
                [FileCheck2, t("Reports in review", "Ripoti zinazokaguliwa"), data.pendingReports ?? 0],
              ]
            : [
                [HardHat, t("Assigned sites", "Maeneo uliyopangiwa"), mySites.length],
                [CalendarDays, t("Scheduled today", "Ratiba ya leo"), planned.length],
                [FileCheck2, t("Reports sent today", "Ripoti zilizotumwa leo"), data.today ?? 0],
                [Clock3, t("Awaiting approval", "Zinasubiri idhini"), data.pendingReports ?? 0],
              ];
  const subtitle = responsibilities[me.role];
  const latestReports = (
    <Panel
      title={t("Latest approved reports", "Ripoti zilizoidhinishwa karibuni")}
      empty={!data.recent.length}
      t={t}
      action={() => go("progress")}
    >
      {data.recent.map((r) => (
        <div key={r.id} className="list-report">
          <div className="between">
            <b>{r.site}</b>
            <small>{date(r.reportDate)}</small>
          </div>
          <p>{r.workDone}</p>
        </div>
      ))}
    </Panel>
  );
  const stockAlerts = (
    <Panel
      title={t("Low stock", "Upungufu wa vifaa")}
      empty={!data.lowStock.length}
      t={t}
      action={() => go("inventory")}
    >
      {data.lowStock.slice(0, 5).map((s) => (
        <button
          key={s.site + "/" + s.material}
          type="button"
          className="list-button"
          onClick={() => go("inventory")}
        >
          <span>
            {s.material}
            <small>{s.site}</small>
          </span>
          <span className="badge warn">
            {s.onHand} {s.unit}
          </span>
        </button>
      ))}
    </Panel>
  );
  const packages = (rows: Work[], label: string) => (
    <Panel title={label} t={t} empty={!rows.length} action={() => goPlan("packages")}>
      {rows.slice(0, 7).map((w) => (
        <div key={w.id} className="list-report">
          <div className="between">
            <b>{w.name}</b>
            <Status t={t} value={w.status} />
          </div>
          <small>
            {siteName(w.siteId) || t("Project-wide", "Mradi mzima")} · {date(w.dueDate)}
          </small>
          <div className="between small">
            <span>
              {w.completed} / {w.target} {w.unit}
            </span>
            <b>{w.percent}%</b>
          </div>
          <progress value={Number(w.percent)} max={100} aria-label={w.name} />
        </div>
      ))}
    </Panel>
  );
  const blockers = (
    <Panel
      title={t("Reported blockers", "Vikwazo vilivyoripotiwa")}
      t={t}
      empty={!data.observations?.length && !project.blockers}
      action={() => go("progress")}
    >
      {project.blockers && (
        <div className="list-report">
          <b>{project.name}</b>
          <p>{project.blockers}</p>
        </div>
      )}
      {data.observations?.map((o) => (
        <div key={o.id} className="list-report">
          <b>{siteName(o.siteId)}</b>
          <small>{date(o.reportDate)}</small>
          <p>{o.blockers}</p>
        </div>
      ))}
    </Panel>
  );
  const largest = Math.max(1, ...data.categories.flatMap((row) => [Number(row.budget), Number(row.spent)]));
  return (
    <>
      <div className="between">
        <div>
          <b>{portfolio ? t("Company overview", "Muhtasari wa kampuni") : project.name}</b>
          <small>{t(...subtitle)}</small>
        </div>
        {portfolio ? (
          <button type="button" className="secondary" onClick={() => go("settings")}>
            <Users size={17} />
            {t("Active team", "Timu hai")} · {portfolio.team}
          </button>
        ) : manager ? (
          <button
            type="button"
            className="primary"
            onClick={() => goPlan(draft ? "proposals" : "milestones")}
          >
            {draft ? t("Review proposals", "Kagua mapendekezo") : t("Manage schedule", "Simamia ratiba")}{" "}
            <ArrowRight size={16} />
          </button>
        ) : financial && accountant ? (
          <button
            type="button"
            className="primary"
            onClick={() => (draft ? goPlan("budget") : go("finance/funding"))}
          >
            {draft ? t("Review budget", "Hakiki bajeti") : t("Open funding", "Fungua mapato")}{" "}
            <ArrowRight size={16} />
          </button>
        ) : engineer ? (
          <button
            type="button"
            className="primary"
            onClick={() => (draft ? goPlan("proposals") : go("inventory/requests"))}
          >
            {draft ? t("Propose work", "Pendekeza kazi") : t("Material requests", "Maombi ya vifaa")}{" "}
            <ArrowRight size={16} />
          </button>
        ) : store ? (
          <button type="button" className="primary" onClick={() => go("inventory/movements")}>
            {t("Stock movements", "Mienendo ya vifaa")} <ArrowRight size={16} />
          </button>
        ) : daily ? (
          <button
            type="button"
            className="primary"
            onClick={() => (draft ? goPlan("packages") : go("progress"))}
          >
            {draft
              ? t("View activities", "Angalia shughuli")
              : t("Open site diary", "Fungua shajara ya eneo")}{" "}
            <ArrowRight size={16} />
          </button>
        ) : null}
      </div>
      <div className="metrics">
        {figures.map(([Icon, label, amount]) => (
          <section key={label} className="panel metric">
            <div className="row">
              <span className="metric-icon">
                <Icon size={17} />
              </span>
              <h2>{label}</h2>
            </div>
            <strong>{amount}</strong>
          </section>
        ))}
      </div>
      {portfolio && (
        <div className="grid-two">
          {nextActions}
          <Panel title={t("Project health", "Hali ya miradi")} t={t} action={() => go("projects")}>
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              {portfolio.projects.map((p) => (
                <button
                  className="list-button"
                  type="button"
                  key={p.id}
                  onClick={() => selectProject(p.id)}
                  aria-pressed={projectId === p.id}
                >
                  <span>
                    <b className={p.id === projectId ? "teal" : ""}>{p.name}</b>
                    <small>
                      {t("Spend", "Matumizi")} {inCash(p.spent)} · {t("Budget", "Bajeti")} {inCash(p.budget)}
                    </small>
                    {(p.over || p.late || p.blocked) && (
                      <small style={{ color: "#b42318" }}>
                        {[
                          p.over && t("Over budget", "Imevuka bajeti"),
                          p.late && t("Past end date", "Muda umepita"),
                          p.blocked && t("Blockers", "Vikwazo"),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    )}
                  </span>
                  <Status value={p.status} t={t} />
                </button>
              ))}
            </div>
          </Panel>
        </div>
      )}
      <div className="between small muted overview-line">
        <div className="row">
          <b>
            {project.code} · {project.name}
          </b>
          <Status value={project.status} t={t} />
        </div>
        <span>
          {t("As of", "Hadi")} {date(data.asOf)}
        </span>
      </div>
      {!portfolio && (
        <div className="grid-two">
          {nextActions}
          {manager ? (
            <Panel
              title={t("Upcoming and overdue milestones", "Hatua zinazokaribia na zilizochelewa")}
              t={t}
              action={() => goPlan("milestones")}
            >
              <button type="button" className="list-button" onClick={() => goPlan("budget")}>
                <b>
                  {t("Budget", "Bajeti")} {manager.budget && " · " + manager.budget.revision}
                </b>
                {manager.budget ? (
                  <Status value={manager.budget.status} t={t} />
                ) : (
                  t("No budget", "Bado hakuna bajeti")
                )}
              </button>
              {manager.milestones.map((m) => (
                <div key={m.id} className="between list-report">
                  <span>
                    {m.name}
                    <small>{date(m.plannedDate)}</small>
                  </span>
                  <Status value={m.status} t={t} />
                </div>
              ))}
              {!manager.milestones.length && (
                <p className="empty">{t("No milestones due.", "Hakuna hatua zinazosubiri.")}</p>
              )}
            </Panel>
          ) : stock ? (
            <Panel
              title={t("Materials on hand", "Vifaa vilivyopo ghalani")}
              t={t}
              action={() => go("inventory")}
            >
              <button type="button" className="list-button" onClick={() => go("inventory/transfers")}>
                {t("Transfers in transit", "Uhamisho unaosafirishwa")} <b>{stock.inTransit}</b>
              </button>
              {data.balances?.slice(0, 6).map((b) => (
                <div key={b.site + "/" + b.material} className="between list-report">
                  <span>
                    {b.material}
                    <small>{b.site}</small>
                  </span>
                  <b>
                    {b.onHand} {b.unit}
                  </b>
                </div>
              ))}
              {!data.balances?.length && (
                <p className="empty">{t("No stock recorded.", "Bado hakuna akiba iliyorekodiwa.")}</p>
              )}
            </Panel>
          ) : accountant ? (
            <Panel
              title={t("Recent transactions", "Miamala ya karibuni")}
              t={t}
              empty={!data.history?.length}
              action={financial ? () => go("reports/finance") : undefined}
            >
              {data.history?.map((e) => (
                <div className="between list-report" key={e.id}>
                  <span>
                    {t(...financeKinds[e.kind])}
                    <small>
                      {date(e.date)} · {e.reference}
                    </small>
                  </span>
                  <b>{inCash(e.amount)}</b>
                </div>
              ))}
            </Panel>
          ) : (
            <Panel
              title={t("My sites", "Maeneo yangu")}
              t={t}
              action={() => goPlan("overview")}
              empty={!mySites.length}
            >
              {mySites.map((s) => (
                <div key={s.id} className="between list-report">
                  <b>{s.name}</b>
                  <small>{project.name}</small>
                </div>
              ))}
              {!draft && (
                <div className="list-report">
                  <Progress value={project.progress} t={t} />
                  <small>
                    {t("Approved progress in my scope", "Maendeleo yaliyoidhinishwa kwenye maeneo yangu")}
                  </small>
                </div>
              )}
            </Panel>
          )}
        </div>
      )}
      {(portfolio || manager || daily) && draft && (
        <section className="panel between">
          <h2>{t("Baseline", "Mpango wa msingi")}</h2>
          <Status value={project.baselineStatus || "DRAFT"} t={t} />
          <button className="link" type="button" onClick={() => goPlan("overview")}>
            {t("Open project plan", "Fungua mpango wa mradi")} <ArrowRight size={16} />
          </button>
        </section>
      )}
      {financial && (
        <div className="metrics">
          <section className="panel metric">
            <h2>{t("Approved budget", "Bajeti iliyoidhinishwa")}</h2>
            <strong>{inCash(project.budget)}</strong>
          </section>
          <section className="panel metric">
            <h2>{t("Budget remaining", "Bajeti iliyobaki")}</h2>
            <strong>{inCash(project.remaining)}</strong>
          </section>
          <section className="panel metric">
            <h2>{t("Available to commit", "Bajeti huru")}</h2>
            <strong>{inCash(project.available)}</strong>
          </section>
          {accountant ? (
            <section className="panel metric">
              <h2>{t("Pending payments", "Malipo yanayosubiri")}</h2>
              <strong>{pending.filter((p) => p.kind === "pay").length}</strong>
            </section>
          ) : (
            <section className="panel metric">
              <h2>{t("Work progress", "Maendeleo ya kazi")}</h2>
              <Progress value={project.progress} t={t} />
            </section>
          )}
        </div>
      )}
      {financial && !accountant && (
        <section className="panel between">
          <span>
            {t("Posted spend", "Matumizi yaliyorekodiwa")} · <b>{inCash(project.spent)}</b>
          </span>
          <span>
            {t("Cash balance", "Salio la fedha")} · <b>{inCash(project.cash)}</b>
          </span>
          <button className="link" type="button" onClick={() => go("reports/summary")}>
            {t("Project summary", "Muhtasari wa mradi")} <ArrowRight size={15} />
          </button>
        </section>
      )}
      {manager && (
        <div className="grid-two">
          {packages(
            [...overdue, ...work.filter((w) => w.status !== "OVERDUE")],
            t("Work package status", "Hali ya vifurushi vya kazi"),
          )}
          {blockers}
        </div>
      )}
      {daily && (
        <div className="grid-two">
          {engineer
            ? packages(mine, t("Packages assigned to me", "Kazi nilizopangiwa"))
            : packages(
                draft ? work : [...planned, ...overdue],
                draft
                  ? t("Planned activities", "Shughuli zilizopangwa")
                  : t("Today and overdue", "Leo na zilizochelewa"),
              )}
          <Panel
            title={t("My daily reports", "Ripoti zangu za kila siku")}
            empty={!data.reports?.length}
            t={t}
            action={() => go("progress")}
          >
            {data.reports?.map((r) => (
              <div className="list-report" key={r.id}>
                <div className="between">
                  <b>{siteName(r.siteId)}</b>
                  <Status t={t} value={r.status} />
                </div>
                <small>
                  {date(r.reportDate)} · {t("Workers", "Wafanyakazi")} {r.manpower}
                </small>
                <p>{r.workDone}</p>
                {r.decisionNote && <small>{r.decisionNote}</small>}
              </div>
            ))}
          </Panel>
        </div>
      )}
      {engineer && (
        <div className="dashboard-lists">
          <Panel
            title={t("Technical proposals", "Mapendekezo ya kiufundi")}
            t={t}
            empty={!engineer.proposals.length}
            action={() => goPlan("proposals")}
          >
            {engineer.proposals.map((p) => (
              <div key={p.id} className="list-report">
                <div className="between">
                  <b>{p.name}</b>
                  <Status value={p.status} t={t} />
                </div>
                <p>{p.requirements}</p>
                <small>{p.decisionNote}</small>
              </div>
            ))}
          </Panel>
          <Panel
            title={t("Material requests", "Maombi ya vifaa")}
            t={t}
            empty={!engineer.requirements.length}
            action={() => go("inventory/requests")}
          >
            {engineer.requirements.map((r) => (
              <div className="list-report" key={r.id}>
                <div className="between">
                  <span>{r.reason}</span>
                  <Status value={r.status} t={t} />
                </div>
                <small>{r.decisionReason}</small>
              </div>
            ))}
          </Panel>
          <Panel
            title={t("My expenses", "Matumizi yangu")}
            t={t}
            empty={!engineer.expenses.length}
            action={() => go("finance")}
          >
            {engineer.expenses.map((e) => (
              <div key={e.id} className="between list-report">
                <span>{e.description}</span>
                <Status t={t} value={e.status} />
              </div>
            ))}
          </Panel>
        </div>
      )}
      {store && stock && (
        <div className="grid-two">
          {stockAlerts}
          <Panel
            title={t("Posted movements", "Mienendo iliyothibitishwa")}
            t={t}
            empty={!stock.transactions.length}
            action={() => go("inventory/movements")}
          >
            {stock.transactions.map((r) => (
              <div key={r.id} className="between list-report">
                <span>
                  {r.product.name}
                  <small>
                    {siteName(r.siteId)} · {date(r.date)}
                  </small>
                </span>
                <Status value={r.kind} t={t} />
                <b>
                  {r.quantity} {r.product.unit}
                </b>
              </div>
            ))}
          </Panel>
        </div>
      )}
      {financial && (
        <div className="grid-two">
          <section className="panel stack">
            <div className="between">
              <h2>{t("Budget vs. spend", "Bajeti na matumizi")}</h2>
              <button type="button" className="link" onClick={() => go("finance")}>
                {t("Finance", "Fedha")}
                <ArrowRight size={15} />
              </button>
            </div>
            <div className="legend row small muted">
              <span>{t("Approved", "Imeidhinishwa")}</span>
              <span>{t("Spent", "Imetumika")}</span>
            </div>
            <div className="categories">
              {data.categories.length ? (
                data.categories.map((row) => (
                  <div key={row.name} className="category">
                    <h3>{row.name}</h3>
                    <div>
                      <span className="bar" aria-hidden="true">
                        <i style={{ width: Math.max(0, (100 * Number(row.budget)) / largest) + "%" }} />
                      </span>
                      <span>
                        <span className="sr-only">{t("Approved", "Imeidhinishwa")} </span>
                        {money(row.budget, locale)}
                      </span>
                    </div>
                    <div>
                      <span className="bar spent" aria-hidden="true">
                        <i style={{ width: Math.max(0, (100 * Number(row.spent)) / largest) + "%" }} />
                      </span>
                      <span>
                        <span className="sr-only">{t("Spent", "Imetumika")} </span>
                        {money(row.spent, locale)}
                      </span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="empty">{t("No approved budget yet.", "Bajeti bado haijaidhinishwa.")}</div>
              )}
            </div>
            <div className="between small muted subsection">
              {t("Approved, unpaid", "Yaliyoidhinishwa bila kulipwa")}
              <b>{money(project.commitments, locale)}</b>
            </div>
          </section>
          <section className="panel stack compact">
            <h2>{t("Expense trend", "Mwenendo wa matumizi")}</h2>
            <ExpenseChart t={t} points={data.trend} locale={locale} />
          </section>
        </div>
      )}
      {portfolio && (
        <div className="dashboard-lists">
          <Panel
            title={t("Company activity", "Shughuli za kampuni")}
            t={t}
            empty={!portfolio.activity.length}
            action={() => go("settings")}
          >
            {portfolio.activity.map((a) => (
              <div className="list-report" key={a.id}>
                <b>{a.action.replaceAll(".", " ")}</b>
                <small>{date(a.createdAt)}</small>
              </div>
            ))}
          </Panel>
          {stockAlerts}
          {latestReports}
        </div>
      )}
      {(daily || manager) && (
        <div className="grid-two">
          {daily ? blockers : latestReports}
          {inventory ? stockAlerts : latestReports}
        </div>
      )}
    </>
  );
}
