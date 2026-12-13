"use client";

import type { ReactNode } from "react";
import { Notice, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/api";

export type TabProps = { roles: string[] };

/** Load one staff endpoint and render it once it arrives. */
export function Loaded<T>({ path, children }: { path: string; children: (data: T, reload: () => void) => ReactNode }) {
  const { data, error, reload } = useApi<T>(path);
  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (data === undefined) return <Skeleton />;
  return <>{children(data, reload)}</>;
}
