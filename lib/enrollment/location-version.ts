// Stable snapshot of editable fields for locations without an updated_at column.
export function locationEditVersion(location: {
  zone: string; rack: string | null; level: string | null; position: string | null;
  locationType: string; maxCbmCapacity: string | null; isActive: boolean;
}): string {
  return JSON.stringify([location.zone, location.rack, location.level, location.position,
    location.locationType, location.maxCbmCapacity, location.isActive]);
}
