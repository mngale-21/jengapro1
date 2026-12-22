"use client";
import { useState } from "react";
import { Status, money, today } from "../shared";
import { company, roles, staff, seed, totals, type Role, type Sample } from "./sample";

export default function Explorer() {
  const [projects, setProjects] = useState(seed);
  const [role, setRole] = useState<Role>("OWNER");
  const [index, choose] = useState(0);
  const [sw, setSw] = useState(false);
  const t = (en: string, kis: string) => (sw ? kis : en);
  const p = projects[index];
  const { packages, progress, stock, remaining, cash, spent, commitments } = totals(p);
  const owner = role === "OWNER",
    manager = role === "PROJECT_MANAGER",
    site = role === "SITE_ENGINEER" || role === "SUPERVISOR",
    accountant = role === "ACCOUNTANT",
    store = role === "STOREKEEPER",
    buyer = role === "PROCUREMENT_OFFICER";
  const interest = process.env.NEXT_PUBLIC_INTEREST_URL;
  function change(apply: (draft: Sample) => void) {
    const next = structuredClone(projects);
    apply(next[index]);
    setProjects(next);
  }
  const tz = (n: number) => money(n, sw ? "sw" : "en");
  const tip = owner
    ? t("Review budget changes and team assignments.", "Pitia bajeti na majukumu ya timu.")
    : manager
      ? t("Review site reports, tasks and material requests.", "Kagua ripoti, kazi na maombi ya vifaa.")
      : site
        ? t("Submit work quantities and material requests.", "Wasilisha kiasi cha kazi na maombi ya vifaa.")
        : accountant
          ? t("Check budget revisions and approved expenses.", "Hakiki bajeti na matumizi yaliyoidhinishwa.")
          : buyer
            ? t("Prepare purchase quotations for the site.", "Andaa bei za ununuzi wa vifaa.")
            : t("Issue approved quantities from stock.", "Toa vifaa vilivyoidhinishwa.");
  return (
    <main className="stack" style={{ maxWidth: 1130, margin: "auto", padding: "clamp(14px,3vw,40px)" }}>
      <header className="panel stack" style={{ background: "var(--navy)", color: "white" }}>
        <div className="between">
          <strong>JengaPro · {t("Demo Mode", "Hali ya mfano")}</strong>
          <div className="row">
            <button type="button" className="secondary" onClick={() => setSw(!sw)}>
              {sw ? "EN" : "SW"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setProjects(seed());
                choose(0);
                setRole("OWNER");
              }}
            >
              {t("Reset Demo", "Anza tena")}
            </button>
            {interest && (
              <a className="primary" href={interest}>
                {t("I'm Interested", "Ninavutiwa")}
              </a>
            )}
          </div>
        </div>
        <h1 style={{ color: "white" }}>{company}</h1>
        <p>
          {t(
            "Sample company · Changes last only in this tab. Switch roles to complete a workflow.",
            "Kampuni ya mfano · Mabadiliko ni ya muda. Badilisha nafasi kukamilisha mchakato.",
          )}
        </p>
      </header>
      <div className="panel form-grid">
        <label>
          {t("Role", "Nafasi")}
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value as Role);
              choose(0);
            }}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {staff[r][sw ? 2 : 1]} · {staff[r][0]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Project", "Mradi")}
          <select value={index} onChange={(e) => choose(Number(e.target.value))}>
            {projects.map(
              (x, i) =>
                x.members.includes(role) && (
                  <option value={i} key={x.id}>
                    {x.name} · {x.location}
                  </option>
                ),
            )}
          </select>
        </label>
      </div>
      <h2>
        {p.site} · {staff[role][0]}
      </h2>
      <p>{tip}</p>
      <section className="metrics">
        {[
          [t("Approved progress", "Maendeleo rasmi"), progress + "%"],
          [t("Cement · bags", "Saruji · mifuko"), stock],
          ...(owner || manager || accountant
            ? [
                [t("Budget remaining", "Salio la bajeti"), tz(remaining)],
                [t("Cash balance", "Salio la fedha"), tz(cash)],
              ]
            : [[t("Assigned tasks", "Kazi zako"), p.tasks.filter((x) => x.person === role).length]]),
        ].map(([title, value]) => (
          <div className="panel metric" key={title}>
            <h2>{title}</h2>
            <strong>{value}</strong>
          </div>
        ))}
      </section>
      {(owner || manager) && (
        <section className="panel stack">
          <h2>{t("Employees", "Wafanyakazi")}</h2>
          <div className="row">
            {p.members.map((r) => (
              <span key={r}>
                {staff[r][0]} · {staff[r][sw ? 2 : 1]}
              </span>
            ))}
          </div>
        </section>
      )}
      {(owner || manager || accountant) && (
        <section className="panel stack">
          <h2>
            {t("Budget report", "Ripoti ya bajeti")} · v{p.revision}
          </h2>
          <p>
            {t("Approved", "Imepitishwa")} {tz(p.budget)} · {t("Posted", "Matumizi")} {tz(spent)} ·{" "}
            {t("Committed", "Ahadi")} {tz(commitments)}
          </p>
          {p.change ? (
            <div className="row">
              {tz(p.change.amount)} <Status t={t} value={p.change.stage} />
              {accountant && p.change.stage === "SUBMITTED" && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    change((x) => {
                      if (x.change) x.change.stage = "RECOMMENDED";
                    })
                  }
                >
                  {t("Recommend", "Pendekeza")}
                </button>
              )}
              {owner && p.change.stage === "RECOMMENDED" && (
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    change((x) => {
                      if (x.change) {
                        x.budget = x.change.amount;
                        x.revision++;
                        delete x.change;
                      }
                    })
                  }
                >
                  {t("Approve revision", "Idhinisha mabadiliko")}
                </button>
              )}
            </div>
          ) : (
            manager && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change((x) => {
                    x.change = { amount: x.budget + 1000000, stage: "SUBMITTED" };
                  })
                }
              >
                {t("Propose revision", "Pendekeza mabadiliko")} + {tz(1000000)}
              </button>
            )
          )}
          {p.expenses.map((e, i) => (
            <div className="between" key={e.description}>
              {e.description} · {tz(e.amount)}
              <Status value={e.status} t={t} />
              {accountant && e.status === "APPROVED" && (
                <button
                  type="button"
                  className="secondary"
                  disabled={cash < e.amount}
                  onClick={() =>
                    change((x) => {
                      x.expenses[i].status = "POSTED";
                    })
                  }
                >
                  {t("Post sample expense", "Rekodi matumizi ya mfano")}
                </button>
              )}
            </div>
          ))}
        </section>
      )}
      <section className="panel stack">
        <h2>{t("Work packages & progress", "Vifurushi na maendeleo")}</h2>
        {packages.map((w) => (
          <div key={w.id} className="stack">
            <div className="between">
              <b>
                {w.name} · {w.weight}%
              </b>
              <span>
                {w.done} / {w.target} {w.unit} · {w.dueDate}
              </span>
            </div>
            <progress
              style={{ width: "100%", accentColor: "var(--teal)" }}
              aria-label={w.name}
              value={w.done}
              max={w.target}
            />
            {site && w.left > 0 && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change((x) =>
                    x.entries.push({
                      id: crypto.randomUUID(),
                      date: today(),
                      author: role,
                      work: w.id,
                      quantity: Math.min(w.left, 10),
                      manpower: 6,
                      status: "SUBMITTED",
                    }),
                  )
                }
              >
                {t("Report", "Wasilisha")} +{Math.min(w.left, 10)} {w.unit}
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="panel stack">
        <h2>{t("Daily reports", "Ripoti za siku")}</h2>
        {p.entries.map((e, i) => (
          <div className="between" key={e.id}>
            {e.date} · {staff[e.author][0]} · {packages.find((x) => x.id === e.work)?.name} +{e.quantity}
            <Status t={t} value={e.status} />
            {manager && e.status === "SUBMITTED" && (
              <button
                type="button"
                className="primary"
                onClick={() =>
                  change((x) => {
                    x.entries[i].status = "APPROVED";
                  })
                }
              >
                {t("Approve report", "Idhinisha ripoti")}
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="panel stack">
        <h2>{t("Tasks", "Kazi")}</h2>
        {p.tasks.map((task, i) => (
          <div className="between" key={task.id}>
            {task.title} · {staff[task.person][0]} · {task.due}
            <Status t={t} value={task.status} />
            {task.status === "TODO" && task.person === role && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change((x) => {
                    x.tasks[i].status = "SUBMITTED";
                  })
                }
              >
                {t("Submit task", "Wasilisha kazi")}
              </button>
            )}
            {manager && task.status === "SUBMITTED" && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change((x) => {
                    x.tasks[i].status = "COMPLETED";
                  })
                }
              >
                {t("Complete", "Kamilisha")}
              </button>
            )}
          </div>
        ))}
      </section>
      <section className="panel stack">
        <h2>{t("Materials · Cement", "Vifaa · Saruji")}</h2>
        {buyer && !p.order && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              change((x) => {
                x.order = { supplier: "Pwani", quantity: 30, unitPrice: 18000, status: "QUOTED" };
              })
            }
          >
            {t("Quote 30 bags", "Andaa bei ya mifuko 30")} · {tz(540000)}
          </button>
        )}
        {p.order && (
          <p>
            {p.order.supplier} · {p.order.quantity} × {tz(p.order.unitPrice)} · {p.order.status}
          </p>
        )}
        {site && (
          <button
            type="button"
            className="secondary"
            onClick={() =>
              change((x) =>
                x.requests.push({
                  id: crypto.randomUUID(),
                  date: today(),
                  quantity: 10,
                  status: "SUBMITTED",
                }),
              )
            }
          >
            {t("Request 10 bags", "Omba mifuko 10")}
          </button>
        )}
        {p.requests.map((r, i) => (
          <div className="between" key={r.id}>
            {r.date} · {r.quantity} {t("bags", "mifuko")}
            <Status value={r.status} t={t} />
            {manager && r.status === "SUBMITTED" && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  change((x) => {
                    x.requests[i].status = "APPROVED";
                  })
                }
              >
                {t("Approve request", "Idhinisha ombi")}
              </button>
            )}
            {store && r.status === "APPROVED" && (
              <button
                type="button"
                className="primary"
                disabled={stock < r.quantity}
                onClick={() =>
                  change((x) => {
                    x.requests[i].status = "ISSUED";
                  })
                }
              >
                {t("Issue bags", "Toa mifuko")}
              </button>
            )}
          </div>
        ))}
      </section>
    </main>
  );
}
