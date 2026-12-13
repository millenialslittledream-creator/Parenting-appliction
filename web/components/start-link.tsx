"use client";

import Link from "next/link";
import { useSession } from "./session";

export function StartLink() {
  const { me } = useSession();
  return (
    <Link href={me?.user ? "/home" : "/signin"} className="btn btn-primary">
      {me?.user ? "Open your home" : "Create account"}
    </Link>
  );
}
