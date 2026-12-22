"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  ListChecks,
  Bell,
  ShoppingCart,
  ArrowRight,
  Boxes,
  Building2,
  ChevronsUpDown,
  ClipboardCheck,
  FileBarChart,
  FolderKanban,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  Wallet,
  X,
} from "lucide-react";
import Auth, { Language } from "./Auth";
import { Brand } from "./Brand";
import { ApiError, createApi, type Session } from "./client";
import {
  Modal,
  type AppProps,
  type Api,
  type Locale,
  type Project,
  type Site,
  type Translate,
} from "./shared";
import { Billing } from "./Billing";
import { Administration, roleName } from "./Administration";
import Tasks from "./Tasks";
import Procurement, { ProcurementDashboard } from "./Procurement";
import Messages from "./Messages";
import Dashboard from "./Dashboard";
import Reports from "./Reports";
import Operations from "./Operations";
import Projects from "./Projects";

function workHome(me: Session) {
  return me.platform
    ? "/platform"
    : me.subscriptionExpired && me.role === "OWNER"
      ? "/app/subscription"
      : "/app/dashboard";
}

function navigate(path: string, replace = false) {
  if (!/^\/(?!\/)/.test(path)) return;
  if (replace) window.history.replaceState(null, "", path);
  else if (window.location.pathname !== path) window.history.pushState(null, "", path);
  window.scrollTo(0, 0);
}

async function collect<T>(api: Api, path: string) {
  const list: T[] = [];
  for (let page = 1; ; page++) {
    const rows = await api<T[]>(path + "?pageSize=100&page=" + page);
    list.push(...rows);
    if (rows.length < 100) return list;
  }
}

