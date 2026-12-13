"use client";

import Link from "next/link";
import { useState } from "react";
import { useApi } from "@/lib/api";
import type { GuideCard } from "@/lib/types";
import { Notice, Skeleton } from "./ui";

const STAGES = {
  pregnancy: { label: "Pregnancy", min: 4, max: 40, start: 20, unit: "Week" },
  child: { label: "Child", min: 0, max: 59, start: 8, unit: "Month" },
} as const;

/** A working slice of the product: real guides for the week or month picked. */
export function StagePreview() {
  const [stage, setStage] = useState<keyof typeof STAGES>("pregnancy");
  const [point, setPoint] = useState<number>(STAGES.pregnancy.start);
  const { data, error } = useApi<{ items: GuideCard[] }>(`/guides?stage=${stage}&point=${point}`);
  const range = STAGES[stage];

  return (
    <div className="panel grid gap-4">
      <div role="group" aria-label="Stage" className="flex gap-2">
        {(Object.keys(STAGES) as (keyof typeof STAGES)[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={stage === key}
            className={`btn btn-sm ${stage === key ? "btn-primary" : "btn-quiet"}`}
            onClick={() => {
              setStage(key);
              setPoint(STAGES[key].start);
            }}
          >
            {STAGES[key].label}
          </button>
        ))}
      </div>
      <label className="grid gap-1 text-sm font-medium">
        {range.unit} {point}
        <input
          type="range"
          min={range.min}
          max={range.max}
          value={point}
          onChange={(event) => setPoint(Number(event.target.value))}
          className="w-full accent-(--accent)"
        />
      </label>
      <div className="min-h-48" aria-live="polite">
        {error && <Notice tone="bad">{error.message}</Notice>}
        {!data && !error && <Skeleton rows={2} />}
        {data?.items.length === 0 && <p className="muted">No guide for this point yet.</p>}
        <ul className="grid gap-3">
          {data?.items.slice(0, 2).map((guide) => (
            <li key={guide.slug}>
              <Link href={`/learn/${guide.slug}`} className="block rounded-[10px] bg-accent-soft p-4">
                <span className="font-medium">{guide.title}</span>
                <span className="muted mt-1 block">{guide.summary}</span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
