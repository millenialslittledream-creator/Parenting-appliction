"use client";

import { useState } from "react";
import Link from "next/link";
import { LockSimpleIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { RecordForm, reminderAction } from "@/components/care";
import { SignedIn, type SignedInMe } from "@/components/session";
import { ActionButton, Badge, Confirm, Dialog, Empty, Field, Form, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day } from "@/lib/format";
import type { CareRecord, Profile, Suggestion, Task } from "@/lib/types";

function TaskRow({ task, profiles, reload }: { task: Task; profiles: Profile[]; reload: () => void }) {
  return (
    <li className="flex items-start gap-3 py-2">
      <input
        type="checkbox"
        className="mt-1 size-5 accent-(--accent)"
        checked={Boolean(task.done_at)}
        aria-label={`Done: ${task.title}`}
        onChange={async () => {
          await api(`/tasks/${task.id}`, "PATCH", { revision: task.revision, done: !task.done_at }).catch(() => {});
          reload();
        }}
      />
      <div className="grow">
        <p className={task.done_at ? "text-muted line-through" : ""}>{task.title}</p>
        <p className="muted">
          {task.profile_name ? `For ${task.profile_name}. ` : ""}
          {task.done_at ? `Done by ${task.done_by_name ?? "someone"}` : profiles.length ? `Added by ${task.owner_name}` : ""}
        </p>
      </div>
      {task.mine && (
        <ActionButton
          label={`Delete ${task.title}`}
          action={async () => {
            await api(`/tasks/${task.id}`, "DELETE");
            reload();
          }}
        >
          Delete
        </ActionButton>
      )}
    </li>
  );
}

function Tasks({ profiles }: { profiles: Profile[] }) {
  const { data, error, reload } = useApi<Task[]>("/tasks");
  return (
    <section className="grid content-start gap-3" aria-labelledby="tasks">
      <h2 id="tasks">To-do list</h2>
      <Form
        submit="Add to-do"
        resetOnSuccess
        onSubmit={async ({ title, profile_id }) => {
          await api("/tasks", "POST", { title, profile_id: profile_id || null });
          reload();
        }}
      >
        <Field label="New to-do">
          <input className="input" name="title" required maxLength={160} />
        </Field>
        {profiles.length > 0 && (
          <Field label="For">
            <select className="input" name="profile_id">
              <option value="">The family</option>
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </Form>
      {error && <Notice tone="bad">{error.message}</Notice>}
      {!data && !error && <Skeleton />}
      {data?.length === 0 && <Empty title="No to-dos yet">Add one above, or from any guide.</Empty>}
      <ul className="divide-y divide-line">
        {data?.map((task) => <TaskRow key={task.id} task={task} profiles={profiles} reload={reload} />)}
      </ul>
    </section>
  );
}

function Audience({ shared, partner }: { shared: boolean; partner: string | null }) {
  return shared ? (
    <Badge tone="good">
      <UsersThreeIcon aria-hidden /> Shared with {partner ?? "partner"}
    </Badge>
  ) : (
    <Badge>
      <LockSimpleIcon aria-hidden /> Only you
    </Badge>
  );
}

function RecordSummary({ record }: { record: CareRecord }) {
  return (
    <div className="text-sm">
      <p className="font-medium">
        {record.title}
        {record.dose_label ? `, ${record.dose_label}` : ""}
      </p>
      <p className="muted">
        {record.kind === "dose" ? "Vaccine record" : "Milestone"}
        {record.on_date ? ` on ${day(record.on_date)}` : ", no date"}
      </p>
      {record.note && <p className="mt-1">{record.note}</p>}
    </div>
  );
}

function RecordRow({ record, partner, reload }: { record: CareRecord; partner: string | null; reload: () => void }) {
  const [mode, setMode] = useState<"" | "edit" | "share">("");
  const close = () => {
    setMode("");
    reload();
  };
  const share = async () => {
    await api(`/records/${record.id}/share`, "PUT");
    close();
  };
  return (
    <li className="panel grid gap-2">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <RecordSummary record={record} />
        {record.mine ? <Audience shared={record.shared} partner={partner} /> : <Badge>From {record.owner_name}</Badge>}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode("edit")}>
          Edit
        </button>
        {record.mine && partner && !record.shared && (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setMode("share")}>
            Share with partner
          </button>
        )}
        {record.mine && record.shared && (
          <ActionButton
            action={async () => {
              await api(`/records/${record.id}/share`, "DELETE");
              reload();
            }}
          >
            Hide from partner
          </ActionButton>
        )}
        {record.mine && (
          <Confirm
            label="Delete"
            title="Delete this record?"
            summary={<RecordSummary record={record} />}
            action={async () => {
              await api(`/records/${record.id}`, "DELETE");
              reload();
            }}
          />
        )}
      </div>
      <Dialog open={mode === "edit"} onClose={() => setMode("")} title="Edit record">
        <RecordForm profileId={record.profile_id} record={record} onSaved={close} />
      </Dialog>
      <Dialog open={mode === "share"} onClose={() => setMode("")} title={`Share with ${partner}?`}>
        <p className="text-sm">
          {partner} will see exactly this, including the note, and can edit it. You can hide it again later.
        </p>
        <div className="panel">
          <p className="muted">{record.profile_name}</p>
          <RecordSummary record={record} />
        </div>
        <ActionButton className="btn btn-primary" action={share}>
          Share this record
        </ActionButton>
      </Dialog>
    </li>
  );
}

const STATUS = { recorded: "Recorded", stopped: "Reminders stopped", snoozed: "Reminder later", unknown: "No record" };
const WINDOWS = { now: "Around this age", upcoming: "Coming up", earlier: "Earlier" };

function SuggestionRow({ item, profileId, reload }: { item: Suggestion; profileId: string; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const act = (action: "stop" | "resume") => async () => {
    await reminderAction(item, profileId, action);
    reload();
  };
  return (
    <li className="grid gap-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{item.label}</p>
          <p className="muted">{item.detail}</p>
        </div>
        <Badge tone={item.status === "recorded" ? "good" : "info"}>{STATUS[item.status]}</Badge>
      </div>
      {item.status !== "recorded" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(true)}>
            {item.kind === "vaccine" ? "Record received" : "Record this"}
          </button>
          {item.status === "stopped" ? (
            <ActionButton action={act("resume")}>Resume reminders</ActionButton>
          ) : (
            item.window === "now" && <ActionButton action={act("stop")}>Stop reminders</ActionButton>
          )}
        </div>
      )}
      <Dialog open={open} onClose={() => setOpen(false)} title={item.label}>
        <RecordForm
          profileId={profileId}
          item={item}
          onSaved={() => {
            setOpen(false);
            reload();
          }}
        />
      </Dialog>
    </li>
  );
}

