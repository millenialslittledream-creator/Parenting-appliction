"use client";

import { ActionButton, Badge, Field, Form, type Values } from "@/components/ui";
import { api } from "@/lib/api";
import { words } from "@/lib/format";
import { Loaded, type TabProps } from "./shared";

type Draft = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  body: string;
  stage: string;
  from_point: number;
  to_point: number;
  topic: string;
  format: string;
  perspective: string;
  author: string;
  sources: string;
  suggested_task: string | null;
  status: string;
  review_note: string | null;
  revision: number;
  live: boolean;
};

function Editor({ draft, onSave }: { draft?: Draft; onSave: (values: Values) => Promise<unknown> }) {
  const text = (name: keyof Draft, label: string, max: number, required = true) => (
    <Field label={label}>
      <input className="input" name={name} required={required} maxLength={max} defaultValue={String(draft?.[name] ?? "")} />
    </Field>
  );
  return (
    <Form
      submit={draft ? "Save as new revision" : "Create draft"}
      resetOnSuccess={!draft}
      onSubmit={({ from_point, to_point, suggested_task, ...rest }) =>
        onSave({ ...rest, from_point, to_point, suggested_task })
      }
    >
      {!draft && text("slug", "Address (lowercase letters, numbers, dashes)", 60)}
      {text("title", "Title", 140)}
      {text("summary", "Summary", 300)}
      <Field label="Body">
        <textarea className="input" name="body" rows={8} required minLength={10} maxLength={20000} defaultValue={draft?.body} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Stage">
          <select className="input" name="stage" defaultValue={draft?.stage ?? "pregnancy"}>
            <option value="pregnancy">Pregnancy</option>
            <option value="child">Child</option>
          </select>
        </Field>
        <Field label="From week or month">
          <input className="input" type="number" name="from_point" min={0} max={59} required defaultValue={draft?.from_point} />
        </Field>
        <Field label="To week or month">
          <input className="input" type="number" name="to_point" min={0} max={59} required defaultValue={draft?.to_point} />
        </Field>
        <Field label="Format">
          <select className="input" name="format" defaultValue={draft?.format ?? "guide"}>
            {["guide", "checklist", "video", "tutorial", "qa"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </Field>
        <Field label="Written for">
          <select className="input" name="perspective" defaultValue={draft?.perspective ?? "all"}>
            {["all", "mom", "dad"].map((item) => <option key={item}>{item}</option>)}
          </select>
        </Field>
        {text("topic", "Topic", 40)}
      </div>
      {text("author", "Author", 80)}
      {text("sources", "Sources", 2000, false)}
      {text("suggested_task", "Suggested to-do (optional)", 160, false)}
    </Form>
  );
}

function payload(values: Values) {
  return {
    ...values,
    from_point: Number(values.from_point),
    to_point: Number(values.to_point),
    suggested_task: values.suggested_task || null,
  };
}

function Article({ draft, roles, reload }: { draft: Draft; reload: () => void } & TabProps) {
  const can = (role: string) => roles.includes(role) || roles.includes("owner");
  const step = (path: string, body: object = {}) => async () => {
    await api(`/staff/content/${draft.id}/${path}`, "POST", { revision: draft.revision, ...body });
    reload();
  };
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">{draft.title}</p>
          <p className="muted">
            {draft.slug}, revision {draft.revision}
            {draft.live ? ", live" : ""}
          </p>
        </div>
        <Badge tone={draft.status === "published" ? "good" : "info"}>{words(draft.status)}</Badge>
      </div>
      {draft.review_note && <p className="text-sm">Reviewer note: {draft.review_note}</p>}
      <div className="flex flex-wrap gap-2">
        {can("editor") && ["draft", "changes_requested"].includes(draft.status) && (
          <ActionButton action={step("submit")}>Send for review</ActionButton>
        )}
        {roles.includes("reviewer") && draft.status === "in_review" && (
          <>
            <ActionButton action={step("review", { approve: true })}>Approve</ActionButton>
            <ActionButton action={step("review", { approve: false, note: "Please revise." })}>Request changes</ActionButton>
          </>
        )}
        {roles.includes("owner") && draft.status === "approved" && <ActionButton action={step("publish")}>Publish</ActionButton>}
        {roles.includes("owner") && draft.live && <ActionButton action={step("withdraw")}>Withdraw</ActionButton>}
      </div>
      <details>
        <summary className="cursor-pointer text-sm">Read and edit</summary>
        <div className="mt-3">
          <p className="mb-3 whitespace-pre-line text-sm">{draft.body}</p>
          {can("editor") && (
            <Editor
              key={draft.revision}
              draft={draft}
              onSave={async (values) => {
                await api(`/staff/content/${draft.id}`, "PUT", { ...payload(values), slug: draft.slug, revision: draft.revision });
                reload();
              }}
            />
          )}
        </div>
      </details>
    </li>
  );
}

export function Content({ roles }: TabProps) {
  return (
    <Loaded<Draft[]> path="/staff/content">
      {(drafts, reload) => (
        <div className="grid gap-4">
          <p className="muted">
            An article goes live only after a reviewer who did not write it approves that exact revision, then the owner
            publishes.
          </p>
          <details className="panel">
            <summary className="cursor-pointer font-medium">New article</summary>
            <div className="mt-3">
              <Editor
                onSave={async (values) => {
                  await api("/staff/content", "POST", payload(values));
                  reload();
                }}
              />
            </div>
          </details>
          <ul className="grid gap-3">
            {drafts.map((draft) => <Article key={draft.id} draft={draft} roles={roles} reload={reload} />)}
          </ul>
        </div>
      )}
    </Loaded>
  );
}
