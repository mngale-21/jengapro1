import { Activity, Building2, CircleCheck, CirclePause } from "lucide-react";
import { dateLabel, Status, type Locale, type Translate } from "./shared";
export type PlatformStats = {
  companies: number;
  active: number;
  suspended: number;
  registrations: number;
  members: number;
  projects: number;
  subscriptions: Record<string, number>;
  recent: { id: string; createdAt: string; name: string }[];
};
export function PlatformOverview({
  stats,
  t,
  locale,
}: {
  stats: PlatformStats;
  t: Translate;
  locale: Locale;
}) {
  const metrics = [
    { label: t("Companies", "Kampuni"), value: stats.companies, Icon: Building2 },
    { label: t("Active", "Zinazotumika"), value: stats.active, Icon: CircleCheck },
    { label: t("Suspended", "Zilizosimamishwa"), value: stats.suspended, Icon: CirclePause },
    { label: t("New in 30 days", "Mpya kwa siku 30"), value: stats.registrations, Icon: Activity },
  ];
  return (
    <>
      <div className="metrics">
        {metrics.map(({ label, value, Icon }) => (
          <section key={label} className="panel metric">
            <h2 className="row">
              <span className="metric-icon">
                <Icon size={17} />
              </span>
              {label}
            </h2>
            <strong>{value.toLocaleString(locale)}</strong>
          </section>
        ))}
      </div>
      <div className="platform-summary">
        <section className="panel stack compact">
          <h2>{t("Subscriptions", "Usajili wa huduma")}</h2>
          <div className="plan-distribution">
            {["PENDING", "TRIAL", "ACTIVE", "PAST_DUE", "EXPIRED"].map((status) => {
              const total = stats.subscriptions[status] ?? 0;
              return (
                <div className="row" key={status}>
                  <Status value={status} t={t} />
                  <progress aria-label={status} value={total} max={stats.companies || 1} />
                  <b>{total}</b>
                </div>
              );
            })}
          </div>
          <p className="small muted">
            {stats.members} {t("active memberships", "uanachama hai")} · {stats.projects}{" "}
            {t("projects across all companies", "miradi katika kampuni zote")}
          </p>
        </section>
        <section className="panel stack compact">
          <h2>{t("Recent registrations", "Kampuni mpya")}</h2>
          {!stats.recent.length && (
            <p className="muted">
              {t(
                "Register your first company below to invite its owner.",
                "Sajili kampuni ya kwanza hapa chini ili kumwalika mmiliki.",
              )}
            </p>
          )}
          {stats.recent.map((row) => (
            <div key={row.id} className="between">
              <b>{row.name}</b>
              <span className="small muted">{dateLabel(row.createdAt, locale)}</span>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