export default function Workspace() {
  const path = usePathname();
  const [locale, setLocale] = useState<Locale>("en");
  const [me, setMe] = useState<Session | null>(null);
  const [pending, setPending] = useState(true);
  const [offline, setOffline] = useState(false);
  const t: Translate = useCallback((en, sw) => (locale === "en" ? en : sw), [locale]);
  const isInvite = /^\/(invite|reset)(\/|$)/.test(path);
  const isAuth = ["/login", "/forgot"].includes(path) || isInvite;
  const sessionChannel = useRef<BroadcastChannel | null>(null);
  const sessionChanged = useCallback((user: Session | null) => {
    setMe(user);
    try {
      for (const key of Object.keys(sessionStorage))
        if (key.startsWith("jp-task/")) sessionStorage.removeItem(key);
    } catch {}
    navigate(user ? workHome(user) : "/login", true);
    // Only a signal is sent. Session identifiers and CSRF tokens stay out of browser storage.
    // Use this tab's listener to send. A second channel would reload the sender during login.
    sessionChannel.current?.postMessage("refresh");
  }, []);
  const api = useMemo(() => createApi(me, t, () => sessionChanged(null)), [me, t, sessionChanged]);
  useEffect(() => {
    const language = localStorage.getItem("jengapro-lang") === "sw" ? "sw" : "en";
    setLocale(language);
    document.documentElement.lang = language;
    const channel = new BroadcastChannel("jengapro-session");
    sessionChannel.current = channel;
    channel.onmessage = () => window.location.reload();
    const revalidate = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", revalidate);
    return () => {
      sessionChannel.current = null;
      channel.close();
      window.removeEventListener("pageshow", revalidate);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: bootstrap the session on entry, not on each internal route change
  useEffect(() => {
    let current = true;
    if (isInvite) {
      setPending(false);
      return;
    }
    createApi(
      null,
      (en) => en,
      () => {},
    )<Session>("/auth/me")
      .then((user) => {
        if (!current) return;
        setMe(user);
        if (
          path === "/" ||
          isAuth ||
          user.platform !== (path === "/platform" || path.startsWith("/platform/"))
        ) {
          navigate(workHome(user), true);
        }
      })
      .catch((error) => {
        if (!current) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          setMe(null);
          if (!isAuth) navigate("/login", true);
        } else setOffline(true);
      })
      .finally(() => {
        if (current) setPending(false);
      });
    return () => {
      current = false;
    };
    // Bootstrap once. Revalidate on invite entry/exit or a tab/session change.
  }, [isInvite]);
  function changeLanguage() {
    const lang = locale === "en" ? "sw" : "en";
    document.documentElement.lang = lang;
    localStorage.setItem("jengapro-lang", lang);
    setLocale(lang);
  }
  if (offline)
    return (
      <main className="boot">
        <p role="alert">{t("Could not reach JengaPro.", "JengaPro haipatikani kwa sasa.")}</p>
        <button type="button" className="primary" onClick={() => window.location.reload()}>
          {t("Retry", "Jaribu tena")}
        </button>
      </main>
    );
  if (pending)
    return (
      <main className="boot" role="status">
        <LoaderCircle className="spin" /> JengaPro
      </main>
    );
  if (!me || isInvite || isAuth)
    return (
      <Auth
        key={path}
        t={t}
        locale={locale}
        changeLanguage={changeLanguage}
        mode={
          path === "/forgot"
            ? "forgot"
            : isInvite
              ? path.startsWith("/invite")
                ? "invite"
                : "reset"
              : "login"
        }
        token={
          isInvite
            ? path.split("/")[2] || (typeof window !== "undefined" ? window.location.hash.slice(1) : "")
            : ""
        }
        api={api}
        signedIn={sessionChanged}
        go={navigate}
      />
    );
  return (
    <Shell
      key={me.user.id + me.companyId}
      path={path}
      api={api}
      me={me}
      t={t}
      locale={locale}
      changeLanguage={changeLanguage}
      sessionChanged={sessionChanged}
    />
  );
}

type ShellProps = {
  path: string;
  me: Session;
  t: Translate;
  api: Api;
  locale: Locale;
  changeLanguage: () => void;
  sessionChanged: (me: Session | null) => void;
};

function Shell({ path, me, t, api, locale, changeLanguage, sessionChanged }: ShellProps) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [ready, setReady] = useState(me.platform);
  const [error, setError] = useState("");
  const [selected, selectProject] = useState(path.startsWith("/app/projects/") ? path.split("/")[3] : "");
  const [version, setVersion] = useState(0);
  const [slim, setSlim] = useState(false);
  const [modal, setModal] = useState<"menu" | "profile" | "search" | "">("");
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<{ text: string; type: "success" | "error" }>();
  const [ask, setAsk] = useState<{ text: string; answer: (value: boolean) => void }>();
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const profile = me.memberships.find((item) => item.companyId === me.companyId);
  const company = me.platform ? "Evodi Technologies" : profile?.companyName;
  const admin = me.role === "OWNER" || me.role === "COMPANY_ADMIN";
  const page = me.platform
    ? path.split("/")[2] || "platform"
    : me.subscriptionExpired && me.role === "OWNER"
      ? "subscription"
      : path.split("/")[2] || "dashboard";
  const role = me.role;
  const section = path.split("/")[page === "projects" ? 4 : 3];
  const titles: Partial<Record<Session["role"], [string, string]>> = {
    PROCUREMENT_OFFICER: ["Purchasing", "Manunuzi"],
    PROJECT_MANAGER: ["Project reviews", "Mapitio ya miradi"],
    SITE_ENGINEER: ["Site engineering", "Uhandisi wa eneo"],
    STOREKEEPER: ["Stock overview", "Muhtasari wa ghala"],
    SUPERVISOR: ["Site diary", "Shajara ya eneo"],
    ACCOUNTANT: ["Cash and payments", "Fedha na malipo"],
  };
  const dashboardTitle = titles[role];
  const nav = me.platform
    ? [
        { id: "platform", title: t("Companies", "Kampuni"), icon: Building2 },
        { id: "payments", title: t("Payments", "Malipo"), icon: Wallet },
        { id: "messages", title: t("Email log", "Rekodi za barua"), icon: Bell },
      ]
    : [
        {
          id: "dashboard",
          title: dashboardTitle ? t(...dashboardTitle) : t("Dashboard", "Muhtasari"),
          icon: LayoutDashboard,
        },
        {
          id: "projects",
          title:
            role === "PROJECT_MANAGER"
              ? t("Planning", "Mipango")
              : role === "SITE_ENGINEER"
                ? t("Plans & estimates", "Mipango na makadirio")
                : role === "ACCOUNTANT"
                  ? t("Budget reviews", "Mapitio ya bajeti")
                  : role === "SUPERVISOR"
                    ? t("Site activities", "Shughuli za eneo")
                    : t("Projects", "Miradi"),
          icon: FolderKanban,
        },
        {
          id: "tasks",
          title: t("Tasks", "Kazi"),
          icon: ListChecks,
        },
        {
          id: "procurement",
          title: t("Procurement", "Manunuzi"),
          icon: ShoppingCart,
          hide: !admin && !["ACCOUNTANT", "PROCUREMENT_OFFICER", "STOREKEEPER"].includes(role),
        },
        {
          id: "finance",
          title: t("Finance", "Fedha"),
          icon: Wallet,
          hide: ["STOREKEEPER", "SUPERVISOR", "PROCUREMENT_OFFICER"].includes(me.role),
        },
        {
          id: "inventory",
          title:
            role === "SITE_ENGINEER" ? t("Material requests", "Maombi ya vifaa") : t("Inventory", "Vifaa"),
          icon: Boxes,
          hide: me.role === "SUPERVISOR" || me.role === "PROCUREMENT_OFFICER",
        },
        {
          id: "progress",
          title:
            role === "SUPERVISOR" || role === "SITE_ENGINEER"
              ? t("Daily reports", "Ripoti za kila siku")
              : t("Progress", "Maendeleo"),
          icon: ClipboardCheck,
          hide: ["ACCOUNTANT", "STOREKEEPER", "PROCUREMENT_OFFICER"].includes(me.role),
        },
        { id: "reports", title: t("Reports", "Ripoti"), icon: FileBarChart },
        {
          id: "subscription",
          title: t("Subscription", "Usajili wa huduma"),
          icon: Wallet,
          hide: role !== "OWNER",
        },
        { id: "messages", title: t("Notifications", "Taarifa"), icon: Bell },
        { id: "settings", title: t("Settings", "Mipangilio"), icon: Settings, hide: !admin },
      ].filter(
        (item) =>
          (!me.subscriptionExpired || item.id === "subscription") &&
          !item.hide &&
          !me.disabledActions?.includes(item.id.toUpperCase()),
      );
  const current = nav.find((item) => item.id === page);
  const projectId = projects.some((item) => item.id === selected)
    ? selected
    : (projects.find((item) => item.status === "ACTIVE")?.id ?? projects[0]?.id ?? "");
  const notify = useCallback<AppProps["notify"]>((text, type = "success") => setToast({ text, type }), []);
  const confirm = useCallback<AppProps["confirm"]>(
    (text) => new Promise((answer) => setAsk({ text, answer })),
    [],
  );
  const upload = useCallback<AppProps["upload"]>(
    async (file, fields) => {
      if (file.size > 10 * 1024 * 1024) throw new Error(t("File exceeds 10 MB.", "Faili inazidi MB 10."));
      const data = new FormData();
      Object.entries(fields).forEach(([key, value]) => {
        data.set(key, value);
      });
      data.set("file", file);
      return api("/attachments", "POST", data);
    },
    [api, t],
  );

  const reload = useCallback(async () => {
    const id = ++sequence.current;
    try {
      if (!me.platform && !me.subscriptionExpired) {
        const [allProjects, allSites] = await Promise.all([
          collect<Project>(api, "/projects"),
          collect<Site>(api, "/sites"),
        ]);
        if (id !== sequence.current) return;
        setProjects(allProjects);
        setSites(allSites);
      }
      setError("");
      setVersion((v) => v + 1);
      setReady(true);
    } catch (error) {
      if (id === sequence.current) setError((error as Error).message);
    }
  }, [api, me.platform, me.subscriptionExpired]);
  useEffect(() => {
    void reload();
    return () => {
      sequence.current++;
    };
  }, [reload]);
  useEffect(() => {
    const timer = window.setTimeout(() => setToast(undefined), toast?.type === "error" ? 9500 : 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (path.startsWith("/app/projects/")) selectProject(path.split("/")[3]);
    setModal("");
  }, [path]);
  const go = useCallback((to: string) => {
    setModal("");
    navigate(to.startsWith("/") ? to : "/app/" + to);
  }, []);
  async function sessionAction(companyId?: string) {
    if (busy) return;
    setBusy(true);
    try {
      if (companyId) sessionChanged(await api<Session>("/auth/switch-company", "POST", { companyId }));
      else {
        await api("/auth/logout", "POST");
        sessionChanged(null);
      }
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setBusy(false);
      setModal("");
    }
  }
  const app: AppProps = {
    page,
    section,
    me,
    api,
    locale,
    t,
    projects,
    sites,
    projectId,
    selectProject,
    notify,
    go,
    reload,
    version,
    confirm,
    upload,
  };
  const fullName = me.user.name || me.user.email;
  const initials = fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  const search = query.trim().toLocaleLowerCase();
  const results = projects.filter((p) =>
    [p.name, p.location, p.code].some((v) => v.toLocaleLowerCase().includes(search)),
  );
  const menu = (
    <nav aria-label={t("Main navigation", "Urambazaji mkuu")}>
      {nav.map(({ id, title, icon: Icon }) => (
        <button
          type="button"
          key={id}
          title={title}
          aria-label={title}
          className="nav-link"
          aria-current={id === page ? "page" : undefined}
          onClick={() =>
            go(
              id === "platform"
                ? "/platform"
                : me.platform
                  ? "/platform/" + id
                  : role === "SITE_ENGINEER" && id === "inventory"
                    ? "/app/inventory/requests"
                    : "/app/" + id,
            )
          }
        >
          <Icon size={19} />
          <span>{title}</span>
        </button>
      ))}
    </nav>
  );
  const userButton = (
    <button
      type="button"
      className="profile"
      aria-label={t("Account menu", "Menyu ya akaunti")}
      onClick={() => setModal("profile")}
    >
      <span className="initials">{initials}</span>
      <span className="profile-meta">
        <b>{fullName}</b>
        <span>{roleName(me.role, t)}</span>
      </span>
      <ChevronsUpDown size={16} />
    </button>
  );

  return (
    <div className={"shell" + (slim ? " slim" : "")}>
      <a className="skip" href="#content">
        {t("Skip to content", "Nenda kwenye maudhui")}
      </a>
      <aside className="rail">
        <Brand />
        {menu}
        <button
          type="button"
          className="nav-link compress"
          onClick={() => setSlim(!slim)}
          aria-label={t("Toggle sidebar", "Fungua au funga menyu")}
        >
          {slim ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
          <span>{t("Collapse menu", "Fupisha menyu")}</span>
        </button>
        {userButton}
      </aside>
      <div className="main-stage">
        <header className="topbar">
          <button
            type="button"
            className="ghost icon mobile"
            aria-label={t("Menu", "Menyu")}
            onClick={() => setModal("menu")}
          >
            <Menu size={23} />
          </button>
          <button type="button" className="ghost company-button" onClick={() => setModal("profile")}>
            <Building2 size={19} />
            <span>{company}</span>
            <ChevronsUpDown size={15} />
          </button>
          <div className="bar-fill" />
          {!me.platform && (
            <button
              type="button"
              className="ghost quick-search"
              aria-label={t("Search projects", "Tafuta miradi")}
              onClick={() => {
                setQuery("");
                setModal("search");
              }}
            >
              <Search size={17} />
              <span>{t("Search projects", "Tafuta miradi")}</span>
            </button>
          )}
          <Language locale={locale} change={changeLanguage} />
          <button
            type="button"
            className="ghost icon mobile"
            aria-label={t("Account", "Akaunti")}
            onClick={() => setModal("profile")}
          >
            <span className="initials">{initials}</span>
          </button>
        </header>
        <main className="content stack" id="content">
          <div className="between page-title">
            <div>
              <div className="crumb">
                {me.platform ? t("Platform administration", "Usimamizi wa mfumo") : roleName(me.role, t)}
              </div>
              <h1>{current?.title || t("Access denied", "Huna ruhusa")}</h1>
            </div>
            <div className="row filters">
              {projects.length > 0 && page !== "settings" && page !== "subscription" && (
                <select
                  value={projectId}
                  aria-label={t("Current project", "Mradi wa sasa")}
                  onChange={(e) => {
                    selectProject(e.target.value);
                    if (page === "projects") go("/app/projects/" + e.target.value);
                  }}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="icon secondary"
                aria-label={t("Refresh", "Pakia upya")}
                onClick={() => void reload()}
              >
                <RefreshCw size={17} />
              </button>
            </div>
          </div>
          {process.env.NEXT_PUBLIC_PREVIEW === "1" && (
            <div role="note" className="panel" style={{ padding: "10px 16px" }}>
              {t(
                "Private preview · Use sample data only. Uploads and workflows requiring evidence are unavailable.",
                "Majaribio binafsi · Tumia data za mfano pekee. Kupakia faili na hatua zinazohitaji ushahidi zimefungwa.",
              )}
            </div>
          )}
          {me.subscriptionExpired && me.role !== "OWNER" ? (
            <div className="panel empty">
              {t(
                "Subscription expired. Contact the company owner.",
                "Usajili umeisha. Wasiliana na mmiliki wa kampuni.",
              )}
            </div>
          ) : !current ? (
            <div className="panel empty">
              {t("This page is unavailable for your role.", "Ukurasa huu haupatikani kwa nafasi yako.")}
            </div>
          ) : error ? (
            <div role="alert" className="error between">
              {error}
              <button type="button" className="secondary" onClick={() => void reload()}>
                {t("Retry", "Jaribu tena")}
              </button>
            </div>
          ) : !ready ? (
            <Loading t={t} />
          ) : page === "payments" || page === "subscription" ? (
            <Billing {...app} key={section || page} />
          ) : page === "messages" ? (
            <Messages {...app} />
          ) : page === "settings" || page === "platform" ? (
            <Administration {...app} />
          ) : page === "dashboard" ? (
            role === "PROCUREMENT_OFFICER" ? (
              me.disabledActions?.includes("PROCUREMENT") ? (
                <div className="panel empty">
                  {t("Procurement access is disabled.", "Ruhusa ya manunuzi imezuiwa.")}
                </div>
              ) : (
                <ProcurementDashboard {...app} key={projectId} />
              )
            ) : (
              <Dashboard {...app} key={projectId} />
            )
          ) : page === "projects" ? (
            <Projects {...app} key={section ?? "projects"} />
          ) : !projectId ? (
            <div className="panel empty">
              {t("Choose an assigned project to get started.", "Chagua mradi uliopangiwa ili kuanza.")}{" "}
              <button type="button" className="link" onClick={() => go("projects")}>
                {t("Projects", "Miradi")}
                <ArrowRight size={16} />
              </button>
            </div>
          ) : page === "procurement" ? (
            <Procurement {...app} key={projectId} />
          ) : page === "tasks" ? (
            <Tasks {...app} key={projectId} />
          ) : page === "reports" ? (
            <Reports {...app} key={projectId} />
          ) : page === "progress" ? (
            <Projects {...app} key={"progress" + projectId} />
          ) : (
            <Operations {...app} key={page + projectId + (section ?? "")} />
          )}
        </main>
      </div>
      {modal === "menu" && (
        <Modal title="JengaPro" onClose={() => setModal("")}>
          {menu}
        </Modal>
      )}
      {modal === "profile" && (
        <Modal title={t("Account", "Akaunti")} onClose={() => setModal("")}>
          <div className="stack">
            <div className="row">
              <span className="initials">{initials}</span>
              <div>
                <b>{fullName}</b>
                <p className="muted small">{me.user.email}</p>
              </div>
            </div>
            {me.memberships.map((m) => (
              <button
                type="button"
                key={m.id}
                disabled={busy || me.companyId === m.companyId}
                className="secondary between"
                onClick={() => void sessionAction(m.companyId)}
              >
                {m.companyName}
                <span className="small">{roleName(m.role, t)}</span>
              </button>
            ))}
            <button type="button" className="danger" disabled={busy} onClick={() => void sessionAction()}>
              <LogOut size={16} />
              {t("Sign out", "Ondoka")}
            </button>
          </div>
        </Modal>
      )}
      {modal === "search" && (
        <Modal title={t("Find a project", "Tafuta mradi")} onClose={() => setModal("")}>
          <div className="stack compact">
            <input
              type="search"
              value={query}
              placeholder={t("Name, code or location", "Jina, msimbo au eneo")}
              aria-label={t("Search", "Tafuta")}
              onChange={(e) => setQuery(e.target.value)}
            />
            {results.map((p) => (
              <button
                type="button"
                key={p.id}
                className="search-item ghost between"
                onClick={() => {
                  selectProject(p.id);
                  go("/app/projects/" + p.id);
                }}
              >
                <span>
                  {p.name}
                  <small>
                    {p.code} · {p.location}
                  </small>
                </span>
                <ArrowRight size={16} />
              </button>
            ))}
            {!results.length && (
              <div className="empty">{t("No matching projects", "Hakuna miradi inayolingana")}</div>
            )}
          </div>
        </Modal>
      )}
      {ask && (
        <Modal
          title={t("Please confirm", "Tafadhali thibitisha")}
          onClose={() => {
            ask.answer(false);
            setAsk(undefined);
          }}
        >
          <p>{ask.text}</p>
          <div className="actions">
            <button
              type="button"
              className="secondary"
              onClick={() => {
                ask.answer(false);
                setAsk(undefined);
              }}
            >
              {t("Cancel", "Ghairi")}
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => {
                ask.answer(true);
                setAsk(undefined);
              }}
            >
              {t("Confirm", "Thibitisha")}
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className={"toast " + toast.type} role={toast.type === "error" ? "alert" : "status"}>
          {toast.text}
          <button
            type="button"
            className="icon ghost"
            onClick={() => setToast(undefined)}
            aria-label={t("Dismiss", "Funga")}
          >
            <X size={17} />
          </button>
        </div>
      )}
    </div>
  );
}
export function Loading({ t }: { t: Translate }) {
  return (
    <div role="status" className="panel loading">
      <LoaderCircle size={20} className="spin" />
      {t("Loading workspace…", "Inapakia…")}
    </div>
  );
}
