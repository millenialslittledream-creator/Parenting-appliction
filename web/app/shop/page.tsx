"use client";

import Link from "next/link";
import { useState } from "react";
import { PackageIcon } from "@phosphor-icons/react";
import { Empty, Field, Notice, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/api";
import { money } from "@/lib/format";
import type { Product } from "@/lib/types";

export default function Shop() {
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("");
  const query = new URLSearchParams(Object.entries({ q, category }).filter(([, value]) => value)).toString();
  const { data, error } = useApi<{ items: Product[]; categories: string[] }>(`/products?${query}`);

  return (
    <div className="grid gap-6">
      <h1>Shop</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:max-w-2xl">
        <Field label="Search">
          <input className="input" type="search" value={q} onChange={(event) => setQ(event.target.value)} />
        </Field>
        <Field label="Category">
          <select className="input" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Everything</option>
            {data?.categories.map((name) => <option key={name}>{name}</option>)}
          </select>
        </Field>
      </div>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {!data && !error && <Skeleton rows={4} />}
      {data?.items.length === 0 && <Empty title="No products match" />}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data?.items.map((product) => {
          const price = Math.min(...product.variants.map((variant) => variant.price_cents));
          const soldOut = product.variants.every((variant) => variant.available === 0);
          return (
            <li key={product.id}>
              <Link href={`/shop/${product.slug}`} className="panel grid h-full content-start gap-2">
                {/* Product photography is not supplied yet. */}
                <span className="grid aspect-square place-items-center rounded-[10px] bg-accent-soft text-accent">
                  <PackageIcon size={40} aria-hidden />
                  <span className="text-xs text-muted">Photo coming soon</span>
                </span>
                <h3>{product.name}</h3>
                <p className="font-medium">{soldOut ? "Sold out" : `From ${money(price)}`}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
