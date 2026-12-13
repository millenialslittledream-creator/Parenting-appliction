"use client";

import { useState } from "react";
import { localTime, todayValue } from "@/lib/format";
import type { EventData } from "@/lib/types";
import { Check, Field, Form, type Values } from "./ui";

export type Preview = { title?: string; host_name?: string; starts_at?: string; location?: string; description?: string };

/** The invitation as guests see it. Used for the live preview and the RSVP page. */
export function InviteCard({ theme, event }: { theme: string; event: Preview }) {
  return (
    <div className={`theme-${theme} grid min-h-72 content-center gap-3 rounded-2xl border border-line p-8 text-center`}>
      <p className="text-sm">{event.host_name || "Your name"} invites you to</p>
      <p className="text-3xl font-semibold [overflow-wrap:anywhere]">{event.title || "Your event title"}</p>
      <p className="font-medium">{event.starts_at ? localTime(event.starts_at) : "Date and time"}</p>
      <p className="text-sm">{event.location || "Location"}</p>
      {event.description && <p className="whitespace-pre-line text-sm">{event.description}</p>}
    </div>
  );
}

export function eventFields(values: Values) {
  return {
    title: values.title,
    host_name: values.host_name,
    starts_at: values.starts_at,
    timezone: values.timezone,
    location: values.location,
    description: values.description,
    deadline: values.deadline,
    max_party: Number(values.max_party),
    open_rsvp: values.open_rsvp === "on",
  };
}

type FieldsProps = {
  event?: EventData;
  submit: string;
  onSubmit: (values: Values) => Promise<unknown>;
  onPreview: (values: Values) => void;
  children?: React.ReactNode;
};

export function EventForm({ event, submit, onSubmit, onPreview, children }: FieldsProps) {
  const [zones] = useState(() => Intl.supportedValuesOf("timeZone"));
  const zone = event?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <Form submit={submit} onSubmit={onSubmit} onChange={onPreview}>
      {children}
      <Field label="Event title">
        <input className="input" name="title" required maxLength={120} defaultValue={event?.title} />
      </Field>
      <Field label="Host name">
        <input className="input" name="host_name" required maxLength={80} defaultValue={event?.host_name} />
      </Field>
      <Field label="Starts">
        <input className="input" type="datetime-local" name="starts_at" required defaultValue={event?.starts_at.slice(0, 16)} />
      </Field>
      <Field label="Time zone">
        <select className="input" name="timezone" defaultValue={zone}>
          {(zones.includes(zone) ? zones : [zone, ...zones]).map((name) => <option key={name}>{name}</option>)}
        </select>
      </Field>
      <Field label="Location">
        <input className="input" name="location" required maxLength={200} defaultValue={event?.location} />
      </Field>
      <Field label="Message to guests (optional)">
        <textarea className="input" name="description" rows={3} maxLength={1000} defaultValue={event?.description} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Reply by">
          <input className="input" type="date" name="deadline" required min={event ? undefined : todayValue()} defaultValue={event?.deadline} />
        </Field>
        <Field label="Largest party size">
          <input className="input" type="number" name="max_party" min={1} max={20} required defaultValue={event?.max_party ?? 4} />
        </Field>
      </div>
      <Check name="open_rsvp" label="Anyone with the shared link may reply" defaultChecked={event?.open_rsvp} />
    </Form>
  );
}
