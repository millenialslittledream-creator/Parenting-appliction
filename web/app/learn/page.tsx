"use client";

import Link from "next/link";
import { useState } from "react";
import { Empty, Field, Notice, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/api";
import type { GuideCard } from "@/lib/types";

function range(guide: GuideCard) {
  const unit = guide.stage === "pregnancy" ? "Week" : "Month";
  return guide.from_point === guide.to_point ? `${unit} ${guide.from_point}` : `${unit}s ${guide.from_point} to ${guide.to_point}`;
}

export default function Learn() {
  const [filters, setFilters] = useState({ q: "", stage: "", topic: "", perspective: "" });
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString();
  const { data, error } = useApi<{ items: GuideCard[]; topics: string[] }>(`/guides?${query}`);
  const set = (key: keyof typeof filters) => (event: { target: { value: string } }) =>
    setFilters((current) => ({ ...current, [key]: event.target.value }));

  return (
    <div className="grid gap-6">
      <h1>Learn</h1>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search">
          <input className="input" type="search" value={filters.q} onChange={set("q")} maxLength={100} />
        </Field>
        <Field label="Stage">
          <select className="input" value={filters.stage} onChange={set("stage")}>
            <option value="">All stages</option>
            <option value="pregnancy">Pregnancy</option>
            <option value="child">Birth to five</option>
          </select>
        </Field>
        <Field label="Topic">
          <select className="input" value={filters.topic} onChange={set("topic")}>
            <option value="">All topics</option>
            {data?.topics.map((topic) => <option key={topic}>{topic}</option>)}
          </select>
        </Field>
        <Field label="Written for">
          <select className="input" value={filters.perspective} onChange={set("perspective")}>
            <option value="">Every parent</option>
            <option value="mom">Mom</option>
            <option value="dad">Dad</option>
          </select>
        </Field>
      </div>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {!data && !error && <Skeleton rows={4} />}
      {data?.items.length === 0 && <Empty title="Nothing matches those filters">Try a different word or stage.</Empty>}
      <ul className="grid gap-3 md:grid-cols-2">
        {data?.items.map((guide) => (
          <li key={guide.slug}>
            <Link href={`/learn/${guide.slug}`} className="panel block h-full">
              <h3>{guide.title}</h3>
              <p className="muted mt-1">{guide.summary}</p>
              <p className="mt-3 text-xs font-medium text-accent">
                {range(guide)}, {guide.topic}
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
