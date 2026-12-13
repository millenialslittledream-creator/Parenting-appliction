"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { eventFields, EventForm, InviteCard, type Preview } from "@/components/events";
import { SignedIn } from "@/components/session";
import { ActionButton, Badge, Check, Confirm, CopyButton, Empty, Field, Form, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { cents, money, partySize } from "@/lib/format";
import type { EventDetail, Guest } from "@/lib/types";

type Part = { data: EventDetail; reload: () => void };

function Fee({ data, reload }: Part) {
  const { event, fee_due_cents: due } = data;
  if (due === null) return <Notice>We will send a price for your custom design. Nothing is charged until you agree.</Notice>;
  return (
    <Form
      submit={due ? `Pay ${money(due)} (test)` : "Send a tip (test)"}
      resetOnSuccess
      onSubmit={async ({ tip }) => {
        await api(`/events/${event.id}/pay`, "POST", { tip_cents: cents(tip), outcome: "succeed", reference: crypto.randomUUID() });
        reload();
      }}
    >
      <p className="muted">{due ? "This is a paid design." : "This design is free. A tip is optional."} Payment is simulated.</p>
      <Field label="Tip in dollars (optional)">
        <input className="input" type="number" name="tip" min={0} max={200} step="0.01" defaultValue={0} />
      </Field>
    </Form>
  );
}

function Design({ data, reload }: Part) {
  const { design, event } = data;
  if (!design) return null;
  const left = design.revisions_allowed - design.revisions_used;
  const answer = (approve: boolean, note = "") => api(`/events/${event.id}/design`, "POST", { approve, note }).then(reload);
  return (
    <section className="panel grid gap-3">
      <h2>Custom design</h2>
      <p className="muted">Your brief: {design.brief}</p>
      {design.price_cents !== null && (
        <p className="text-sm">
          Price {money(design.price_cents)}, {left} {left === 1 ? "revision" : "revisions"} left, about {design.turnaround_days} days.
        </p>
      )}
      {design.proof_text && (
        <div className="rounded-[10px] bg-accent-soft p-4 text-sm">
          <p className="font-medium">Proof {design.proof_version}</p>
          <p className="whitespace-pre-line">{design.proof_text}</p>
        </div>
      )}
      {design.status === "approved" && !design.approval_current && (
        <Notice tone="warn">Event details changed after you approved. Approve the proof again before publishing.</Notice>
      )}
      {design.status === "changes" && <Notice>Changes requested: {design.change_note}</Notice>}
      {(design.status === "proof_ready" || (design.status === "approved" && !design.approval_current)) && (
        <>
          <ActionButton className="btn btn-primary btn-sm" action={() => answer(true)}>
            Approve this proof
          </ActionButton>
          {left > 0 && (
            <Form submit="Request changes" resetOnSuccess onSubmit={({ note }) => answer(false, note)}>
              <Field label="What should change?">
                <textarea className="input" name="note" rows={2} required maxLength={1000} />
              </Field>
            </Form>
          )}
        </>
      )}
    </section>
  );
}

function Publish({ data, reload }: Part) {
  const { event } = data;
  const post = (path: string) => async () => {
    await api(`/events/${event.id}/${path}`, "POST");
    reload();
  };
  if (event.status === "cancelled") return <Notice tone="warn">This event was cancelled.</Notice>;
  return (
    <section className="panel grid gap-3">
      <h2>{event.status === "draft" ? "Publish" : "Share"}</h2>
      {!(event.paid && !data.fee_due_cents) && <Fee data={data} reload={reload} />}
      {event.status === "draft" ? (
        <ActionButton className="btn btn-primary" action={post("publish")}>
          Publish invitation
        </ActionButton>
      ) : (
        <div className="flex flex-wrap gap-2">
          <CopyButton text={`/rsvp/${event.share_token}`} label="Copy shared link" />
          <a className="btn btn-quiet btn-sm" href={`/rsvp/${event.share_token}`} target="_blank" rel="noreferrer">
            View as guest
          </a>
          <Confirm
            label="Replace link"
            title="Replace the shared link?"
            summary="The old link stops working. Personal guest links are not affected."
            action={post("revoke-link")}
          />
        </div>
      )}
      <Confirm
        label="Cancel event"
        title="Cancel this event?"
        summary="Guests you can message are told it is cancelled, and replies close. This cannot be undone."
        action={post("cancel")}
      />
    </section>
  );
}

function GuestRow({ guest, data, reload }: Part & { guest: Guest }) {
  const base = `/events/${data.event.id}/guests/${guest.id}`;
  return (
    <li className="grid gap-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{guest.name}</p>
          <p className="muted">
            {[guest.email, guest.phone].filter(Boolean).join(", ") || "No contact details"}
            {guest.response === "attending" && `, ${partySize(guest.adults, guest.children)}`}
          </p>
          {guest.note && <p className="text-sm">&ldquo;{guest.note}&rdquo;</p>}
        </div>
        <Badge tone={guest.response === "attending" ? "good" : guest.response === "declined" ? "bad" : "info"}>
          {guest.response === "invited" ? "no reply" : guest.response}
        </Badge>
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={`/rsvp/${guest.token}`} label="Copy personal link" />
        <Confirm
          label="Remove"
          title={`Remove ${guest.name}?`}
          summary="Their personal link stops working and their reply is deleted."
          action={async () => {
            await api(base, "DELETE");
            reload();
          }}
        />
      </div>
      <details>
        <summary className="cursor-pointer text-sm">Correct their reply</summary>
        <Form
          submit="Save reply"
          className="mt-2 grid gap-3 sm:grid-cols-4"
          onSubmit={async ({ response, adults, children, max_party }) => {
            await api(base, "PUT", { response, adults: Number(adults), children: Number(children), max_party: Number(max_party) });
            reload();
          }}
        >
          <Field label="Reply">
            <select className="input" name="response" defaultValue={guest.response}>
              <option value="invited">No reply</option>
              <option value="attending">Attending</option>
              <option value="declined">Declined</option>
            </select>
          </Field>
          {(["adults", "children", "max_party"] as const).map((name) => (
            <Field key={name} label={name === "max_party" ? "Limit" : name === "adults" ? "Adults" : "Children"}>
              <input className="input" type="number" name={name} min={name === "max_party" ? 1 : 0} max={20} defaultValue={guest[name]} />
            </Field>
          ))}
        </Form>
      </details>
    </li>
  );
}

function SendPanel({ data, reload }: Part) {
  const [result, setResult] = useState("");
  return (
    <div className="grid gap-3">
      <Form
        submit="Send"
        onSubmit={async (values) => {
          const channels = (["email", "sms"] as const).filter((channel) => values[channel] === "on");
          if (!channels.length) throw new Error("Choose email, text or both.");
          const sent = await api<Record<string, number>>(`/events/${data.event.id}/send`, "POST", { purpose: values.purpose, channels });
          setResult(
            `Queued ${sent.sent}. Opted out ${sent.suppressed}, already sent ${sent.duplicate}, no permission ${sent.no_permission}.`,
          );
          reload();
        }}
      >
        <Field label="Message">
          <select className="input" name="purpose">
            <option value="invite">Invitation</option>
            <option value="reminder">Reminder to people who have not replied</option>
          </select>
        </Field>
        <div className="flex gap-4">
          <Check name="email" label="Email" defaultChecked />
          <Check name="sms" label="Text (only guests who opted in)" />
        </div>
      </Form>
      {result && <Notice tone="good">{result}</Notice>}
      <Notice>Email and text delivery are not connected yet. Messages are recorded here only, so share links yourself.</Notice>
    </div>
  );
}

function Guests({ data, reload }: Part) {
  const { counts, guests, event } = data;
  return (
    <section className="panel grid gap-4">
      <h2>Guests</h2>
      <dl className="grid grid-cols-3 gap-3 text-center sm:grid-cols-6">
        {(Object.keys(counts) as (keyof typeof counts)[]).map((key) => (
          <div key={key} className="rounded-[10px] bg-accent-soft p-2">
            <dd className="text-xl font-semibold">{counts[key]}</dd>
            <dt className="text-xs capitalize">{key}</dt>
          </div>
        ))}
      </dl>
      <Form
        submit="Add guest"
        resetOnSuccess
        onSubmit={async ({ name, email, phone }) => {
          await api(`/events/${event.id}/guests`, "POST", { name, email: email || null, phone: phone || null });
          reload();
        }}
      >
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name">
            <input className="input" name="name" required maxLength={80} />
          </Field>
          <Field label="Email (optional)">
            <input className="input" type="email" name="email" />
          </Field>
          <Field label="Phone (optional)">
            <input className="input" type="tel" name="phone" />
          </Field>
        </div>
      </Form>
      {guests.length === 0 && <Empty title="No guests yet" />}
      <ul className="divide-y divide-line">
        {guests.map((guest) => <GuestRow key={guest.id} guest={guest} data={data} reload={reload} />)}
      </ul>
      {event.status === "published" && guests.length > 0 && <SendPanel data={data} reload={reload} />}
      {data.messages.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Message log ({data.messages.length})</summary>
          <ul className="muted mt-2 grid gap-1">
            {data.messages.map((message, index) => (
              <li key={index}>
                {message.purpose} by {message.channel} to {message.recipient}: {message.status}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function Manage({ data, reload }: Part) {
  const { event, template } = data;
  const [preview, setPreview] = useState<Preview | null>(null);
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1>{event.title}</h1>
        <Badge tone={event.status === "published" ? "good" : "info"}>{event.status}</Badge>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-6">
          <InviteCard theme={template.theme} event={preview ?? event} />
          <Publish data={data} reload={reload} />
          <Design data={data} reload={reload} />
        </div>
        <div className="grid content-start gap-6">
          <Guests data={data} reload={reload} />
          {event.status !== "cancelled" && (
            <details className="panel">
              <summary className="cursor-pointer font-medium">Edit event details</summary>
              <div className="mt-3">
                <EventForm
                  key={event.revision}
                  event={event}
                  submit="Save changes"
                  onPreview={setPreview}
                  onSubmit={async (values) => {
                    await api(`/events/${event.id}`, "PUT", { ...eventFields(values), revision: event.revision });
                    setPreview(null);
                    reload();
                  }}
                />
              </div>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function Loader() {
  const { id } = useParams<{ id: string }>();
  const { data, error, reload } = useApi<EventDetail>(`/events/${id}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton rows={4} />;
  return <Manage data={data} reload={reload} />;
}

export default function EventPage() {
  return <SignedIn>{() => <Loader />}</SignedIn>;
}
