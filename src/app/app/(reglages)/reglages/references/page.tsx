import { SettingsCard, SettingsHead, SettingsNote, SettingsRow } from "@/components/gestion/settings/kit";
import { getDemo } from "@/lib/demo";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { paramsInForce } from "@/domain/legal/params";

/**
 * Paramètres légaux: the registry every calculation of the workspace relies
 * on. A legal constant is a dated, sourced row, never code; the ones still
 * followed as uncertain are counted, and an engine that consumes one says so.
 */
export default async function ReferencesPage() {
  const { d } = await getI18n();
  const { TODAY } = await getDemo();
  const params = paramsInForce(TODAY);
  const uncertain = params.filter((p) => p.status === "uncertain");
  const h = d.settingsHub;

  return (
    <div className="max-w-3xl">
      <SettingsHead title={h.sections.legal} subtitle={d.conformite.paramsBody} />
      <SettingsCard>
        <SettingsRow icon="shield-check" tone="ok" strong label={fmt(h.legalCount, { n: params.length })} />
        <SettingsRow icon="clock" tone={uncertain.length > 0 ? "warn" : "quiet"} strong label={fmt(d.conformite.paramsUncertain, { n: uncertain.length })} />
      </SettingsCard>
      <SettingsNote icon="shield-check">{d.conformite.paramsFoot}</SettingsNote>
    </div>
  );
}
