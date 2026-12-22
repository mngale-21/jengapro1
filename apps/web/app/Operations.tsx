"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, ArrowRightLeft, Check, FileText, Plus, Search } from "lucide-react";
import { ApiError } from "./client";
import { dateLabel, money, Modal, Status, today, type Api, type AppProps, type Translate } from "./shared";

type Tab =
  "expenses" | "funding" | "balances" | "requests" | "movements" | "transfers" | "materials" | "suppliers";
type Action =
  | "new"
  | "procure"
  | "issue"
  | "deliver"
  | "edit"
  | "revise"
  | "submit"
  | "approve"
  | "reject"
  | "post"
  | "reverse"
  | "return"
  | "cancel"
  | "dispatch"
  | "receive"
  | "threshold"
  | "correct"
  | "book";
type Approval = { reason: string; budgetOverride?: string; cashOverride?: string };
type RecordRow = {
  id: string;
  createdBy: string;
  status: string;
  version: number;
  date: string;
  reason: string;
  description: string;
  name: string;
  code: string;
  category: string;
  siteId: string;
  amount: string;
  budgetLineId: string;
  payee: string;
  lineCode: string;
  source: string;
  reference: string;
  revised: boolean;
  sku: string;
  unit: string;
  materialId: string;
  contact: string;
  evidenceId: string;
  materialRequestId?: string;
  workPackageId: string;
  workDescription?: string;
  decisionReason?: string;
  shortage?: boolean;
  purchaseStatus?: string;
  procurement?: {
    status: string;
    order?: { reference: string };
    selectedQuote?: { quantity: string; unitCost: string; supplierId: string; supplier: { name: string } };
  };
  receiptStatus?: string;
  issueStatus?: string;
  receipt?: { evidenceId: string; reference: string };
  kind: string;
  quantity: string;
  onHand: string;
  threshold: string;
  lowStock: boolean;
  recipient: string;
  sourceSiteId: string;
  destinationSiteId: string;
  unitCost: string;
  counted: string;
  supplierId: string;
  approval?: Approval;
  posted?: { proofId: string; paymentRef: string; method: string };
  reversal?: { reason: string };
};
type Overview = {
  budget: string;
  spent: string;
  cash: string;
  committed: string;
  available: string;
  remaining: string;
};
type Impact = {
  overBudget: boolean;
  insufficientCash: boolean;
  cashAfter: string;
  lineAfter: string;
  availableAfter: string;
};
type Task = { type: Action; label: string; item?: RecordRow };
type Catalog = { materials: RecordRow[]; suppliers: RecordRow[]; work: RecordRow[]; lines: RecordRow[] };
type Bundle = Catalog & { summary?: Overview; rows: RecordRow[]; hasMore: boolean };
const pathFor: Record<Tab, string> = {
  expenses: "/expenses",
  funding: "/funding",
  balances: "/inventory/balances",
  requests: "/material-requests",
  movements: "/inventory/movements",
  transfers: "/transfers",
  materials: "/materials",
  suppliers: "/suppliers",
};
const pageSize = 20;

