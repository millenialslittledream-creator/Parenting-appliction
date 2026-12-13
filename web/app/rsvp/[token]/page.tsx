"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { InviteCard } from "@/components/events";
import { Check, Field, Form, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day, partySize } from "@/lib/format";

type Party = { name: string; response: string; adults: number; children: number; note: string | null; email_ok: boolean; sms_ok: boolean };

type Invitation = {
  title: string;
  host_name: string;
  starts_at: string;
  location: string;
  description: string;
  deadline: string;
  status: string;
  open_rsvp: boolean;
  theme: string;
  closed: boolean;
  max_party: number;
  party: Party | null;
};

type Reply = { edit_token: string; response: string; adults: number; children: number };

/** Stable per browser, so replying twice from a shared link updates one party. */
function clientKey(token: string) {
  const key = `ld_rsvp_${token}`;
  const existing = localStorage.getItem(key);
  if (existing) return existing;
  const created = crypto.randomUUID();
  localStorage.setItem(key, created);
  return created;
}

function ReplyForm({ token, data, reload }: { token: string; data: Invitation; reload: () => void }) {
  const [reply, setReply] = useState<Reply | null>(null);
  const [editing, setEditing] = useState(!data.party || data.party.response === "invited");
  const [response, setResponse] = useState(data.party?.response === "declined" ? "declined" : "attending");

  if (!editing) {
    const shown = reply ?? data.party;
    return (
      <div className="panel grid gap-3">
        <Notice tone="good">
          {shown?.response === "attending"
            ? `You are coming: ${partySize(shown.adults, shown.children)}.`
            : "You replied that you cannot make it."}
        </Notice>
        {reply && !data.party && (
          <Link className="link text-sm" href={`/rsvp/${reply.edit_token}`}>
            Save this link to change your reply or message settings
          </Link>
        )}
        <button type="button" className="btn btn-quiet justify-self-start" onClick={() => setEditing(true)}>
          Edit response
        </button>
      </div>
    );
  }
  return (
    <div className="panel">
      <Form
        submit="Confirm RSVP"
        onSubmit={async (values) => {
          const result = await api<Reply>(`/rsvp/${token}`, "PUT", {
            response,
            adults: Number(values.adults ?? 0),
            children: Number(values.children ?? 0),
            note: values.note,
            name: data.party ? null : values.name,
            client_key: data.party ? null : clientKey(token),
          });
          setReply(result);
          setEditing(false);
          reload();
        }}
      >
        {data.party ? (
          <p className="font-medium">Replying for {data.party.name}</p>
        ) : (
          <Field label="Your name">
            <input className="input" name="name" required maxLength={80} autoComplete="name" />
          </Field>
        )}
        <Field label="Can you come?">
          <select className="input" value={response} onChange={(event) => setResponse(event.target.value)}>
            <option value="attending">Yes, we are coming</option>
            <option value="declined">No, we cannot</option>
          </select>
        </Field>
        {response === "attending" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Adults">
              <input className="input" type="number" name="adults" min={0} max={data.max_party} defaultValue={data.party?.adults || 1} />
            </Field>
            <Field label="Children" hint={`Up to ${data.max_party} people in total.`}>
              <input className="input" type="number" name="children" min={0} max={data.max_party} defaultValue={data.party?.children ?? 0} />
            </Field>
          </div>
        )}
        <Field label="Note to the host (optional)">
          <textarea className="input" name="note" rows={2} maxLength={300} defaultValue={data.party?.note ?? ""} />
        </Field>
      </Form>
    </div>
  );
}

function Preferences({ token, party, reload }: { token: string; party: Party; reload: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <details className="panel">
      <summary className="cursor-pointer text-sm font-medium">Messages about this event</summary>
      <div className="mt-3 grid gap-3">
        <Form
          submit="Save"
          onChange={() => setSaved(false)}
          onSubmit={async (values) => {
            await api(`/rsvp/${token}/preferences`, "PUT", {
              email_ok: values.email_ok === "on",
              sms_ok: values.sms_ok === "on",
              phone: values.phone || null,
            });
            setSaved(true);
            reload();
          }}
        >
          <Check name="email_ok" label="Email me" defaultChecked={party.email_ok} />
          <Check name="sms_ok" label="Text me. Message rates may apply." defaultChecked={party.sms_ok} />
          <Field label="Phone, if the host does not have it">
            <input className="input" type="tel" name="phone" />
          </Field>
        </Form>
        {saved && <Notice tone="good">Saved.</Notice>}
      </div>
    </details>
  );
}

export default function RsvpPage() {
  const { token } = useParams<{ token: string }>();
  const { data, error, reload } = useApi<Invitation>(`/rsvp/${token}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  const canReply = !data.closed && (data.party || data.open_rsvp);
  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1 className="sr-only">Invitation: {data.title}</h1>
      <InviteCard theme={data.theme} event={data} />
      {data.status === "cancelled" && <Notice tone="warn">This event was cancelled.</Notice>}
      {data.status !== "cancelled" && data.closed && (
        <Notice tone="warn">Replies closed on {day(data.deadline)}. Contact {data.host_name}.</Notice>
      )}
      {!data.closed && !data.party && !data.open_rsvp && (
        <Notice>This invitation is by name. Ask {data.host_name} for your personal link.</Notice>
      )}
      {canReply && (
        <>
          <p className="muted">Please reply by {day(data.deadline)}. No account needed.</p>
          <ReplyForm token={token} data={data} reload={reload} />
        </>
      )}
      {data.party && <Preferences token={token} party={data.party} reload={reload} />}
    </div>
  );
}
