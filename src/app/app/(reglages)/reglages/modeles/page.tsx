import { SettingsHead } from "@/components/gestion/settings/kit";
import TemplatesPanel, { type TemplateRow } from "@/components/gestion/TemplatesPanel";
import { getDemo, isSampleData } from "@/lib/demo";
import { formatDate } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { LOCALE_LABELS, fmt } from "@/lib/i18n/config";
import { templateFor } from "@/lib/documents/wording";

/**
 * Modèles de documents: the texts the workspace validated, one line each.
 * A template is written in its own language, never translated on the fly;
 * a document is produced from it only once its text has been validated,
 * and a new version asks for the validation again.
 */
export default async function ModelesPage() {
  const { locale, d } = await getI18n();
  const { ORG, TEMPLATES } = await getDemo();
  const sample = await isSampleData();
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;
  const kindLabels = d.documents.kindLabels as Record<string, string>;
  const templateRows: TemplateRow[] = TEMPLATES.map((t) => {
    const tpl = templateFor(t.kind, t.lang);
    return {
      ...t,
      label: kindLabels[t.kind] ?? t.kind,
      languageLabel: LOCALE_LABELS[t.lang],
      statusLabel:
        t.current && t.validatedOn
          ? fmt(d.reglages.tplValidated, { date: formatDate(t.validatedOn, locale) })
          : t.validatedOn
            ? d.reglages.tplOutdated
            : d.reglages.tplPending,
      notes: tpl?.notes ?? "",
      params: tpl?.legalParams ?? [],
    };
  });

  return (
    <div className="max-w-3xl">
      <SettingsHead title={d.reglages.templatesTitle} subtitle={d.reglages.templatesBody} />
      <TemplatesPanel
        rows={templateRows}
        writable={!sample}
        sampleNote={sampleNote}
        labels={{
          colTemplate: d.reglages.colTemplate,
          colLanguage: d.reglages.colLanguage,
          colVersion: d.reglages.colVersion,
          colStatus: d.reglages.colStatus,
          preview: d.reglages.tplPreview,
          validate: d.reglages.tplValidate,
          unvalidate: d.reglages.tplUnvalidate,
          validatedNote: d.reglages.tplValidatedNote,
          withdrawnNote: d.reglages.tplWithdrawnNote,
          failed: d.reglages.tplFailed,
          notesLabel: d.reglages.tplNotesLabel,
          paramsLabel: d.reglages.tplParamsLabel,
          meta: d.settingsHub.templateMeta,
        }}
      />
    </div>
  );
}
