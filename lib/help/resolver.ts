import { getPageGuide, HELP_ROUTES, type HelpRoute } from "./catalog";

function normalizePath(path: string): string {
  const clean = path.split("#", 1)[0].split("?", 1)[0];
  return clean.length > 1 && clean.endsWith("/") ? clean.slice(0, -1) : clean || "/";
}

function segments(pattern: string): string[] {
  return pattern.split("/").filter(Boolean);
}

function matches(pattern: string, pathname: string): boolean {
  const expected = segments(pattern);
  const actual = segments(pathname);
  return expected.length === actual.length && expected.every((part, index) =>
    (part.startsWith("[") && part.endsWith("]")) || part === actual[index]
  );
}

function specificity(pattern: string): number {
  return segments(pattern).filter((segment) => !(segment.startsWith("[") && segment.endsWith("]"))).length;
}

export interface ResolvedHelpRoute {
  route: HelpRoute;
  guide: ReturnType<typeof getPageGuide>;
  /** Alias destination path for callers that also need to perform navigation. */
  destination?: string;
}

/**
 * Resolve help content only. This does not determine whether a user may access
 * the route: callers must reuse the route's existing resolved authorization.
 */
export function resolveHelpRoute(
  pathname: string,
  routes: readonly HelpRoute[] = HELP_ROUTES,
): ResolvedHelpRoute | null {
  const normalized = normalizePath(pathname);
  const route = routes
    .filter((candidate) => candidate.status !== "planned" && matches(candidate.pattern, normalized))
    .sort((a, b) => specificity(b.pattern) - specificity(a.pattern))[0];
  if (!route) return null;
  if (route.status === "alias" && route.aliasTo) {
    const destination = route.aliasTo;
    const target = resolveHelpRoute(destination, routes);
    return target ? { ...target, route, destination } : null;
  }
  if (route.status === "planned" || !route.guideId) return null;
  const guide = getPageGuide(route.guideId);
  return guide ? { route, guide } : null;
}
