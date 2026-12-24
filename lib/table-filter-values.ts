export type TextFilterMode = "contains" | "startsWith" | "equals";
export type TextFilterValue = { query: string; mode: TextFilterMode };

export function readTextFilterValue(value: unknown): TextFilterValue | null {
  if (typeof value === "string") {
    const query = value.trim();
    return query ? { query, mode: "contains" } : null;
  }
  if (!value || typeof value !== "object" || !("query" in value) || !("mode" in value)) return null;
  const query = typeof value.query === "string" ? value.query.trim() : value.query;
  const mode = value.mode;
  if (typeof query !== "string" || !query || (mode !== "contains" && mode !== "startsWith" && mode !== "equals")) return null;
  return { query, mode };
}

export function textFilterPattern(value: unknown): string | null {
  const filter = readTextFilterValue(value);
  if (!filter) return null;
  if (filter.mode === "startsWith") return `${filter.query}%`;
  if (filter.mode === "equals") return filter.query;
  return `%${filter.query}%`;
}
