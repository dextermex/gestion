import SettingsNav from "@/components/gestion/SettingsNav";
import { SETTINGS_SECTIONS } from "@/lib/gestion/settings-nav";
import { getI18n } from "@/lib/i18n";

/**
 * Paramètres, as one place. Every settings page (the workspace, its members,
 * the subscription, the account, the templates, the history) sits in this
 * frame: the list of sections beside it on a wide screen, a strip of symbols
 * above it otherwise. The pages keep their addresses.
 */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { d } = await getI18n();
  const h = d.settingsHub;
  return (
    <div className="settings-hub" data-settings-hub>
      <SettingsNav sections={[...SETTINGS_SECTIONS]} labels={{ aria: h.aria, title: h.title, groups: h.groups, sections: h.sections }} />
      <div className="settings-body min-w-0">{children}</div>
    </div>
  );
}
