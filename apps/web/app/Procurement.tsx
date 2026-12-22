"use client";
import { useEffect, useState, type FormEvent } from "react";
import { money, Modal, Status, dateLabel, type AppProps } from "./shared";
import { ApiError } from "./client";

type Supplier = { id: string; name: string; contact: string };
type Quote = {
  id: string;
  reference: string;
  quantity: string;
  unitCost: string;
  amount: string;
  evidenceId: string;
  supplier: { name: string };
};
type Purchase = {
  id: string;
  status: string;
  version: number;
  site: string;
  siteId: string;
  reason: string;
  material: { name: string; unit: string; sku: string };
  shortage: string;
  requested: string;
  quotes: Quote[];
  selectedQuoteId?: string;
  budgetLineId?: string;
  decisionNote?: string;
  checkNote?: string;
  order?: { reference: string; deliveryDate: string };
  payment?: string;
};
type Board = {
  counts: Record<string, number>;
  quotations: number;
  requests: Purchase[];
  lines: { id: string; siteId: string | null; available: string; category: string; code: string }[];
};
type Action = "quotes" | "order" | "verify" | "approve" | "return" | "supplier";
const states = ["REQUESTED", "QUOTED", "VERIFIED", "APPROVED", "ORDERED", "DELIVERED"];

