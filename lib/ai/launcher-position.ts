export type LauncherPosition = { left: number; top: number };
export type LauncherEdge = "left" | "right" | "top" | "bottom";
export type LauncherBounds = { minLeft: number; maxLeft: number; minTop: number; maxTop: number };

export function clampLauncherPosition(position: LauncherPosition, bounds: LauncherBounds): LauncherPosition {
  return {
    left: Math.max(bounds.minLeft, Math.min(position.left, bounds.maxLeft)),
    top: Math.max(bounds.minTop, Math.min(position.top, bounds.maxTop)),
  };
}

export function dockLauncherToEdge(position: LauncherPosition, bounds: LauncherBounds, edge?: LauncherEdge): { position: LauncherPosition; edge: LauncherEdge } {
  const clamped = clampLauncherPosition(position, bounds);
  const distances: Record<LauncherEdge, number> = {
    left: Math.abs(clamped.left - bounds.minLeft),
    right: Math.abs(bounds.maxLeft - clamped.left),
    top: Math.abs(clamped.top - bounds.minTop),
    bottom: Math.abs(bounds.maxTop - clamped.top),
  };
  const selectedEdge = edge ?? (Object.keys(distances) as LauncherEdge[]).reduce((nearest, candidate) =>
    distances[candidate] < distances[nearest] ? candidate : nearest,
  "left");
  const docked = { ...clamped };
  if (selectedEdge === "left") docked.left = bounds.minLeft;
  if (selectedEdge === "right") docked.left = bounds.maxLeft;
  if (selectedEdge === "top") docked.top = bounds.minTop;
  if (selectedEdge === "bottom") docked.top = bounds.maxTop;
  return { position: docked, edge: selectedEdge };
}
