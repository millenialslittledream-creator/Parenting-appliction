"use client";

import Link from "next/link";
import { reminderAction } from "@/components/care";
import { SignedIn } from "@/components/session";
import { ActionButton, Badge, Empty, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day } from "@/lib/format";
import type { Suggestion } from "@/lib/types";

type Inbox = {
  reminders: (Suggestion & { profile_id: string; profile_name: string })[];
  items: { id: string; title: string; body: string; link: string | null; read_at: string | null; created_at: string }[];
};

function Notifications() {
  const { data, error, reload } = useApi<Inbox>("/notifications");
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <h1>Notifications</h1>
      {data.reminders.length === 0 && data.items.length === 0 && <Empty title="Nothing new">Replies, order updates and reminders show up here.</Empty>}
      <ul className="grid gap-3">
        {data.reminders.map((item) => (
          <li key={`${item.profile_id}:${item.key}`} className="panel grid gap-2">
            <p className="font-medium">
              {item.profile_name}: {item.label}
            </p>
            <p className="muted">{item.detail}</p>
            <div className="flex flex-wrap gap-2">
              <Link className="btn btn-quiet btn-sm" href="/plan">
                Record it
              </Link>
              <ActionButton
                action={async () => {
                  await reminderAction(item, item.profile_id, "snooze");
                  reload();
                }}
              >
                Remind me later
              </ActionButton>
              <ActionButton
                action={async () => {
                  await reminderAction(item, item.profile_id, "stop");
                  reload();
                }}
              >
                Stop reminders
              </ActionButton>
            </div>
          </li>
        ))}
        {data.items.map((note) => (
          <li key={note.id} className="panel grid gap-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium">{note.title}</p>
              {!note.read_at && <Badge tone="good">New</Badge>}
            </div>
            {note.body && <p className="text-sm">{note.body}</p>}
            <p className="muted">{day(note.created_at)}</p>
            <div className="flex flex-wrap gap-2">
              {note.link && (
                <Link className="btn btn-quiet btn-sm" href={note.link}>
                  Open
                </Link>
              )}
              {!note.read_at && (
                <ActionButton
                  action={async () => {
                    await api(`/notifications/${note.id}/read`, "POST");
                    reload();
                  }}
                >
                  Mark read
                </ActionButton>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function NotificationsPage() {
  return <SignedIn>{() => <Notifications />}</SignedIn>;
}
