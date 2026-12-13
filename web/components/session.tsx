"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, type ReactNode, useContext } from "react";
import { type ApiError, useApi } from "@/lib/api";
import type { Me, User } from "@/lib/types";
import { Notice, Skeleton } from "./ui";

type Session = { me?: Me; error?: ApiError; reload: () => void };

const SessionContext = createContext<Session>({ reload: () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const { data, error, reload } = useApi<Me>("/me");
  return <SessionContext.Provider value={{ me: data, error, reload }}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);

export type SignedInMe = Me & { user: User };

/** Renders its children only for a signed-in adult; otherwise offers sign-in and returns here afterwards. */
export function SignedIn({ children }: { children: (me: SignedInMe) => ReactNode }) {
  const { me, error } = useSession();
  const path = usePathname();
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!me) return <Skeleton />;
  if (!me.user) {
    return (
      <div className="panel grid max-w-lg gap-3">
        <h1>Sign in to continue</h1>
        <p className="muted">You will come back to this page afterwards.</p>
        <Link className="btn btn-primary justify-self-start" href={`/signin?next=${encodeURIComponent(path)}`}>
          Sign in
        </Link>
      </div>
    );
  }
  return <>{children(me as SignedInMe)}</>;
}
