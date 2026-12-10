import type { IconName } from "@/components/pro/icons";
import { SettingsCard, SettingsEmpty, SettingsHead, SettingsRow } from "@/components/gestion/settings/kit";
import { getDemo } from "@/lib/demo";
import { getIdentity } from "@/lib/workspace";
import { formatDate, formatTime } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { historyDays } from "@/lib/gestion/history";

/**
 * Historique des modifications: the record the database keeps of every
 * write with a legal effect (who, what, when), day by day, newest first.
 * It was called "Journal" and sat at the foot of one long page; it is the
 * same record, said in words a landlord uses.
 */
export default async function HistoriquePage() {
  const { locale, d } = await getI18n();
  const { AUDIT } = await getDemo({ audit: true });
  const identity = await getIdentity();
  const h = d.settingsHub;
  const verbs: Record<string, string> = { insert: d.reglages.journalVerbInsert, update: d.reglages.journalVerbUpdate, delete: d.reglages.journalVerbDelete };
  const objects = d.reglages.journalObjects as Record<string, string>;
  const actorLabel = (actor: string | null): string => {
    if (!actor) return d.common.none;
    if (identity && actor === identity.userId) return identity.displayName;
    return actor.slice(0, 8);
  };
  const days = historyDays(AUDIT);

  const symbols: Record<string, IconName> = { insert: "plus", update: "edit", delete: "trash" };

  return (
    <div className="max-w-3xl">
      <SettingsHead title={h.historyHeading} subtitle={h.historySubtitle} />
      {days.length === 0 ? (
        <SettingsEmpty icon="clock" title={h.historyNone} body={h.historyNoneBody} data-journal-empty />
      ) : (
        <div className="set-stack" data-journal>
          {days.map((day) => (
            <SettingsCard key={day.day} title={formatDate(day.day, locale)}>
              {day.entries.map((a) => (
                <SettingsRow
                  key={a.id}
                  icon={symbols[a.verb] ?? "edit"}
                  tone="quiet"
                  strong
                  label={`${objects[a.objectType] ?? a.objectType} · ${verbs[a.verb] ?? a.verb}`}
                  hint={fmt(h.historyBy, { name: actorLabel(a.actor) })}
                  action={<span className="text-xs tabular-nums text-ink-soft">{formatTime(a.at, locale)}</span>}
                  data-journal-entry={a.objectType}
                />
              ))}
            </SettingsCard>
          ))}
        </div>
      )}
    </div>
  );
}
