/** Restrict post-auth navigation to a same-origin absolute path. */
export function safeInternalPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\u0000-\u001f]/.test(value)) {
    return "/";
  }

  try {
    const url = new URL(value, "https://auth.invalid");
    if (url.origin !== "https://auth.invalid") return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}
