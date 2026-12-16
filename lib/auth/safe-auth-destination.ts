/** Only known same-origin authentication landing pages may receive a session. */
export function safeAuthDestination(next: string | null, type: string | null): string {
  if (type === "recovery") return "/password-recovery";
  if (type === "invite") return "/accept-invite";
  return next === "/password-recovery" || next === "/accept-invite" ? next : "/accept-invite";
}
