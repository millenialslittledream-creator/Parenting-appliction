"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AddProfile } from "@/components/add-profile";
import { SignedIn, type SignedInMe, useSession } from "@/components/session";
import { ActionButton, Badge, Check, Confirm, CopyButton, Field, Form, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day, todayValue } from "@/lib/format";
import type { Profile } from "@/lib/types";

function ProfileDates({ profile, reload }: { profile: Profile; reload: () => void }) {
  const pregnancy = profile.kind === "pregnancy";
  return (
    <Form
      submit="Save"
      onSubmit={async ({ name, date }) => {
        await api(`/profiles/${profile.id}`, "PATCH", {
          revision: profile.revision,
          name,
          ...(date ? { [pregnancy ? "due_date" : "birth_date"]: date } : {}),
        });
        reload();
      }}
    >
      <Field label="Name">
        <input className="input" name="name" required maxLength={60} defaultValue={profile.name} />
      </Field>
      <Field label={pregnancy ? "Due date" : "Birth date"}>
        <input className="input" type="date" name="date" defaultValue={(pregnancy ? profile.due_date : profile.birth_date) ?? ""} />
      </Field>
    </Form>
  );
}

function Birth({ profile, reload }: { profile: Profile; reload: () => void }) {
  return (
    <details>
      <summary className="cursor-pointer text-sm font-medium">The baby has arrived</summary>
      <div className="mt-3">
        <Form
          submit="Create child profile"
          onSubmit={async ({ name, birth_date }) => {
            await api(`/profiles/${profile.id}/transition`, "POST", { name, birth_date, revision: profile.revision });
            reload();
          }}
        >
          <Field label="Child's name or nickname">
            <input className="input" name="name" required maxLength={60} />
          </Field>
          <Field label="Birth date">
            <input className="input" type="date" name="birth_date" required max={todayValue()} />
          </Field>
        </Form>
      </div>
    </details>
  );
}

function ProfileCard({ profile, reload }: { profile: Profile; reload: () => void }) {
  const setStatus = (status: string) => async () => {
    await api(`/profiles/${profile.id}`, "PATCH", { revision: profile.revision, status });
    reload();
  };
  const current = profile.status !== "transitioned";
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">{profile.name}</p>
          <p className="muted">
            {profile.stage_info.label}
            {profile.mine ? "" : ", added by your partner"}
          </p>
        </div>
        {profile.status !== "active" && <Badge tone="warn">{profile.status}</Badge>}
      </div>
      {current && (
        <details>
          <summary className="cursor-pointer text-sm font-medium">Edit details</summary>
          <div className="mt-3">
            <ProfileDates key={profile.revision} profile={profile} reload={reload} />
          </div>
        </details>
      )}
      {current && profile.kind === "pregnancy" && <Birth profile={profile} reload={reload} />}
      <div className="flex flex-wrap gap-2">
        {profile.status === "active" && <ActionButton action={setStatus("paused")}>Pause updates</ActionButton>}
        {(profile.status === "paused" || profile.status === "ended") && (
          <ActionButton action={setStatus("active")}>Resume updates</ActionButton>
        )}
        {current && profile.status !== "ended" && (
          <Confirm
            label="End updates"
            title={`Stop updates for ${profile.name}?`}
            summary="No stage reading, reminders or shopping suggestions will be shown for this profile. Records are kept, and you can resume."
            action={setStatus("ended")}
          />
        )}
        {profile.mine && (
          <Confirm
            label="Delete profile"
            title={`Delete ${profile.name}?`}
            summary="This removes the profile and your records on it. It cannot be undone."
            action={async () => {
              await api(`/profiles/${profile.id}`, "DELETE");
              reload();
            }}
          />
        )}
      </div>
    </li>
  );
}

type Unlink = Record<"tasks_you_keep" | "tasks_you_lose" | "records_you_stop_sharing" | "records_you_lose_access_to", number>;

function UnlinkSummary() {
  const { data } = useApi<Unlink>("/family/unlink-preview");
  if (!data) return <Skeleton rows={1} />;
  return (
    <ul className="list-disc pl-5">
      <li>You keep your {data.tasks_you_keep} to-dos and lose sight of your partner&apos;s {data.tasks_you_lose}.</li>
      <li>{data.records_you_stop_sharing} records you shared become private again.</li>
      <li>You lose access to {data.records_you_lose_access_to} records shared with you.</li>
      <li>Family profiles stay with whoever created them.</li>
    </ul>
  );
}

