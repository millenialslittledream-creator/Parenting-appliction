"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { todayValue } from "@/lib/format";
import { Field, Form } from "./ui";

export function AddProfile({ onSaved }: { onSaved: () => void }) {
  const [kind, setKind] = useState("pregnancy");
  return (
    <Form
      submit="Add profile"
      resetOnSuccess
      onSubmit={async ({ name, date }) => {
        await api("/profiles", "POST", {
          kind,
          name,
          due_date: kind === "pregnancy" ? date || null : null,
          birth_date: kind === "child" ? date || null : null,
        });
        onSaved();
      }}
    >
      <Field label="This profile is for">
        <select className="input" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="pregnancy">A pregnancy</option>
          <option value="child">A child under five</option>
        </select>
      </Field>
      <Field label={kind === "child" ? "Name or nickname" : "A name for it"}>
        <input className="input" name="name" required maxLength={60} />
      </Field>
      <Field label={kind === "child" ? "Birth date" : "Due date"} hint="Used only to choose what to show. You can change it.">
        <input className="input" type="date" name="date" max={kind === "child" ? todayValue() : undefined} />
      </Field>
    </Form>
  );
}
