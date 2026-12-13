"use client";

import { useCallback, useEffect, useState } from "react";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function detailMessage(detail: unknown): string {
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    const first = detail[0] as { loc?: unknown[]; msg?: string } | undefined;
    const field = String(first?.loc?.at(-1) ?? "form").replaceAll("_", " ");
    return `Please check ${field}. ${first?.msg ?? ""}`.trim();
  }
  return "Something went wrong. Please try again.";
}

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: {
        "X-Timezone": Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Could not reach the site. Check your connection and try again.", 0);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(detailMessage((data as { detail?: unknown } | null)?.detail), response.status);
  }
  return data as T;
}

type Loaded<T> = { path: string | null; data?: T; error?: ApiError };

/** GET with loading and error state. Old data stays on screen while reloading the same path. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<Loaded<T>>({ path: null });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!path) return;
    let live = true;
    api<T>(path).then(
      (data) => live && setState({ path, data }),
      (error: ApiError) => live && setState({ path, error }),
    );
    return () => {
      live = false;
    };
  }, [path, tick]);

  const current: Loaded<T> = state.path === path ? state : { path };
  const reload = useCallback(() => setTick((value) => value + 1), []);
  return {
    data: current.data,
    error: current.error,
    loading: Boolean(path) && current.data === undefined && !current.error,
    reload,
  };
}

/** Busy and error state for one user action. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, run };
}
