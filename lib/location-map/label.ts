/** Canonical storage location label: RackPosition-Level (for example A01-4). */
export function canonicalLocationLabel(rack: string, position: string | number, level: string | number): string {
  return `${rack.trim().toUpperCase()}${String(Number(position)).padStart(2, "0")}-${String(level).trim()}`;
}

/** Convert legacy generated labels for display while leaving custom text intact. */
export function displayLocationLabel(label: string | null | undefined): string | null {
  if (!label) return null;
  const value = label.trim();
  const canonical = /^([A-I])(\d{2})-([1-4])$/i.exec(value);
  if (canonical) return `${canonical[1].toUpperCase()}${canonical[2]}-${canonical[3]}`;
  const legacy = /^([A-I])([1-4])-(\d{1,3})$/i.exec(value);
  if (legacy) return canonicalLocationLabel(legacy[1], legacy[3], legacy[2]);
  return value;
}
