import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { StagePreview } from "@/components/stage-preview";
import { StartLink } from "@/components/start-link";

export default function Landing() {
  return (
    <div className="grid gap-16">
      <section className="grid items-center gap-10 lg:grid-cols-[1fr_1.1fr]">
        <div className="grid gap-5">
          <h1 className="text-4xl leading-tight md:text-5xl">Week by week, together.</h1>
          <p className="max-w-md text-lg text-muted">
            Guides and shared to-dos from pregnancy to age five, plus a small shop and easy invitations.
          </p>
          <div className="flex flex-wrap gap-3">
            <StartLink />
            <Link href="/learn" className="btn btn-quiet">
              Read the guides
            </Link>
          </div>
        </div>
        <StagePreview />
      </section>

      <section aria-labelledby="more" className="grid gap-5">
        <h2 id="more">More than a reading list</h2>
        <div className="grid gap-4 md:grid-cols-6">
          <Link href="/plan" className="rounded-2xl bg-accent p-6 text-accent-ink md:col-span-4">
            <h3>Plan as a pair</h3>
            <p className="mt-2 max-w-md text-sm">
              Link a partner to share one to-do list. Each of you keeps your own notes until you choose to share them.
            </p>
          </Link>
          <Link href="/shop" className="panel md:col-span-2">
            <h3>Shop</h3>
            <p className="muted mt-2">Pillows, nightwear, toys and keepsakes. No account needed to order.</p>
          </Link>
          <Link href="/events" className="rounded-2xl border border-line bg-accent-soft p-5 md:col-span-3">
            <h3>Host a shower or party</h3>
            <p className="muted mt-2">Pick a design, share one link, and see who is coming.</p>
          </Link>
          <Link href="/local" className="panel md:col-span-3">
            <h3>Find local help</h3>
            <p className="muted mt-2">Photographers, decorators and event managers near you.</p>
          </Link>
        </div>
      </section>

      <section className="panel flex items-start gap-4">
        <LockSimpleIcon size={28} className="shrink-0 text-accent" aria-hidden />
        <div>
          <h2>Records stay private until you share them</h2>
          <p className="muted mt-1 max-w-2xl">
            Milestones and vaccine notes are visible only to you. Sharing one with a partner is a separate step, and you
            can undo it.
          </p>
        </div>
      </section>
    </div>
  );
}
