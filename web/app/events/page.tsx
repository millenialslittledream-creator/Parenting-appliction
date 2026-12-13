"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { eventFields, EventForm, InviteCard, type Preview } from "@/components/events";
import { SignedIn } from "@/components/session";
import { Badge, Check, Empty, Field, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { localTime, money } from "@/lib/format";
import type { Template } from "@/lib/types";

type Summary = { id: string; title: string; starts_at: string; status: string };

function Studio({ templates }: { templates: Template[] }) {
  const router = useRouter();
  const [templateId, setTemplateId] = useState(templates[0].id);
  const [preview, setPreview] = useState<Preview>({});
  const [bespoke, setBespoke] = useState(false);
  const template = templates.find((item) => item.id === templateId) ?? templates[0];

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <EventForm
        submit="Save draft"
        onPreview={(values) => {
          setPreview(values);
          setBespoke(values.bespoke === "on");
        }}
        onSubmit={async (values) => {
          const event = await api<{ id: string }>("/events", "POST", {
            ...eventFields(values),
            template_id: templateId,
            bespoke: values.bespoke === "on",
            brief: values.brief || null,
          });
          router.push(`/events/${event.id}`);
        }}
      >
        <Field label="Design">
          <select className="input" value={templateId} onChange={(event) => setTemplateId(event.target.value)}>
            {templates.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}, {item.price_cents ? money(item.price_cents) : "free"}
              </option>
            ))}
          </select>
        </Field>
        <Check name="bespoke" label="Ask our designer for a custom design instead" />
        {bespoke && (
          <Field label="What would you like?" hint="We reply with a price before any work starts.">
            <textarea className="input" name="brief" rows={3} required maxLength={2000} />
          </Field>
        )}
      </EventForm>
      <div className="lg:sticky lg:top-24 lg:self-start">
        <InviteCard theme={template.theme} event={preview} />
      </div>
    </div>
  );
}

function Events() {
  const events = useApi<Summary[]>("/events");
  const templates = useApi<Template[]>("/templates");
  const error = events.error ?? templates.error;
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!events.data || !templates.data) return <Skeleton />;
  return (
    <div className="grid gap-8">
      <section className="grid gap-3">
        <h1>Your events</h1>
        {events.data.length === 0 && <Empty title="No events yet">Create your first invitation below.</Empty>}
        <ul className="grid gap-3 md:grid-cols-2">
          {events.data.map((event) => (
            <li key={event.id}>
              <Link href={`/events/${event.id}`} className="panel flex items-start justify-between gap-3">
                <span>
                  <span className="font-medium">{event.title}</span>
                  <span className="muted block">{localTime(event.starts_at)}</span>
                </span>
                <Badge tone={event.status === "published" ? "good" : "info"}>{event.status}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section className="grid gap-4">
        <h2>Create an invitation</h2>
        {templates.data.length > 0 && <Studio templates={templates.data} />}
      </section>
    </div>
  );
}

export default function EventsPage() {
  return <SignedIn>{() => <Events />}</SignedIn>;
}
