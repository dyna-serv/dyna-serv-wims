type ErrorDetails = { code?: string; constraint?: string; detail?: string; message?: string };

export function postgresErrorDetails(error: unknown): ErrorDetails {
  const chain: Array<Record<string, unknown>> = [];
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth++) {
    const entry = current as Record<string, unknown>;
    chain.push(entry);
    current = entry.cause;
  }
  const deepestFirst = chain.reverse();
  const firstString = (keys: string[]) => {
    for (const entry of deepestFirst) {
      for (const key of keys) if (typeof entry[key] === "string") return entry[key] as string;
    }
    return undefined;
  };
  return {
    code: firstString(["code"]),
    constraint: firstString(["constraint_name", "constraint"]),
    detail: firstString(["detail"]),
    message: firstString(["message"]),
  };
}

export function classifyReceivingPlacementDatabaseError(error: unknown): "location_occupied" | "location_unavailable" | "capacity_exceeded" | "pallet_count_exceeded" | "schema_outdated" | null {
  const details = postgresErrorDetails(error);
  const message = `${details.message ?? ""} ${details.detail ?? ""}`.toLowerCase();
  // The receiving UI may be deployed before its database migrations. Surface
  // that operational failure instead of implying the scanned pallet is bad.
  if (["42703", "42P01", "42883"].includes(details.code ?? "")) return "schema_outdated";
  if (details.code === "23505" && details.constraint === "pallets_one_active_per_location_unique") {
    return "location_occupied";
  }
  if (details.constraint === "storage_position_unavailable" || (details.code === "23514" && message.includes("storage position is unavailable"))) return "location_unavailable";
  // A Receiving commit against the pre-0156 trigger still treats missing
  // physical measurements as a hard failure. Surface the required migration
  // instead of collapsing that known deployment mismatch into commit_failed.
  if (details.constraint === "storage_position_unverified") return "schema_outdated";
  if (details.constraint === "storage_position_pallet_count" || (details.code === "23514" && message.includes("pallet-count limit exceeded"))) return "pallet_count_exceeded";
  if ([
    "storage_position_pallet_count",
    "storage_position_cbm_capacity",
    "storage_position_weight_limit",
    "storage_position_dimensions",
    "storage_position_stacking_height",
  ].includes(details.constraint ?? "") || (details.code === "23514" && [
    "pallet-count limit exceeded",
    "cbm capacity exceeded",
    "weight limit exceeded",
    "dimensions exceed the storage position",
    "stacking height is insufficient",
  ].some((text) => message.includes(text)))) return "capacity_exceeded";
  // Migration 0100's old trigger requires one pallets.location_id. A split
  // placement is valid only after migration 0133 replaces that trigger.
  if (details.code === "23514" && message.includes("fully placed pallet with conserved contents")) {
    return "schema_outdated";
  }
  return null;
}
