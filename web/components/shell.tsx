"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import {
  BellIcon,
  BookOpenIcon,
  CalendarDotsIcon,
  HouseIcon,
  ListChecksIcon,
  ShoppingCartSimpleIcon,
  StorefrontIcon,
  UserCircleIcon,
} from "@phosphor-icons/react";
import { useCart } from "@/lib/cart";
import { BRAND } from "@/lib/format";
import { useSession } from "./session";

const FAMILY = [
  { href: "/home", label: "Home", icon: HouseIcon },
  { href: "/plan", label: "Plan", icon: ListChecksIcon },
];
const EXPLORE = [
  { href: "/learn", label: "Learn", icon: BookOpenIcon },
  { href: "/shop", label: "Shop", icon: StorefrontIcon },
  { href: "/events", label: "Events", icon: CalendarDotsIcon },
];

function useActive() {
  const path = usePathname();
  return (href: string) => path === href || path.startsWith(`${href}/`);
}

function Header() {
  const active = useActive();
  const { me } = useSession();
  const { count } = useCart();
  const signedIn = Boolean(me?.user);
  const links = [...(signedIn ? FAMILY : []), ...EXPLORE, { href: "/local", label: "Local" }];

  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
        <Link href="/" className="text-lg font-semibold text-accent">
          {BRAND}
        </Link>
        <nav aria-label="Main" className="hidden gap-1 md:flex">
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active(link.href) ? "page" : undefined}
              className="rounded-[10px] px-3 py-2 text-sm font-medium text-muted aria-[current=page]:bg-accent-soft aria-[current=page]:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <Link href="/cart" className="btn btn-sm relative" aria-label={`Cart, ${count} items`}>
            <ShoppingCartSimpleIcon size={22} aria-hidden />
            {count > 0 && <span className="text-xs font-semibold">{count}</span>}
          </Link>
          {signedIn ? (
            <>
              <Link href="/notifications" className="btn btn-sm" aria-label="Notifications">
                <BellIcon size={22} aria-hidden />
              </Link>
              <Link href="/family" className="btn btn-sm" aria-label="Family and account">
                <UserCircleIcon size={22} aria-hidden />
              </Link>
            </>
          ) : (
            <Link href="/signin" className="btn btn-primary btn-sm">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

function MobileNav() {
  const active = useActive();
  const { me } = useSession();
  const links = [...(me?.user ? FAMILY : []), ...EXPLORE];
  return (
    <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={active(href) ? "page" : undefined}
          className="grid min-h-14 flex-1 place-items-center content-center text-xs text-muted aria-[current=page]:font-semibold aria-[current=page]:text-accent"
        >
          <Icon size={22} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#content" className="sr-only focus:not-sr-only focus:block focus:p-3">
        Skip to content
      </a>
      <p className="border-b border-warn bg-warn-soft px-4 py-1.5 text-center text-xs text-warn">
        Preview site: sign-in has no password and payments are simulated. Do not enter real health or child details.
      </p>
      <Header />
      <main id="content" className="mx-auto min-h-[70dvh] max-w-6xl px-4 pb-28 pt-8 md:pb-16">
        {children}
      </main>
      <footer className="border-t border-line px-4 pb-24 pt-6 text-sm text-muted md:pb-6">
        <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3">
          <p>Guides, products, prices and local listings on this preview are sample data, not medical advice.</p>
          <Link className="link" href="/local">
            Local photographers and planners
          </Link>
        </div>
      </footer>
      <MobileNav />
    </>
  );
}
