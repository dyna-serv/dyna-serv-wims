import type { ReactNode } from "react";

export type PalletCompositionLine = {
  itemCode: string;
  itemName?: string | null;
  lotNumber?: string | null;
  cartonCount: number;
};

type PalletCompositionIllustrationProps = {
  contents: PalletCompositionLine[];
  compact?: boolean;
  selectedItemCode?: string | null;
  onSelectItem?: (itemCode: string) => void;
  className?: string;
};

const GROUP_STYLES = [
  { front: "fill-brand-navy", side: "fill-brand-navy/70", top: "fill-brand-navy/40", marker: "bg-brand-navy" },
  { front: "fill-status-available", side: "fill-status-available/70", top: "fill-status-available/40", marker: "bg-status-available" },
  { front: "fill-brand-blue", side: "fill-brand-blue/70", top: "fill-brand-blue/40", marker: "bg-brand-blue" },
  { front: "fill-status-pending", side: "fill-status-pending/70", top: "fill-status-pending/40", marker: "bg-status-pending" },
  { front: "fill-status-neutral", side: "fill-status-neutral/70", top: "fill-status-neutral/40", marker: "bg-status-neutral" },
];

const COMPACT_CARTON_COLORS = [
  { front: "#c9955f", side: "#ad7947", top: "#e1b47e", marker: "#173c8f" },
  { front: "#8cad78", side: "#6e8c5c", top: "#b8cea5", marker: "#25805b" },
  { front: "#729db4", side: "#547e95", top: "#a6c4d4", marker: "#397b9c" },
  { front: "#c37e69", side: "#9f5f50", top: "#dda895", marker: "#a55143" },
  { front: "#a18bb8", side: "#7c688f", top: "#c2b3d2", marker: "#705985" },
];

function compactCartonColor(index: number) {
  const preset = COMPACT_CARTON_COLORS[index];
  if (preset) return preset;
  const hue = (index * 137.508) % 360;
  return {
    front: `hsl(${hue} 40% 61%)`,
    side: `hsl(${hue} 42% 47%)`,
    top: `hsl(${hue} 43% 77%)`,
    marker: `hsl(${hue} 54% 42%)`,
  };
}

type ItemGroup = {
  itemCode: string;
  itemName: string | null;
  cartonCount: number;
  lots: Array<{ lotNumber: string; cartonCount: number }>;
};

function groupContents(contents: PalletCompositionLine[]): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  for (const line of contents) {
    const itemCode = line.itemCode.trim();
    if (!itemCode) continue;
    const count = Number.isFinite(line.cartonCount) ? Math.max(0, line.cartonCount) : 0;
    let group = groups.get(itemCode);
    if (!group) {
      group = { itemCode, itemName: line.itemName?.trim() || null, cartonCount: 0, lots: [] };
      groups.set(itemCode, group);
    }
    group.cartonCount += count;
    const lotNumber = line.lotNumber?.trim() || "Lot not recorded";
    const lot = group.lots.find((entry) => entry.lotNumber === lotNumber);
    if (lot) lot.cartonCount += count;
    else group.lots.push({ lotNumber, cartonCount: count });
  }
  return [...groups.values()];
}

function CartonStack({ index, style }: { index: number; style: (typeof GROUP_STYLES)[number] }) {
  const x = 32 + index * 78;
  const y = index % 2 === 0 ? 91 : 105;
  const top = `${x},${y} ${x + 30},${y - 16} ${x + 60},${y} ${x + 30},${y + 16}`;
  const front = `${x},${y} ${x + 30},${y + 16} ${x + 30},${y + 54} ${x},${y + 38}`;
  const side = `${x + 30},${y + 16} ${x + 60},${y} ${x + 60},${y + 38} ${x + 30},${y + 54}`;
  return (
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="text-outline-variant">
      <polygon points={top} className={style.top} />
      <polygon points={front} className={style.front} />
      <polygon points={side} className={style.side} />
      <path d={`M${x + 10} ${y + 6}v27`} fill="none" stroke="currentColor" strokeOpacity=".34" strokeWidth="1" />
    </g>
  );
}

