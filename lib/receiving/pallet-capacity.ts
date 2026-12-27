export type PalletCartonRow = { itemCode: string; cartonCount: number; lengthCm: number | null; widthCm: number | null; heightCm: number | null; boxesPerPallet?: number | null };
export type CartonPlacement = { itemCode: string; x: number; y: number; z: number; length: number; width: number; height: number; layer: number };
export type PalletCapacityResult = { ok: boolean; error?: string; placements: CartonPlacement[]; cartonCount: number; stackHeightCm: number; footprintCm: { length: number; width: number } };

export function receivingPalletFootprintFits(lengthCm: number, widthCm: number): boolean {
  return (lengthCm >= 120 && widthCm >= 100) || (lengthCm >= 100 && widthCm >= 120);
}

/** Conservative shelf packing. Every carton uses a real orientation and fits
 * wholly inside the pallet footprint; mixed item rows share the same layers. */
export function packReceivingCartons(rows: PalletCartonRow[], options: { lengthCm?: number; widthCm?: number; maxHeightCm?: number } = {}): PalletCapacityResult {
  const length = options.lengthCm ?? 120;
  const width = options.widthCm ?? 100;
  const cartons = rows.reduce((sum, row) => sum + Math.max(0, Math.floor(row.cartonCount)), 0);
  const fail = (error: string): PalletCapacityResult => ({ ok: false, error, placements: [], cartonCount: cartons, stackHeightCm: 0, footprintCm: { length, width } });
  const cartonsByItem = new Map<string, number>();
  for (const row of rows) {
    if (!Number.isSafeInteger(row.cartonCount) || row.cartonCount < 0) return fail(`${row.itemCode}: carton quantity must be a whole number of zero or more.`);
    if (![row.lengthCm, row.widthCm, row.heightCm].every((value) => Number.isFinite(value) && Number(value) > 0)) return fail(`${row.itemCode}: carton length, width, and height are required in Data Management.`);
    const itemCartons = (cartonsByItem.get(row.itemCode) ?? 0) + row.cartonCount;
    cartonsByItem.set(row.itemCode, itemCartons);
    if (row.boxesPerPallet != null && row.boxesPerPallet > 0 && itemCartons > row.boxesPerPallet) return fail(`${row.itemCode}: ${itemCartons} cartons exceed the configured limit of ${row.boxesPerPallet} cartons per pallet.`);
  }
  type Carton = { code: string; l: number; w: number; h: number; serial: number };
  const units: Carton[] = [];
  for (const row of rows) for (let i = 0; i < row.cartonCount; i += 1) units.push({ code: row.itemCode, l: Number(row.lengthCm), w: Number(row.widthCm), h: Number(row.heightCm), serial: i });
  const uniform = units.length > 0 && units.every((carton) => carton.l === units[0].l && carton.w === units[0].w && carton.h === units[0].h);
  if (uniform) {
    const carton = units[0];
    const orientations = [
      { l: carton.l, w: carton.w, columns: Math.floor(length / carton.l), rows: Math.floor(width / carton.w) },
      { l: carton.w, w: carton.l, columns: Math.floor(length / carton.w), rows: Math.floor(width / carton.l) },
    ].filter((orientation) => orientation.columns > 0 && orientation.rows > 0);
    const orientation = orientations.sort((a, b) => {
      const preferredA = a.columns >= 3 && a.rows >= 3 ? 9 : 0;
      const preferredB = b.columns >= 3 && b.rows >= 3 ? 9 : 0;
      return preferredB - preferredA || Math.min(9, b.columns * b.rows) - Math.min(9, a.columns * a.rows) || b.columns * b.rows - a.columns * a.rows;
    })[0];
    if (!orientation) return fail(`${carton.code}: carton footprint ${carton.l} × ${carton.w} cm exceeds the ${length} × ${width} cm pallet footprint in either orientation.`);
    const preferredGrid = orientation.columns >= 3 && orientation.rows >= 3;
    const columnsPerLayer = preferredGrid ? 3 : orientation.columns;
    const perLayer = preferredGrid ? 9 : orientation.columns * orientation.rows;
    const layers = Math.ceil(units.length / perLayer);
    const stackHeightCm = layers * carton.h;
    if (options.maxHeightCm && stackHeightCm > options.maxHeightCm) return fail(`Pallet stacking height would exceed the verified ${options.maxHeightCm} cm limit.`);
    const placements = units.map((unit, index) => {
      const layer = Math.floor(index / perLayer);
      const position = index % perLayer;
      const column = position % columnsPerLayer;
      const row = Math.floor(position / columnsPerLayer);
      return { itemCode: unit.code, x: column * orientation.l, y: row * orientation.w, z: layer * carton.h, length: orientation.l, width: orientation.w, height: carton.h, layer };
    });
    return { ok: true, placements, cartonCount: cartons, stackHeightCm, footprintCm: { length, width } };
  }
  // Different item codes may share a pallet. When their cartons share the
  // same footprint but have different heights, build complete, aligned
  // footprint layers by height instead of rejecting the pallet as soon as a
  // second layer is needed. This keeps each upper carton supported by the
  // matching carton position below it.
  const first = units[0];
  const sameFootprint = !!first && units.every((carton) =>
    (carton.l === first.l && carton.w === first.w) || (carton.l === first.w && carton.w === first.l),
  );
  if (sameFootprint && first) {
    const orientations = [
      { l: first.l, w: first.w, columns: Math.floor(length / first.l), rows: Math.floor(width / first.w) },
      { l: first.w, w: first.l, columns: Math.floor(length / first.w), rows: Math.floor(width / first.l) },
    ].filter((orientation) => orientation.columns > 0 && orientation.rows > 0);
    const orientation = orientations.sort((a, b) => {
      const preferredA = a.columns >= 3 && a.rows >= 3 ? 1 : 0;
      const preferredB = b.columns >= 3 && b.rows >= 3 ? 1 : 0;
      return preferredB - preferredA || b.columns * b.rows - a.columns * a.rows;
    })[0];
    if (!orientation) return fail(`${first.code}: carton footprint ${first.l} × ${first.w} cm exceeds the ${length} × ${width} cm pallet footprint in either orientation.`);

    const perLayer = orientation.columns >= 3 && orientation.rows >= 3
      ? 9
      : orientation.columns * orientation.rows;
    const columnsPerLayer = orientation.columns >= 3 && orientation.rows >= 3
      ? 3
      : orientation.columns;
    const byHeight = new Map<number, Carton[]>();
    for (const carton of units) byHeight.set(carton.h, [...(byHeight.get(carton.h) ?? []), carton]);
    const placements: CartonPlacement[] = [];
    let z = 0;
    let layer = 0;
    let supportCount = perLayer;
    for (const [height, group] of [...byHeight].sort(([a], [b]) => a - b)) {
      const firstLayerCount = Math.min(group.length, perLayer);
      if (placements.length > 0 && firstLayerCount > supportCount) {
        return fail(`${group[0].code}: the mixed carton sizes cannot form a fully supported layer on the cartons below. Split the load across pallets.`);
      }
      const groupLayers = Math.ceil(group.length / perLayer);
      if (options.maxHeightCm && z + groupLayers * height > options.maxHeightCm) {
        return fail(`Pallet stacking height would exceed the verified ${options.maxHeightCm} cm limit.`);
      }
      group.forEach((carton, index) => {
        const groupLayer = Math.floor(index / perLayer);
        const position = index % perLayer;
        placements.push({
          itemCode: carton.code,
          x: (position % columnsPerLayer) * orientation.l,
          y: Math.floor(position / columnsPerLayer) * orientation.w,
          z: z + groupLayer * height,
          length: orientation.l,
          width: orientation.w,
          height,
          layer: layer + groupLayer,
        });
      });
      supportCount = group.length % perLayer || perLayer;
      z += groupLayers * height;
      layer += groupLayers;
    }
    return { ok: true, placements, cartonCount: cartons, stackHeightCm: z, footprintCm: { length, width } };
  }

  units.sort((a, b) => Math.max(b.l, b.w) - Math.max(a.l, a.w) || b.h - a.h);
  const placements: CartonPlacement[] = [];
  const mixedHeights = units.some((carton) => carton.h !== units[0]?.h);
  let z = 0, layer = 0, x = 0, y = 0, rowDepth = 0, layerHeight = 0;
  const nextLayer = () => { z += layerHeight; layer += 1; x = 0; y = 0; rowDepth = 0; layerHeight = 0; };
  for (const carton of units) {
    let l = carton.l, w = carton.w;
    if (l > length || w > width) { [l, w] = [w, l]; }
    if (l > length || w > width) return fail(`${carton.code}: carton footprint ${carton.l} × ${carton.w} cm exceeds the ${length} × ${width} cm pallet footprint in either orientation.`);
    if (x + l > length) { y += rowDepth; x = 0; rowDepth = 0; }
    if (y + w > width) {
      if (mixedHeights) return fail(`${carton.code}: cartons with different footprints and heights cannot form a fully supported layer. Split the load across pallets.`);
      nextLayer();
    }
    if (options.maxHeightCm && z + carton.h > options.maxHeightCm) return fail(`Pallet stacking height would exceed the verified ${options.maxHeightCm} cm limit.`);
    placements.push({ itemCode: carton.code, x, y, z, length: l, width: w, height: carton.h, layer });
    x += l; rowDepth = Math.max(rowDepth, w); layerHeight = Math.max(layerHeight, carton.h);
  }
  const stackHeightCm = placements.length ? z + layerHeight : 0;
  return { ok: true, placements, cartonCount: cartons, stackHeightCm, footprintCm: { length, width } };
}
