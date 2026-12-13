"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { todayValue } from "@/lib/format";
import type { CareRecord, Suggestion } from "@/lib/types";
import { ActionButton, Dialog, Field, Form } from "./ui";

type RecordFormProps = {
  profileId: string;
  item?: Suggestion;
  record?: CareRecord;
  onSaved: () => void;
};

/** Create a record, or edit one. Leaving the form changes nothing. */
export function RecordForm({ profileId, item, record, onSaved }: RecordFormProps) {
  const kind = record?.kind ?? (item?.kind === "vaccine" ? "dose" : "milestone");
  return (
    <Form
      submit={record ? "Save changes" : "Save record"}
      resetOnSuccess={!record}
      onSubmit={async ({ title, dose_label, on_date, note }) => {
        const fields = { title, dose_label: dose_label || null, on_date: on_date || null, note: note || null };
        if (record) await api(`/records/${record.id}`, "PATCH", { ...fields, revision: record.revision });
        else await api("/records", "POST", { ...fields, profile_id: profileId, kind, item_key: item?.key ?? null });
        onSaved();
      }}
    >
      <Field label={kind === "dose" ? "Vaccine or visit" : "What happened"}>
        <input className="input" name="title" required maxLength={120} defaultValue={record?.title ?? item?.label} />
      </Field>
      {kind === "dose" && (
        <Field label="Dose (optional)">
          <input className="input" name="dose_label" maxLength={40} defaultValue={record?.dose_label ?? ""} />
        </Field>
      )}
      <Field label="Date">
        <input className="input" type="date" name="on_date" max={todayValue()} defaultValue={record?.on_date ?? ""} />
      </Field>
      <Field label="Note (optional)">
        <textarea className="input" name="note" rows={3} maxLength={500} defaultValue={record?.note ?? ""} />
      </Field>
    </Form>
  );
}

export function reminderAction(item: Suggestion, profileId: string, action: "snooze" | "stop" | "resume") {
  return api("/reminders", "POST", { profile_id: profileId, item_key: item.key, action });
}

/** At most one vaccine pop-up per browser session. */
export function VaccinePopup({ item, onChanged }: { item: Suggestion & { profile_id: string; profile_name: string }; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (sessionStorage.getItem("ld_popup")) return;
    sessionStorage.setItem("ld_popup", "shown");
    setOpen(true);
  }, []);
  const [recording, setRecording] = useState(false);
  const act = (action: "snooze" | "stop") => async () => {
    await reminderAction(item, item.profile_id, action);
    setOpen(false);
    onChanged();
  };

  return (
    <Dialog open={open} onClose={() => setOpen(false)} title={`A vaccine check for ${item.profile_name}`}>
      <p className="text-sm">
        We have no record for <strong>{item.label}</strong>. That does not mean it was missed. Ask your care provider
        what is right for your family.
      </p>
      <p className="muted">
        Source: {item.source}, version {item.version}. {item.detail}
      </p>
      {recording ? (
        <RecordForm
          profileId={item.profile_id}
          item={item}
          onSaved={() => {
            setOpen(false);
            onChanged();
          }}
        />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setRecording(true)}>
            Record received
          </button>
          <ActionButton action={act("snooze")}>Remind me later</ActionButton>
          <ActionButton action={act("stop")}>Stop reminders for this item</ActionButton>
        </div>
      )}
    </Dialog>
  );
}
