"use client";

import { useState } from "react";
import { MapPinIcon } from "@phosphor-icons/react";
import { Badge, CopyButton, Empty, Field, Notice, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/api";
import { day, words } from "@/lib/format";

type Provider = {
  id: string;
  name: string;
  category: string;
  city: string;
  description: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  offer: string | null;
  offer_code: string | null;
  offer_expires: string | null;
  offer_expired: boolean;
  verified_on: string;
};

function Listing({ provider }: { provider: Provider }) {
  return (
    <li className="grid gap-2 py-5">
      <h3>{provider.name}</h3>
      <p className="muted flex items-center gap-1">
        <MapPinIcon aria-hidden /> {provider.city}, {words(provider.category)}. Checked {day(provider.verified_on)}.
      </p>
      <p className="text-sm">{provider.description}</p>
      <p className="flex flex-wrap gap-4 text-sm">
        {provider.phone && <a className="link" href={`tel:${provider.phone}`}>{provider.phone}</a>}
        {provider.email && <a className="link" href={`mailto:${provider.email}`}>{provider.email}</a>}
        {provider.website && (
          <a className="link" href={provider.website} target="_blank" rel="noreferrer">
            Website
          </a>
        )}
      </p>
      {provider.offer && (
        <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-accent-soft p-3 text-sm">
          <span>
            {provider.offer}
            {provider.offer_expires ? `, until ${day(provider.offer_expires)}` : ""}
          </span>
          {provider.offer_code && <CopyButton text={provider.offer_code} label={`Copy code ${provider.offer_code}`} />}
        </div>
      )}
      {provider.offer_expired && <span><Badge>Offer expired</Badge></span>}
    </li>
  );
}

export default function Local() {
  const [city, setCity] = useState("");
  const [category, setCategory] = useState("");
  const query = new URLSearchParams(Object.entries({ city, category }).filter(([, value]) => value)).toString();
  const { data, error } = useApi<{ items: Provider[]; cities: string[] }>(`/providers?${query}`);
  return (
    <div className="mx-auto grid max-w-3xl gap-5">
      <h1>Local photographers and planners</h1>
      <Notice tone="warn">These listings are made-up examples while real businesses are being signed up.</Notice>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="City">
          <select className="input" value={city} onChange={(event) => setCity(event.target.value)}>
            <option value="">All cities</option>
            {data?.cities.map((name) => <option key={name}>{name}</option>)}
          </select>
        </Field>
        <Field label="Service">
          <select className="input" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">All services</option>
            <option value="photographer">Photographer</option>
            <option value="decorator">Decorator</option>
            <option value="event_manager">Event manager</option>
          </select>
        </Field>
      </div>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {!data && !error && <Skeleton />}
      {data?.items.length === 0 && <Empty title="No listings here yet">Try another city or service.</Empty>}
      <ul className="divide-y divide-line">
        {data?.items.map((provider) => <Listing key={provider.id} provider={provider} />)}
      </ul>
    </div>
  );
}
