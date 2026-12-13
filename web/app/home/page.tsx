"use client";

import Link from "next/link";
import { useState } from "react";
import { AddProfile } from "@/components/add-profile";
import { VaccinePopup } from "@/components/care";
import { SignedIn, useSession } from "@/components/session";
import { Empty, Field, Notice, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/api";
import { localTime, money } from "@/lib/format";
import type { GuideCard, Profile, Suggestion, Task } from "@/lib/types";

type Home = {
  profiles: Profile[];
  profile: Profile | null;
  guides: GuideCard[];
  tasks: Task[];
  reminders: (Suggestion & { profile_id: string; profile_name: string })[];
  events: { id: string; title: string; starts_at: string; status: string }[];
  products: { slug: string; name: string; from_cents: number }[];
  unread: number;
};

function Stage({ profile }: { profile: Profile }) {
  return (
    <div className="rounded-2xl bg-accent p-5 text-accent-ink">
      <h2>{profile.name}</h2>
      <p>{profile.status === "active" ? profile.stage_info.label : `Updates are ${profile.status}`}</p>
      {profile.stage_info.aged_out && (
        <p className="mt-2 text-sm">Guides stop at age five. Your records stay here.</p>
      )}
    </div>
  );
}

function Sections({ data }: { data: Home }) {
  return (
    <div className="grid gap-8 lg:grid-cols-[2fr_1fr]">
      <div className="grid content-start gap-6">
        <section className="grid gap-3">
          <h2>For this stage</h2>
          {data.guides.length === 0 && <p className="muted">No stage reading right now.</p>}
          {data.guides.map((guide) => (
            <Link key={guide.slug} href={`/learn/${guide.slug}`} className="panel block">
              <h3>{guide.title}</h3>
              <p className="muted mt-1">{guide.summary}</p>
            </Link>
          ))}
        </section>
        {data.reminders.length > 0 && (
          <section className="grid gap-2">
            <h2>Worth checking</h2>
            <ul className="panel grid gap-2 text-sm">
              {data.reminders.map((item) => (
                <li key={item.key}>
                  <Link className="link" href="/plan">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <aside className="grid content-start gap-6">
        <section className="panel grid gap-2">
          <h3>To do</h3>
          {data.tasks.length === 0 && <p className="muted">Nothing waiting.</p>}
          <ul className="grid gap-1 text-sm">
            {data.tasks.map((task) => (
              <li key={task.id}>{task.title}</li>
            ))}
          </ul>
          <Link className="link text-sm" href="/plan">
            Open your plan
          </Link>
        </section>
        {data.events.length > 0 && (
          <section className="panel grid gap-2">
            <h3>Your events</h3>
            {data.events.map((event) => (
              <Link key={event.id} href={`/events/${event.id}`} className="text-sm">
                <span className="link">{event.title}</span>
                <span className="muted block">{localTime(event.starts_at)}</span>
              </Link>
            ))}
          </section>
        )}
        {data.products.length > 0 && (
          <section className="panel grid gap-2">
            <h3>From the shop</h3>
            {data.products.map((product) => (
              <Link key={product.slug} href={`/shop/${product.slug}`} className="flex justify-between gap-2 text-sm">
                <span className="link">{product.name}</span>
                <span>{money(product.from_cents)}</span>
              </Link>
            ))}
          </section>
        )}
      </aside>
    </div>
  );
}

function FamilyHome() {
  const [profileId, setProfileId] = useState("");
  const { reload: reloadSession } = useSession();
  const { data, error, reload } = useApi<Home>(`/home${profileId ? `?profile_id=${profileId}` : ""}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton rows={4} />;

  if (!data.profile) {
    return (
      <div className="mx-auto grid max-w-lg gap-4">
        <h1>Start with your family</h1>
        <Empty title="No profile yet">Add a pregnancy or a child to see reading for the right week or month.</Empty>
        <AddProfile
          onSaved={() => {
            reload();
            reloadSession();
          }}
        />
      </div>
    );
  }
  const urgent = data.reminders.find((item) => item.kind === "vaccine");
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1>Home</h1>
        {data.profiles.length > 1 && (
          <Field label="Showing">
            <select className="input" value={data.profile.id} onChange={(event) => setProfileId(event.target.value)}>
              {data.profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Stage profile={data.profile} />
      <Sections data={data} />
      {urgent && <VaccinePopup key={urgent.key} item={urgent} onChanged={reload} />}
    </div>
  );
}

export default function HomePage() {
  return <SignedIn>{() => <FamilyHome />}</SignedIn>;
}
