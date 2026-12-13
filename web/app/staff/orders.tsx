"use client";

import { ActionButton, Badge, Confirm, Empty, Field, Form } from "@/components/ui";
import { api } from "@/lib/api";
import { cents, day, money, words } from "@/lib/format";
import type { Order, OrderLine } from "@/lib/types";
import { Loaded } from "./shared";

type Dashboard = {
  roles: string[];
  orders_to_act: number;
  orders_to_reconcile: number;
  content_waiting: number;
  design_requests: number;
  failed_sends: number;
  low_stock: { sku: string; name: string; label: string; on_hand: number }[];
  expiring_offers: { name: string; offer_code: string; offer_expires: string }[];
};

export function Overview() {
  return (
    <Loaded<Dashboard> path="/staff/dashboard">
      {(data) => (
        <div className="grid gap-4">
          <p className="muted">Your roles: {data.roles.join(", ")}</p>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {(["orders_to_act", "orders_to_reconcile", "content_waiting", "design_requests", "failed_sends"] as const).map((key) => (
              <div key={key} className="panel">
                <dd className="text-2xl font-semibold">{data[key]}</dd>
                <dt className="muted block first-letter:uppercase">{words(key)}</dt>
              </div>
            ))}
          </dl>
          <div className="panel">
            <h3>Low stock</h3>
            {data.low_stock.length === 0 && <p className="muted">Nothing is low.</p>}
            <ul className="text-sm">
              {data.low_stock.map((item) => (
                <li key={item.sku}>
                  {item.name}, {item.label}: {item.on_hand} left
                </li>
              ))}
            </ul>
          </div>
          {data.expiring_offers.length > 0 && (
            <div className="panel">
              <h3>Offers ending soon or just ended</h3>
              <ul className="text-sm">
                {data.expiring_offers.map((offer) => (
                  <li key={offer.name}>
                    {offer.name} ({offer.offer_code}): {day(offer.offer_expires)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Loaded>
  );
}

type StaffOrder = Order & { id: string };
type Act = { order: StaffOrder; reload: () => void };

function Ship({ order, reload }: Act) {
  const open = order.lines.filter((line) => line.qty - line.shipped_qty - line.refunded_qty > 0);
  return (
    <Form
      submit="Record shipment"
      resetOnSuccess
      onSubmit={async (values) => {
        const lines = open.map((line) => ({ line_id: line.id, qty: Number(values[line.id]) })).filter((line) => line.qty > 0);
        await api(`/staff/orders/${order.id}/ship`, "POST", { tracking: values.tracking, lines });
        reload();
      }}
    >
      <Field label="Tracking number">
        <input className="input" name="tracking" required minLength={3} maxLength={80} />
      </Field>
      {open.map((line) => (
        <Field key={line.id} label={`Ship ${line.name}, ${line.label}`}>
          <input className="input" type="number" name={line.id} min={0} max={line.qty - line.shipped_qty - line.refunded_qty} defaultValue={line.qty - line.shipped_qty - line.refunded_qty} />
        </Field>
      ))}
    </Form>
  );
}

function Refund({ order, reload }: Act) {
  return (
    <Form
      submit="Record refund (test)"
      resetOnSuccess
      onSubmit={async ({ amount, line_id, qty }) => {
        await api(`/staff/orders/${order.id}/refund`, "POST", {
          amount_cents: cents(amount),
          lines: line_id && Number(qty) ? [{ line_id, qty: Number(qty) }] : [],
          reference: crypto.randomUUID(),
        });
        reload();
      }}
    >
      <Field label="Amount in dollars">
        <input className="input" type="number" name="amount" required min="0.01" step="0.01" />
      </Field>
      <Field label="Item returned or removed (optional)">
        <select className="input" name="line_id">
          <option value="">Money only</option>
          {order.lines.map((line) => (
            <option key={line.id} value={line.id}>
              {line.name}, {line.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Units">
        <input className="input" type="number" name="qty" min={0} defaultValue={0} />
      </Field>
    </Form>
  );
}

function Restock({ order, line, reload }: Act & { line: OrderLine }) {
  return (
    <ActionButton
      action={async () => {
        await api(`/staff/orders/${order.id}/restock`, "POST", { line_id: line.id, qty: 1 });
        reload();
      }}
    >
      Restock 1 inspected {line.name}
    </ActionButton>
  );
}

function OrderCard({ order, reload }: Act) {
  const post = (path: string, body?: object) => async () => {
    await api(`/staff/orders/${order.id}/${path}`, "POST", body);
    reload();
  };
  const paid = order.payments.some((p) => p.kind === "charge" && p.outcome === "succeed");
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            Order {order.number}, {money(order.total_cents)}
          </p>
          <p className="muted">
            {order.address.name}, {order.address.city} {order.address.state}
          </p>
        </div>
        <Badge tone={order.status === "needs_review" ? "bad" : "info"}>{words(order.status)}</Badge>
      </div>
      <ul className="text-sm">
        {order.lines.map((line) => (
          <li key={line.id}>
            {line.qty} x {line.name}, {line.label}
            {line.customization ? `, "${line.customization}"` : ""}, shipped {line.shipped_qty}, refunded {line.refunded_qty}
          </li>
        ))}
      </ul>
      {order.status === "needs_review" && (
        <div className="flex flex-wrap gap-2">
          <ActionButton action={post("reconcile", { action: "allocate" })}>Allocate stock</ActionButton>
          <Confirm label="Refund in full" title="Refund this order?" summary={money(order.total_cents)} action={post("reconcile", { action: "refund" })} />
        </div>
      )}
      {order.status === "shipped" && <ActionButton action={post("deliver")}>Mark delivered</ActionButton>}
      <div className="flex flex-wrap gap-2">
        {order.lines
          .filter((line) => !line.customization && Math.min(line.refunded_qty, line.shipped_qty) > 0)
          .map((line) => <Restock key={line.id} order={order} line={line} reload={reload} />)}
      </div>
      {["paid", "processing", "partially_refunded"].includes(order.status) && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Ship</summary>
          <div className="mt-3">
            <Ship order={order} reload={reload} />
          </div>
        </details>
      )}
      {paid && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Refund</summary>
          <div className="mt-3">
            <Refund order={order} reload={reload} />
          </div>
        </details>
      )}
    </li>
  );
}

export function Orders() {
  return (
    <Loaded<StaffOrder[]> path="/staff/orders">
      {(orders, reload) => (
        <>
          {orders.length === 0 && <Empty title="No orders yet" />}
          <ul className="grid gap-3 lg:grid-cols-2">
            {orders.map((order) => <OrderCard key={order.id} order={order} reload={reload} />)}
          </ul>
        </>
      )}
    </Loaded>
  );
}