function PalletBase() {
  return (
    <g stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" className="text-outline-variant">
      <polygon points="20,165 122,111 334,111 232,165" className="fill-surface-light-grey" />
      <polygon points="20,165 232,165 232,179 20,179" className="fill-outline-variant" />
      <polygon points="232,165 334,111 334,125 232,179" className="fill-outline-variant" />
      <polygon points="48,177 82,177 82,194 48,194" className="fill-outline-variant" />
      <polygon points="143,177 177,177 177,194 143,194" className="fill-outline-variant" />
      <polygon points="232,177 266,159 266,176 232,194" className="fill-outline-variant" />
      <polygon points="48,194 82,194 68,202 34,202" className="fill-surface-light-grey" />
      <polygon points="143,194 177,194 163,202 129,202" className="fill-surface-light-grey" />
      <polygon points="232,194 266,176 252,184 218,202" className="fill-surface-light-grey" />
    </g>
  );
}

export function PalletCompositionIllustration({
  contents,
  compact = false,
  selectedItemCode,
  onSelectItem,
  className = "",
}: PalletCompositionIllustrationProps) {
  const groups = groupContents(contents);
  const boxSlots = Math.max(1, Math.min(groups.length, 4));
  if (compact) {
    const totalCartons = groups.reduce((sum, group) => sum + group.cartonCount, 0);
    const visibleCartons = Math.min(totalCartons, 24);
    const cartons: Array<{ itemCode: string; groupIndex: number; cartonIndex: number }> = [];
    for (let cartonIndex = 0; cartons.length < visibleCartons; cartonIndex += 1) {
      for (const [groupIndex, group] of groups.entries()) {
        if (cartonIndex >= group.cartonCount || cartons.length >= visibleCartons) continue;
        cartons.push({ itemCode: group.itemCode, groupIndex, cartonIndex });
      }
    }
    return (
      <section className={`w-full ${className}`} aria-label="Illustrative pallet stack">
        <div className="w-full rounded-lg border border-outline-variant/40 bg-surface-white px-1.5 py-1">
          <p className="text-center font-mono text-[0.65rem] font-semibold tabular-nums text-text-secondary">
            {totalCartons.toLocaleString()} cartons · illustrative
          </p>
          <svg viewBox="0 0 144 104" role="img" aria-label={`Illustrative isometric wooden pallet stack representing ${totalCartons} cartons`} className="mx-auto block h-[5.75rem] w-full max-w-[8rem]">
            {cartons.map((carton, index) => {
              const slot = index % 6;
              const layer = Math.floor(index / 6);
              const column = slot % 3;
              const row = Math.floor(slot / 3);
              const x = 30 + column * 16 + row * 16;
              const y = 61 - column * 8 + row * 8 - layer * 10;
              const color = compactCartonColor(carton.groupIndex);
              return (
                <g key={`${carton.itemCode}-${carton.cartonIndex}`} stroke="#765b42" strokeWidth="0.55" strokeLinejoin="round">
                  <polygon points={`${x},${y} ${x + 9},${y - 5} ${x + 18},${y} ${x + 9},${y + 5}`} fill={color.top} />
                  <polygon points={`${x},${y} ${x + 9},${y + 5} ${x + 9},${y + 15} ${x},${y + 10}`} fill={color.front} />
                  <polygon points={`${x + 9},${y + 5} ${x + 18},${y} ${x + 18},${y + 10} ${x + 9},${y + 15}`} fill={color.side} />
                  <path d={`M${x + 4} ${y + 2}v8`} stroke="#f3dfc2" strokeOpacity=".55" strokeWidth=".55" />
                </g>
              );
            })}
            <path d="M14 76 70 48l60 28-60 28z" fill="#c99a68" stroke="#805e3b" strokeWidth="1" />
            <path d="M14 76v6l56 20v-6M130 76v6l-60 20v-6" fill="#a87548" stroke="#805e3b" strokeWidth="1" />
            <path d="M29 83v10m30-3v10m31-10v10m24-17v10" stroke="#e0b37d" strokeWidth="2" />
          </svg>
          <ul className="flex flex-wrap justify-center gap-x-1.5 gap-y-0.5" aria-label="Item color key">
            {groups.map((group, index) => (
              <li key={group.itemCode} className="flex max-w-full items-center gap-1 font-mono text-[0.6rem] text-text-secondary">
                <span className="h-1.5 w-1.5 shrink-0 rounded-sm" style={{ backgroundColor: compactCartonColor(index).marker }} aria-hidden="true" />
                <span className="max-w-[5rem] truncate" title={group.itemCode}>{group.itemCode}</span>
              </li>
            ))}
          </ul>
          {totalCartons > visibleCartons && <p className="mt-0.5 text-center text-[0.6rem] text-text-grey">Showing a sample stack; exact carton total above.</p>}
        </div>
      </section>
    );
  }
  return (
    <section className={`w-full ${className}`} aria-label="Pallet composition">
      <div className="rounded-xl border border-outline-variant/50 bg-surface-white p-3 sm:p-4">
        <svg
          viewBox="0 0 354 210"
          aria-hidden="true"
          focusable="false"
          className="mx-auto block h-auto w-full max-w-md"
          preserveAspectRatio="xMidYMid meet"
        >
          <PalletBase />
          {groups.slice(0, boxSlots).map((group, index) => {
            const selected = !selectedItemCode || group.itemCode === selectedItemCode;
            const representativeBoxes = Math.min(3, Math.ceil(group.cartonCount / 20));
            return (
              <g key={group.itemCode} opacity={selected ? 1 : 0.28}>
                {Array.from({ length: representativeBoxes }, (_, stackIndex) => (
                  <g key={`${group.itemCode}-${stackIndex}`} transform={`translate(${stackIndex * 4},${-stackIndex * 18})`}>
                    <CartonStack index={index} style={GROUP_STYLES[index % GROUP_STYLES.length]} />
                  </g>
                ))}
              </g>
            );
          })}
        </svg>

        {groups.length > boxSlots && (
          <p className="mt-1 text-center font-body text-body-xs text-text-grey">
            Illustration shows up to {boxSlots} item groups; the manifest below lists all contents.
          </p>
        )}
        <p className="mt-1 text-center font-body text-body-xs text-text-grey">
          Illustrative layout only. Item, lot, and carton counts are listed below.
        </p>
      </div>

      <ul className="mt-3 space-y-2" aria-label="Pallet item and lot manifest">
              {groups.length === 0 ? (
          <li className="rounded-lg border border-outline-variant/50 px-3 py-3 font-body text-body-sm text-text-grey">
            No pallet contents recorded.
          </li>
        ) : groups.map((group, index) => {
          const style = GROUP_STYLES[index % GROUP_STYLES.length];
          const label: ReactNode = (
            <>
              <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-sm ${style.marker}`} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block break-words font-mono text-body-sm font-semibold text-on-surface">{group.itemCode}</span>
                {group.itemName && <span className="block text-body-xs text-text-grey">{group.itemName}</span>}
                <span className="mt-1 block text-body-xs text-text-grey">
                  {group.lots.map((lot) => `${lot.lotNumber}: ${lot.cartonCount} cartons`).join(" · ")}
                </span>
              </span>
              <span className="shrink-0 text-right font-label text-label-sm font-semibold text-on-surface">
                {group.cartonCount} <span className="font-normal text-text-grey">cartons</span>
              </span>
            </>
          );
          return (
            <li key={group.itemCode}>
              {onSelectItem ? (
                <button
                  type="button"
                  onClick={() => onSelectItem(group.itemCode)}
                  aria-pressed={selectedItemCode === group.itemCode}
                  className={`flex min-h-14 w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue ${selectedItemCode === group.itemCode ? "border-brand-blue bg-brand-blue/5" : "border-outline-variant/50 bg-surface-white hover:bg-surface-light-grey/50"}`}
                >
                  {label}
                </button>
              ) : (
                <div className="flex min-h-14 items-start gap-3 rounded-lg border border-outline-variant/50 bg-surface-white px-3 py-2.5">
                  {label}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
