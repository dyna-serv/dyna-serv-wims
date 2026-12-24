/** Canonical storage location label: RackPosition-Level (for example A01-4). */
export function canonicalLocationLabel(rack: string, position: string | number, level: string | number): string {
  return `${rack.trim().toUpperCase()}${String(Number(position)).padStart(2, "0")}-${String(level).trim()}`;
}

/** Convert legacy generated labels for display while leaving custom text intact. */
export function displayLocationLabel(label: string | null | undefined): string | null {
  if (!label) return null;
  const value = label.trim();
  const canonical = /^([A-I])(\d{2})-([1-4])$/i.exec(value);
  if (canonical) return `${canonical[1].toUpperCase()}${Number(canonical[2])}-${canonical[3]}`;
  // Older labels put the level before a zero-padded position (A1-02).
  const legacy = /^([A-I])([1-4])-(\d{2,3})$/i.exec(value);
  if (legacy) return `${legacy[1].toUpperCase()}${Number(legacy[3])}-${legacy[2]}`;
  return value;
}

/** Display a mapped location from its authoritative coordinates. */
export function displayLocationCoordinates(rack: string | null, position: string | null, level: string | null): string | null {
  if (!rack || !position || !level || !/^[A-I]$/i.test(rack.trim())) return null;
  const positionNumber = Number(position);
  const levelNumber = Number(level);
  if (!Number.isInteger(positionNumber) || positionNumber < 1 || !Number.isInteger(levelNumber) || levelNumber < 1) return null;
  return `${rack.trim().toUpperCase()}${positionNumber}-${levelNumber}`;
}
