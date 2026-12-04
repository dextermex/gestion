import { SettingsHead, SettingsNote } from "@/components/gestion/settings/kit";
import NavOrder from "@/components/gestion/NavOrder";
import { getDemo, isSampleData } from "@/lib/demo";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { destinations } from "@/lib/gestion/menu";
import { EMPTY_NAV_PREFS, navGroups, storedNavPrefs } from "@/lib/gestion/nav-prefs";
import { getSession } from "@/lib/supabase/server";

/**
 * Navigation: the menu as its owner wants it. The groups and entries come
 * from the same definition the rail draws (src/lib/gestion/menu.ts), for
 * this workspace's kind; the choice is kept on the account and read back by
 * the layout on every page.
 */
export default async function NavigationPage() {
  const { d } = await getI18n();
  const [{ ORG }, sample, session] = await Promise.all([getDemo(), isSampleData(), getSession()]);
  const h = d.settingsHub;
  const groups = navGroups(destinations(d, { review: 0, unread: 0 }, ORG.kind, sample)).map((g) => ({
    heading: g.heading ?? "",
    entries: g.items.map((i) => ({ href: i.href, label: i.label, icon: i.icon })),
  }));
  const writable = !sample && session !== null;

  return (
    <div className="max-w-3xl">
      <SettingsHead title={h.sections.navigation} subtitle={h.navSubtitle} />
            <NavOrder
        groups={groups}
        initial={writable ? storedNavPrefs(session?.metadata) : EMPTY_NAV_PREFS}
        writable={writable}
        sampleNote={sample ? `${fmt(d.shell.sampleBanner, { cabinet: ORG.shortName })} ${h.navSample}` : h.navSample}
        labels={{ up: h.navUp, down: h.navDown, hide: h.navHide, show: h.navShow, always: h.navAlways, hidden: h.navHidden, save: h.navSave, saved: h.navSaved, reset: h.navReset, failed: h.navFailed }}
      />
      <div className="mt-5">
        <SettingsNote icon="menu">{h.navHint}</SettingsNote>
      </div>
    </div>
  );
}
