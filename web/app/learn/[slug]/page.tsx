"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/components/session";
import { ActionButton, Notice, Skeleton } from "@/components/ui";
import { api, useApi } from "@/lib/api";
import { day } from "@/lib/format";
import type { Guide } from "@/lib/types";

function SuggestedTask({ title }: { title: string }) {
  const { me } = useSession();
  const [added, setAdded] = useState(false);
  if (!me?.user) return <p className="muted">Sign in to add “{title}” to your to-do list.</p>;
  if (added) return <Notice tone="good">Added to your to-do list.</Notice>;
  return (
    <ActionButton
      className="btn btn-primary"
      action={async () => {
        await api("/tasks", "POST", { title });
        setAdded(true);
      }}
    >
      Add to my to-dos: {title}
    </ActionButton>
  );
}

export default function Article() {
  const { slug } = useParams<{ slug: string }>();
  const { data, error } = useApi<Guide>(`/guides/${slug}`);

  if (error) return <Notice tone="bad">{error.message}</Notice>;
  if (!data) return <Skeleton />;
  if (data.withdrawn) {
    return (
      <Notice tone="warn">
        This guide was withdrawn.{" "}
        <Link className="link" href={data.replacement_slug ? `/learn/${data.replacement_slug}` : "/learn"}>
          {data.replacement_slug ? "Read the replacement" : "Browse other guides"}
        </Link>
      </Notice>
    );
  }
  return (
    <article className="mx-auto grid max-w-2xl gap-5">
      <Link className="link text-sm" href="/learn">
        Back to Learn
      </Link>
      <h1>{data.title}</h1>
      <p className="text-lg text-muted">{data.summary}</p>
      <div className="whitespace-pre-line leading-relaxed">{data.body}</div>
      {data.suggested_task && <SuggestedTask title={data.suggested_task} />}
      <dl className="muted grid gap-1 border-t border-line pt-4">
        <div>Written by {data.author}</div>
        {data.reviewer && data.reviewed_on && (
          <div>
            Reviewed by {data.reviewer} on {day(data.reviewed_on)}
          </div>
        )}
        {data.sources && <div>Sources: {data.sources}</div>}
      </dl>
    </article>
  );
}
