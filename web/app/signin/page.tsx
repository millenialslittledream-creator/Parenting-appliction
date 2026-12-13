"use client";

import { useRouter } from "next/navigation";
import { useSession } from "@/components/session";
import { Field, Form } from "@/components/ui";
import { api } from "@/lib/api";

/** Only same-site paths, so a crafted link cannot send someone elsewhere after sign-in. */
function nextPath() {
  const next = new URLSearchParams(window.location.search).get("next");
  if (!next?.startsWith("/")) return "/home";
  // Resolve it the way the browser will: it drops tabs and newlines, so "/\t/evil.com" leaves the site.
  const url = new URL(next, window.location.origin);
  return url.origin === window.location.origin ? url.pathname + url.search : "/home";
}

export default function SignIn() {
  const router = useRouter();
  const { reload } = useSession();
  return (
    <div className="mx-auto grid max-w-md gap-5">
      <h1>Sign in or create an account</h1>
      <p className="muted">This preview asks only for your email. Anyone who types it can open the account.</p>
      <Form
        submit="Continue"
        onSubmit={async ({ email, name }) => {
          await api("/auth/enter", "POST", { email, name: name.trim() || null });
          reload();
          router.push(nextPath());
        }}
      >
        <Field label="Email">
          <input className="input" type="email" name="email" autoComplete="email" required maxLength={200} />
        </Field>
        <Field label="Your name" hint="Needed only the first time.">
          <input className="input" name="name" autoComplete="name" maxLength={80} />
        </Field>
      </Form>
    </div>
  );
}