function Progress({ profile, partner }: { profile: Profile; partner: string | null }) {
  const { data, error, reload } = useApi<{ suggestions: Suggestion[]; records: CareRecord[] }>(`/progress/${profile.id}`);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  return (
    <div className="grid gap-6">
      <Notice tone="warn">
        The schedule below is made-up sample data for testing. It is not medical advice. A missing record never means
        something was missed.
      </Notice>
      {(Object.keys(WINDOWS) as (keyof typeof WINDOWS)[]).map((key) => {
        const items = data.suggestions.filter((item) => item.window === key);
        if (!items.length) return null;
        return (
          <details key={key} open={key === "now"} className="panel">
            <summary className="cursor-pointer font-medium">
              {WINDOWS[key]} ({items.length})
            </summary>
            <ul className="divide-y divide-line">
              {items.map((item) => <SuggestionRow key={item.key} item={item} profileId={profile.id} reload={reload} />)}
            </ul>
          </details>
        );
      })}
      <div className="grid gap-3">
        <h3>Records for {profile.name}</h3>
        {data.records.length === 0 && <Empty title="No records yet">Add one from the list above or below.</Empty>}
        <ul className="grid gap-3">
          {data.records.map((record) => <RecordRow key={record.id} record={record} partner={partner} reload={reload} />)}
        </ul>
        <details className="panel">
          <summary className="cursor-pointer font-medium">Add your own milestone</summary>
          <div className="mt-3">
            <RecordForm profileId={profile.id} onSaved={reload} />
          </div>
        </details>
      </div>
    </div>
  );
}

function Plan({ me }: { me: SignedInMe }) {
  const profiles = me.profiles.filter((profile) => profile.status !== "transitioned");
  const [selected, setSelected] = useState("");
  const profile = profiles.find((item) => item.id === selected) ?? profiles[0];
  return (
    <div className="grid gap-8">
      <h1>Plan</h1>
      <div className="grid gap-10 lg:grid-cols-2">
        <Tasks profiles={profiles} />
        <section className="grid content-start gap-3" aria-labelledby="records">
          <h2 id="records">Milestones and vaccines</h2>
          {!profile && (
            <Empty title="No family profile">
              <Link className="link" href="/home">
                Add one to start tracking
              </Link>
            </Empty>
          )}
          {profile && (
            <>
              <Field label="Tracking for">
                <select className="input" value={profile.id} onChange={(event) => setSelected(event.target.value)}>
                  {profiles.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}, {item.stage_info.label}
                    </option>
                  ))}
                </select>
              </Field>
              <Progress key={profile.id} profile={profile} partner={me.partner?.name ?? null} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}

export default function PlanPage() {
  return <SignedIn>{(me) => <Plan me={me} />}</SignedIn>;
}
