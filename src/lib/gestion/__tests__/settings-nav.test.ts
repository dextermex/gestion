import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS, SETTINGS_PATHS, SETTINGS_SECTIONS, settingsByGroup, settingsSectionOf } from "@/lib/gestion/settings-nav";
import { inSection } from "@/lib/nav-match";
import { fr } from "@/lib/i18n/fr";
import { en } from "@/lib/i18n/en";
import { de } from "@/lib/i18n/de";
import { lu } from "@/lib/i18n/lu";

describe("the settings hub", () => {
  it("has a page behind every section", () => {
    for (const s of SETTINGS_SECTIONS) {
      const path = `src/app/app/(reglages)${s.href.replace(/^\/app/, "")}/page.tsx`;
      expect(existsSync(path), `${s.id} opens ${s.href}`).toBe(true);
    }
  });

  it("lights Paramètres in the rail for every section", () => {
    for (const s of SETTINGS_SECTIONS) expect(inSection(s.href, SETTINGS_PATHS), s.href).toBe(true);
    expect(inSection("/app/compteurs", SETTINGS_PATHS)).toBe(false);
  });

  it("finds the section of an address, the deepest one first", () => {
    expect(settingsSectionOf("/app/reglages")?.id).toBe("workspace");
    expect(settingsSectionOf("/app/reglages/modeles")?.id).toBe("templates");
    expect(settingsSectionOf("/app/reglages/historique")?.id).toBe("history");
    expect(settingsSectionOf("/app/abonnement/apercu")?.id).toBe("subscription");
    expect(settingsSectionOf("/app/compte")?.id).toBe("account");
    expect(settingsSectionOf("/app/compteurs")).toBeNull();
    expect(settingsSectionOf("/app/biens")).toBeNull();
  });

  it("lists every section once, in its group, with no group left empty", () => {
    const grouped = settingsByGroup();
    expect(grouped.map((g) => g.group)).toEqual([...SETTINGS_GROUPS]);
    expect(grouped.flatMap((g) => g.sections.map((s) => s.id)).sort()).toEqual(SETTINGS_SECTIONS.map((s) => s.id).sort());
    expect(new Set(SETTINGS_SECTIONS.map((s) => s.href)).size).toBe(SETTINGS_SECTIONS.length);
  });

  it("names every group and section in the four languages, no two alike", () => {
    for (const dict of [fr, en, de, lu]) {
      const names = SETTINGS_SECTIONS.map((s) => dict.settingsHub.sections[s.id]);
      expect(names.every((n) => n.length > 0)).toBe(true);
      expect(new Set(names).size).toBe(names.length);
      for (const g of SETTINGS_GROUPS) expect(dict.settingsHub.groups[g].length).toBeGreaterThan(0);
    }
  });
});