function Partner({ me, reload }: { me: SignedInMe; reload: () => void }) {
  const [link, setLink] = useState("");
  const pending = me.invites_sent.find((invite) => invite.status === "pending");
  if (me.partner) {
    return (
      <div className="panel grid gap-3">
        <p>
          Linked with <strong>{me.partner.name}</strong> ({me.partner.email})
        </p>
        <Confirm
          label="Unlink partner"
          title="Unlink your partner?"
          summary={<UnlinkSummary />}
          action={async () => {
            await api("/family/unlink", "POST");
            reload();
          }}
        />
      </div>
    );
  }
  return (
    <div className="panel grid gap-3">
      <Form
        submit="Create invitation"
        resetOnSuccess
        onSubmit={async ({ email }) => {
          const result = await api<{ path: string }>("/invites", "POST", { email });
          setLink(result.path);
          reload();
        }}
      >
        <Field label="Partner's email">
          <input className="input" type="email" name="email" required />
        </Field>
      </Form>
      {link && (
        <Notice tone="good">
          <p>Send this link to your partner yourself. Email delivery is not connected yet.</p>
          <div className="mt-2">
            <CopyButton text={link} />
          </div>
        </Notice>
      )}
      {pending && (
        <p className="muted flex flex-wrap items-center gap-2">
          Waiting for {pending.email}, until {day(pending.expires_at)}.
          <ActionButton
            action={async () => {
              await api(`/invites/${pending.id}`, "DELETE");
              setLink("");
              reload();
            }}
          >
            Cancel invitation
          </ActionButton>
        </p>
      )}
    </div>
  );
}

function Preferences({ me, reload }: { me: SignedInMe; reload: () => void }) {
  const { data } = useApi<{ topics: string[] }>("/guides");
  const [saved, setSaved] = useState(false);
  return (
    <div className="panel grid gap-3">
      <Form
        submit="Save preferences"
        onChange={() => setSaved(false)}
        onSubmit={async (values, form) => {
          await api("/me", "PATCH", {
            name: values.name,
            perspective: values.perspective,
            interests: form.getAll("interests"),
            email_opt_in: values.email_opt_in === "on",
          });
          setSaved(true);
          reload();
        }}
      >
        <Field label="Your name">
          <input className="input" name="name" required maxLength={80} defaultValue={me.user.name} />
        </Field>
        <Field label="Show reading written for">
          <select className="input" name="perspective" defaultValue={me.user.perspective}>
            <option value="parent">Every parent</option>
            <option value="mom">Mom</option>
            <option value="dad">Dad</option>
            <option value="partner">Partner</option>
          </select>
        </Field>
        {data && (
          <fieldset>
            <legend className="text-sm font-medium">Topics you care about</legend>
            <div className="grid grid-cols-2 gap-x-3">
              {data.topics.map((topic) => (
                <label key={topic} className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="interests"
                    value={topic}
                    defaultChecked={me.user.interests.includes(topic)}
                    className="size-5 accent-(--accent)"
                  />
                  {topic}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <Check name="email_opt_in" label="Email me when there is new reading" defaultChecked={me.user.email_opt_in} />
      </Form>
      {saved && <Notice tone="good">Saved.</Notice>}
    </div>
  );
}

function DeleteSummary({ email, onDone }: { email: string; onDone: () => void }) {
  const { data } = useApi<Record<string, number>>("/me/deletion-preview");
  if (!data) return <Skeleton rows={1} />;
  return (
    <div className="grid gap-3 text-sm">
      <p>
        This deletes {data.profiles} profiles, {data.records} records, {data.tasks} to-dos and {data.events} events.{" "}
        {data.orders_kept} orders are kept without your account, as transaction records.
      </p>
      {data.blocked_by_other_records > 0 && (
        <Notice tone="warn">Unlink your partner first so they keep a copy of their records.</Notice>
      )}
      <Form
        submit="Delete my account"
        onSubmit={async ({ confirm_email }) => {
          await api("/me/delete", "POST", { confirm_email });
          onDone();
        }}
      >
        <Field label={`Type ${email} to confirm`}>
          <input className="input" type="email" name="confirm_email" required />
        </Field>
      </Form>
    </div>
  );
}

function Family({ me }: { me: SignedInMe }) {
  const { reload } = useSession();
  const router = useRouter();
  const [deleting, setDeleting] = useState(false);
  const leave = () => {
    reload();
    router.push("/");
  };
  return (
    <div className="grid gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>Family and account</h1>
          <p className="muted">{me.user.email}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className="btn btn-quiet btn-sm" href="/orders">
            Orders and wishlist
          </Link>
          <Link className="btn btn-quiet btn-sm" href="/staff">
            Staff console
          </Link>
          <ActionButton
            action={async () => {
              await api("/auth/logout", "POST");
              leave();
            }}
          >
            Sign out
          </ActionButton>
        </div>
      </div>
      <div className="grid gap-8 lg:grid-cols-2">
        <section className="grid content-start gap-3">
          <h2>Profiles</h2>
          <ul className="grid gap-3">
            {me.profiles.map((profile) => <ProfileCard key={profile.id} profile={profile} reload={reload} />)}
          </ul>
          <details className="panel" open={me.profiles.length === 0}>
            <summary className="cursor-pointer font-medium">Add a profile</summary>
            <div className="mt-3">
              <AddProfile onSaved={reload} />
            </div>
          </details>
        </section>
        <section className="grid content-start gap-3">
          <h2>Partner</h2>
          <Partner me={me} reload={reload} />
          <h2>Preferences</h2>
          <Preferences me={me} reload={reload} />
          <h2>Delete account</h2>
          <div className="panel">
            {deleting ? (
              <DeleteSummary email={me.user.email} onDone={leave} />
            ) : (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeleting(true)}>
                Review what gets deleted
              </button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

export default function FamilyPage() {
  return <SignedIn>{(me) => <Family me={me} />}</SignedIn>;
}
