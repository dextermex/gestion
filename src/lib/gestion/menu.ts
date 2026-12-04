import type { IconName } from "@/components/pro/icons";
import type { Dict } from "@/lib/i18n/fr";
import { SETTINGS_PATHS, SETTINGS_SECTIONS } from "@/lib/gestion/settings-nav";

/**
 * The menu of the management space, as data: what the rail lists, in what
 * order, under which headings. The rail draws it (Shell.tsx), the palette
 * routes to it, and Paramètres, Navigation lets a person reorder and hide
 * its entries (nav-prefs.ts). No hooks here: a server page reads it too.
 */
export type NavChild = { href: string; label: string; badge?: number };
export type NavItem = {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
  /** The heading of the run of items this one opens ("Au quotidien", "Patrimoine", "Plus"). */
  section?: string;
  children?: NavChild[];
  /** Paths that belong to this section without being listed in it. The
   *  rental dossier, the meter sheet and the deposit ledger now open from
   *  the property they concern, so they light Patrimoine up without ever
   *  taking a line in the rail. */
  also?: string[];
  /** Addresses inside this section that the palette names, without a line in the rail. */
  palette?: NavChild[];
};

export function destinations(d: Dict, badges: { review: number; unread: number }, workspaceKind: string, sample: boolean): NavItem[] {
  // AML/KYC is a cabinet obligation: on an owner-kind workspace the entry
  // simply does not exist. The screen has no backend on an account's own
  // data yet, so the rail lists it on a sample cabinet only: nobody is led
  // to a screen with nothing behind it.
  const cabinet = workspaceKind !== "owner" && sample;
  // By how often a landlord needs it: the work of every day first, then the
  // portfolio (each property, its leases, its people, its papers), then the
  // rest, folded. Every page has its place; a property's page holds what is
  // that property's, and each section here holds the same across them all.
  return [
    { href: "/app", label: d.nav.home, icon: "dashboard" },
    { section: d.nav.groupDaily, href: "/app/loyers", label: d.nav.rents, icon: "key" },
    { href: "/app/messages", label: d.hubs.messages, icon: "messages", badge: badges.unread || undefined },
    { href: "/app/interventions", label: d.hubs.interventions, icon: "tasks" },
    { href: "/app/banque", label: d.hubs.banking, icon: "bank", badge: badges.review || undefined },
    { section: d.nav.groupAssets, href: "/app/biens", label: d.hubs.portfolio, icon: "properties" },
    { href: "/app/baux", label: d.hubs.leases, icon: "contract" },
    { href: "/app/contacts", label: d.hubs.people, icon: "contacts" },
    {
      href: "/app/documents",
      label: d.nav.documents,
      icon: "documents",
      children: [
        { href: "/app/documents", label: d.hubs.library },
        { href: "/app/contrats", label: d.hubs.contracts },
      ],
    },
    {
      section: d.nav.groupMore,
      href: "/app/finance",
      label: d.nav.finances,
      icon: "euro",
      children: [
        { href: "/app/finance", label: d.nav.financeOverview },
        { href: "/app/charges", label: d.hubs.statements },
        { href: "/app/fiscalite", label: d.hubs.reports },
        { href: "/app/rapports", label: d.nav.reportsNav },
      ],
    },
    {
      href: "/app/conformite",
      label: d.nav.obligations,
      icon: "shield-check",
      children: [
        { href: "/app/conformite", label: d.nav.deadlines },
        { href: "/app/garanties", label: d.hubs.deposits },
        { href: "/app/indexation", label: d.hubs.indexation },
        { href: "/app/edl", label: d.hubs.edl },
        { href: "/app/assurances", label: d.hubs.assurances },
        { href: "/app/compteurs", label: d.hubs.meters },
        { href: "/app/workflows", label: d.nav.workflows },
        ...(cabinet ? [{ href: "/app/aml", label: d.hubs.aml }] : []),
      ],
    },
    {
      href: "/app/emprunts",
      label: d.nav.invest,
      icon: "trending-up",
      // The purchase simulator opens from the loans, the purchase projects and the calculators.
      also: ["/app/financement"],
      children: [
        { href: "/app/emprunts", label: d.nav.mortgages },
        { href: "/app/acquisitions", label: d.nav.acquisitions },
        { href: "/app/calculateurs", label: d.nav.calculatorsNav },
      ],
    },
    // One line in the rail: the settings have a list of their own once inside
    // (SettingsNav.tsx). Their sections stay reachable by name from the palette.
    {
      href: "/app/reglages",
      label: d.nav.settings,
      icon: "settings",
      also: [...SETTINGS_PATHS],
      palette: SETTINGS_SECTIONS.map((x) => ({ href: x.href, label: d.settingsHub.sections[x.id] })),
    },
  ];
}

