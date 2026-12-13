"use client";

import { useMemo, useSyncExternalStore } from "react";

export type CartItem = {
  variant_id: string;
  qty: number;
  customization: string | null;
  slug: string;
  name: string;
  label: string;
  price_cents: number;
};

const KEY = "ld_cart";
const CHANGED = "ld-cart-changed";

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function parse(raw: string): CartItem[] {
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? (value as CartItem[]) : [];
  } catch {
    return [];
  }
}

function save(items: CartItem[]) {
  localStorage.setItem(KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(CHANGED));
}

const same = (a: CartItem, b: CartItem) => a.variant_id === b.variant_id && a.customization === b.customization;

export function useCart() {
  const raw = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY) ?? "[]",
    () => "[]",
  );
  const items = useMemo(() => parse(raw), [raw]);
  return {
    items,
    count: items.reduce((sum, item) => sum + item.qty, 0),
    add(next: CartItem) {
      const found = items.find((item) => same(item, next));
      save(
        found
          ? items.map((item) => (item === found ? { ...item, qty: Math.min(20, item.qty + next.qty) } : item))
          : [...items, next],
      );
    },
    setQty(target: CartItem, qty: number) {
      save(items.map((item) => (same(item, target) ? { ...item, qty } : item)));
    },
    remove(target: CartItem) {
      save(items.filter((item) => !same(item, target)));
    },
    clear: () => save([]),
  };
}
