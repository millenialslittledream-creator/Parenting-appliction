import { money } from "@/lib/format";
import type { Totals as Amounts } from "@/lib/types";

export function Totals({ totals }: { totals: Amounts }) {
  const rows: [string, number][] = [
    ["Items", totals.subtotal_cents],
    ...(totals.discount_cents ? [["Discount", -totals.discount_cents] as [string, number]] : []),
    ["Shipping", totals.shipping_cents],
    ["Tax", totals.tax_cents],
  ];
  return (
    <dl className="grid gap-1 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between">
          <dt>{label}</dt>
          <dd>{money(value)}</dd>
        </div>
      ))}
      <div className="flex justify-between border-t border-line pt-2 text-lg font-semibold">
        <dt>Total</dt>
        <dd>{money(totals.total_cents)}</dd>
      </div>
    </dl>
  );
}
