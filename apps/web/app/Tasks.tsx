"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Status, Modal, dateLabel, today, type AppProps } from "./shared";

type Package = {
  id: string;
  siteId: string | null;
  name: string;
  description: string;
  plannedStart: string | null;
  dueDate: string;
};
type Member = {
  id: string;
  name: string;
  role: string;
  version: number;
  assignments: { siteId: string | null }[];
};
type Task = {
  id: string;
  title: string;
  description: string;
  priority: string;
  status: string;
  version: number;
  mine: boolean;
  assignedTo: string;
  assigneeId: string;
  workPackageId: string;
  plannedStart: string;
  dueDate: string;
  progress: number;
  predecessors: { title?: string; status: string }[];
  attachments: { id: string; mime: string }[];
  comments: { id: string; action: string; author: string; body: string; createdAt: string }[];
};
type List = { managing: boolean; rows: Task[] };
const labels: Record<string, [string, string]> = {
  TODO: ["To do", "Inasubiri"],
  IN_PROGRESS: ["In progress", "Inaendelea"],
  ON_HOLD: ["On hold", "Imesitishwa"],
  SUBMITTED: ["Submitted", "Imewasilishwa"],
  COMPLETED: ["Completed", "Imekamilika"],
  REJECTED: ["Rejected", "Imekataliwa"],
  LOW: ["Low", "Chini"],
  NORMAL: ["Normal", "Kawaida"],
  HIGH: ["High", "Juu"],
  URGENT: ["Urgent", "Haraka"],
  create: ["Assign task", "Gawa kazi"],
  grant: ["Add site worker", "Ongeza mfanyakazi kwenye eneo"],
  comment: ["Comment", "Toa maoni"],
  update: ["Update progress", "Sasisha maendeleo"],
  reassign: ["Reassign", "Badili mfanyakazi"],
  approve: ["Approve", "Idhinisha"],
  reject: ["Reject", "Kataa"],
  reopen: ["Reopen", "Fungua tena"],
};
const statuses = ["TODO", "IN_PROGRESS", "ON_HOLD", "SUBMITTED", "COMPLETED", "REJECTED"];
const priorities = ["LOW", "NORMAL", "HIGH", "URGENT"];
const name = (w: Package) => w.name || w.description;
const size = 10;
export default function Tasks(props: AppProps) {
  return <Board key={props.me.companyId + "/" + props.projectId} {...props} />;
}
function Board(p: AppProps) {
  const { t, api, projectId, version, locale } = p;
  const project = p.projects.find((x) => x.id === projectId);
  const sites = p.sites.filter((s) => s.projectId === projectId);
  const active = project?.status === "ACTIVE";
  const editable = active || project?.status === "DRAFT";
  const [data, setData] = useState<List>();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [mine, setMine] = useState(false);
  const [work, setWork] = useState<Package[]>([]);
  const [team, setTeam] = useState<Member[]>([]);
  const [choices, setChoices] = useState<Task[]>([]);
  const [retry, reload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [action, setAction] = useState("");
  const [current, setCurrent] = useState<Task>();
  const [packageId, setPackageId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [state, setState] = useState("");
  const [issue, setIssue] = useState("");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  // Keep only the two free-text fields of an unsubmitted draft in this browser tab.
  const draftKey = ["jp-task", p.me.companyId, p.me.user.id, projectId].join("/");
  const [draft, setDraft] = useState({ title: "", description: "" });
  const [cached, setCached] = useState(false);
  function cacheTask(form: HTMLFormElement) {
    setDirty(true);
    if (action !== "create") return;
    const input = new FormData(form);
    try {
      sessionStorage.setItem(
        draftKey,
        JSON.stringify({ title: input.get("title"), description: input.get("description") }),
      );
      setCached(true);
    } catch {
      setCached(false);
    }
  }
  function closeTask() {
    if (action === "create")
      try {
        sessionStorage.removeItem(draftKey);
      } catch {}
    setAction("");
  }
  const saving = useRef(false);
  const pending = useRef({ body: "", key: "" });
  const uploads = useRef(new WeakMap<File, { site: string | null; id: string }>());
  const label = (key: string) => (labels[key] ? t(...labels[key]) : key);
  const options = (values: string[]) =>
    values.map((key) => (
      <option key={key} value={key}>
        {label(key)}
      </option>
    ));
  const base = "/projects/" + projectId;
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry and version explicitly invalidate the server snapshot.
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setLoading(true);
    setError("");
    const params = new URLSearchParams({
      projectId,
      page: String(page),
      pageSize: String(size),
      mine: String(mine),
    });
    if (search.trim()) params.set("q", search.trim());
    if (status) params.set("status", status);
    async function pages<T>(path: string) {
      const rows: T[] = [];
      for (let n = 1; live; n++) {
        const batch = await api<T[]>(path + "?pageSize=100&page=" + n);
        rows.push(...batch);
        if (batch.length < 100) break;
      }
      return rows;
    }
    (async () => {
      const result = await api<List>("/tasks?" + params);
      const [packages, members] = await Promise.all([
        pages<Package>(base + "/work-packages"),
        result.managing && editable ? pages<Member>(base + "/task-team") : [],
      ]);
      if (live) {
        setWork(packages);
        setTeam(members);
        setData(result);
      }
    })()
      .catch((e) => {
        if (live) setError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [api, base, projectId, search, status, mine, page, retry, version, editable]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  async function open(mode: string, task?: Task) {
    setIssue("");
    setDirty(false);
    setCurrent(task);
    setState(task?.status === "ON_HOLD" ? "ON_HOLD" : "IN_PROGRESS");
    setPackageId(task?.workPackageId ?? "");
    setSiteId("");
    pending.current = { body: "", key: "" };
    if (mode === "create") {
      setCached(false);
      setDraft({ title: "", description: "" });
      try {
        const raw = sessionStorage.getItem(draftKey);
        const last = raw && JSON.parse(raw);
        if (typeof last?.title === "string" && typeof last?.description === "string") {
          setDraft(last);
          setDirty(true);
          setCached(true);
        }
      } catch {}
      setBusy(true);
      try {
        const all: Task[] = [];
        for (let n = 1; ; n++) {
          const result = await api<List>("/tasks?projectId=" + projectId + "&pageSize=100&page=" + n);
          all.push(...result.rows);
          if (result.rows.length < 100) break;
        }
        setChoices(all);
      } catch (e) {
        p.notify((e as Error).message, "error");
        return;
      } finally {
        setBusy(false);
      }
    }
    setAction(mode);
  }
  const selected = work.find((w) => w.id === packageId);
  const candidates = team.filter((m) => {
    const allowed = (scope: string | null) =>
      m.assignments.some((a) => !scope || !a.siteId || scope === a.siteId);
    return action === "grant"
      ? ["SITE_ENGINEER", "STOREKEEPER", "SUPERVISOR"].includes(m.role) && !!siteId && !allowed(siteId)
      : selected && m.id !== current?.assigneeId && allowed(selected.siteId);
  });
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setIssue("");
    const form = new FormData(event.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "").trim();
    try {
      let path = "/tasks",
        body: object;
      if (action === "grant") {
        const member = team.find((m) => m.id === field("assigneeId"));
        path = base + "/task-team";
        body = { membershipId: member?.id, siteId, expectedVersion: member?.version };
      } else {
        if (!selected) throw Error(t("Choose a work package.", "Chagua kifurushi cha kazi."));
        const files = form.getAll("files").filter((f): f is File => f instanceof File && !!f.name);
        if (files.length > 8 || files.some((f) => f.size > 10 * 1024 * 1024))
          throw Error(t("Choose up to 8 files, 10 MB each.", "Chagua faili hadi 8, MB 10 kila moja."));
        const attachments: string[] = [];
        for (const file of files) {
          const cached = uploads.current.get(file);
          const id =
            cached?.site === selected.siteId
              ? cached.id
              : (
                  await p.upload(file, {
                    projectId,
                    kind: "TASK",
                    ...(selected.siteId && { siteId: selected.siteId }),
                  })
                ).id;
          uploads.current.set(file, { id, site: selected.siteId });
          attachments.push(id);
        }
        if (action === "create") {
          body = {
            projectId,
            workPackageId: packageId,
            title: field("title"),
            description: field("description"),
            priority: field("priority"),
            assigneeId: field("assigneeId"),
            plannedStart: field("plannedStart"),
            dueDate: field("dueDate"),
            predecessors: form.getAll("predecessors"),
            attachments,
          };
        } else {
          path += "/" + current?.id + "/" + action;
          body = {
            expectedVersion: current?.version,
            comment: field("comment") || undefined,
            attachments,
            ...(action === "update" && {
              status: state,
              progress: state === "SUBMITTED" ? 100 : Number(field("progress")),
            }),
            ...(action === "reassign" && { assigneeId: field("assigneeId") }),
          };
        }
      }
      const signature = JSON.stringify([path, body]);
      if (signature !== pending.current.body) pending.current = { body: signature, key: crypto.randomUUID() };
      await api(path, "POST", body, pending.current.key);
      setDirty(false);
      closeTask();
      p.notify(t("Changes saved.", "Mabadiliko yamehifadhiwa."));
      reload((n) => n + 1);
    } catch (e) {
      setIssue((e as Error).message);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const button = (a: string, row?: Task) => (
    <button
      key={a}
      type="button"
      className={["create", "approve", "update"].includes(a) ? "primary" : "secondary"}
      disabled={busy}
      onClick={() => open(a, row)}
    >
      {label(a)}
    </button>
  );
  if (!project)
    return <p className="panel">{t("Choose an assigned project.", "Chagua mradi uliopangiwa.")}</p>;
  const start = (selected?.plannedStart || project.plannedStart).slice(0, 10);
  const end = selected?.dueDate.slice(0, 10);
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="between">
          <h2>{project.name}</h2>
          <div className="row">
            {editable && data?.managing && !error && (
              <>
                {p.me.role === "PROJECT_MANAGER" && !!sites.length && button("grant")}
                {work.length ? (
                  button("create")
                ) : (
                  <span>
                    {t(
                      "Add a work package before assigning tasks.",
                      "Ongeza kifurushi kabla ya kugawa kazi.",
                    )}
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        <p className="muted">
          {t(
            "Tasks track individual work. Only verified daily quantities count toward project progress.",
            "Kazi zinaonyesha shughuli binafsi. Maendeleo ya mradi hutokana na kiasi kilichothibitishwa kwenye ripoti za kila siku.",
          )}
        </p>
        <div className="form-grid">
          <label>
            {t("Search tasks", "Tafuta kazi")}
            <input
              type="search"
              maxLength={160}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            {t("Status", "Hali")}
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">{t("All statuses", "Hali zote")}</option>
              {options(statuses)}
            </select>
          </label>
          {data?.managing && (
            <label>
              {t("Assignment", "Mgawanyo")}
              <select
                value={mine ? "mine" : "all"}
                onChange={(e) => {
                  setMine(e.target.value === "mine");
                  setPage(1);
                }}
              >
                <option value="all">{t("All tasks", "Kazi zote")}</option>
                <option value="mine">{t("Assigned to me", "Nilizopangiwa")}</option>
              </select>
            </label>
          )}
        </div>
      </section>
      {loading ? (
        <p role="status">{t("Loading tasks…", "Inapakia kazi…")}</p>
      ) : error ? (
        <div role="alert">
          {error}{" "}
          <button type="button" className="secondary" onClick={() => reload((n) => n + 1)}>
            {t("Retry", "Jaribu tena")}
          </button>
        </div>
      ) : data && !data.rows.length ? (
        <div className="panel">{t("No matching tasks.", "Hakuna kazi zinazolingana.")}</div>
      ) : (
        data?.rows.map((row) => {
          const pkg = work.find((w) => w.id === row.workPackageId);
          const blocked = row.predecessors.some((d) => d.status !== "COMPLETED");
          return (
            <article key={row.id} className="panel stack">
              <div className="between">
                <h3>{row.title}</h3>
                <div className="row">
                  <span className="badge">{label(row.priority)}</span>
                  <span className="badge">{label(row.status)}</span>
                  {row.dueDate.slice(0, 10) < today() && row.status !== "COMPLETED" && (
                    <Status value="OVERDUE" t={t} />
                  )}
                </div>
              </div>
              <p>{row.description}</p>
              <p className="small muted">
                {row.assignedTo} · {pkg && name(pkg)} {sites.find((s) => s.id === pkg?.siteId)?.name} ·{" "}
                {dateLabel(row.plannedStart, locale)} – {dateLabel(row.dueDate, locale)}
              </p>
              <div className="row">
                <progress aria-label={row.title} max={100} value={row.progress} /> {row.progress}%
              </div>
              {!!row.predecessors.length && (
                <p>
                  {t("Prerequisites", "Kazi tangulizi")} ·{" "}
                  {row.predecessors
                    .map((d) => [d.title, label(d.status)].filter(Boolean).join(" – "))
                    .join(", ")}
                </p>
              )}
              {row.attachments.map((file, i) => (
                <a key={file.id} className="link" href={"/api/v1/attachments/" + file.id + "/download"}>
                  {t("Attachment", "Kiambatisho")} {i + 1} · {file.mime}
                </a>
              ))}
              {!!row.comments.length && (
                <details>
                  <summary>
                    {t("Comments and changes", "Maoni na mabadiliko")} ({row.comments.length})
                  </summary>
                  {row.comments.map((c) => (
                    <p key={c.id}>
                      <strong>{c.author}</strong> · {dateLabel(c.createdAt, locale)} · {label(c.action)}{" "}
                      {c.body}
                    </p>
                  ))}
                </details>
              )}
              {editable && (
                <div className="row">
                  {button("comment", row)}
                  {active &&
                    row.mine &&
                    !blocked &&
                    !["SUBMITTED", "COMPLETED"].includes(row.status) &&
                    button("update", row)}
                  {data.managing && !row.mine && (
                    <>
                      {active &&
                        row.status === "SUBMITTED" &&
                        ["approve", "reject"].map((a) => button(a, row))}
                      {row.status !== "COMPLETED" ? button("reassign", row) : active && button("reopen", row)}
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })
      )}
      <div className="row">
        <button
          type="button"
          className="secondary"
          disabled={loading || page === 1}
          onClick={() => setPage((n) => n - 1)}
        >
          {t("Previous", "Iliyopita")}
        </button>
        {page}
        <button
          type="button"
          className="secondary"
          disabled={loading || data?.rows.length !== size}
          onClick={() => setPage((n) => n + 1)}
        >
          {t("Next", "Inayofuata")}
        </button>
      </div>
      {action && (
        <Modal
          title={label(action)}
          wide={action === "create"}
          onClose={() => {
            if (
              !busy &&
              (!dirty ||
                window.confirm(t("Discard unsaved changes?", "Ondoa mabadiliko ambayo hayajahifadhiwa?")))
            )
              closeTask();
          }}
        >
          <form className="stack" onSubmit={save} onChange={(e) => cacheTask(e.currentTarget)}>
            <p>
              {project.name} {current && " · " + current.title}
            </p>
            {action === "create" && (
              <>
                <label>
                  {t("Task title", "Jina la kazi")}
                  <input defaultValue={draft.title} name="title" required maxLength={160} />
                </label>
                <label>
                  {t("Description", "Maelezo")}
                  <textarea defaultValue={draft.description} name="description" required maxLength={2000} />
                  {cached && (
                    <small role="status">
                      {t(
                        "Title and description saved in this tab only.",
                        "Kichwa na maelezo yamehifadhiwa kwenye kichupo hiki tu.",
                      )}
                    </small>
                  )}
                </label>
                <div className="form-grid">
                  <label>
                    {t("Work package", "Kifurushi cha kazi")}
                    <select required value={packageId} onChange={(e) => setPackageId(e.target.value)}>
                      <option value="">—</option>
                      {work.map((w) => (
                        <option key={w.id} value={w.id}>
                          {name(w)} {sites.find((s) => s.id === w.siteId)?.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Priority", "Kipaumbele")}
                    <select name="priority" defaultValue="NORMAL">
                      {options(priorities)}
                    </select>
                  </label>
                  <label>
                    {t("Start date", "Tarehe ya kuanza")}
                    <input
                      key={"s" + packageId}
                      name="plannedStart"
                      type="date"
                      required
                      min={start}
                      max={end}
                      defaultValue={start}
                    />
                  </label>
                  <label>
                    {t("Deadline", "Mwisho")}
                    <input
                      key={"d" + packageId}
                      name="dueDate"
                      type="date"
                      required
                      min={start}
                      max={end}
                      defaultValue={end}
                    />
                  </label>
                </div>
                {!!choices.length && (
                  <label>
                    {t("Prerequisites (optional)", "Kazi tangulizi (si lazima)")}
                    <select name="predecessors" multiple>
                      {choices.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title} · {label(r.status)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {action === "grant" && (
              <label>
                {t("Site", "Eneo")}
                <select required value={siteId} onChange={(e) => setSiteId(e.target.value)}>
                  <option value="">—</option>
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {["create", "grant", "reassign"].includes(action) && (
              <label>
                {t("Employee", "Mfanyakazi")}
                <select required name="assigneeId" key={siteId + packageId}>
                  <option value="">—</option>
                  {candidates.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} · {m.role.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
                {(selected || siteId) &&
                  !candidates.length &&
                  t(
                    "No eligible employee for this site.",
                    "Hakuna mfanyakazi anayestahili kwenye eneo hili.",
                  )}
              </label>
            )}
            {action === "reassign" && (
              <p>
                {t(
                  "Reassignment resets task progress to zero.",
                  "Kubadilisha mfanyakazi kutaanzisha kazi upya.",
                )}
              </p>
            )}
            {action === "update" && (
              <>
                <label>
                  {t("Status", "Hali")}
                  <select value={state} onChange={(e) => setState(e.target.value)}>
                    {options(["IN_PROGRESS", "ON_HOLD", "SUBMITTED"])}
                  </select>
                </label>
                {state === "SUBMITTED" ? (
                  <p>
                    {t(
                      "Send completed work (100%) for verification?",
                      "Wasilisha kazi iliyokamilika (100%) kwa uhakiki?",
                    )}
                  </p>
                ) : (
                  <label>
                    {t("Progress (%)", "Maendeleo (%)")}
                    <input
                      required
                      type="number"
                      name="progress"
                      min={0}
                      max={99}
                      defaultValue={Math.min(99, current?.progress ?? 0)}
                    />
                  </label>
                )}
              </>
            )}
            {current && (
              <label>
                {label("comment")}
                <textarea
                  name="comment"
                  maxLength={2000}
                  required={!["approve", "update"].includes(action)}
                />
              </label>
            )}
            {action !== "grant" && (
              <label>
                {t("Attachments (PDF, JPG, PNG)", "Viambatisho (PDF, JPG, PNG)")}
                <input type="file" name="files" multiple accept="application/pdf,image/jpeg,image/png" />
              </label>
            )}
            {issue && <p role="alert">{issue}</p>}
            <button type="submit" className="primary" disabled={busy}>
              {busy ? t("Saving…", "Inahifadhi…") : label(action)}
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
