import type { RackLayout } from "@/lib/location-map/layout";

export type RackMapPosition = { x: number; y: number };
export type RackMapPositions = Record<string, RackMapPosition>;

const GAP = 16;
type MapArea = { x: number; y: number; width: number; height: number };

export function savedRackPositions(racks: readonly RackLayout[]): RackMapPositions {
  return Object.fromEntries(racks.filter((rack) => rack.id).map((rack) => [rack.id!, { x: rack.x, y: rack.y }]));
}

function rackBounds(rack: RackLayout, position: RackMapPosition) {
  const rotated = rack.rotationDegrees === 90 || rack.rotationDegrees === 270;
  const width = rotated ? rack.height : rack.width;
  const height = rotated ? rack.width : rack.height;
  const centerX = position.x + rack.width / 2;
  const centerY = position.y + rack.height / 2;
  return { left: centerX - width / 2, right: centerX + width / 2, top: centerY - height / 2, bottom: centerY + height / 2 };
}

function overlaps(a: ReturnType<typeof rackBounds>, b: ReturnType<typeof rackBounds>) {
  return a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
}

function shoveRack(placed: RackLayout, obstacle: RackLayout, positions: RackMapPositions): boolean {
  const placedPosition = positions[placed.id!];
  const placedBounds = rackBounds(placed, placedPosition);
  const obstacleBounds = rackBounds(obstacle, positions[obstacle.id!]);
  if (!overlaps(placedBounds, obstacleBounds)) return false;

  const overlapX = Math.min(placedBounds.right, obstacleBounds.right) - Math.max(placedBounds.left, obstacleBounds.left);
  const overlapY = Math.min(placedBounds.bottom, obstacleBounds.bottom) - Math.max(placedBounds.top, obstacleBounds.top);
  if (overlapX <= overlapY) {
    const direction = (placedBounds.left + placedBounds.right) / 2 >= (obstacleBounds.left + obstacleBounds.right) / 2 ? 1 : -1;
    let delta = direction > 0 ? obstacleBounds.right + GAP - placedBounds.left : obstacleBounds.left - GAP - placedBounds.right;
    if (placedPosition.x + delta < 0) delta = direction > 0 ? obstacleBounds.left - GAP - placedBounds.right : obstacleBounds.right + GAP - placedBounds.left;
    if (placedPosition.x + delta < 0) return false;
    positions[placed.id!] = { ...placedPosition, x: placedPosition.x + delta };
  } else {
    const direction = (placedBounds.top + placedBounds.bottom) / 2 >= (obstacleBounds.top + obstacleBounds.bottom) / 2 ? 1 : -1;
    let delta = direction > 0 ? obstacleBounds.bottom + GAP - placedBounds.top : obstacleBounds.top - GAP - placedBounds.bottom;
    if (placedPosition.y + delta < 0) delta = direction > 0 ? obstacleBounds.top - GAP - placedBounds.bottom : obstacleBounds.bottom + GAP - placedBounds.top;
    if (placedPosition.y + delta < 0) return false;
    positions[placed.id!] = { ...placedPosition, y: placedPosition.y + delta };
  }
  return true;
}

function shoveFromArea(rack: RackLayout, area: MapArea, positions: RackMapPositions): boolean {
  const position = positions[rack.id!];
  const bounds = rackBounds(rack, position);
  const areaBounds = { left: area.x, right: area.x + area.width, top: area.y, bottom: area.y + area.height };
  if (!overlaps(bounds, areaBounds)) return false;
  const overlapX = Math.min(bounds.right, areaBounds.right) - Math.max(bounds.left, areaBounds.left);
  const overlapY = Math.min(bounds.bottom, areaBounds.bottom) - Math.max(bounds.top, areaBounds.top);
  if (overlapX <= overlapY) {
    const direction = (bounds.left + bounds.right) / 2 >= (areaBounds.left + areaBounds.right) / 2 ? 1 : -1;
    let delta = direction > 0 ? areaBounds.right + GAP - bounds.left : areaBounds.left - GAP - bounds.right;
    if (position.x + delta < 0) delta = direction > 0 ? areaBounds.left - GAP - bounds.right : areaBounds.right + GAP - bounds.left;
    if (position.x + delta < 0) return false;
    positions[rack.id!] = { ...position, x: position.x + delta };
  } else {
    const direction = (bounds.top + bounds.bottom) / 2 >= (areaBounds.top + areaBounds.bottom) / 2 ? 1 : -1;
    let delta = direction > 0 ? areaBounds.bottom + GAP - bounds.top : areaBounds.top - GAP - bounds.bottom;
    if (position.y + delta < 0) delta = direction > 0 ? areaBounds.top - GAP - bounds.bottom : areaBounds.bottom + GAP - bounds.top;
    if (position.y + delta < 0) return false;
    positions[rack.id!] = { ...position, y: position.y + delta };
  }
  return true;
}

/** Move one rack and cascade nearby racks into clear space in the unsaved map draft. */
export function reflowWarehouseRacks(
  racks: readonly RackLayout[],
  areas: readonly MapArea[],
  source: RackMapPositions,
  movingRackId: string,
  desired: RackMapPosition,
): RackMapPositions | null {
  const active = racks.filter((rack): rack is RackLayout & { id: string } => Boolean(rack.id));
  if (!active.some((rack) => rack.id === movingRackId)) return null;

  const positions = Object.fromEntries(Object.entries(source).map(([id, position]) => [id, { ...position }])) as RackMapPositions;
  for (const rack of active) positions[rack.id] ??= { x: rack.x, y: rack.y };
  positions[movingRackId] = { x: Math.max(0, desired.x), y: Math.max(0, desired.y) };
  const maxPasses = Math.max(16, active.length * active.length * 4);

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    for (let i = 0; i < active.length; i += 1) {
      for (let j = i + 1; j < active.length; j += 1) {
        const first = active[i];
        const second = active[j];
        const firstBounds = rackBounds(first, positions[first.id]);
        const secondBounds = rackBounds(second, positions[second.id]);
        if (!overlaps(firstBounds, secondBounds)) continue;
        if (first.id === movingRackId) changed = shoveRack(second, first, positions) || changed;
        else if (second.id === movingRackId) changed = shoveRack(first, second, positions) || changed;
        else changed = shoveRack(second, first, positions) || changed;
      }
    }
    for (const rack of active) {
      for (const area of areas) {
        const bounds = rackBounds(rack, positions[rack.id]);
        const areaBounds = { left: area.x, right: area.x + area.width, top: area.y, bottom: area.y + area.height };
        if (!overlaps(bounds, areaBounds)) continue;
        if (rack.id === movingRackId) return null;
        changed = shoveFromArea(rack, area, positions) || changed;
      }
    }

    if (!changed) {
      for (let i = 0; i < active.length; i += 1) {
        const bounds = rackBounds(active[i], positions[active[i].id]);
        if (areas.some((area) => overlaps(bounds, { left: area.x, right: area.x + area.width, top: area.y, bottom: area.y + area.height }))) return null;
        for (let j = i + 1; j < active.length; j += 1) {
          if (overlaps(bounds, rackBounds(active[j], positions[active[j].id]))) return null;
        }
      }
      return positions;
    }
  }
  return null;
}
