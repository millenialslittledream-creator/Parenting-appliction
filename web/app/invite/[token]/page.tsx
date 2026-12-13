"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "@/components/session";
import { ActionButton, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";

type Invite = { state: string; inviter_name?: string; email_hint?: string; email_matches?: boolean };

const CLOSED: Record<string, string> = {
  invalid: "This invitation link is not valid.",
  expired: "This invitation has expired. Ask for a new one.",
  revoked: "This invitation was cancelled or replaced.",
  accepted: "This invitation was already accepted.",
  already_linked: "Your account is already linked to a partner.",
};

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { me, reload } = useSession();
  const { data, error } = useApi<Invite>(`/invites/${token}`);

  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data || !me) return <Skeleton />;
  if (CLOSED[data.state]) return <Notice tone="warn">{CLOSED[data.state]}</Notice>;

  return (
    <div className="mx-auto grid max-w-xl gap-4">
      <h1>{data.inviter_name} invited you to link accounts</h1>
      <div className="panel grid gap-2 text-sm">
        <p>Linking shares your to-do list and the family profiles each of you creates.</p>
        <p>Milestone and vaccine records stay private until their owner shares each one.</p>
        <p>Orders, wishlists and invitations are never shared. Either of you can unlink later.</p>
      </div>
      {me.user && data.email_matches && (
        <ActionButton
          className="btn btn-primary"
          action={async () => {
            await api(`/invites/${token}/accept`, "POST");
            reload();
            router.push("/family");
          }}
        >
          Accept and link
        </ActionButton>
      )}
      {!data.email_matches && (
        <>
          <Notice tone="warn">
            This invitation is for {data.email_hint}.{" "}
            {me.user ? "Sign out, then sign in with that address." : "Sign in with that address to accept."}
          </Notice>
          <Link className="btn btn-primary justify-self-start" href={me.user ? "/family" : `/signin?next=/invite/${token}`}>
            {me.user ? "Go to my account" : "Sign in to accept"}
          </Link>
        </>
      )}
    </div>
  );
}
