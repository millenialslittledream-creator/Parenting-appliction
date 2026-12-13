"use client";

import { useParams } from "next/navigation";
import { Totals } from "@/components/totals";
import { ActionButton, Badge, Confirm, CopyButton, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day, money, words } from "@/lib/format";
import type { Order } from "@/lib/types";

const OUTCOMES = [
  ["succeed", "Pay (test)", "btn btn-primary btn-sm"],
  ["decline", "Test a declined card", "btn btn-quiet btn-sm"],
  ["delay", "Test a delayed payment", "btn btn-quiet btn-sm"],
] as const;

function Payment({ order, reload }: { order: Order; reload: () => void }) {
  const held = order.reserved_until && new Date(order.reserved_until) > new Date();
  return (
    <section className="panel grid gap-3">
      <h2>Payment</h2>
      {order.payment_status === "declined" && <Notice tone="bad">The test payment was declined. You can try again.</Notice>}
      {order.payment_status === "pending" && order.payments.length > 0 && (
        <Notice tone="warn">Payment is still pending. The order is not confirmed yet.</Notice>
      )}
      <p className="muted">
        {held ? "Items are held for 15 minutes from ordering." : "The hold on these items has ended. Paying now needs a manual check."}{" "}
        This is a simulator: no card details are collected and no money moves.
      </p>
      <div className="flex flex-wrap gap-2">
        {OUTCOMES.map(([outcome, label, className]) => (
          <ActionButton
            key={outcome}
            className={className}
            action={async () => {
              await api(`/orders/${order.token}/pay`, "POST", { outcome, reference: crypto.randomUUID() });
              reload();
            }}
          >
            {label}
          </ActionButton>
        ))}
        <Confirm
          label="Cancel order"
          title="Cancel this order?"
          summary="The items are released. Nothing has been charged."
          action={async () => {
            await api(`/orders/${order.token}/cancel`, "POST");
            reload();
          }}
        />
      </div>
    </section>
  );
}

export default function OrderPage() {
  const { token } = useParams<{ token: string }>();
  const { data: order, error, reload } = useApi<Order>(`/orders/${token}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!order) return <Skeleton />;
  return (
    <div className="mx-auto grid max-w-2xl gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>Order {order.number}</h1>
        <CopyButton text={`/orders/${order.token}`} label="Copy order link" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge tone={order.status === "cancelled" ? "warn" : "good"}>Order: {words(order.status)}</Badge>
        <Badge tone={order.payment_status === "paid" ? "good" : "warn"}>Payment: {words(order.payment_status)}</Badge>
      </div>
      <p className="muted">Keep this page&apos;s link. It is how you get back to the order without an account.</p>
      {order.status === "needs_review" && (
        <Notice tone="warn">Payment arrived after the items were released. Our team will arrange stock or a refund.</Notice>
      )}
      <ul className="panel grid gap-3">
        {order.lines.map((line) => (
          <li key={line.id} className="flex justify-between gap-3 text-sm">
            <span>
              {line.qty} x {line.name}, {line.label}
              {line.customization ? `, "${line.customization}"` : ""}
              {line.shipped_qty > 0 && <span className="muted block">{line.shipped_qty} shipped</span>}
              {line.refunded_qty > 0 && <span className="muted block">{line.refunded_qty} refunded</span>}
            </span>
            <span>{money(line.unit_cents * line.qty)}</span>
          </li>
        ))}
      </ul>
      <Totals totals={order} />
      <p className="text-sm">
        To {order.address.name}, {[order.address.line1, order.address.line2].filter(Boolean).join(" ")},{" "}
        {order.address.city}, {order.address.state} {order.address.zip} ({order.delivery})
      </p>
      {order.shipments.map((shipment) => (
        <Notice key={shipment.tracking}>
          Shipped {day(shipment.at)}, tracking {shipment.tracking}
          {shipment.delivered_at ? `, delivered ${day(shipment.delivered_at)}` : ""}
        </Notice>
      ))}
      {order.status === "pending_payment" && <Payment order={order} reload={reload} />}
    </div>
  );
}
