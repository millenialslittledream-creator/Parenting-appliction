"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session";
import { Totals } from "@/components/totals";
import { Empty, Field, Form, Notice, type Values } from "@/components/ui";
import { api } from "@/lib/api";
import { type CartItem, useCart } from "@/lib/cart";
import { money } from "@/lib/format";
import type { Totals as Quote } from "@/lib/types";

const STATES =
  "AL AK AZ AR CA CO CT DC DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  );

function Lines() {
  const { items, setQty, remove } = useCart();
  return (
    <ul className="grid gap-3">
      {items.map((item) => (
        <li key={`${item.variant_id}:${item.customization}`} className="panel flex flex-wrap items-center gap-3">
          <div className="grow">
            <Link className="font-medium" href={`/shop/${item.slug}`}>
              {item.name}
            </Link>
            <p className="muted">
              {item.label}
              {item.customization ? `, "${item.customization}"` : ""}, {money(item.price_cents)} each
            </p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            Qty
            <input
              className="input w-20"
              type="number"
              min={1}
              max={20}
              value={item.qty}
              onChange={(event) => setQty(item, Math.min(20, Math.max(1, Number(event.target.value))))}
            />
          </label>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => remove(item)}>
            Remove
          </button>
        </li>
      ))}
    </ul>
  );
}

function shipping(values: Values) {
  return { state: values.state, delivery: values.delivery, discount_code: values.discount_code || null };
}

function lineItems(items: CartItem[]) {
  return items.map(({ variant_id, qty, customization }) => ({ variant_id, qty, customization }));
}

type Quoted = { totals: Quote; values: Values; key: string; cart: string };

function Checkout() {
  const router = useRouter();
  const { me } = useSession();
  const { items, clear } = useCart();
  const [quoted, setQuoted] = useState<Quoted | null>(null);
  const cart = JSON.stringify(lineItems(items));
  // A changed cart or form makes the shown total stale.
  const current = quoted?.cart === cart ? quoted : null;

  async function review(values: Values) {
    const totals = await api<Quote>("/quote", "POST", { items: lineItems(items), ...shipping(values) });
    setQuoted({ totals, values, key: crypto.randomUUID(), cart });
  }

  async function place({ totals, values, key }: Quoted) {
    const result = await api<{ token: string }>("/orders", "POST", {
      items: lineItems(items),
      ...shipping(values),
      email: values.email,
      address: { name: values.name, line1: values.line1, line2: values.line2, city: values.city, zip: values.zip },
      gift_message: values.gift_message || null,
      idempotency_key: key,
      expected_total_cents: totals.total_cents,
    });
    clear();
    router.push(`/orders/${result.token}`);
  }

  return (
    <div className="grid content-start gap-4">
      <h2>Delivery</h2>
      <Form submit="Review total" onSubmit={review} onChange={() => setQuoted(null)}>
        <Field label="Email for the receipt">
          <input key={me?.user?.email} className="input" type="email" name="email" required defaultValue={me?.user?.email} autoComplete="email" />
        </Field>
        <Field label="Recipient name">
          <input className="input" name="name" required maxLength={80} autoComplete="name" />
        </Field>
        <Field label="Address">
          <input className="input" name="line1" required maxLength={120} autoComplete="address-line1" />
        </Field>
        <Field label="Apartment or unit (optional)">
          <input className="input" name="line2" maxLength={120} autoComplete="address-line2" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="City">
            <input className="input" name="city" required maxLength={60} autoComplete="address-level2" />
          </Field>
          <Field label="State">
            <select className="input" name="state" required autoComplete="address-level1">
              <option value="">Choose</option>
              {STATES.map((code) => <option key={code}>{code}</option>)}
            </select>
          </Field>
          <Field label="ZIP code">
            <input className="input" name="zip" required pattern="\d{5}(-\d{4})?" inputMode="numeric" autoComplete="postal-code" />
          </Field>
        </div>
        <Field label="Delivery speed">
          <select className="input" name="delivery">
            <option value="standard">Standard</option>
            <option value="express">Express</option>
          </select>
        </Field>
        <Field label="Gift message (optional)">
          <input className="input" name="gift_message" maxLength={200} />
        </Field>
        <Field label="Discount code (optional)" hint="Try WELCOME10 on orders over $30.">
          <input className="input" name="discount_code" maxLength={30} />
        </Field>
      </Form>
      {current && (
        <div className="panel grid gap-3">
          <Totals totals={current.totals} />
          <Form submit="Place order" onSubmit={() => place(current)}>
            <Notice>Payment is simulated on the next screen. No card details are collected.</Notice>
          </Form>
        </div>
      )}
    </div>
  );
}

export default function CartPage() {
  const { items } = useCart();
  if (!items.length) {
    return (
      <div className="grid gap-4">
        <h1>Cart</h1>
        <Empty title="Your cart is empty">
          <Link className="link" href="/shop">
            Browse the shop
          </Link>
        </Empty>
      </div>
    );
  }
  return (
    <div className="grid gap-6">
      <h1>Cart and checkout</h1>
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="grid content-start gap-4">
          <Lines />
          <p className="muted">Items are held for 15 minutes once you place the order.</p>
        </div>
        <Checkout />
      </div>
    </div>
  );
}
