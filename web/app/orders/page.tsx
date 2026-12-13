"use client";

import Link from "next/link";
import { SignedIn } from "@/components/session";
import { ActionButton, Empty, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day, money, words } from "@/lib/format";

type Summary = { token: string; number: number; status: string; total_cents: number; created_at: string };
type Wish = { variant_id: string; label: string; price_cents: number; slug: string; name: string; available: number };

function History() {
  const orders = useApi<Summary[]>("/orders");
  const wishes = useApi<Wish[]>("/wishlist");
  const error = orders.error ?? wishes.error;
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!orders.data || !wishes.data) return <Skeleton />;
  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section className="grid content-start gap-3">
        <h1>Your orders</h1>
        {orders.data.length === 0 && <Empty title="No orders yet" />}
        {orders.data.map((order) => (
          <Link key={order.token} href={`/orders/${order.token}`} className="panel flex justify-between gap-3">
            <span>
              Order {order.number}
              <span className="muted block">
                {day(order.created_at)}, {words(order.status)}
              </span>
            </span>
            <span>{money(order.total_cents)}</span>
          </Link>
        ))}
      </section>
      <section className="grid content-start gap-3">
        <h2>Wishlist</h2>
        {wishes.data.length === 0 && <Empty title="Nothing saved">Save items from a product page.</Empty>}
        {wishes.data.map((wish) => (
          <div key={wish.variant_id} className="panel flex flex-wrap items-center justify-between gap-3">
            <Link href={`/shop/${wish.slug}`}>
              <span className="link">{wish.name}</span>
              <span className="muted block">
                {wish.label}, {money(wish.price_cents)}
                {wish.available ? "" : ", sold out"}
              </span>
            </Link>
            <ActionButton
              action={async () => {
                await api(`/wishlist/${wish.variant_id}`, "DELETE");
                wishes.reload();
              }}
            >
              Remove
            </ActionButton>
          </div>
        ))}
      </section>
    </div>
  );
}

export default function OrdersPage() {
  return <SignedIn>{() => <History />}</SignedIn>;
}
