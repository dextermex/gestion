import { Icon, type IconName } from "@/components/pro/icons";
import {
  SettingsCard,
  SettingsHead,
  SettingsNote,
  SettingsRow,
} from "@/components/gestion/settings/kit";
import SettingsForm from "@/components/gestion/SettingsForm";
import { settingsLabels } from "@/lib/gestion/settings-labels";
import { getDemo, isSampleData } from "@/lib/demo";
import { getIdentity } from "@/lib/workspace";
import { formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { LOCALE_LABELS, fmt } from "@/lib/i18n/config";
import { availableLanguages } from "@/lib/documents/wording";

/**
 * Paramètres, first section: the workspace and its lessor. What every
 * document prints as its sender, the account tenants pay into, and how the
 * lease contract names the lessor. The cabinet rows (autorisation, RC
 * insurance, VAT) render only when the dataset carries them: an account
 * that has not filled its profile shows fewer rows, never placeholders.
 * The templates, the e-mails, the history and the legal parameters each
 * have a section of their own in the hub (src/lib/gestion/settings-nav.ts).
 */
export default async function ReglagesPage() {
  const { locale, d } = await getI18n();
  const { LESSOR, ORG } = await getDemo();
  const identity = await getIdentity();
  const sample = await isSampleData();
  const sampleNote = sample
    ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName })
    : null;
  const h = d.settingsHub;

  const rows: Array<{ icon: IconName; label: string; value: string }> = [
    { icon: "home", label: d.reglages.workspaceName, value: ORG.name },
    {
      icon: "properties",
      label: d.reglages.workspaceKind,
      value:
        ORG.kind === "owner" ? d.reglages.kindOwner : d.reglages.kindCabinet,
    },
  ];
  if (identity) {
    rows.push({
      icon: "user",
      label: d.reglages.signedInAs,
      value: `${identity.displayName} · ${identity.contact}`,
    });
  }
  if (ORG.autorisationNumber) {
    rows.push({
      icon: "shield-check",
      label: d.reglages.autorisation,
      value: fmt(d.reglages.autorisationValue, {
        num: ORG.autorisationNumber,
        date: formatDate(ORG.autorisationExpiry, locale),
      }),
    });
  }
  if (ORG.piInsuranceProvider) {
    rows.push({
      icon: "lock",
      label: d.reglages.piInsurance,
      value: fmt(d.reglages.piInsuranceValue, {
        provider: ORG.piInsuranceProvider,
        date: formatDate(ORG.piInsuranceExpiry, locale),
      }),
    });
  }
  if (ORG.vatNumber)
    rows.push({ icon: "percent", label: d.reglages.vat, value: ORG.vatNumber });

  // The languages a document can be produced in are the ones a template
  // exists in: the form offers nothing the registry cannot honour.
  const languages = (["fr", "en", "de", "lu"] as const)
    .filter((lang) => availableLanguages("rent_notice").includes(lang))
    .map((lang) => ({ value: lang, label: LOCALE_LABELS[lang] }));

  return (
    <div className="max-w-3xl">
      <SettingsHead
        title={h.sections.workspace}
        subtitle={h.workspaceSubtitle}
      />

      {!LESSOR.complete && !sample && (
        <p role="status" className="set-callout" data-settings-incomplete>
          <Icon name="alert" size={18} />
          <span>{h.workspaceIncomplete}</span>
        </p>
      )}

      <SettingsCard title={d.reglages.workspaceTitle} data-settings-workspace>
        {rows.map((r) => (
          <SettingsRow
            key={r.label}
            icon={r.icon}
            label={r.label}
            value={r.value}
          />
        ))}
      </SettingsCard>
      {ORG.autorisationNumber !== "" && (
        <SettingsNote icon="shield-check">{d.conformite.orgLegal}</SettingsNote>
      )}

      <div id="bailleur" className="mt-5 scroll-mt-24">
        <SettingsForm
          initial={LESSOR}
          languages={languages}
          writable={!sample}
          sampleNote={sampleNote}
          locale={locale}
          labels={settingsLabels(d)}
        />
      </div>
    </div>
  );
}
