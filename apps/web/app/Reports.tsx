"use client";

import { Download, FileText, Sheet } from "lucide-react";
import { useState, useEffect } from "react";
import { type AppProps, dateLabel, today } from "./shared";

type Cell = string | number | null;
type Preview = { columns: string[]; rows: Cell[][]; totals?: Cell[] };

export default function Reports({ projectId, projects, api, version, locale, t, me }: AppProps) {
  const allow = (area: string) => !me.disabledActions?.includes(area);
  const finance =
    allow("FINANCE") && ["OWNER", "COMPANY_ADMIN", "PROJECT_MANAGER", "ACCOUNTANT"].includes(me.role);
  const options = [
    ["summary", t("Project summary", "Muhtasari wa mradi")],
    ...(finance
      ? [
          ["budget", t("Budget and commitments", "Bajeti na malipo yanayosubiri")],
          ["finance", t("Financial ledger", "Daftari la fedha")],
        ]
      : []),
    ...(["OWNER", "COMPANY_ADMIN", "STOREKEEPER", "ACCOUNTANT", "PROCUREMENT_OFFICER"].includes(me.role) &&
    allow("PROCUREMENT")
      ? [["procurement", t("Procurement", "Manunuzi")]]
      : []),
    ...(!["SUPERVISOR", "PROCUREMENT_OFFICER"].includes(me.role) && allow("INVENTORY")
      ? [
          ["inventory", t("Inventory balances", "Salio la vifaa")],
          ["movements", t("Stock movements", "Mienendo ya vifaa")],
        ]
      : []),
    ...(allow("PROGRESS") && !["ACCOUNTANT", "STOREKEEPER", "PROCUREMENT_OFFICER"].includes(me.role)
      ? [
          ["work", t("Work package progress", "Maendeleo ya vifurushi vya kazi")],
          ["progress", t("Approved daily reports", "Ripoti za kila siku zilizoidhinishwa")],
        ]
      : []),
    ...(["OWNER", "COMPANY_ADMIN"].includes(me.role)
      ? [
          ["employees", t("Employee activity", "Shughuli za wafanyakazi")],
          ["completion", t("Project completion", "Kukamilika kwa mradi")],
          ["audit", t("Audit trail", "Historia ya ukaguzi")],
        ]
      : []),
  ];
  const [type, setType] = useState(() => {
    const route = typeof window !== "undefined" ? window.location.pathname.split("/")[3] : "";
    return options.find(([id]) => id === route)?.[0] ?? "summary";
  });
  const [range, setRange] = useState({ from: "", to: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Preview>();
  const project = projects.find((p) => p.id === projectId);
  const dates = ["finance", "progress", "audit", "movements", "employees", "procurement"].includes(type);
  const query = new URLSearchParams({ projectId, lang: locale });
  if (dates && range.from) query.set("from", range.from);
  if (dates && range.to) query.set("to", range.to);
  const optionsKey = query.toString();
  const endpoint = "/reports/" + type;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision counter triggers an explicit server refresh after writes
  useEffect(() => {
    let current = true;
    setResult(undefined);
    setError("");
    setPage(1);
    if (dates && range.from && range.to && range.from > range.to) {
      setError(t("The end date must follow the start.", "Tarehe ya mwisho lazima ifuate ya mwanzo."));
      return;
    }
    api<Preview>(endpoint + "?" + optionsKey)
      .then((response) => {
        if (current) setResult(response);
      })
      .catch((reason) => {
        if (current) setError(reason.message);
      });
    return () => {
      current = false;
    };
  }, [optionsKey, endpoint, version, api, t, dates, range]);
  async function download(format: "pdf" | "xlsx") {
    if (busy || !result) return;
    setBusy(true);
    setError("");
    try {
      const data = await api<Blob>(endpoint + "/export?" + optionsKey + "&format=" + format, "POST", {});
      const link = document.createElement("a");
      const url = URL.createObjectURL(data);
      link.href = url;
      link.download = ["JengaPro", project?.code, type, today()].join("-") + "." + format;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const cellText = (value: Cell) => {
    if (value == null || value === "") return "—";
    if (typeof value === "string" && /^\d{4}-\d\d-\d\d(?:T.+)?$/.test(value)) return dateLabel(value, locale);
    if (typeof value === "number" || /^-?\d+\.\d+$/.test(value)) {
      return new Intl.NumberFormat(locale + "-TZ", { maximumFractionDigits: 3 }).format(value as number);
    }
    return value;
  };
  const pageSize = 25;
  return (
    <>
      <section className="panel">
        <div className="row report-filters">
          <label>
            {t("Report type", "Aina ya ripoti")}
            <select value={type} onChange={(e) => setType(e.target.value)} disabled={busy}>
              {options.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {dates && (
            <>
              <label>
                {t("From", "Kuanzia")}
                <input
                  type="date"
                  value={range.from}
                  disabled={busy}
                  onChange={(e) => setRange({ ...range, from: e.target.value })}
                />
              </label>
              <label>
                {t("Through", "Hadi")}
                <input
                  type="date"
                  value={range.to}
                  disabled={busy}
                  onChange={(e) => setRange({ ...range, to: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
      </section>
      <section className="panel stack">
        <div className="between">
          <div>
            <h2 className="row">
              <FileText size={18} />
              {options.find(([id]) => id === type)?.[1]}
            </h2>
            <p className="small muted">
              {project?.name} · {project?.code}
            </p>
          </div>
          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={() => void download("xlsx")}
              disabled={busy || !result}
            >
              <Sheet size={17} /> Excel
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => void download("pdf")}
              disabled={busy || !result}
            >
              <Download size={17} /> PDF
            </button>
          </div>
        </div>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {!result && !error && <p role="status">{t("Preparing report…", "Inaandaa ripoti…")}</p>}
        {result &&
          (result.rows.length ? (
            <>
              <section className="table-wrap" aria-label={t("Report preview", "Hakiki ripoti")}>
                <table>
                  <thead>
                    <tr>
                      {result.columns.map((label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.slice((page - 1) * pageSize, page * pageSize).map((row) => (
                      <tr key={result.rows.indexOf(row)}>
                        {row.map((value, j) => (
                          <td key={result.columns[j]}>{cellText(value)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {!!result.totals?.length && (
                    <tfoot>
                      <tr>
                        {result.totals.map((value, i) => (
                          <td key={result.columns[i]}>{cellText(value)}</td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </section>
              <div className="between">
                <span className="muted small">
                  {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, result.rows.length)} /{" "}
                  {result.rows.length}
                </span>
                {result.rows.length > pageSize && (
                  <div className="row">
                    <button
                      type="button"
                      disabled={page === 1}
                      className="secondary"
                      onClick={() => setPage(page - 1)}
                    >
                      {t("Previous", "Iliyopita")}
                    </button>
                    <button
                      type="button"
                      disabled={page * pageSize >= result.rows.length}
                      className="secondary"
                      onClick={() => setPage(page + 1)}
                    >
                      {t("Next", "Ijayo")}
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <p className="empty">
              {t("No matching records for these filters.", "Hakuna rekodi zinazolingana na vichujio hivi.")}
            </p>
          ))}
      </section>
    </>
  );
}
