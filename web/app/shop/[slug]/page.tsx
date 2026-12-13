"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PackageIcon } from "@phosphor-icons/react";
import { useSession } from "@/components/session";
import { ActionButton, Field, Form, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { money } from "@/lib/format";
import type { Product, Variant } from "@/lib/types";

function stockLabel(variant: Variant) {
  if (variant.available === 0) return "Sold out";
  return variant.available <= 3 ? `Only ${variant.available} left` : "In stock";
}

function Buy({ product }: { product: Product }) {
  const [variantId, setVariantId] = useState(product.variants.find((v) => v.available)?.id ?? product.variants[0]?.id);
  const [added, setAdded] = useState(false);
  const [wished, setWished] = useState(false);
  const { add } = useCart();
  const { me } = useSession();
  const variant = product.variants.find((item) => item.id === variantId);
  if (!variant) return <Notice tone="warn">This product has no options to buy yet.</Notice>;

  return (
    <div className="grid gap-4">
      <p className="text-2xl font-semibold">{money(variant.price_cents)}</p>
      <Form
        submit={variant.available ? "Add to cart" : "Sold out"}
        onChange={() => setAdded(false)}
        onSubmit={async ({ qty, customization }) => {
          if (!variant.available) throw new Error("This option is sold out.");
          add({
            variant_id: variant.id,
            qty: Number(qty),
            customization: customization?.trim() || null,
            slug: product.slug,
            name: product.name,
            label: variant.label,
            price_cents: variant.price_cents,
          });
          setAdded(true);
        }}
      >
        <Field label="Option" hint={stockLabel(variant)}>
          <select className="input" value={variantId} onChange={(event) => setVariantId(event.target.value)}>
            {product.variants.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Quantity">
          <input className="input" type="number" name="qty" min={1} max={Math.min(20, Math.max(1, variant.available))} defaultValue={1} required />
        </Field>
        {product.custom_max_len > 0 && (
          <Field label="Personalisation" hint={`Up to ${product.custom_max_len} characters. Check the spelling.`}>
            <input className="input" name="customization" required maxLength={product.custom_max_len} />
          </Field>
        )}
      </Form>
      {added && (
        <Notice tone="good">
          Added.{" "}
          <Link className="link" href="/cart">
            Go to cart
          </Link>
        </Notice>
      )}
      {me?.user ? (
        <ActionButton
          action={async () => {
            await api(`/wishlist/${variant.id}`, "PUT");
            setWished(true);
          }}
        >
          {wished ? "Saved to wishlist" : "Save to wishlist"}
        </ActionButton>
      ) : (
        <Link className="link text-sm" href={`/signin?next=/shop/${product.slug}`}>
          Sign in to save to a wishlist
        </Link>
      )}
    </div>
  );
}

export default function ProductPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, error } = useApi<Product>(`/products/${slug}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  return (
    <div className="grid gap-8 md:grid-cols-2">
      <div className="grid aspect-square content-center justify-items-center gap-2 rounded-2xl bg-accent-soft text-accent">
        <PackageIcon size={72} aria-hidden />
        <span className="text-sm text-muted">Photo coming soon</span>
      </div>
      <div className="grid content-start gap-4">
        <Link className="link text-sm" href="/shop">
          Back to the shop
        </Link>
        <h1>{data.name}</h1>
        <p>{data.description}</p>
        <Buy product={data} />
        <dl className="muted grid gap-2 border-t border-line pt-4">
          {data.delivery_note && <div>Delivery: {data.delivery_note}</div>}
          <div>Returns: {data.return_terms}</div>
        </dl>
      </div>
    </div>
  );
}