async function all(api: Api, path: string) {
  const items: RecordRow[] = [];
  for (let page = 1; ; page++) {
    const batch = await api<RecordRow[]>(path + "?pageSize=100&page=" + page);
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

function describe(error: unknown, t: Translate) {
  const messages: Record<string, [string, string]> = {
    OVER_BUDGET: [
      "The budget would be exceeded. Ask an owner or admin to review the amount.",
      "Kiasi kinazidi bajeti. Mwombe mmiliki au msimamizi akague kiasi.",
    ],
    INSUFFICIENT_CASH: [
      "Insufficient cash. Post funding before retrying.",
      "Fedha hazitoshi. Rekodi mapato kabla ya kujaribu tena.",
    ],
    SELF_APPROVAL: ["Someone else must review this request.", "Mtu mwingine anahitajika kukagua ombi hili."],
    INSUFFICIENT_STOCK: ["Not enough stock at this site.", "Vifaa havitoshi katika eneo hili."],
    RECEIPT_TOTAL_MISMATCH: [
      "Quantity × unit cost must match the approved expense.",
      "Idadi × bei ya kipimo lazima ilingane na gharama iliyoidhinishwa.",
    ],
    PURCHASE_REVERSED: [
      "Payment was reversed. Ask the accountant to review.",
      "Malipo yamebatilishwa. Mwombe mhasibu akague.",
    ],
    DELIVERY_REQUIRED: [
      "Post the linked delivery before issuing stock.",
      "Thibitisha mzigo uliohusishwa kabla ya kutoa vifaa.",
    ],
    MOVEMENT_EXISTS: ["A movement already exists. Check Movements.", "Muamala tayari upo. Kagua Miamala."],
    PURCHASE_EXISTS: [
      "A purchase request already exists. Check Expenses.",
      "Ombi la ununuzi tayari lipo. Kagua Matumizi.",
    ],
    REQUEST_NOT_APPROVED: ["Refresh to check the approval status.", "Pakia upya ili kukagua idhini."],
    RETURN_EXCEEDS_ISSUE: [
      "The total returned exceeds the issue.",
      "Jumla inayorejeshwa inazidi kiasi kilichotolewa.",
    ],
    COUNT_OUTDATED: [
      "The balance changed. Cancel this adjustment and count again.",
      "Salio limebadilika. Ghairi marekebisho na uhesabu tena.",
    ],
    STALE_VERSION: [
      "The record changed. Refresh and check its status.",
      "Rekodi imebadilika. Pakia upya na kagua hali yake.",
    ],
    PROJECT_NOT_ACTIVE: ["Activate this project to post records.", "Washa mradi ili kurekodi miamala."],
    SAME_SITE: ["Select two different sites.", "Chagua maeneo mawili tofauti."],
  };
  if (error instanceof ApiError && messages[error.code]) return t(...messages[error.code]);
  return error instanceof Error
    ? error.message
    : t("Could not complete the request.", "Ombi halijafanikiwa.");
}

function names(t: Translate): Record<Tab, string> {
  return {
    expenses: t("Expenses", "Matumizi"),
    funding: t("Funding", "Fedha zilizopokelewa"),
    balances: t("On hand", "Salio la vifaa"),
    requests: t("Material requests", "Maombi ya vifaa"),
    movements: t("Movements", "Miamala"),
    transfers: t("Transfers", "Uhamisho"),
    materials: t("Materials", "Vifaa"),
    suppliers: t("Suppliers", "Wasambazaji"),
  };
}

function itemName(items: RecordRow[], id: string) {
  return items.find((r) => r.id === id)?.name ?? "—";
}

export default function Operations(p: AppProps) {
  const { page, api, projectId, me, t, version, locale } = p;
  const finance = page === "finance";
  const engineer = me.role === "SITE_ENGINEER";
  const accountant = me.role === "ACCOUNTANT";
  const manager = ["OWNER", "COMPANY_ADMIN", "PROJECT_MANAGER"].includes(me.role);
  const canStock = manager || me.role === "STOREKEEPER";
  const active = p.projects.find((pr) => pr.id === projectId)?.status === "ACTIVE";
  const sites = p.sites.filter((s) => s.projectId === projectId);
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name ?? "—";
  const tabs: Tab[] = finance
    ? engineer
      ? ["expenses"]
      : ["expenses", "funding"]
    : ["balances", "requests", "movements", "transfers", "materials", "suppliers"];
  const [tab, setTab] = useState<Tab>(
    tabs.find((section) => section === p.section) ?? (engineer && !finance ? "requests" : tabs[0]),
  );
  const [pageNo, setPageNo] = useState(1);
  const [search, setSearch] = useState("");
  const [site, setSite] = useState("");
  const [material, setMaterial] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [bundle, setBundle] = useState<Bundle>();
  const [issue, setIssue] = useState("");
  const [task, setTask] = useState<Task>();
  const label = names(t);
  const stock = tab === "movements" || tab === "balances" || tab === "requests";
  const catalog = tab === "materials" || tab === "suppliers";
  const make: Record<Tab, string> = {
    expenses: t("New expense", "Matumizi mapya"),
    funding: t("Record funding", "Rekodi fedha"),
    balances: t("Set alert level", "Weka kiwango cha tahadhari"),
    requests: t("Request material", "Omba vifaa"),
    movements: t("New movement", "Muamala mpya"),
    transfers: t("New transfer", "Uhamisho mpya"),
    materials: t("Add material", "Ongeza kifaa"),
    suppliers: t("Add supplier", "Ongeza msambazaji"),
  };
  const canWrite = (finance || canStock || (tab === "requests" && engineer)) && (catalog || active);
  const amount = (v: string) => money(v, locale);
  const quantity = (v: string) =>
    new Intl.NumberFormat(locale + "-TZ", { maximumFractionDigits: 3 }).format(v as unknown as number);
  function switchTab(next: Tab) {
    setTab(next);
    setSite("");
    setMaterial("");
    setPageNo(1);
    setSearch("");
    setStatus("");
    setFrom("");
    setTo("");
    setBundle(undefined);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision counter triggers an explicit server refresh after writes
  useEffect(() => {
    let gone = false;
    setBundle(undefined);
    setIssue("");
    const query = new URLSearchParams({ projectId, page: String(pageNo), pageSize: String(pageSize) });
    if (site) query.set("siteId", site);
    if (material) query.set("materialId", material);
    if (status) query.set("status", status);
    if (from) query.set("from", from);
    if (to) query.set("to", to);
    async function load() {
      const [summary, lines, materials, suppliers, work, rows] = await Promise.all([
        finance && !engineer ? api<Overview>("/finance/summary?projectId=" + projectId) : undefined,
        finance ? all(api, "/projects/" + projectId + "/budget-lines") : [],
        !finance ? all(api, "/materials") : [],
        !finance ? all(api, "/suppliers") : [],
        tab === "requests" && engineer ? all(api, "/projects/" + projectId + "/work-packages") : [],
        !catalog ? api<RecordRow[]>(pathFor[tab] + "?" + query) : [],
      ]);
      if (!gone)
        setBundle({ summary, lines, materials, suppliers, work, rows, hasMore: rows.length === pageSize });
    }
    void load().catch((e) => {
      if (!gone) setIssue(describe(e, t));
    });
    return () => {
      gone = true;
    };
  }, [api, version, projectId, engineer, tab, site, material, status, from, to, pageNo, catalog, finance, t]);

  const summary = bundle?.summary;
  const metrics = summary && [
    [t("Approved budget", "Bajeti iliyoidhinishwa"), summary.budget],
    [t("Posted expenses", "Matumizi rasmi"), summary.spent],
    [t("Committed", "Ahadi za malipo"), summary.committed],
    [t("Budget remaining", "Salio la bajeti"), summary.remaining],
    [t("Available to commit", "Bajeti huru"), summary.available],
    [t("Cash balance", "Salio la fedha"), summary.cash],
  ];
  const records = !bundle
    ? []
    : catalog
      ? (tab === "materials" ? bundle.materials : bundle.suppliers).filter((row) =>
          [row.sku, row.name, row.category, row.contact].some((v) =>
            v?.toLowerCase().includes(search.trim().toLowerCase()),
          ),
        )
      : bundle.rows;
  const options: Record<Tab, string[]> = {
    expenses: [t("Request", "Ombi"), t("Site", "Eneo"), t("Amount", "Kiasi")],
    funding: [t("Source", "Chanzo"), t("Reference", "Rejea"), t("Amount", "Kiasi")],
    balances: [t("Material", "Kifaa"), t("Site", "Eneo"), t("On hand", "Salio")],
    requests: [t("Request", "Ombi"), t("Site", "Eneo"), t("Quantity", "Kiasi")],
    movements: [t("Movement", "Muamala"), t("Site", "Eneo"), t("Quantity", "Kiasi")],
    transfers: [t("Material", "Kifaa"), t("Route", "Njia"), t("Quantity", "Kiasi")],
    materials: [t("Name", "Jina"), t("Code", "Msimbo"), t("Category", "Kundi"), t("Unit", "Kipimo")],
    suppliers: [t("Name", "Jina"), t("Contact", "Mawasiliano")],
  };
  function actions(r: RecordRow) {
    const choice = (type: Action, title: string) => (
      <button type="button" className="secondary" onClick={() => setTask({ type, label: title, item: r })}>
        {title}
      </button>
    );
    const own = r.createdBy === me.user.id;
    const draft = r.status === "DRAFT";
    return (
      <div className="row">
        {r.evidenceId && (finance || canStock) && (
          <a className="link" href={"/api/v1/attachments/" + r.evidenceId + "/download"}>
            <FileText size={15} />
            {t("Evidence", "Ushahidi")}
          </a>
        )}
        {r.posted?.proofId && (
          <a className="link" href={"/api/v1/attachments/" + r.posted.proofId + "/download"}>
            {t("Payment proof", "Uthibitisho wa malipo")}
          </a>
        )}
        {r.receipt && (
          <a className="link" href={"/api/v1/attachments/" + r.receipt.evidenceId + "/download"}>
            {t("Delivery evidence", "Ushahidi wa mapokezi")} · {r.receipt.reference}
          </a>
        )}
        {canWrite && (
          <>
            {tab === "expenses" && draft && own && (
              <>
                {choice("edit", t("Edit", "Hariri"))}
                {choice("submit", t("Submit", "Wasilisha"))}
              </>
            )}
            {tab === "expenses" &&
              own &&
              r.status === "REJECTED" &&
              !r.revised &&
              choice("revise", t("Revise", "Sahihisha"))}
            {manager &&
              !own &&
              (((tab === "expenses" || tab === "requests") && r.status === "SUBMITTED") ||
                (tab === "movements" && r.kind === "ADJUSTMENT" && draft)) && (
                <>
                  {choice("approve", t("Approve", "Idhinisha"))}
                  {choice("reject", t("Reject", "Kataa"))}
                </>
              )}
            {tab === "requests" && r.status === "APPROVED" && (
              <>
                {me.role === "STOREKEEPER" && (
                  <>
                    {r.shortage &&
                      !r.procurement &&
                      !r.purchaseStatus &&
                      !r.issueStatus &&
                      choice("procure", t("Request purchase", "Omba ununuzi"))}
                    {r.procurement && !["ORDERED", "DELIVERED"].includes(r.procurement.status) && (
                      <button className="link" type="button" onClick={() => p.go("procurement")}>
                        {t("Track purchase", "Fuatilia ununuzi")}
                      </button>
                    )}
                    {r.purchaseStatus &&
                      (!r.procurement || r.procurement.status === "ORDERED") &&
                      ["APPROVED", "POSTED"].includes(r.purchaseStatus) &&
                      !r.receiptStatus &&
                      choice("deliver", t("Receive purchase", "Pokea ununuzi"))}
                    {!r.shortage &&
                      (!r.procurement || r.procurement.status === "DELIVERED") &&
                      !r.issueStatus &&
                      (!r.purchaseStatus || r.receiptStatus === "POSTED") &&
                      choice("issue", t("Issue", "Toa"))}
                    {(r.issueStatus === "DRAFT" || r.receiptStatus === "DRAFT") && (
                      <button className="link" type="button" onClick={() => switchTab("movements")}>
                        {t("Post draft in Movements", "Thibitisha rasimu kwenye Miamala")}
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            {accountant &&
              (!r.procurement || r.procurement.status === "DELIVERED") &&
              ((tab === "funding" && draft) || (tab === "expenses" && r.status === "APPROVED")) &&
              choice("post", t("Post", "Thibitisha"))}
            {finance &&
              accountant &&
              r.status === "POSTED" &&
              !r.reversal &&
              choice("reverse", t("Reverse", "Batilisha"))}
            {tab === "balances" && choice("threshold", t("Alert level", "Kiwango cha tahadhari"))}
            {tab === "movements" && (
              <>
                {(!r.materialRequestId || me.role === "STOREKEEPER") &&
                  ((draft && r.kind !== "ADJUSTMENT") || r.status === "APPROVED") &&
                  choice("post", t("Post", "Thibitisha"))}
                {r.status === "POSTED" && r.kind === "ISSUE" && choice("return", t("Return", "Rejesha"))}
                {r.status === "POSTED" && choice("correct", t("Correct", "Rekebisha"))}
                {(draft || r.status === "APPROVED") &&
                  (manager || own) &&
                  choice("cancel", t("Cancel", "Ghairi"))}
              </>
            )}
            {tab === "transfers" && draft && (
              <>
                {choice("dispatch", t("Dispatch", "Tuma"))}
                {choice("cancel", t("Cancel", "Ghairi"))}
              </>
            )}
            {tab === "transfers" && r.status === "IN_TRANSIT" && choice("receive", t("Receive", "Pokea"))}
          </>
        )}
      </div>
    );
  }
  return (
    <div className="stack">
      {metrics && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(min(100%, 205px),1fr))",
            gap: 12,
          }}
        >
          {metrics.map(([name, value]) => (
            <div className="panel stack compact" key={name}>
              <span className="muted small">{name}</span>
              <strong
                style={{
                  fontSize: "1.13rem",
                  overflowWrap: "anywhere",
                  color: value.startsWith("-") ? "#b42318" : undefined,
                }}
              >
                {amount(value)}
              </strong>
            </div>
          ))}
        </div>
      )}
      {!active && (
        <p className="panel">
          {t("This project is read-only until active.", "Mradi huu ni wa kusoma tu hadi uanzishwe.")}
        </p>
      )}
      <section className="panel stack">
        <div className="between">
          <nav className="tabs" aria-label={t("Sections", "Sehemu")}>
            {tabs.map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === tab}
                className={key === tab ? "active" : ""}
                onClick={() => switchTab(key)}
              >
                {label[key]}
              </button>
            ))}
          </nav>
          <div className="row">
            {canWrite && tab === "balances" && (
              <button
                type="button"
                className="secondary"
                disabled={!bundle}
                onClick={() => setTask({ type: "book", label: make.movements })}
              >
                <ArrowRightLeft size={16} />
                {make.movements}
              </button>
            )}
            {canWrite && (tab !== "requests" || engineer) && (
              <button
                type="button"
                className="primary"
                disabled={!bundle}
                onClick={() => setTask({ type: tab === "balances" ? "threshold" : "new", label: make[tab] })}
              >
                <Plus size={16} />
                {make[tab]}
              </button>
            )}
          </div>
        </div>
        {tab === "requests" && (
          <p className="small muted">
            {engineer
              ? t(
                  "Choose a site and work package. The storekeeper checks stock after approval and requests any shortage.",
                  "Chagua eneo na kifurushi cha kazi. Baada ya idhini, mtunza ghala hukagua salio na kuomba vifaa vinavyopungua.",
                )
              : manager
                ? t(
                    "Review the quantity and available stock before authorizing an issue.",
                    "Kagua kiasi na salio kabla ya kuidhinisha utoaji.",
                  )
                : accountant
                  ? t(
                      "Review purchases and supporting evidence in Finance.",
                      "Kagua ununuzi na ushahidi kwenye Fedha.",
                    )
                  : t(
                      "Receive purchases or issue approved quantities here. Post drafts in Movements.",
                      "Pokea manunuzi au toa vifaa vilivyoidhinishwa hapa. Thibitisha rasimu kwenye Miamala.",
                    )}
          </p>
        )}
        {tab === "movements" && me.role === "STOREKEEPER" && (
          <button className="link" type="button" onClick={() => switchTab("requests")}>
            {t("Issue stock from approved requests", "Toa vifaa kutoka maombi yaliyoidhinishwa")}
          </button>
        )}
        <div className="row">
          {catalog && (
            <label>
              <span>
                <Search size={14} /> {t("Search", "Tafuta")}
              </span>
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          )}
          {(stock || tab === "expenses") && (
            <label>
              {t("Site", "Eneo")}
              <select
                value={site}
                onChange={(e) => {
                  setSite(e.target.value);
                  setPageNo(1);
                }}
              >
                <option value="">{t("All sites", "Maeneo yote")}</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {stock && (
            <label>
              {t("Material", "Kifaa")}
              <select
                value={material}
                onChange={(e) => {
                  setMaterial(e.target.value);
                  setPageNo(1);
                }}
              >
                <option value="">{t("All materials", "Vifaa vyote")}</option>
                {bundle?.materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.sku} · {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(finance || tab === "requests") && (
            <label>
              {t("Status", "Hali")}
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPageNo(1);
                }}
              >
                <option value="">{t("All statuses", "Hali zote")}</option>
                {finance && <option value="DRAFT">{t("Draft", "Rasimu")}</option>}
                {(tab === "expenses" || tab === "requests") && (
                  <>
                    <option value="SUBMITTED">{t("Submitted", "Imewasilishwa")}</option>
                    <option value="APPROVED">{t("Approved", "Imeidhinishwa")}</option>
                    <option value="REJECTED">{t("Rejected", "Imekataliwa")}</option>
                  </>
                )}
                {finance ? (
                  <option value="POSTED">{t("Posted", "Imethibitishwa")}</option>
                ) : (
                  <option value="ISSUED">{t("Issued", "Imetolewa")}</option>
                )}
              </select>
            </label>
          )}
          {tab === "movements" && (
            <>
              <label>
                {t("From", "Kuanzia")}
                <input
                  type="date"
                  max={to}
                  value={from}
                  onChange={(e) => {
                    setFrom(e.target.value);
                    setPageNo(1);
                  }}
                />
              </label>
              <label>
                {t("To", "Hadi")}
                <input
                  type="date"
                  min={from}
                  value={to}
                  onChange={(e) => {
                    setTo(e.target.value);
                    setPageNo(1);
                  }}
                />
              </label>
            </>
          )}
        </div>
        {issue ? (
          <div role="alert" className="error">
            {issue}{" "}
            <button type="button" className="secondary" onClick={() => void p.reload()}>
              {t("Retry", "Jaribu tena")}
            </button>
          </div>
        ) : !bundle ? (
          <p role="status" className="muted">
            {t("Loading records…", "Inapakia rekodi…")}
          </p>
        ) : records.length === 0 ? (
          <div className="empty">{t("No records in this view.", "Hakuna rekodi hapa.")}</div>
        ) : (
          <div className="table-wrap">
            <table aria-label={label[tab]}>
              <thead>
                <tr>
                  {options[tab].map((h) => (
                    <th scope="col" key={h}>
                      {h}
                    </th>
                  ))}
                  {!catalog && (
                    <>
                      <th scope="col">
                        {tab === "balances" ? t("Alert level", "Kiwango cha tahadhari") : t("Status", "Hali")}
                      </th>
                      <th scope="col">{t("Actions", "Vitendo")}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {records.map((row) => {
                  const mat = bundle.materials.find((m) => m.id === row.materialId);
                  return (
                    <tr key={row.id}>
                      {finance && (
                        <>
                          <td>
                            <strong>{row.payee || row.source}</strong>
                            <div className="muted small">
                              {dateLabel(row.date, locale)} · {row.description || row.reference}
                            </div>
                            {row.approval && (
                              <div className="small">
                                {t("Decision", "Uamuzi")} · {row.approval.reason}
                              </div>
                            )}
                            {row.reversal && <div className="small">{row.reversal.reason}</div>}
                            {row.materialRequestId && (
                              <div className="small">
                                {t("Material request", "Ombi la vifaa")} · {row.materialRequestId.slice(0, 8)}
                              </div>
                            )}
                          </td>
                          <td>
                            {row.siteId ? (
                              <>
                                {siteName(row.siteId)}
                                <div className="muted small">
                                  {row.lineCode} · {row.category}
                                </div>
                              </>
                            ) : (
                              row.reference
                            )}
                          </td>
                          <td>
                            <strong>{amount(row.amount)}</strong>
                            {row.posted && (
                              <div className="small">
                                {row.posted.method} · {row.posted.paymentRef}
                              </div>
                            )}
                          </td>
                        </>
                      )}
                      {catalog ? (
                        <>
                          <td>{row.name}</td>
                          {tab === "materials" ? (
                            <>
                              <td>{row.sku}</td>
                              <td>{row.category}</td>
                              <td>{row.unit}</td>
                            </>
                          ) : (
                            <td>{row.contact || "—"}</td>
                          )}
                        </>
                      ) : (
                        <>
                          {!finance && (
                            <>
                              <td>
                                <strong>{mat?.name}</strong>
                                <div className="small muted">
                                  {mat?.sku} {row.date && dateLabel(row.date, locale)}
                                </div>
                                {row.kind && <Status t={t} value={row.kind} />}
                                {row.supplierId && (
                                  <div>
                                    {itemName(bundle.suppliers, row.supplierId)} · {row.reference} ·{" "}
                                    {amount(row.unitCost)}
                                  </div>
                                )}
                                {row.recipient && <div className="small">{row.recipient}</div>}
                                {row.reason && <div className="small muted">{row.reason}</div>}
                                {row.workDescription && (
                                  <div className="small">
                                    {row.workDescription} · {row.id.slice(0, 8)}
                                  </div>
                                )}
                                {row.materialRequestId && (
                                  <div className="small">
                                    {t("Material request", "Ombi la vifaa")} ·{" "}
                                    {row.materialRequestId.slice(0, 8)}
                                  </div>
                                )}
                                {row.decisionReason && (
                                  <div className="small">
                                    {t("Decision", "Uamuzi")} · {row.decisionReason}
                                  </div>
                                )}
                              </td>
                              <td>
                                {tab === "transfers"
                                  ? siteName(row.sourceSiteId) + " → " + siteName(row.destinationSiteId)
                                  : siteName(row.siteId)}
                              </td>
                              <td>
                                <strong>
                                  {quantity(row.quantity ?? row.onHand)} {mat?.unit}
                                </strong>
                                {row.counted != null && (
                                  <div>
                                    {t("Counted", "Hesabu")} · {quantity(row.counted)}
                                  </div>
                                )}
                                {tab === "requests" && (
                                  <div className="small">
                                    {t("On hand", "Salio")} · {quantity(row.onHand)} {mat?.unit}
                                    {row.shortage && ["APPROVED", "SUBMITTED"].includes(row.status) && (
                                      <span className="badge warn">{t("Shortage", "Upungufu")}</span>
                                    )}
                                  </div>
                                )}
                              </td>
                            </>
                          )}
                          <td>
                            {tab === "balances" ? (
                              <>
                                {quantity(row.threshold)}{" "}
                                {row.lowStock && (
                                  <span className="badge warn">
                                    <AlertTriangle size={13} />
                                    {t("Low stock", "Vifaa vichache")}
                                  </span>
                                )}
                              </>
                            ) : row.status === "ISSUED" ? (
                              <span className="badge good">{t("Issued", "Imetolewa")}</span>
                            ) : (
                              <Status value={row.reversal ? "REVERSED" : row.status} t={t} />
                            )}
                            {row.procurement && (
                              <div className="small">
                                {row.procurement.order?.reference ?? t("Procurement", "Ununuzi")}{" "}
                                <Status value={row.procurement.status} t={t} />
                              </div>
                            )}
                            {row.purchaseStatus && (
                              <div className="small">
                                {t("Purchase", "Ununuzi")} <Status value={row.purchaseStatus} t={t} />
                              </div>
                            )}
                            {row.receiptStatus && (
                              <div className="small">
                                {t("Delivery", "Mapokezi")} <Status value={row.receiptStatus} t={t} />
                              </div>
                            )}
                          </td>
                          <td>{actions(row)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!catalog && (pageNo > 1 || bundle?.hasMore) && (
          <div className="between">
            <button
              type="button"
              className="secondary"
              disabled={pageNo <= 1}
              onClick={() => setPageNo((n) => n - 1)}
            >
              {t("Previous", "Iliyopita")}
            </button>
            <span>
              {t("Page", "Ukurasa")} {pageNo}
            </span>
            <button
              type="button"
              className="secondary"
              disabled={!bundle?.hasMore}
              onClick={() => setPageNo((n) => n + 1)}
            >
              {t("Next", "Inayofuata")}
            </button>
          </div>
        )}
      </section>
      {task && bundle && (
        <RecordDialog
          p={p}
          task={task}
          tab={["book", "issue", "deliver"].includes(task.type) ? "movements" : tab}
          data={bundle}
          close={() => setTask(undefined)}
          done={() => {
            setTask(undefined);
            if (["book", "issue", "deliver"].includes(task.type)) switchTab("movements");
            else setPageNo(1);
            void p.reload();
          }}
        />
      )}
    </div>
  );
}

function RecordDialog({
  p,
  task,
  tab,
  data,
  close,
  done,
}: {
  p: AppProps;
  task: Task;
  tab: Tab;
  data: Bundle;
  close: () => void;
  done: () => void;
}) {
  const { t, me, api, projectId, locale } = p;
  const { type, item } = task;
  const expense = tab === "expenses";
  const funding = tab === "funding";
  const movement = tab === "movements";
  const transfer = tab === "transfers";
  const request = tab === "requests";
  const linked = ["issue", "deliver"].includes(type);
  const purchase = type === "deliver" ? item?.procurement?.selectedQuote : undefined;
  const creating = linked || ["new", "book", "edit", "revise", "return", "correct"].includes(type);
  const paying = expense && type === "post";
  const checkImpact = expense && ["approve", "reject", "post"].includes(type);
  const sites = p.sites.filter((s) => s.projectId === projectId);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [impact, setImpact] = useState<Impact>();
  const [kind, setKind] = useState(
    type === "return" ? "RETURN" : type === "correct" ? "ADJUSTMENT" : type === "issue" ? "ISSUE" : "RECEIPT",
  );
  const [location, setLocation] = useState(item?.siteId || sites[0]?.id || "");
  const [sku, setSku] = useState(item?.materialId || data.materials[0]?.id || "");
  const [key, setKey] = useState<string>();
  const [locked, setLocked] = useState(false);
  const [cached, setCached] = useState<{ site: string; file: File; id: string }>();
  const submitting = useRef(false);
  const isCount = movement && kind === "ADJUSTMENT";
  const needsEvidence =
    paying ||
    (creating && type !== "edit" && (expense || funding || (movement && (kind === "RECEIPT" || isCount))));
  const lines = data.lines.filter((l) => !l.siteId || l.siteId === location);
  const mat = data.materials.find((m) => m.id === sku);
  const inTZS = (value: string) => money(value, locale);
  const packages = data.work.filter((w) => !w.siteId || w.siteId === location);
  const actionText = creating
    ? request
      ? t("Submit request", "Wasilisha ombi")
      : type === "edit" || tab === "materials" || tab === "suppliers"
        ? t("Save", "Hifadhi")
        : t("Save draft", "Hifadhi rasimu")
    : type === "threshold"
      ? t("Save", "Hifadhi")
      : task.label;
  const block =
    creating &&
    (expense && !lines.length
      ? t(
          "Approve a budget with a line for this site first.",
          "Idhinisha bajeti yenye fungu la eneo hili kwanza.",
        )
      : transfer && sites.length < 2
        ? t(
            "You need access to two sites in this project.",
            "Unahitaji ruhusa ya maeneo mawili ya mradi huu.",
          )
        : (movement || transfer || request) && !data.materials.length
          ? t("Add the material to the catalogue first.", "Ongeza kifaa kwenye orodha kwanza.")
          : movement && kind === "RECEIPT" && !data.suppliers.length
            ? t("Add a supplier first.", "Ongeza msambazaji kwanza.")
            : request && !packages.length
              ? t(
                  "Choose a site with an approved work package.",
                  "Chagua eneo lenye kifurushi cha kazi kilichoidhinishwa.",
                )
              : "");
  useEffect(() => {
    if (!checkImpact || !item) return;
    let live = true;
    void api<Impact>("/expenses/" + item.id + "/impact")
      .then((result) => {
        if (live) setImpact(result);
      })
      .catch((err) => {
        if (live) setProblem(describe(err, t));
      });
    return () => {
      live = false;
    };
  }, [api, t, item, checkImpact]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    const form = new FormData(e.currentTarget);
    const fields: Record<string, unknown> = {};
    for (const [field, v] of form.entries()) if (typeof v === "string" && v.trim()) fields[field] = v.trim();
    const requestKey = key ?? crypto.randomUUID();
    setKey(requestKey);
    setBusy(true);
    setProblem("");
    try {
      if (needsEvidence) {
        const file = form.get("file");
        if (!(file instanceof File) || !file.size) throw new Error(t("Choose a file.", "Chagua faili."));
        let fileId = cached?.file === file && cached.site === location ? cached.id : undefined;
        if (!fileId) {
          const upload = {
            projectId,
            kind: movement ? "MOVEMENT" : expense ? "EXPENSE" : "FUNDING",
            ...(!funding && { siteId: location }),
          };
          fileId = (await p.upload(file, upload)).id as string;
          setCached({ file, site: location, id: fileId });
        }
        fields[paying ? "proofId" : "evidenceId"] = fileId;
      }
      let path = pathFor[tab];
      let method = "POST";
      if (type === "procure") {
        path = "/procurement";
        Object.assign(fields, { materialRequestId: item?.id, expectedVersion: item?.version });
      } else if (type === "threshold") {
        path = "/inventory/threshold";
        method = "PATCH";
        Object.assign(fields, {
          projectId,
          siteId: location,
          materialId: sku,
          expectedVersion: item?.version ?? 0,
        });
      } else if (creating) {
        if (request) Object.assign(fields, { projectId, materialId: sku, siteId: location });
        if (linked) fields.materialRequestId = item?.id;
        if (expense || funding) {
          if (type !== "edit")
            Object.assign(fields, { projectId, currency: "TZS", ...(expense && { siteId: location }) });
          if (item && !linked) {
            path += "/" + item.id + (type === "revise" ? "/revise" : "");
            fields.expectedVersion = item.version;
            if (type === "edit") method = "PATCH";
          }
        }
        if (movement) {
          Object.assign(fields, { kind, projectId, materialId: sku, siteId: location });
          if (type === "issue")
            Object.assign(fields, { workPackageId: item?.workPackageId, quantity: item?.quantity });
          if (type === "return") fields.issueId = item?.id;
          if (type === "correct") fields.correctionOfId = item?.id;
        }
        if (transfer) Object.assign(fields, { projectId, materialId: sku, sourceSiteId: location });
      } else {
        path += "/" + item?.id + "/" + type;
        fields.expectedVersion = item?.version;
      }
      await api(path, method, fields, requestKey);
      p.notify(t("Saved successfully.", "Imehifadhiwa."));
      done();
    } catch (error) {
      // An interrupted response can hide a successful write. Keep its key and
      // fields until the same request succeeds or returns a definite error.
      const unknown = error instanceof ApiError && (error.status === 0 || error.status >= 500);
      setLocked(unknown);
      if (!unknown) setKey(undefined);
      setProblem(describe(error, t));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  function input(
    name: string,
    title: string,
    value?: string,
    format: "text" | "number" | "count" | "date" | "note" = "text",
  ) {
    const numeric = format === "number" || format === "count";
    const step = format === "count" ? "0.001" : "0.01";
    return (
      <label>
        {title}
        <input
          type={numeric ? "number" : format === "date" ? "date" : "text"}
          required
          name={name}
          defaultValue={value}
          minLength={format === "note" ? 3 : 1}
          maxLength={format === "note" ? 1000 : 160}
          min={numeric ? (name === "counted" || name === "threshold" ? "0" : step) : undefined}
          step={numeric ? step : undefined}
        />
      </label>
    );
  }
  const siteField = (
    <label>
      {transfer ? t("From site", "Kutoka eneo") : t("Site", "Eneo")}
      <select required value={location} onChange={(e) => setLocation(e.target.value)} disabled={!!item}>
        {sites.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </label>
  );
  const materialField = (
    <label>
      {t("Material", "Kifaa")}
      <select required value={sku} onChange={(e) => setSku(e.target.value)} disabled={!!item}>
        {data.materials.map((m) => (
          <option key={m.id} value={m.id}>
            {m.sku} · {m.name} ({m.unit})
          </option>
        ))}
      </select>
    </label>
  );
  const reason = input("reason", t("Reason", "Sababu"), undefined, "note");
  const date = input(
    "date",
    t("Date", "Tarehe"),
    item?.date && expense ? item.date.slice(0, 10) : today(),
    "date",
  );
  const count = input(
    "quantity",
    t("Quantity", "Kiasi") + " (" + (mat?.unit || "—") + ")",
    undefined,
    "count",
  );
  const lockedProps = { inert: busy || locked };
  return (
    <Modal
      title={task.label}
      onClose={() => {
        if (!busy) close();
      }}
      wide
    >
      <form className="stack" onSubmit={save}>
        {item && (
          <div className="panel stack compact">
            <strong>
              {expense && !linked
                ? item.payee
                : funding
                  ? item.source
                  : itemName(data.materials, item.materialId)}
              {" · "}
              {(expense && !linked) || funding
                ? inTZS(item.amount)
                : (item.quantity ?? item.onHand) + " " + (mat?.unit ?? "")}
            </strong>
            {(linked || request) && (
              <span>
                {item.workDescription} · {sites.find((s) => s.id === item.siteId)?.name} ·{" "}
                {item.id.slice(0, 8)}
              </span>
            )}
            {expense && !linked && (
              <div className="small">
                {item.lineCode} · {item.category} · {item.description}
              </div>
            )}
            {item.reason && <span>{item.reason}</span>}
            {item.approval && <span>{item.approval.reason}</span>}
            {item.approval?.cashOverride && (
              <span>
                {t("Cash exception", "Ruhusa maalum ya fedha")} · {item.approval.cashOverride}
              </span>
            )}
            {item.approval?.budgetOverride && (
              <span>
                {t("Budget override", "Ruhusa ya kupita bajeti")} · {item.approval.budgetOverride}
              </span>
            )}
            {item.evidenceId && (
              <a href={"/api/v1/attachments/" + item.evidenceId + "/download"} className="link">
                {t("Review evidence", "Kagua ushahidi")}
              </a>
            )}
            {item.receipt && (
              <a href={"/api/v1/attachments/" + item.receipt.evidenceId + "/download"} className="link">
                {t("Delivery evidence", "Ushahidi wa mapokezi")} · {item.receipt.reference}
              </a>
            )}
          </div>
        )}
        {checkImpact &&
          (!impact && !problem ? (
            <p role="status">{t("Checking balances…", "Inakagua salio…")}</p>
          ) : (
            impact && (
              <div className="stack compact">
                <strong>{t("After this expense", "Baada ya matumizi haya")}</strong>
                <div>
                  {t("Line remaining", "Salio la fungu")} · {inTZS(impact.lineAfter)}
                </div>
                <div>
                  {t("Available to commit", "Bajeti huru")} · {inTZS(impact.availableAfter)}
                </div>
                <div>
                  {t("Projected cash", "Makadirio ya fedha")} · {inTZS(impact.cashAfter)}
                </div>
                {impact.insufficientCash && (
                  <span className="badge warn">
                    {t(
                      "Cash shortfall. Funding or an owner exception is required to pay.",
                      "Fedha hazitoshi. Pokea fedha au pata ruhusa ya mmiliki ili kulipa.",
                    )}
                  </span>
                )}
                {impact.overBudget && (
                  <span className="badge warn">
                    {t(
                      "Over budget. An owner or admin must record an override.",
                      "Bajeti haitoshi. Mmiliki au msimamizi lazima aidhinishe tofauti.",
                    )}
                  </span>
                )}
              </div>
            )
          ))}
        <div className="form-grid" {...lockedProps}>
          {request && creating && (
            <>
              {siteField}
              {materialField}
              <label>
                {t("Work package", "Kifurushi cha kazi")}
                <select key={location} required name="workPackageId">
                  {packages.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.description}
                    </option>
                  ))}
                </select>
              </label>
              {count}
              {reason}
            </>
          )}
          {creating && (expense || funding) && (
            <>
              {expense ? (
                <>
                  {siteField}
                  <label>
                    {t("Budget line", "Fungu la bajeti")}
                    <select key={location} required name="budgetLineId" defaultValue={item?.budgetLineId}>
                      {lines.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.code} · {l.category}
                        </option>
                      ))}
                    </select>
                  </label>
                  {input("payee", t("Payee", "Mlipwaji"), item?.payee)}
                  {input(
                    "description",
                    t("Description", "Maelezo"),
                    linked ? item?.reason : item?.description,
                    "note",
                  )}
                </>
              ) : (
                <>
                  {input("source", t("Source of funds", "Chanzo cha fedha"))}
                  {input("reference", t("Receipt reference", "Rejea ya risiti"))}
                </>
              )}
              {input("amount", t("Amount (TZS)", "Kiasi (TZS)"), item?.amount, "number")}
              {date}
            </>
          )}
          {type === "approve" &&
            expense &&
            impact?.overBudget &&
            ["OWNER", "COMPANY_ADMIN"].includes(me.role) &&
            input(
              "budgetOverride",
              t("Why exceed the budget?", "Kwa nini kuzidi bajeti?"),
              undefined,
              "note",
            )}
          {type === "approve" && expense && impact?.insufficientCash && me.role === "OWNER" && (
            <label>
              {t("Financing exception (optional)", "Ruhusa ya mkopo (si lazima)")}
              <input name="cashOverride" minLength={3} maxLength={1000} />
            </label>
          )}
          {paying && (
            <>
              {input("reference", t("Payment reference", "Rejea ya malipo"))}
              {input("method", t("Payment method", "Njia ya malipo"))}
            </>
          )}
          {["approve", "reject", "reverse"].includes(type) && reason}
          {type === "cancel" && movement && reason}
          {tab === "materials" && (
            <>
              {input("sku", t("Material code", "Msimbo wa kifaa"))}
              {input("name", t("Material name", "Jina la kifaa"))}
              {input("category", t("Category", "Kundi"))}
              {input("unit", t("Base unit", "Kipimo cha msingi"))}
            </>
          )}
          {tab === "suppliers" && (
            <>
              {input("name", t("Supplier name", "Jina la msambazaji"))}
              {input("contact", t("Contact details", "Mawasiliano"))}
            </>
          )}
          {type === "threshold" && (
            <>
              {siteField}
              {materialField}
              {input(
                "threshold",
                t("Low stock at or below", "Tahadhari ikifikia au kushuka chini ya"),
                item?.threshold,
                "count",
              )}
              {!item && (
                <p className="small muted">
                  {t(
                    "For a new balance only. Edit existing alerts from the on-hand table.",
                    "Kwa salio jipya tu. Hariri tahadhari zilizopo kwenye jedwali la salio.",
                  )}
                </p>
              )}
            </>
          )}
          {movement && creating && (
            <>
              {!item && (
                <label>
                  {t("Movement", "Muamala")}
                  <select value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="RECEIPT">{t("Receive", "Pokea")}</option>
                    <option value="ADJUSTMENT">{t("Physical count", "Hesabu halisi")}</option>
                  </select>
                </label>
              )}
              {siteField}
              {materialField}
              {date}
              {isCount
                ? input(
                    "counted",
                    t("Physical quantity", "Idadi halisi") + " (" + (mat?.unit || "—") + ")",
                    undefined,
                    "count",
                  )
                : type !== "issue" && !purchase && count}
              {kind === "RECEIPT" ? (
                <>
                  {purchase ? (
                    <>
                      <input type="hidden" name="supplierId" value={purchase.supplierId} />
                      <input type="hidden" name="quantity" value={purchase.quantity} />
                      <input type="hidden" name="unitCost" value={purchase.unitCost} />
                      <p className="full">
                        {item?.procurement?.order?.reference} · {purchase.supplier.name} · {purchase.quantity}{" "}
                        {mat?.unit} × {inTZS(purchase.unitCost)}
                      </p>
                    </>
                  ) : (
                    <label>
                      {t("Supplier", "Msambazaji")}
                      <select required name="supplierId">
                        {data.suppliers.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {input("reference", t("Delivery reference", "Rejea ya mzigo"))}
                  {!purchase &&
                    input("unitCost", t("Unit cost (TZS)", "Bei kwa kipimo (TZS)"), undefined, "number")}
                </>
              ) : (
                reason
              )}
              {kind === "ISSUE" && (
                <>
                  <p className="small muted">
                    {t(
                      "The approved quantity and work package are fixed.",
                      "Kiasi na kifurushi vilivyoidhinishwa havibadiliki.",
                    )}
                  </p>
                  {input("recipient", t("Recipient", "Mpokeaji"))}
                </>
              )}
            </>
          )}
          {transfer && creating && (
            <>
              {siteField}
              <label>
                {t("To site", "Kwenda eneo")}
                <select required name="destinationSiteId">
                  {sites
                    .filter((s) => s.id !== location)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                </select>
              </label>
              {materialField}
              {count}
              {reason}
            </>
          )}
          {needsEvidence && (
            <label className="full">
              {paying ? t("Proof of payment", "Uthibitisho wa malipo") : t("Evidence", "Ushahidi")} · JPG,
              PNG, PDF ≤ 10 MB
              <input name="file" type="file" accept="image/jpeg,image/png,application/pdf" required />
            </label>
          )}
        </div>
        {type === "procure" && (
          <p>
            {t(
              "Send the shortage to procurement? Current stock",
              "Tuma ombi la vifaa vinavyopungua? Salio la sasa",
            )}{" "}
            · {item?.onHand} {mat?.unit}
          </p>
        )}
        {purchase && (
          <p>
            {t(
              "Confirm the supplier, quantity and unit cost match the delivery before posting.",
              "Hakikisha msambazaji, kiasi na bei vinafanana na mzigo kabla ya kuthibitisha.",
            )}
          </p>
        )}
        {type === "deliver" && !purchase && (
          <p className="small muted">
            {t(
              "Enter the actual delivery quantity and unit cost. Their product must equal the approved expense.",
              "Weka kiasi kilichopokelewa na bei kwa kipimo. Jumla lazima ilingane na gharama iliyoidhinishwa.",
            )}
          </p>
        )}
        {creating && !["suppliers", "materials", "requests"].includes(tab) && (
          <p className="small muted">
            {t("Drafts leave all balances unchanged.", "Rasimu hazibadili salio.")}
          </p>
        )}
        {type === "reverse" && (
          <p>
            {t(
              "This records a full reversal and preserves the original transaction.",
              "Hii itabatilisha kiasi chote na kuhifadhi muamala wa awali.",
            )}
          </p>
        )}
        {type === "post" && (
          <p>
            {t(
              "Check all details. Posted records are permanent.",
              "Kagua taarifa zote. Rekodi iliyothibitishwa haiwezi kubadilishwa.",
            )}
          </p>
        )}
        {block && (
          <div role="status" className="error">
            {block}
          </div>
        )}
        {problem && (
          <div role="alert" className="error">
            {problem}
          </div>
        )}
        <div className="actions">
          <button type="button" disabled={busy} className="secondary" onClick={close}>
            {t("Close", "Funga")}
          </button>
          <button
            type="submit"
            disabled={busy || !!block || (checkImpact && !impact)}
            className={["reverse", "reject", "cancel"].includes(type) ? "danger" : "primary"}
          >
            <Check size={16} />
            {busy ? t("Saving…", "Inahifadhi…") : locked ? t("Retry", "Jaribu tena") : actionText}
          </button>
        </div>
      </form>
    </Modal>
  );
}
