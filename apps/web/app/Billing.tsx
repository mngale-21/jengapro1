import { useEffect, useState, type FormEvent } from "react";
import { type AppProps, dateLabel, money, Status, today } from "./shared";

const methods = {
  MPESA: "M-Pesa",
  AIRTEL_MONEY: "Airtel Money",
  MIXX_BY_YAS: "Mixx by Yas",
  BANK_TRANSFER: "Bank transfer",
  CASH: "Cash",
  OTHER: "Other",
};
type Company = {
  id: string;
  name: string;
  plan: string;
  ownerEmail?: string;
  subscriptionStatus: string;
  subscriptionExpiresAt?: string;
};
type Payment = {
  id: string;
  version: number;
  reference: string;
  companyName?: string;
  amount: string;
  method: keyof typeof methods;
  paymentDate: string;
  status: string;
  receiptNumber?: string;
  plan: string;
  durationMonths: number;
  verifiedAt?: string;
  verifiedBy?: string;
  notes?: string;
  reason?: string;
  subscriptionExpiresAt?: string;
};
type Summary = Pick<Company, "plan" | "subscriptionStatus" | "subscriptionExpiresAt"> & {
  remainingDays?: number;
  revenue?: string;
  pending?: number;
  verified?: number;
  rows: Payment[];
  total: number;
};
export function Billing({ me, api, notify, t, locale, go, section, version, confirm, reload }: AppProps) {
  const platform = me.platform;
  const [company, setCompany] = useState<Company>();
  const [data, setData] = useState<Summary>();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const path = platform ? "/platform/payments" : "/subscription";
  // biome-ignore lint/correctness/useExhaustiveDependencies: Workspace refresh increments version after each server-side mutation.
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), pageSize: "12" });
    if (platform && section) params.set("companyId", section);
    if (status) params.set("status", status);
    if (q) params.set("q", q);
    setError("");
    setData(undefined);
    Promise.all([
      api<Summary>(path + "?" + params),
      platform && section
        ? api<Company[]>("/platform/companies?companyId=" + encodeURIComponent(section))
        : [],
    ])
      .then(([result, companies]) => {
        if (active) {
          setData(result);
          setCompany(companies[0]);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [api, platform, section, path, version, status, q, page]);
  async function run(command: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await command();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function record(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    void run(async () => {
      await api(path, "POST", {
        ...values,
        companyId: company?.id,
        durationMonths: Number(values.durationMonths),
      });
      setOpen(false);
      setPage(1);
      setQ("");
      setStatus("");
      notify(
        t(
          "Payment recorded. Verify the transaction before confirming.",
          "Malipo yamehifadhiwa. Hakiki muamala kabla ya kuthibitisha.",
        ),
      );
      await reload();
    });
  }
  const actions = {
    confirm: t("Confirm payment", "Thibitisha malipo"),
    reject: t("Reject", "Kataa"),
    reverse: t("Reverse", "Tengua"),
  };
  function decide(p: Payment, action: keyof typeof actions) {
    void run(async () => {
      const reason =
        action === "confirm"
          ? undefined
          : window.prompt(t("Reason (3–500 characters)", "Sababu (herufi 3–500)"))?.trim();
      if (action !== "confirm" && !reason) return;
      if (
        !(await confirm(
          [
            actions[action] + "?",
            p.companyName,
            money(p.amount, locale),
            p.reference,
            p.plan + " · " + p.durationMonths + " " + t("months", "miezi"),
            reason,
          ]
            .filter(Boolean)
            .join(" · "),
        ))
      )
        return;
      const result = await api<{ deliveryStatus?: string }>(path + "/" + p.id + "/" + action, "POST", {
        expectedVersion: p.version,
        reason,
      });
      if (result.deliveryStatus === "CONFIG_ERROR")
        notify(
          t(
            "Payment verified. Configure email, then reissue the invite under Companies.",
            "Malipo yamethibitishwa. Sanidi barua pepe kisha alika tena kwenye Kampuni.",
          ),
          "error",
        );
      else notify(t("Payment updated.", "Malipo yamesasishwa."));
      await reload();
    });
  }
  const metrics = platform
    ? [
        [t("Verified revenue", "Mapato yaliyothibitishwa"), money(data?.revenue, locale)],
        [t("Pending", "Yanasubiri"), data?.pending],
        [t("Verified", "Yamethibitishwa"), data?.verified],
      ]
    : [
        [t("Plan", "Mpango"), data?.plan],
        [
          t("Expires", "Mwisho"),
          data?.subscriptionExpiresAt ? dateLabel(data.subscriptionExpiresAt, locale) : "—",
        ],
        [t("Days left", "Siku zilizobaki"), data?.remainingDays ?? "—"],
      ];
  return (
    <div className="stack">
      <div className="between">
        <div>
          <h2>{company?.name ?? (platform ? t("Subscription payments", "Malipo ya huduma") : data?.plan)}</h2>
          {company && (
            <small>
              {company.ownerEmail} ·{" "}
              {company.subscriptionExpiresAt && dateLabel(company.subscriptionExpiresAt, locale)}
            </small>
          )}
          {(company || (!platform && data)) && (
            <Status value={company?.subscriptionStatus ?? data?.subscriptionStatus ?? ""} t={t} />
          )}
        </div>
        {platform && (
          <div className="row">
            <button className="secondary" type="button" onClick={() => go("/platform")}>
              {t("Choose company", "Chagua kampuni")}
            </button>
            {company && (
              <button className="primary" type="button" onClick={() => setOpen(!open)}>
                {open ? t("Cancel", "Ghairi") : t("Record payment", "Rekodi malipo")}
              </button>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {open && company && platform && (
        <form className="panel form-grid" onSubmit={record}>
          <label>
            {t("Plan", "Mpango")}
            <input name="plan" required maxLength={50} defaultValue={company.plan} />
          </label>
          <label>
            {t("Amount", "Kiasi")} (TZS)
            <input name="amount" required type="number" min="0.01" step="0.01" />
          </label>
          <label>
            {t("Method", "Njia")}
            <select name="method">
              {Object.entries(methods).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Transaction reference", "Kumbukumbu ya muamala")}
            <input name="reference" required maxLength={100} />
          </label>
          <label>
            {t("Payment date", "Tarehe ya malipo")}
            <input name="paymentDate" type="date" required max={today()} defaultValue={today()} />
          </label>
          <label>
            {t("Months", "Miezi")}
            <input name="durationMonths" type="number" min="1" max="120" required defaultValue={1} />
          </label>
          <label>
            {t("Internal notes", "Maelezo ya ndani")}
            <textarea name="notes" maxLength={500} />
          </label>
          <button className="primary" type="submit" disabled={busy}>
            {t("Save pending payment", "Hifadhi malipo ya kuhakiki")}
          </button>
        </form>
      )}
      {platform && (
        <div className="row">
          <input
            type="search"
            aria-label={t("Search payments", "Tafuta malipo")}
            placeholder={t("Company or reference", "Kampuni au kumbukumbu")}
            value={q}
            onChange={(e) => {
              setPage(1);
              setQ(e.target.value);
            }}
          />
          <select
            aria-label={t("Status", "Hali")}
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
          >
            <option value="">{t("All statuses", "Hali zote")}</option>
            {[
              ["PENDING", "Yanasubiri"],
              ["VERIFIED", "Yamethibitishwa"],
              ["REJECTED", "Yamekataliwa"],
              ["REVERSED", "Yametenguliwa"],
            ].map(([id, sw]) => (
              <option key={id} value={id}>
                {t(id, sw)}
              </option>
            ))}
          </select>
        </div>
      )}
      {!data ? (
        !error && <p role="status">{t("Loading…", "Inapakia…")}</p>
      ) : (
        <>
          <div className="metrics">
            {metrics.map(([title, value]) => (
              <div key={title} className="panel metric">
                <h2>{title}</h2>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          <div className="panel stack">
            <h3>
              {t("Payment history", "Historia ya malipo")} ({data.total})
            </h3>
            {!data.rows.length ? (
              <p className="empty">{t("No payments found.", "Hakuna malipo.")}</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {[
                        t("Reference", "Kumbukumbu"),
                        t("Plan", "Mpango"),
                        t("Amount", "Kiasi"),
                        t("Status", "Hali"),
                        t("Actions", "Hatua"),
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <b>{p.companyName}</b>
                          <small>{p.reference}</small>
                          {dateLabel(p.paymentDate, locale)}
                          <small>{p.notes}</small>
                        </td>
                        <td>
                          {p.plan}
                          <small>
                            {p.durationMonths} {t("months", "miezi")}
                          </small>
                        </td>
                        <td>
                          {money(p.amount, locale)}
                          <small>{methods[p.method]}</small>
                        </td>
                        <td>
                          <Status value={p.status} t={t} />
                          <small>
                            {p.verifiedBy} {p.verifiedAt && dateLabel(p.verifiedAt, locale)} {p.reason}
                          </small>
                        </td>
                        <td>
                          <div className="row">
                            {p.receiptNumber && (
                              <a
                                className="link"
                                href={
                                  "/api/v1" + (platform ? path : path + "/payments") + "/" + p.id + "/receipt"
                                }
                              >
                                {t("Receipt", "Risiti")} PDF
                              </a>
                            )}
                            {platform &&
                              (["confirm", "reject", "reverse"] as const)
                                .filter((a) => p.status === (a === "reverse" ? "VERIFIED" : "PENDING"))
                                .map((a) => (
                                  <button
                                    key={a}
                                    type="button"
                                    disabled={busy}
                                    className={a === "confirm" ? "primary" : "link"}
                                    onClick={() => decide(p, a)}
                                  >
                                    {actions[a]}
                                  </button>
                                ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {(page > 1 || page * 12 < data.total) && (
              <div className="between">
                <button
                  type="button"
                  className="secondary"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  {t("Previous", "Nyuma")}
                </button>
                {page}
                <button
                  className="secondary"
                  type="button"
                  disabled={page * 12 >= data.total}
                  onClick={() => setPage(page + 1)}
                >
                  {t("Next", "Mbele")}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
