"use client";

import { ActionButton, Badge, Empty, Field, Form } from "@/components/ui";
import { api } from "@/lib/api";
import { cents, localTime, money, words } from "@/lib/format";
import { Loaded } from "./shared";

type Brief = {
  id: string;
  status: string;
  brief: string;
  price_cents: number | null;
  revisions_allowed: number;
  revisions_used: number;
  proof_version: number;
  proof_text: string | null;
  change_note: string | null;
  title: string;
  host_name: string;
  starts_at: string;
  location: string;
};

function BriefCard({ item, reload }: { item: Brief; reload: () => void }) {
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.title}</p>
          <p className="muted">
            {item.host_name}, {localTime(item.starts_at)}, {item.location}
          </p>
        </div>
        <Badge>{words(item.status)}</Badge>
      </div>
      <p className="text-sm">{item.brief}</p>
      {item.change_note && <p className="text-sm">Requested change: {item.change_note}</p>}
      {item.price_cents !== null && <p className="muted">Quoted {money(item.price_cents)}</p>}
      <Form
        submit="Send price"
        resetOnSuccess
        onSubmit={async ({ price, revisions, days }) => {
          await api(`/staff/design/${item.id}/quote`, "POST", {
            price_cents: cents(price),
            revisions_allowed: Number(revisions),
            turnaround_days: Number(days),
          });
          reload();
        }}
      >
        <div className="grid grid-cols-3 gap-3">
          <Field label="Price ($)">
            <input className="input" type="number" name="price" min={0} step="0.01" required />
          </Field>
          <Field label="Revisions">
            <input className="input" type="number" name="revisions" min={0} max={10} defaultValue={2} />
          </Field>
          <Field label="Days">
            <input className="input" type="number" name="days" min={1} max={90} defaultValue={7} />
          </Field>
        </div>
      </Form>
      {item.price_cents !== null && (
        <Form
          submit="Send proof"
          resetOnSuccess
          onSubmit={async ({ text }) => {
            await api(`/staff/design/${item.id}/proof`, "POST", { text });
            reload();
          }}
        >
          <Field label="Proof description or link" hint={item.proof_text ? `Current: proof ${item.proof_version}` : undefined}>
            <textarea className="input" name="text" rows={2} required minLength={3} maxLength={2000} />
          </Field>
        </Form>
      )}
    </li>
  );
}

export function Design() {
  return (
    <Loaded<Brief[]> path="/staff/design">
      {(items, reload) => (
        <>
          {items.length === 0 && <Empty title="No design requests" />}
          <ul className="grid gap-3 lg:grid-cols-2">
            {items.map((item) => <BriefCard key={item.id} item={item} reload={reload} />)}
          </ul>
        </>
      )}
    </Loaded>
  );
}

type Listing = { id: string; name: string; city: string; category: string; active: boolean };

export function Providers() {
  return (
    <Loaded<Listing[]> path="/staff/providers">
      {(items, reload) => (
        <div className="grid gap-5 lg:grid-cols-2">
          <ul className="grid content-start gap-2">
            {items.map((item) => (
              <li key={item.id} className="panel flex flex-wrap items-center justify-between gap-3">
                <span>
                  {item.name}
                  <span className="muted block">
                    {item.city}, {words(item.category)}
                    {item.active ? "" : ", hidden"}
                  </span>
                </span>
                <ActionButton
                  action={async () => {
                    await api(`/staff/providers/${item.id}`, "PATCH", { active: !item.active });
                    reload();
                  }}
                >
                  {item.active ? "Hide" : "Show"}
                </ActionButton>
              </li>
            ))}
          </ul>
          <div className="panel">
            <Form
              submit="Add verified listing"
              resetOnSuccess
              onSubmit={async (values) => {
                await api("/staff/providers", "POST", Object.fromEntries(Object.entries(values).filter(([, v]) => v)));
                reload();
              }}
            >
              <Field label="Name">
                <input className="input" name="name" required />
              </Field>
              <Field label="Service">
                <select className="input" name="category">
                  <option value="photographer">Photographer</option>
                  <option value="decorator">Decorator</option>
                  <option value="event_manager">Event manager</option>
                </select>
              </Field>
              <Field label="City">
                <input className="input" name="city" required />
              </Field>
              <Field label="Description">
                <input className="input" name="description" />
              </Field>
              <Field label="Phone">
                <input className="input" name="phone" />
              </Field>
              <Field label="Email">
                <input className="input" type="email" name="email" />
              </Field>
              <Field label="Website (https)">
                <input className="input" type="url" name="website" pattern="https://.+" />
              </Field>
              <Field label="Offer">
                <input className="input" name="offer" />
              </Field>
              <Field label="Offer code">
                <input className="input" name="offer_code" />
              </Field>
              <Field label="Offer ends">
                <input className="input" type="date" name="offer_expires" />
              </Field>
            </Form>
          </div>
        </div>
      )}
    </Loaded>
  );
}

type Member = { user_id: string; name: string; email: string; role: string };
const ROLES = ["editor", "reviewer", "merch", "inventory", "fulfillment", "design", "owner"];

export function Team() {
  return (
    <Loaded<Member[]> path="/staff/roles">
      {(members, reload) => (
        <div className="grid gap-5 lg:grid-cols-2">
          <ul className="grid content-start gap-2">
            {members.map((member) => (
              <li key={`${member.user_id}:${member.role}`} className="panel flex flex-wrap items-center justify-between gap-3">
                <span>
                  {member.name}
                  <span className="muted block">
                    {member.email}, {member.role}
                  </span>
                </span>
                <ActionButton
                  action={async () => {
                    await api(`/staff/roles/${member.user_id}/${member.role}`, "DELETE");
                    reload();
                  }}
                >
                  Remove role
                </ActionButton>
              </li>
            ))}
          </ul>
          <div className="panel">
            <Form
              submit="Give role"
              resetOnSuccess
              onSubmit={async ({ email, role }) => {
                await api("/staff/roles", "POST", { email, role });
                reload();
              }}
            >
              <Field label="Their account email" hint="They create an account first, then enter the staff code.">
                <input className="input" type="email" name="email" required />
              </Field>
              <Field label="Role">
                <select className="input" name="role">
                  {ROLES.map((role) => <option key={role}>{role}</option>)}
                </select>
              </Field>
            </Form>
          </div>
        </div>
      )}
    </Loaded>
  );
}
