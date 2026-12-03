import Link from "next/link";
import { PageHeader } from "@/components/pro/ui";
import { LegalNote, Panel } from "@/components/gestion/bits";
import SettingsForm from "@/components/gestion/SettingsForm";
import TemplatesPanel, { type TemplateRow } from "@/components/gestion/TemplatesPanel";
import { getDemo, isSampleData } from "@/lib/demo";
import { getIdentity } from "@/lib/workspace";
import { formatDate, formatDateTime } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { LOCALE_LABELS, fmt } from "@/lib/i18n/config";
import { paramsInForce } from "@/domain/legal/params";
import { availableLanguages, templateFor } from "@/lib/documents/wording";
import { mailConfigured, mailFrom } from "@/lib/mail";

/**
 * Réglages: the workspace itself, and the registries every calculation
 * relies on. The cabinet rows (autorisation, RC insurance, VAT) render only
 * when the dataset carries them — a real account that has not filled its
 * profile simply shows fewer rows, never placeholders. The paper trail
 * starts here too: what the documents print as their sender, the templates
 * the workspace validated, and the journal the base keeps of every write.
 */
export default async function ReglagesPage() {
  const { locale, d } = await getI18n();
  const { AUDIT, DELIVERIES, LESSOR, ORG, TEMPLATES, TODAY } = await getDemo({ audit: true });
  const identity = await getIdentity();
  const sample = await isSampleData();
  const sampleNote = sample ? fmt(d.shell.sampleBanner, { cabinet: ORG.shortName }) : null;

  // The legal-parameters registry moved here from Conformité: it governs
  // the calculations of the whole workspace, so it lives with the workspace.
  const params = paramsInForce(TODAY);
  const uncertain = params.filter((p) => p.status === "uncertain");

  const rows: Array<{ label: string; value: string }> = [
    { label: d.reglages.workspaceName, value: ORG.name },
    {
      label: d.reglages.workspaceKind,
      value: ORG.kind === "owner" ? d.reglages.kindOwner : d.reglages.kindCabinet,
    },
  ];
  if (identity) {
    rows.push({
      label: d.reglages.signedInAs,
      value: `${identity.displayName} · ${identity.contact}`,
    });
  }
  if (ORG.autorisationNumber) {
    rows.push({
      label: d.reglages.autorisation,
      value: fmt(d.reglages.autorisationValue, {
        num: ORG.autorisationNumber,
        date: formatDate(ORG.autorisationExpiry, locale),
      }),
    });
  }
  if (ORG.piInsuranceProvider) {
    rows.push({
      label: d.reglages.piInsurance,
      value: fmt(d.reglages.piInsuranceValue, {
        provider: ORG.piInsuranceProvider,
        date: formatDate(ORG.piInsuranceExpiry, locale),
      }),
    });
  }
  if (ORG.vatNumber) rows.push({ label: d.reglages.vat, value: ORG.vatNumber });

  const registries = [{ href: "/app/banque", title: d.reglages.bankLink, body: d.reglages.bankBody }];

  // The languages a document can be produced in are the ones a template
  // exists in: the form offers nothing the registry cannot honour.
  const languages = (["fr", "en", "de", "lu"] as const)
    .filter((lang) => availableLanguages("rent_notice").includes(lang))
    .map((lang) => ({ value: lang, label: LOCALE_LABELS[lang] }));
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
  const verbs: Record<string, string> = { insert: d.reglages.journalVerbInsert, update: d.reglages.journalVerbUpdate, delete: d.reglages.journalVerbDelete };
  const objects = d.reglages.journalObjects as Record<string, string>;
  // What the deployment can send, said plainly: a sample cabinet plays a configured one.
  const mailOn = sample || mailConfigured();
  const deliveryKinds = d.reglages.deliveryKinds as Record<string, string>;
  const deliveryStatus = d.reglages.deliveryStatus as Record<string, string>;
  const actorLabel = (actor: string | null): string => {
    if (!actor) return d.common.none;
    if (identity && actor === identity.userId) return identity.displayName;
    return actor.slice(0, 8);
  };

  const sections = [
    { id: "bailleur", label: d.reglages.lessorTitle },
    { id: "modeles", label: d.reglages.templatesTitle },
    { id: "espace", label: d.reglages.workspaceTitle },
    { id: "parametres", label: fmt(d.conformite.paramsTitle, { n: params.length }) },
    { id: "registres", label: d.reglages.registriesTitle },
    { id: "emails", label: d.reglages.mailTitle },
    { id: "journal", label: d.reglages.journalTitle },
  ];

  return (
    <div>
      <PageHeader title={d.reglages.title} subtitle={d.reglages.subtitle} />

      {/* A long page in sections: each one a stop of its own, reached from this index. */}
      <nav aria-label={d.reglages.sectionsAria} className="scroll-x mb-5 flex gap-2" data-settings-index>
        {sections.map((x) => (
          <a
            key={x.id}
            href={`#${x.id}`}
            className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-sand-200 bg-white px-3.5 text-sm font-semibold text-ink-soft transition hover:border-brand-300 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 pointer-coarse:min-h-11"
          >
            {x.label}
          </a>
        ))}
      </nav>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
        <div className="flex flex-col gap-5">
          <div id="bailleur" className="scroll-mt-24">
          <Panel title={d.reglages.lessorTitle}>
            <p className="mb-4 text-sm leading-relaxed text-ink-soft">{d.reglages.lessorBody}</p>
            {!LESSOR.complete && !sample && (
              <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800" data-settings-incomplete>
                {d.reglages.lessorIncomplete}
              </p>
            )}
            <SettingsForm
              initial={LESSOR}
              languages={languages}
              writable={!sample}
              sampleNote={sampleNote}
              labels={{
                fieldLegalName: d.reglages.fieldLegalName,
                fieldSignatory: d.reglages.fieldSignatory,
                fieldStreet: d.reglages.fieldStreet,
                fieldNumber: d.reglages.fieldNumber,
                fieldPostalCode: d.reglages.fieldPostalCode,
                fieldCity: d.reglages.fieldCity,
                fieldCountry: d.reglages.fieldCountry,
                fieldEmail: d.reglages.fieldEmail,
                fieldPhone: d.reglages.fieldPhone,
                fieldIban: d.reglages.fieldIban,
                fieldBic: d.reglages.fieldBic,
                fieldHolder: d.reglages.fieldHolder,
                fieldDocLang: d.reglages.fieldDocLang,
                notifyTenant: d.reglages.notifyTenant,
                notifyManager: d.reglages.notifyManager,
                save: d.reglages.lessorSave,
                saved: d.reglages.lessorSaved,
                invalidName: d.reglages.lessorInvalidName,
                invalidIban: d.reglages.lessorInvalidIban,
                invalidBic: d.reglages.lessorInvalidBic,
                invalidEmail: d.reglages.lessorInvalidEmail,
                invalidBirthDate: d.reglages.lessorInvalidBirthDate,
                failed: d.reglages.lessorFailed,
                identityTitle: d.reglages.identityTitle,
                identityBody: d.reglages.identityBody,
                identityPending: d.reglages.identityPending,
                fieldLessorKind: d.reglages.fieldLessorKind,
                kindNatural: d.modify.kindNatural,
                kindLegal: d.modify.kindLegal,
                choose: d.modify.choose,
                fieldCivility: d.modify.civility,
                civilityM: d.modify.civilityM,
                civilityF: d.modify.civilityF,
                civilityX: d.modify.civilityX,
                fieldBirthDate: d.modify.birthDate,
                datePlaceholder: d.loyers.datePlaceholder,
                fieldBirthPlace: d.modify.birthPlace,
                fieldNationality: d.modify.nationality,
                nationalityHint: d.modify.nationalityHint,
                fieldLegalForm: d.modify.legalForm,
                legalForms: d.modify.legalForms,
                fieldRcs: d.modify.rcsNumber,
                rcsHint: d.modify.rcsHint,
                fieldSignatoryRole: d.reglages.fieldSignatoryRole,
                signatoryRoleHint: d.modify.representativeRoleHint,
              }}
            />
          </Panel>

          {/* Contrats links straight to the templates. */}
          </div>
          <div id="modeles" className="scroll-mt-24">
          <Panel title={d.reglages.templatesTitle}>
            <p className="mb-3 text-sm leading-relaxed text-ink-soft">{d.reglages.templatesBody}</p>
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
              }}
            />
          </Panel>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div id="espace" className="scroll-mt-24">
          <Panel title={d.reglages.workspaceTitle}>
            <dl className="divide-y divide-sand-100">
              {rows.map((r) => (
                <div key={r.label} className="grid gap-1.5 py-3 sm:grid-cols-2 sm:gap-4">
                  <dt className="min-w-0 break-words text-sm text-ink-soft">{r.label}</dt>
                  <dd className="min-w-0 break-words text-sm font-medium text-ink sm:text-right">{r.value}</dd>
                </div>
              ))}
            </dl>
            {ORG.autorisationNumber !== "" && <LegalNote>{d.conformite.orgLegal}</LegalNote>}
          </Panel>

          </div>
          <div id="parametres" className="scroll-mt-24">
          <Panel title={fmt(d.conformite.paramsTitle, { n: params.length })}>
            <p className="text-sm leading-relaxed text-ink-soft">{d.conformite.paramsBody}</p>
            <div className="mt-3 rounded-xl bg-sand-50 p-3.5">
              <p className="text-xs font-semibold text-ink">
                {fmt(d.conformite.paramsUncertain, { n: uncertain.length })}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink-soft">{d.conformite.paramsFoot}</p>
            </div>
          </Panel>

          </div>
          <div id="registres" className="scroll-mt-24">
          <Panel title={d.reglages.registriesTitle}>
            <div className="space-y-3">
              {registries.map((r) => (
                <Link
                  key={r.href}
                  href={r.href}
                  className="tactile block rounded-xl border border-sand-200 p-4 transition duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-brand-200 hover:bg-sand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
                >
                  <p className="text-sm font-semibold text-brand-700">{r.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-soft">{r.body}</p>
                </Link>
              ))}
            </div>
          </Panel>

          </div>
          <div id="emails" className="scroll-mt-24">
          <Panel title={d.reglages.mailTitle}>
            <p className="mb-3 text-sm leading-relaxed text-ink-soft">{d.reglages.mailBody}</p>
            <p className={"rounded-lg px-3 py-2 text-xs font-semibold " + (mailOn ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")} data-mail-configured={mailOn ? "yes" : "no"}>
              {mailOn ? fmt(d.reglages.mailConfigured, { from: sample ? LESSOR.email : mailFrom() }) : d.reglages.mailNotConfigured}
            </p>
            <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-ink-soft">{d.reglages.deliveriesTitle}</h3>
            {DELIVERIES.length === 0 ? (
              <p className="mt-2 text-sm text-ink-soft" data-deliveries-empty>
                {d.reglages.deliveriesNone}
              </p>
            ) : (
              <ul className="mt-1 divide-y divide-sand-100 text-sm" data-deliveries>
                {DELIVERIES.map((x) => (
                  <li key={x.id} className="py-2" data-delivery={x.kind} data-delivery-status={x.status}>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="min-w-0 truncate font-semibold text-ink" title={x.subject}>
                        {x.subject}
                      </p>
                      <p className="shrink-0 text-xs tabular-nums text-ink-soft">{formatDateTime(x.at, locale)}</p>
                    </div>
                    <p className="truncate text-xs text-ink-soft">
                      {deliveryKinds[x.kind] ?? x.kind} · {fmt(d.reglages.deliveryTo, { email: x.recipientEmail })} · {deliveryStatus[x.status] ?? x.status}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          </div>
          <div id="journal" className="scroll-mt-24">
          <Panel title={d.reglages.journalTitle}>
            <p className="mb-3 text-sm leading-relaxed text-ink-soft">{d.reglages.journalBody}</p>
            {AUDIT.length === 0 ? (
              <p className="text-sm text-ink-soft" data-journal-empty>
                {d.reglages.journalNone}
              </p>
            ) : (
              <ul className="divide-y divide-sand-100 text-sm" data-journal>
                {AUDIT.map((a) => (
                  <li key={a.id} className="flex items-baseline justify-between gap-3 py-2" data-journal-entry={a.objectType}>
                    <p className="min-w-0 truncate text-ink">
                      <span className="font-semibold">{objects[a.objectType] ?? a.objectType}</span> · {verbs[a.verb] ?? a.verb}
                      <span className="text-ink-soft"> · {actorLabel(a.actor)}</span>
                    </p>
                    <p className="shrink-0 text-xs tabular-nums text-ink-soft">{formatDateTime(a.at, locale)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
