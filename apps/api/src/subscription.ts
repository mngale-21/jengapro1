type Subscription = {
  subscriptionStatus: string;
  subscriptionExpiresAt: Date | null;
};

// Derive expiry on every read, even when the hosted process has been asleep.
// Older manually managed companies have no billing period and keep their existing access.
export function currentSubscriptionExpired(company: Subscription, now = new Date()) {
  return (
    company.subscriptionStatus === "PENDING" ||
    company.subscriptionStatus === "EXPIRED" ||
    (company.subscriptionExpiresAt !== null && company.subscriptionExpiresAt <= now)
  );
}

export function effectiveSubscription(company: Subscription, now = new Date()) {
  if (company.subscriptionStatus === "PENDING") return "PENDING";
  return currentSubscriptionExpired(company, now) ? "EXPIRED" : company.subscriptionStatus;
}

// Calendar months run in Tanzania (UTC+03:00). Jan 31 + one month = Feb 28 or 29.
export function addSubscriptionMonths(start: Date, months: number) {
  const offset = 3 * 3600000;
  const result = new Date(start.getTime() + offset);
  const day = result.getUTCDate();
  result.setUTCMonth(result.getUTCMonth() + months, 1);
  const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, last));
  return new Date(result.getTime() - offset);
}
