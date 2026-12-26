import { Boxes, MapPin, Package } from "@/components/ui/icons";

type Props = {
  cartonsOnHand: number;
  activePallets: number;
  occupiedLocations: number;
};

const numberFormat = new Intl.NumberFormat("en-US");

export function StockViewWarehouseSummary({ cartonsOnHand, activePallets, occupiedLocations }: Props) {
  const metrics = [
    { label: "Cartons On Hand", value: cartonsOnHand, Icon: Boxes, tone: "bg-status-available/10 text-status-available" },
    { label: "Active Pallets", value: activePallets, Icon: Package, tone: "bg-brand-royal-blue/10 text-brand-royal-blue" },
    { label: "Occupied Locations", value: occupiedLocations, Icon: MapPin, tone: "bg-status-pending/10 text-status-pending" },
  ];

  return (
    <section aria-label="Warehouse inventory summary" className="grid gap-2.5 sm:grid-cols-3">
      {metrics.map(({ label, value, Icon, tone }) => (
        <article key={label} className="flex h-[84px] min-w-0 items-center gap-3 rounded-xl border border-outline-variant/50 bg-surface-white px-3.5 shadow-elevation-1">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${tone}`}>
            <Icon size={17} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate font-label text-label-sm font-medium text-text-grey">{label}</p>
            <p className="font-mono text-title-md font-bold tabular-nums text-on-surface">{numberFormat.format(value)}</p>
          </div>
        </article>
      ))}
    </section>
  );
}
