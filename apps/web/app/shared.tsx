"use client";
import type { Session } from "./client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export type Locale = "en" | "sw";
export type Translate = (english: string, swahili: string) => string;
export type Api = <T = unknown>(path: string, method?: string, body?: unknown, key?: string) => Promise<T>;
export type Project = {
  id: string;
  companyId: string;
  code: string;
  name: string;
  status: string;
  version: number;
  location: string;
  clientRef: string;
  plannedStart: string;
  plannedEnd: string;
};
export type Site = { id: string; companyId: string; projectId: string; name: string };

export interface AppProps {
  page: string;
  section?: string;
  t: Translate;
  locale: Locale;
  api: Api;
  reload: () => Promise<void>;
  notify: (message: string, type?: "success" | "error") => void;
  projects: Project[];
  projectId: string;
  selectProject: (id: string) => void;
  sites: Site[];
  me: Session;
  go: (path: string) => void;
  upload: (file: File, fields: Record<string, string>) => Promise<{ id: string }>;
  version: number;
  confirm: (message: string) => Promise<boolean>;
}

const timeZone = "Africa/Dar_es_Salaam";

export function money(value: unknown, locale: Locale = "en") {
  if (value === null || value === undefined || value === "") return "—";
  const fmt = new Intl.NumberFormat(`${locale}-TZ`, {
    style: "currency",
    currency: "TZS",
    currencyDisplay: "code",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  // Intl accepts decimal strings. Keep them intact instead of rounding via Number().
  return fmt.format(value as number);
}

export function dateLabel(value: unknown, locale: Locale = "en") {
  if (!value) return "—";
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(`${locale}-TZ`, {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function today() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

const statuses: Record<string, [string, string]> = {
  REQUESTED: ["Requested", "Imeombwa"],
  QUOTED: ["Quoted", "Bei imewasilishwa"],
  VERIFIED: ["Verified", "Imehakikiwa"],
  ORDERED: ["Ordered", "Imeagizwa"],
  DELIVERED: ["Delivered", "Imepokelewa"],
  ACTIVE: ["Active", "Hai"],
  SUSPENDED: ["Suspended", "Imesimamishwa"],
  ISSUED: ["Issued", "Imetolewa"],
  ACCEPTED: ["Accepted", "Imekubaliwa"],
  WITHDRAWN: ["Withdrawn", "Imeondolewa"],
  SUPERSEDED: ["Superseded", "Imebadilishwa"],
  PAST_DUE: ["Past due", "Malipo yamechelewa"],
  REVOKED: ["Revoked", "Imeondolewa"],
  DRAFT: ["Draft", "Rasimu"],
  SUBMITTED: ["Submitted", "Imewasilishwa"],
  PENDING: ["Pending", "Inasubiri"],
  APPROVED: ["Approved", "Imeidhinishwa"],
  REJECTED: ["Rejected", "Imekataliwa"],
  POSTED: ["Posted", "Imeingizwa rasmi"],
  PUBLISHED: ["Published", "Imechapishwa"],
  RECEIVED: ["Received", "Imepokelewa"],
  IN_TRANSIT: ["In transit", "Njiani"],
  DISPATCHED: ["Dispatched", "Imetumwa"],
  CANCELLED: ["Cancelled", "Imeghairiwa"],
  REVERSED: ["Reversed", "Imebatilishwa"],
  COMPLETED: ["Completed", "Imekamilika"],
  COMPLETE: ["Complete", "Imekamilika"],
  ARCHIVED: ["Archived", "Imehifadhiwa"],
  NOT_STARTED: ["Not started", "Haijaanza"],
  IN_PROGRESS: ["In progress", "Inaendelea"],
  ON_HOLD: ["On hold", "Imesitishwa"],
  OVERDUE: ["Overdue", "Imechelewa"],
  TRIAL: ["Trial", "Majaribio"],
  EXPIRED: ["Expired", "Muda umekwisha"],
  RECEIPT: ["Receipt", "Mapokezi"],
  ISSUE: ["Issue", "Utoaji"],
  RETURN: ["Return", "Marejesho"],
  ADJUSTMENT: ["Adjustment", "Marekebisho"],
  TRANSFER_IN: ["Transfer in", "Uhamisho wa kuingia"],
  TRANSFER_OUT: ["Transfer out", "Uhamisho wa kutoka"],
};

export function Status({ value, t }: { value: string; t: Translate }) {
  const status = String(value ?? "").toUpperCase();
  const color = /^(ACTIVE|APPROVED|ACCEPTED|ISSUED|POSTED|RECEIVED|PUBLISHED|COMPLETE|COMPLETED)$/.test(
    status,
  )
    ? "good"
    : /^(REJECTED|OVERDUE|SUSPENDED|REVOKED|EXPIRED|CANCELLED)$/.test(status)
      ? "bad"
      : /^(PENDING|SUBMITTED|ON_HOLD|IN_TRANSIT|REVERSED|TRIAL)$/.test(status)
        ? "warn"
        : "";
  return (
    <span className={`badge ${color}`}>
      {statuses[status] ? t(...statuses[status]) : status.replaceAll("_", " ")}
    </span>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={wide ? "wide" : ""}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="between dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="ghost icon"
          aria-label={
            typeof document !== "undefined" && document.documentElement.lang === "sw" ? "Funga" : "Close"
          }
          onClick={onClose}
        >
          <X size={19} />
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
