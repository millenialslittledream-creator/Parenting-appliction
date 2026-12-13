"use client";

import { useState } from "react";
import { SignedIn, type SignedInMe, useSession } from "@/components/session";
import { Field, Form } from "@/components/ui";
import { api } from "@/lib/api";
import { Content } from "./content";
import { Design, Providers, Team } from "./other";
import { Orders, Overview } from "./orders";
import { Purchasing, Stock } from "./stock";

const TABS = [
  { name: "Overview", roles: [], view: Overview },
  { name: "Content", roles: ["editor", "reviewer"], view: Content },
  { name: "Catalog", roles: ["merch", "inventory"], view: Stock },
  { name: "Purchasing", roles: ["inventory"], view: Purchasing },
  { name: "Orders", roles: ["fulfillment"], view: Orders },
  { name: "Design", roles: ["design"], view: Design },
  { name: "Listings", roles: ["merch"], view: Providers },
  { name: "Team", roles: [], view: Team },
];

function Unlock() {
  const { reload } = useSession();
  return (
    <div className="mx-auto grid max-w-sm gap-4">
      <h1>Staff console</h1>
      <p className="muted">Enter the staff code. The first person to use it becomes the owner.</p>
      <Form
        submit="Unlock"
        onSubmit={async ({ code }) => {
          await api("/staff/unlock", "POST", { code });
          reload();
        }}
      >
        <Field label="Staff code">
          <input className="input" type="password" name="code" required autoComplete="off" />
        </Field>
      </Form>
    </div>
  );
}

function Console({ me }: { me: SignedInMe }) {
  const roles = me.staff_roles;
  const owner = roles.includes("owner");
  const tabs = TABS.filter(
    (tab) => owner || tab.name === "Overview" || tab.roles.some((role) => roles.includes(role)),
  );
  const [name, setName] = useState("Overview");
  const View = (tabs.find((tab) => tab.name === name) ?? tabs[0]).view;
  return (
    <div className="grid gap-6">
      <h1>Staff console</h1>
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.name}
            type="button"
            aria-pressed={name === tab.name}
            className={`btn btn-sm ${name === tab.name ? "btn-primary" : "btn-quiet"}`}
            onClick={() => setName(tab.name)}
          >
            {tab.name}
          </button>
        ))}
      </div>
      <View roles={roles} />
    </div>
  );
}

export default function StaffPage() {
  return <SignedIn>{(me) => (me.staff_unlocked && me.staff_roles.length ? <Console me={me} /> : <Unlock />)}</SignedIn>;
}
