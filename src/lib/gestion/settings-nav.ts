import type { IconName } from "@/components/pro/icons";

/**
 * The settings, as one place with a list of its own.
 *
 * The rail names "Paramètres" once. Inside, every section has an address, a
 * symbol and a group; the side list and the strip of symbols on narrower
 * screens are drawn from this one list, so a section added here appears in
 * both and in the command palette. Addresses did not change when the hub was
 * built: a link kept in a mail or a bookmark still opens its page.
 */
export type SettingsGroupId = "workspace" | "papers" | "billing" | "account" | "custom" | "records";

export type SettingsSectionId =
  | "workspace"
  | "members"
  | "bank"
  | "integrations"
  | "templates"
  | "mail"
  | "subscription"
  | "account"
  | "navigation"
  | "history"
  | "legal";

export interface SettingsSection {
  id: SettingsSectionId;
  href: string;
  icon: IconName;
  group: SettingsGroupId;
}

export const SETTINGS_GROUPS: readonly SettingsGroupId[] = ["workspace", "papers", "billing", "account", "custom", "records"];

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "workspace", href: "/app/reglages", icon: "home", group: "workspace" },
  { id: "members", href: "/app/utilisateurs", icon: "team", group: "workspace" },
  { id: "bank", href: "/app/reglages/banque", icon: "bank", group: "workspace" },
  { id: "integrations", href: "/app/integrations", icon: "devices", group: "workspace" },
  { id: "templates", href: "/app/reglages/modeles", icon: "documents", group: "papers" },
  { id: "mail", href: "/app/reglages/envois", icon: "mail", group: "papers" },
  { id: "subscription", href: "/app/abonnement", icon: "euro", group: "billing" },
  { id: "account", href: "/app/compte", icon: "user", group: "account" },
  { id: "navigation", href: "/app/reglages/navigation", icon: "menu", group: "custom" },
  { id: "history", href: "/app/reglages/historique", icon: "clock", group: "records" },
  { id: "legal", href: "/app/reglages/references", icon: "shield-check", group: "records" },
];

/** Every address the settings answer to: what lights "Paramètres" up in the rail. */
export const SETTINGS_PATHS: readonly string[] = ["/app/reglages", "/app/abonnement", "/app/utilisateurs", "/app/integrations", "/app/compte"];

/**
 * The section an address belongs to: the one whose address it is, or the
 * deepest one it sits under. `/app/reglages/modeles` is the templates, not
 * the workspace it is nested in; `/app/compteurs` is no section at all.
 */
export function settingsSectionOf(pathname: string): SettingsSection | null {
  let best: SettingsSection | null = null;
  for (const s of SETTINGS_SECTIONS) {
    if (pathname === s.href || pathname.startsWith(`${s.href}/`)) {
      if (!best || s.href.length > best.href.length) best = s;
    }
  }
  return best;
}

/** The sections of each group, in the order of the list, empty groups left out. */
export function settingsByGroup(sections: readonly SettingsSection[] = SETTINGS_SECTIONS): Array<{ group: SettingsGroupId; sections: SettingsSection[] }> {
  return SETTINGS_GROUPS.map((group) => ({ group, sections: sections.filter((s) => s.group === group) })).filter((g) => g.sections.length > 0);
}
