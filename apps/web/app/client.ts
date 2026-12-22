import type { Api, Translate } from "./shared";

export type Role =
  | "PROCUREMENT_OFFICER"
  | "OWNER"
  | "COMPANY_ADMIN"
  | "PROJECT_MANAGER"
  | "SITE_ENGINEER"
  | "STOREKEEPER"
  | "ACCOUNTANT"
  | "SUPERVISOR";

export type Session = {
  subscriptionExpired?: boolean;
  disabledActions?: string[];
  user: { id: string; name: string; email: string };
  csrfToken: string;
  platform: boolean;
  companyId: string | null;
  role: Role | "PLATFORM_ADMIN";
  memberships: { id: string; companyId: string; companyName: string; role: Role }[];
};

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const errorLabels: Record<number, [string, string]> = {
  400: ["Check your entries and try again.", "Kagua taarifa ulizoweka kisha jaribu tena."],
  401: ["Your session expired. Sign in again.", "Muda wa kuingia umeisha. Ingia tena."],
  403: ["You do not have permission to do this.", "Huna ruhusa ya kufanya kitendo hiki."],
  404: ["We could not find that record.", "Rekodi hiyo haikupatikana."],
  409: [
    "This record has changed or already exists. Refresh and try again.",
    "Rekodi imebadilika au tayari ipo. Pakia upya kisha jaribu tena.",
  ],
  413: [
    "This file is too large. Choose a file up to 10 MB.",
    "Faili ni kubwa sana. Chagua faili lisilozidi MB 10.",
  ],
  429: ["Too many attempts. Try again later.", "Umejaribu mara nyingi. Jaribu tena baadaye."],
};

export function createApi(session: Session | null, t: Translate, onExpired: () => void): Api {
  return async function request<T>(path: string, method = "GET", body?: unknown, key?: string): Promise<T> {
    const headers = new Headers({ Accept: path.includes("/export?") ? "*/*" : "application/json" });
    const write = method !== "GET";
    if (write) {
      if (session?.csrfToken) headers.set("X-CSRF-Token", session.csrfToken);
      headers.set("Idempotency-Key", key ?? crypto.randomUUID());
      if (!(body instanceof FormData)) headers.set("Content-Type", "application/json");
    }
    let response: Response;
    try {
      response = await fetch("/api/v1" + path, {
        method,
        headers,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        body: write ? (body instanceof FormData ? body : JSON.stringify(body ?? {})) : undefined,
      });
    } catch {
      throw new ApiError(
        t(
          "Could not connect. Check your connection and retry.",
          "Muunganisho umeshindikana. Kagua mtandao kisha jaribu tena.",
        ),
        0,
        "NETWORK",
      );
    }
    if (response.ok && path.includes("/export?")) {
      const mime = response.headers.get("content-type")?.split(";")[0];
      if (
        mime !== "application/pdf" &&
        mime !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      ) {
        throw new ApiError(t("Unexpected report format.", "Aina ya ripoti haitambuliki."), 502, "FORMAT");
      }
      return (await response.blob()) as T;
    }
    const parsed = await response.json().catch(() => null);
    if (!response.ok || !parsed || !("data" in parsed)) {
      if (response.status === 401 && session) onExpired();
      const message = parsed?.error?.message;
      const fallback = errorLabels[response.status] ?? [
        "Service unavailable. Try again.",
        "Huduma haipatikani. Jaribu tena.",
      ];
      const rules: Record<string, [string, string]> = {
        PROJECT_LIMIT: [
          "Project limit reached. Ask the platform administrator to review the plan.",
          "Umefikia kikomo cha miradi. Wasiliana na msimamizi wa mfumo.",
        ],
        MEMBER_LIMIT: [
          "Member limit reached. Check pending invitations.",
          "Kikomo cha wanatimu kimefikiwa. Angalia mialiko inayosubiri.",
        ],
        MEMBER_LIMIT_TOO_LOW: [
          "The limit must cover active members and open invitations.",
          "Kikomo kijumuishe wanatimu na mialiko iliyo wazi.",
        ],
        PROJECT_LIMIT_TOO_LOW: [
          "The limit must cover all existing projects.",
          "Kikomo kijumuishe miradi yote iliyopo.",
        ],
        SUBSCRIPTION_EXPIRED: [
          "Subscription expired. Contact your owner.",
          "Muda wa usajili umeisha. Wasiliana na mmiliki.",
        ],
        REVERSE_LATEST_FIRST: ["Reverse the latest payment first.", "Tengua malipo ya mwisho kwanza."],
        PLATFORM_ACCOUNT: [
          "Use a separate email for the company owner.",
          "Tumia barua pepe nyingine ya mmiliki.",
        ],
        WEIGHTS_NOT_100: [
          "Work package weights must total 100%.",
          "Jumla ya uzito wa vifurushi lazima iwe 100%.",
        ],
        SELF_APPROVAL: [
          "A different authorized person must approve.",
          "Mtu mwingine mwenye ruhusa lazima aidhinishe.",
        ],
        ENGINEER_PROPOSAL_REQUIRED: [
          "Include a reviewed engineering proposal in the plan.",
          "Jumuisha pendekezo la mhandisi lililopitiwa.",
        ],
        PENDING_PROPOSALS: ["Review the remaining proposals first.", "Pitia mapendekezo yaliyobaki kwanza."],
        INCORRECT_ESTIMATE: [
          "Quantity times unit cost must equal the estimated total.",
          "Kiasi mara bei ya kipimo ilingane na jumla.",
        ],
        INSUFFICIENT_STOCK: ["Not enough stock at this site.", "Vifaa vilivyopo kwenye eneo hili havitoshi."],
        INSUFFICIENT_CASH: [
          "Funding or an approved cash exception is required.",
          "Fedha au ruhusa maalum ya malipo inahitajika.",
        ],
        STALE_VERSION: [
          "Another person updated this record. Refresh the page.",
          "Taarifa imebadilishwa. Pakia ukurasa upya.",
        ],
      };
      const specific = rules[parsed?.error?.code];
      const reason =
        (specific && t(...specific)) ||
        statusMessage(path, response.status, t) ||
        t(typeof message === "string" && response.status < 500 ? message : fallback[0], fallback[1]);
      throw new ApiError(reason, response.status, parsed?.error?.code ?? "SERVICE_ERROR");
    }
    return parsed.data as T;
  };
}

function statusMessage(path: string, status: number, t: Translate) {
  if (path === "/auth/login" && (status === 400 || status === 401)) {
    return t(
      "Check your email and password and try again.",
      "Kagua barua pepe na nenosiri, kisha jaribu tena.",
    );
  }
  if (
    (path.includes("/invites/accept") || path.includes("/reset/confirm")) &&
    [400, 401, 404, 409].includes(status)
  ) {
    return t(
      "This link may have expired or been used. Request a new link.",
      "Huenda muda wa kiungo umeisha au kilitumika. Omba kiungo kipya.",
    );
  }
}
