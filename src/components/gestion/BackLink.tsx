"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { Icon } from "@/components/pro/icons";
import { goBack, installTrail, notePageTitle, subscribeTrail, wayBack, type WayBack } from "@/lib/trail";
import { installOverlayHistory } from "@/lib/overlay-history";

/**
 * Keeps the trail of the pages this tab goes through (src/lib/trail.ts), and
 * notes each page's heading once the page is drawn, as the name a later
 * "back" gives it. Mounted once, in the space's layout: it draws nothing.
 */
export function TrailKeeper() {
  const pathname = usePathname();
  useEffect(() => {
    installTrail();
    // After the trail, so that its keeper hears every move first; a step left by a reload is stepped over from the start.
    installOverlayHistory();
  }, []);
  // After each change of page, once it is on screen: its own heading, never the one it replaced.
  useEffect(() => {
    notePageTitle();
  }, [pathname]);
  return null;
}

/** The way back from the page on screen: the page the person came from, or null when the list is the way. */
export function useWayBack(): WayBack | null {
  return useSyncExternalStore(subscribeTrail, wayBack, () => null);
}

/** A plain click, the kind that follows a link in place: a new tab or a download is left to the browser. */
function plain(e: MouseEvent): boolean {
  return !e.defaultPrevented && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}

/**
 * The way back at the top of a sheet.
 *
 * A sheet is reached from several places: a lease from Loyers, from its
 * property, from a search. A link that always named one list ("Baux") sent
 * the person somewhere they had not been, and added a history entry on top,
 * so the browser's own back button then returned to the sheet just left.
 *
 * This goes back to the page the person came from, the way the browser's
 * button does (the entry is popped, the page comes back as it was, where it
 * was scrolled), and says where that is. On a direct visit (a bookmark, a
 * link in an e-mail, a new tab) nothing is under the sheet: it is then the
 * link to the list, as before. It is a real link either way: opening it in a
 * new tab leads where it says.
 */
export default function BackLink({
  href,
  label,
  backLabel,
  className = "inline-flex items-center gap-0.5 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-10",
  icon,
  children,
}: {
  /** The list this sheet belongs to: where "back" leads on a direct visit. */
  href: string;
  /** That list's name. */
  label: string;
  /** "Retour", for a page the trail cannot name. */
  backLabel: string;
  className?: string;
  /** The caller's own symbol (a wizard's bar), or `false` for none; a chevron when not given. */
  icon?: ReactNode | false;
  /** A fixed wording in place of the destination's name (a wizard's "Retour"). */
  children?: ReactNode;
}) {
  const way = useWayBack();
  return (
    <Link
      href={way ? way.url : href}
      className={className}
      data-back={way ? "trail" : "list"}
      onClick={(e) => {
        if (plain(e) && goBack()) e.preventDefault();
      }}
    >
      {icon === undefined ? <Icon name="chevron-left" size={16} className="shrink-0" /> : icon}
      {children ?? <span className="max-w-[18rem] truncate">{way ? (way.title ?? backLabel) : label}</span>}
    </Link>
  );
}
