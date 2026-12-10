"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/pro/icons";
import { settingsByGroup, settingsSectionOf, type SettingsGroupId, type SettingsSection, type SettingsSectionId } from "@/lib/gestion/settings-nav";

/**
 * The settings' own list.
 *
 * On a wide screen it stands beside the section: groups with a heading, each
 * line a symbol and a name, the current one lit. Below that width the same
 * sections become a strip of symbols across the top, the current one saying
 * its name, which scrolls sideways under the finger and keeps the current
 * section in view. Both are links: a section is an address, so back, reload
 * and a link sent to a colleague all land on it.
 */
export interface SettingsNavLabels {
  aria: string;
  title: string;
  groups: Record<SettingsGroupId, string>;
  sections: Record<SettingsSectionId, string>;
}

export default function SettingsNav({ sections, labels }: { sections: SettingsSection[]; labels: SettingsNavLabels }) {
  const pathname = usePathname() ?? "";
  const current = settingsSectionOf(pathname)?.id ?? null;
  const strip = useRef<HTMLDivElement>(null);

  // The strip opens on the current section, wherever it sits in the list.
  useEffect(() => {
    const here = strip.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const box = strip.current;
    if (!here || !box) return;
    box.scrollLeft = Math.max(0, here.offsetLeft - (box.clientWidth - here.offsetWidth) / 2);
  }, [current]);

  return (
    <>
      <nav aria-label={labels.aria} className="settings-side" data-settings-side>
        <p className="settings-side-title">{labels.title}</p>
        {settingsByGroup(sections).map((g) => (
          <div key={g.group} className="settings-side-group">
            <p className="settings-side-heading">{labels.groups[g.group]}</p>
            <ul>
              {g.sections.map((s) => (
                <li key={s.id}>
                  <Link href={s.href} aria-current={current === s.id ? "page" : undefined} className="settings-side-link tactile" data-settings-link={s.id}>
                    <Icon name={s.icon} size={18} />
                    <span className="min-w-0 truncate">{labels.sections[s.id]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      <nav aria-label={labels.aria} className="settings-strip" data-settings-strip>
        <div ref={strip} className="settings-strip-track scroll-x">
          {sections.map((s) => {
            const on = current === s.id;
            return (
              <Link
                key={s.id}
                href={s.href}
                aria-current={on ? "page" : undefined}
                aria-label={labels.sections[s.id]}
                title={labels.sections[s.id]}
                className="settings-strip-link tactile"
                data-settings-tab={s.id}
              >
                <Icon name={s.icon} size={18} />
                {on && <span className="whitespace-nowrap">{labels.sections[s.id]}</span>}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