export function ProcurementDashboard(p: AppProps) {
  return <BoardView key={p.projectId} p={p} dashboard />;
}
export default function Procurement(p: AppProps) {
  return <BoardView key={p.projectId} p={p} dashboard={false} />;
}
function BoardView({ p, dashboard }: { p: AppProps; dashboard: boolean }) {
  const { api, projectId, t, locale, me, version } = p;
  const officer = me.role === "PROCUREMENT_OFFICER";
  const accounts = me.role === "ACCOUNTANT";
  const owner = ["OWNER", "COMPANY_ADMIN"].includes(me.role);
  const active = p.projects.some((pr) => pr.id === projectId && pr.status === "ACTIVE");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [data, setData] = useState<Board>();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [task, setTask] = useState<{ action: Action; row?: Purchase }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const labels: Record<Action, string> = {
    supplier: t("Add supplier", "Ongeza msambazaji"),
    quotes: t("Add quotation", "Weka bei ya msambazaji"),
    order: t("Create order", "Unda agizo"),
    verify: t("Verify budget", "Hakiki bajeti"),
    approve: t("Approve purchase", "Idhinisha ununuzi"),
    return: t("Return for quotes", "Rudisha kwa bei mpya"),
  };
  const filters = [
    t("Requested", "Imeombwa"),
    t("Quoted", "Bei imewasilishwa"),
    t("Verified", "Imehakikiwa"),
    t("Approved", "Imeidhinishwa"),
    t("Ordered", "Imeagizwa"),
    t("Delivered", "Imepokelewa"),
  ];
  const pageSize = dashboard ? 5 : 15;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload after a write or a manual retry
  useEffect(() => {
    let live = true;
    if (!projectId) return;
    setData(undefined);
    setError("");
    async function load() {
      const query = new URLSearchParams({ projectId, page: String(page), pageSize: String(pageSize) });
      if (status) query.set("status", status);
      const board = await api<Board>("/procurement?" + query);
      const vendors: Supplier[] = [];
      if (officer && !dashboard) {
        for (let n = 1; ; n++) {
          const batch = await api<Supplier[]>("/suppliers?pageSize=100&page=" + n);
          if (!live) return;
          vendors.push(...batch);
          if (batch.length < 100) break;
        }
      }
      if (live) {
        setSuppliers(vendors);
        setData(board);
      }
    }
    void load().catch(() => {
      if (live) setError(t("Cannot load purchases.", "Imeshindikana kupata manunuzi."));
    });
    return () => {
      live = false;
    };
  }, [api, projectId, page, pageSize, status, version, refresh, officer, dashboard, t]);
  function open(action: Action, row?: Purchase) {
    setProblem("");
    setTask({ action, row });
  }
  const row = task?.row;
  const action = task?.action;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!action || busy) return;
    setBusy(true);
    setProblem("");
    const form = new FormData(e.currentTarget);
    const file = form.get("file");
    form.delete("file");
    const body: Record<string, unknown> = Object.fromEntries(form);
    try {
      if (row) body.expectedVersion = row.version;
      if (file instanceof File && row)
        body.evidenceId = (await p.upload(file, { projectId, siteId: row.siteId, kind: "QUOTE" })).id;
      await api(
        row ? "/procurement/" + row.id + "/" + action : "/suppliers",
        "POST",
        body,
        crypto.randomUUID(),
      );
      setTask(undefined);
      setStatus("");
      setPage(1);
      setRefresh((r) => r + 1);
      p.notify(t("Saved successfully.", "Imehifadhiwa."));
      void p.reload();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      setProblem(
        code === "OVER_BUDGET"
          ? t(
              "Insufficient budget. Select another quote or request a revision.",
              "Bajeti haitoshi. Chagua bei nyingine au omba marekebisho.",
            )
          : code === "QUOTE_BELOW_SHORTAGE"
            ? t("The quantity must cover the shortage.", "Kiasi lazima kitosheleze upungufu.")
            : code === "STALE_VERSION"
              ? t("The request changed. Reload before retrying.", "Ombi limebadilika. Pakia upya.")
              : t(
                  "Could not save. Check the details, reference and permissions.",
                  "Haikuhifadhiwa. Kagua taarifa, rejea na ruhusa.",
                ),
      );
    } finally {
      setBusy(false);
    }
  }
  if (!projectId)
    return <div className="panel">{t("Select an assigned project.", "Chagua mradi uliopewa.")}</div>;
  if (error)
    return (
      <div role="alert" className="panel">
        {error}{" "}
        <button className="link" type="button" onClick={() => setRefresh((r) => r + 1)}>
          {t("Retry", "Jaribu tena")}
        </button>
      </div>
    );
  if (!data) return <p role="status">{t("Loading purchases…", "Inapakia manunuzi…")}</p>;
  const count = (key: string) => data.counts[key] ?? 0;
  const total = Object.values(data.counts).reduce((sum, n) => sum + n, 0);
  const awaiting = count("ORDERED");
  const metrics = [
    [t("Material requests", "Maombi ya vifaa"), total],
    [t("Supplier quotations", "Bei za wasambazaji"), data.quotations],
    [t("Pending purchases", "Manunuzi yanayosubiri"), total - awaiting - count("DELIVERED")],
    [t("Purchase orders", "Maagizo"), awaiting + count("DELIVERED")],
    [t("Awaiting delivery", "Yanasubiri mzigo"), awaiting],
    [t("Delivered", "Yamepokelewa"), count("DELIVERED")],
  ];
  const label = (quote: Quote) =>
    quote.reference +
    " · " +
    quote.supplier.name +
    " · " +
    quote.quantity +
    " × " +
    money(quote.unitCost, locale) +
    " = " +
    money(quote.amount, locale);
  const lines = data.lines.filter((l) => !l.siteId || l.siteId === row?.siteId);
  return (
    <div className="stack">
      <div className="between">
        <h2>
          {dashboard ? t("Procurement overview", "Muhtasari wa manunuzi") : t("Procurement", "Manunuzi")}
        </h2>
        {dashboard ? (
          <button type="button" className="primary" onClick={() => p.go("procurement")}>
            {t("Manage purchases", "Simamia manunuzi")}
          </button>
        ) : (
          officer && (
            <button type="button" className="primary" onClick={() => open("supplier")}>
              {labels.supplier}
            </button>
          )
        )}
      </div>
      <div className="row">
        {metrics.map(([title, value]) => (
          <div key={title} className="panel stack compact" style={{ flex: "1 1 145px" }}>
            <span className="small muted">{title}</span>
            <h2>{value}</h2>
          </div>
        ))}
      </div>
      {officer && !dashboard && (
        <details className="panel">
          <summary>
            {t("Suppliers", "Wasambazaji")} · {suppliers.length}
          </summary>
          {suppliers.map((s) => (
            <p key={s.id}>
              {s.name} · {s.contact}
            </p>
          ))}
        </details>
      )}
      <section className="panel stack">
        <div className="between">
          <h3>{t("Purchase requests", "Maombi ya ununuzi")}</h3>
          <select
            aria-label={t("Status", "Hali")}
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="">{t("All stages", "Hatua zote")}</option>
            {states.map((s, i) => (
              <option key={s} value={s}>
                {filters[i]} ({count(s)})
              </option>
            ))}
          </select>
        </div>
        {!data.requests.length ? (
          <p className="muted">
            {t(
              "No requests here. Storekeepers send approved shortages from Inventory.",
              "Hakuna maombi hapa. Watunza ghala hutuma maombi ya vifaa vilivyopungua kutoka Ghala.",
            )}
          </p>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead>
                <tr>
                  <th>{t("Material · site", "Kifaa · eneo")}</th>
                  <th>{t("Status", "Hali")}</th>
                  <th>{t("Quotation / order", "Bei / agizo")}</th>
                  <th>{t("Next action", "Hatua inayofuata")}</th>
                </tr>
              </thead>
              <tbody>
                {data.requests.map((r) => {
                  const choice = (a: Action) => (
                    <button type="button" className="secondary" onClick={() => open(a, r)}>
                      {labels[a]}
                    </button>
                  );
                  const line = data.lines.find((l) => l.id === r.budgetLineId);
                  return (
                    <tr key={r.id}>
                      <td>
                        <strong>
                          {r.material.name} · {r.site}
                        </strong>
                        <div>
                          {t("Shortage", "Upungufu")} · {r.shortage} / {r.requested} {r.material.unit}
                        </div>
                        <div className="small muted">{r.reason}</div>
                      </td>
                      <td>
                        <Status value={r.status} t={t} />
                        {r.payment && (
                          <div>
                            <Status value={r.payment} t={t} />
                          </div>
                        )}
                      </td>
                      <td>
                        {r.order && (
                          <strong>
                            {r.order.reference} · {dateLabel(r.order.deliveryDate, locale)}
                          </strong>
                        )}
                        {r.quotes.map((q) => (
                          <div key={q.id}>
                            {q.id === r.selectedQuoteId ? "✓ " : ""}
                            <a className="link" href={"/api/v1/attachments/" + q.evidenceId + "/download"}>
                              {label(q)}
                            </a>
                          </div>
                        ))}
                        {line && (
                          <div>
                            {line.code} · {line.category}
                          </div>
                        )}
                        {r.checkNote && (
                          <div className="small">
                            {t("Review", "Uhakiki")} · {r.checkNote}
                          </div>
                        )}
                        {r.decisionNote && (
                          <div className="small">
                            {t("Decision", "Uamuzi")} · {r.decisionNote}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="stack compact">
                          {active && !dashboard && (
                            <>
                              {officer && ["REQUESTED", "QUOTED"].includes(r.status) && choice("quotes")}
                              {accounts && ["QUOTED", "VERIFIED"].includes(r.status) && choice("verify")}
                              {owner && r.status === "VERIFIED" && (
                                <>
                                  {choice("approve")}
                                  {choice("return")}
                                </>
                              )}
                              {officer && r.status === "APPROVED" && choice("order")}
                              {accounts && r.status === "DELIVERED" && r.payment === "APPROVED" && (
                                <button
                                  type="button"
                                  className="link"
                                  onClick={() => p.go("finance/expenses")}
                                >
                                  {t("Record payment", "Rekodi malipo")}
                                </button>
                              )}
                              {me.role === "STOREKEEPER" && r.status === "ORDERED" && (
                                <button
                                  type="button"
                                  className="link"
                                  onClick={() => p.go("inventory/requests")}
                                >
                                  {t("Receive purchase", "Pokea ununuzi")}
                                </button>
                              )}
                            </>
                          )}
                          <span className="muted small">
                            {
                              [
                                t("Get supplier quotes", "Pata bei"),
                                t("Budget review", "Uhakiki wa bajeti"),
                                t("Owner decision", "Uamuzi wa mmiliki"),
                                t("Issue PO", "Toa agizo"),
                                t("Receive goods", "Pokea mzigo"),
                                t("Received", "Imepokelewa"),
                              ][states.indexOf(r.status)]
                            }
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="between">
          <button className="secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            {t("Previous", "Iliyopita")}
          </button>
          {page}
          <button
            className="secondary"
            type="button"
            disabled={page * pageSize >= (status ? count(status) : total)}
            onClick={() => setPage(page + 1)}
          >
            {t("Next", "Inayofuata")}
          </button>
        </div>
      </section>
      {action && (
        <Modal
          title={labels[action]}
          onClose={() => {
            if (!busy) setTask(undefined);
          }}
        >
          <form className="stack" onSubmit={submit}>
            {row && (
              <div className="panel">
                <strong>
                  {row.material.name} · {row.site} · {row.shortage} {row.material.unit}
                </strong>
                {row.quotes
                  .filter((q) => q.id === row.selectedQuoteId)
                  .map((q) => (
                    <div key={q.id}>{label(q)}</div>
                  ))}
              </div>
            )}
            {action === "supplier" && (
              <>
                <label>
                  {t("Supplier name", "Jina la msambazaji")}
                  <input name="name" required maxLength={160} />
                </label>
                <label>
                  {t("Contact details", "Mawasiliano")}
                  <input name="contact" required maxLength={160} />
                </label>
              </>
            )}
            {action === "quotes" && (
              <>
                <label>
                  {t("Supplier", "Msambazaji")}
                  <select required name="supplierId">
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
                {!suppliers.length && <p>{t("Add a supplier first.", "Ongeza msambazaji kwanza.")}</p>}
                <label>
                  {t("Quotation reference", "Rejea ya bei")}
                  <input name="reference" required maxLength={160} />
                </label>
                <label>
                  {t("Quantity", "Kiasi")}
                  <input
                    name="quantity"
                    type="number"
                    step="0.001"
                    min={row?.shortage}
                    defaultValue={row?.shortage}
                    required
                  />
                </label>
                <label>
                  {t("Unit cost (TZS)", "Bei kwa kipimo (TZS)")}
                  <input name="unitCost" type="number" step="0.01" min="0.01" required />
                </label>
                <label>
                  {t("Quotation file", "Faili la bei")} · PDF, PNG, JPG
                  <input type="file" required name="file" accept="application/pdf,image/jpeg,image/png" />
                </label>
              </>
            )}
            {action === "order" && (
              <>
                <label>
                  {t("PO number", "Namba ya agizo")}
                  <input name="reference" required maxLength={160} />
                </label>
                <label>
                  {t("Expected delivery", "Tarehe ya kupokea")}
                  <input type="date" name="deliveryDate" required />
                </label>
              </>
            )}
            {action === "verify" && (
              <>
                <label>
                  {t("Quotation", "Bei")}
                  <select name="quoteId" required defaultValue={row?.selectedQuoteId ?? undefined}>
                    {row?.quotes.map((q) => (
                      <option key={q.id} value={q.id}>
                        {label(q)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Budget line and available amount", "Fungu la bajeti na salio")}
                  <select name="budgetLineId" required defaultValue={row?.budgetLineId ?? undefined}>
                    {lines.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} · {l.category} · {money(l.available, locale)}
                      </option>
                    ))}
                  </select>
                </label>
                {!lines.length && (
                  <p>
                    {t(
                      "No approved budget line for this site.",
                      "Hakuna fungu la bajeti lililoidhinishwa kwa eneo hili.",
                    )}
                  </p>
                )}
              </>
            )}
            {["verify", "approve", "return"].includes(action) && (
              <label>
                {t("Reason", "Sababu")}
                <textarea required minLength={3} maxLength={1000} name="reason" />
              </label>
            )}
            {problem && <p role="alert">{problem}</p>}
            <button className="primary" type="submit" disabled={busy}>
              {busy ? t("Saving…", "Inahifadhi…") : labels[action]}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
