import Link from "next/link";
import { Badge, PageHeader, EmptyState } from "@/components/pro/ui";
import QuerySelect from "@/components/gestion/QuerySelect";
import { IconWell, MetaBadge, Panel, type WellTone } from "@/components/gestion/bits";
import type { IconName } from "@/components/pro/icons";
import { getDemo } from "@/lib/demo";
import { deadlineStatusMeta, formatDate, formatNumber } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n/fr";
import {
  agConvocationDeadline,
  communeArrivalDeadline,
  cpeExpiryDeadline,
  deadlineStatus,
  defectWindowEnd,
  licenceExpiryDeadline,
  syndicMandateDeadline,
  vacancyClock,
  type Deadline,
  type DeadlineKind,
  type DeadlineStatus,
} from "@/domain/compliance/deadlines";
import { getParamValue } from "@/domain/legal/params";
import { groupDeadlines } from "@/lib/gestion/deadline-groups";

/** The symbol of each kind of deadline, and the tint of each state. */
const KIND_ICON: Record<DeadlineKind, IconName> = {
  cpe_expiry: "gauge",
  commune_arrival_declaration: "id",
  commune_departure_declaration: "id",
  smoke_detector_check: "bell",
  rc_locative_renewal: "shield-check",
  manager_pi_insurance: "shield-check",
  syndic_mandate_expiry: "properties",
  ag_convocation: "calendar",
  boiler_service: "settings",
  decompte_issuance: "euro",
  deposit_first_tranche: "euro",
  deposit_balance: "euro",
  deposit_justification: "documents",
  renewal_request_window: "contract",
  landlord_answer: "mail",
  preemption_window: "contract",
  defect_window_end: "key",
  inol_vacancy_trigger: "home",
  licence_expiry: "shield-check",
};
const STATUS_TONE: Record<DeadlineStatus, WellTone> = { overdue: "red", due_soon: "amber", upcoming: "brand", done: "green" };

/** Deadline label from its stable kind — never from the engine's English label. */
function deadlineLabel(d: Dict, dl: Deadline, today: string, what?: string): string {
  switch (dl.kind) {
    case "cpe_expiry":
      return d.legal.deadlineKind.cpe_expiry;
    case "commune_arrival_declaration":
      return fmt(d.legal.deadlineKind.commune_arrival_declaration, {
        days: getParamValue("compliance.commune_arrival_declaration_days", today),
      });
    case "syndic_mandate_expiry":
      return fmt(d.legal.deadlineKind.syndic_mandate_expiry, {
        years: getParamValue("syndic.mandate_max_years", today),
      });
    case "ag_convocation":
      return fmt(d.legal.deadlineKind.ag_convocation, {
        days: getParamValue("syndic.ag_convocation_min_days", today),
        repeat: "",
      });
    case "defect_window_end":
      return fmt(d.legal.deadlineKind.defect_window_end, {
        days: getParamValue("compliance.defect_window_default_days", today),
      });
    case "licence_expiry":
      return fmt(d.legal.deadlineKind.licence_expiry, { what: what ?? dl.relatedLabel });
    default:
      return dl.label;
  }
}

/** Second line of a calendar row: the legal basis, translated from the stable
 *  kind — the engine's English `legalBasis` never reaches the screen. Kinds
 *  without a statute to cite return "", and the row simply shows who/where. */
function deadlineBasis(d: Dict, dl: Deadline, today: string): string {
  const basis = (d.legal.basis as Partial<Record<Deadline["kind"], string>>)[dl.kind] ?? "";
  if (dl.kind === "cpe_expiry") {
    return fmt(basis, { years: getParamValue("compliance.cpe_validity_years", today) });
  }
  return basis;
}

export default async function ConformitePage({ searchParams }: { searchParams: Promise<{ bien?: string }> }) {
  const params = await searchParams;
  const { locale, d } = await getI18n();
  const demo = await getDemo();

  // A real account with nothing in it: say so rather than reach for a
  // showcase record that no longer exists.
  if (demo.PROPERTIES.length === 0)
    return (
      <div>
        <PageHeader title={d.conformite.title} subtitle={d.conformite.subtitle} />
        <EmptyState title={fmt(d.common.emptyTitle, { section: d.conformite.title })} body={d.common.emptyBody} />
      </div>
    );
  const { ORG, PROPERTIES, TODAY, UNITS } = demo;
  const statusMeta = deadlineStatusMeta(d);

  // The calendar is GENERATED from data — every deadline is an engine output.
  // Each deadline knows its property (none for the workspace's own licences), so the list narrows to one (`?bien=`).
  const deadlines: Array<{ dl: Deadline; what?: string; done?: string | null; propertyId?: string | null }> = [
    ...(ORG.piInsuranceExpiry
      ? [
          {
            dl: licenceExpiryDeadline(ORG.name, ORG.piInsuranceExpiry, d.legal.deadlineKind.pi_insurance),
            what: d.legal.deadlineKind.pi_insurance,
          },
        ]
      : []),
    ...(ORG.autorisationExpiry
      ? [
          {
            dl: licenceExpiryDeadline(ORG.name, ORG.autorisationExpiry, d.legal.deadlineKind.autorisation),
            what: d.legal.deadlineKind.autorisation,
          },
        ]
      : []),
    ...PROPERTIES.filter((p) => p.cpeIssuedOn).map((p) => ({ dl: cpeExpiryDeadline(p.name, p.cpeIssuedOn), propertyId: p.id })),
    ...PROPERTIES.filter((p) => p.syndicMandateStart).map((p) => ({
      dl: syndicMandateDeadline(`${p.name} · ${p.syndicName}`, p.syndicMandateStart!),
      propertyId: p.id,
    })),
    ...PROPERTIES.filter((p) => p.nextAgDate).map((p) => ({
      dl: agConvocationDeadline(p.name, p.nextAgDate!, false),
      propertyId: p.id,
    })),
    // Two sample events (a tenant arrival, a defect window) exist only in
    // the demonstration cabinets; a real account generates these from its
    // own lease moves.
    ...(demo.CONTACTS.some((c) => c.id === "c-weber") && demo.UNITS.some((u) => u.id === "u-b-2a")
      ? [
          {
            dl: communeArrivalDeadline(
              `${demo.contactById("c-weber").name} (${demo.unitById("u-b-2a").label})`,
              "2026-08-18",
            ),
            propertyId: demo.unitById("u-b-2a").propertyId,
          },
        ]
      : []),
    ...(demo.PROPERTIES.some((p) => p.id === "p-bertrange")
      ? [{ dl: defectWindowEnd(demo.propertyById("p-bertrange").name, "2026-12-01"), propertyId: "p-bertrange" }]
      : []),
  ];

  const property = PROPERTIES.find((p) => p.id === params.bien) ?? null;
  const sorted = deadlines
    .filter((x) => property === null || x.propertyId === property.id)
    .map((x) => ({ ...x, status: deadlineStatus(x.dl, TODAY, x.done) }))
    .sort((a, b) => (a.dl.dueAt < b.dl.dueAt ? -1 : 1));

  // What to act on first, then what is ahead, then what is done.
  const GROUP_TITLE = { act: d.conformite.groupAct, upcoming: d.conformite.groupUpcoming, done: d.conformite.groupDone };
  const groups = groupDeadlines(sorted).map((g) => ({ ...g, title: GROUP_TITLE[g.key] }));

  const vacantUnits = UNITS.filter((u) => u.vacantSince && (property === null || u.propertyId === property.id)).map((u) => ({
    unit: u,
    clock: vacancyClock(u.label, u.vacantSince!, TODAY),
  }));

  // The workspace profile and the parameters registry moved to Réglages:
  // this screen is the full calendar Aujourd'hui opens, nothing else.
  return (
    <div>
      <PageHeader title={d.conformite.title} subtitle={d.conformite.subtitle} />

      <div className="mx-auto max-w-3xl">
          {(PROPERTIES.length > 1 || property) && (
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <QuerySelect
                label={d.finance.propertyAria}
                value={property?.id ?? ""}
                options={[{ value: "", label: d.finance.allProperties, href: "/app/conformite" }, ...PROPERTIES.map((p) => ({ value: p.id, label: p.name, href: `/app/conformite?bien=${encodeURIComponent(p.id)}` }))]}
              />
              {/* Narrowed to one property: the way back to it, where its certificate, its syndic and its insurance are. */}
              {property && (
                <Link href={`/app/biens/${encodeURIComponent(property.id)}?onglet=technique`} className="inline-flex min-h-10 items-center rounded-xl px-2 text-sm font-semibold text-brand-700 hover:underline max-sm:min-h-11">
                  {d.loyers.actUnit}
                </Link>
              )}
            </div>
          )}
          <Panel title={d.conformite.calendarTitle}>
            {sorted.length === 0 && <p className="text-sm text-ink-soft">{d.conformite.calendarEmpty}</p>}
            <div className="space-y-6">
              {groups.map((g) => (
                <section key={g.key} aria-labelledby={`deadlines-${g.key}`} data-deadlines={g.key}>
                  <div className="mb-1 flex items-center gap-2.5">
                    <h3 id={`deadlines-${g.key}`} className="text-sm font-semibold text-ink">{g.title}</h3>
                    <span className="rounded-full border border-sand-200/80 bg-white/70 px-2 py-0.5 text-xs font-semibold tabular-nums text-ink-soft">{g.rows.length}</span>
                  </div>
                  <ul className="divide-y divide-sand-100">
                    {g.rows.map(({ dl, what, status }) => {
                      const basis = deadlineBasis(d, dl, TODAY);
                      return (
                        <li key={`${dl.kind}-${dl.relatedLabel}-${dl.dueAt}`} className="flex items-center gap-3.5 py-3 max-sm:items-start" data-deadline={dl.kind}>
                          <IconWell name={KIND_ICON[dl.kind]} tone={STATUS_TONE[status]} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold text-ink">{deadlineLabel(d, dl, TODAY, what)}</p>
                            <p className="text-xs text-ink-soft">
                              {dl.relatedLabel}
                              {basis && ` · ${basis}`}
                            </p>
                            {/* On a phone the date sits under the label, which keeps its width. */}
                            <p className="mt-1.5 flex flex-wrap items-center gap-2 sm:hidden">
                              <span className="tabular-nums text-sm font-semibold text-ink">{formatDate(dl.dueAt, locale)}</span>
                              <MetaBadge meta={statusMeta[status]} />
                            </p>
                          </div>
                          <div className="shrink-0 text-right max-sm:hidden">
                            <p className="tabular-nums text-sm font-semibold text-ink">{formatDate(dl.dueAt, locale)}</p>
                            <MetaBadge meta={statusMeta[status]} />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </Panel>

          {vacantUnits.length > 0 && (
          <Panel title={d.conformite.vacancyTitle} className="mt-5">
            {vacantUnits.map(({ unit, clock }) => (
              <div key={unit.id} className="rounded-xl border border-red-200 bg-red-50/60 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-ink">
                    {fmt(d.conformite.vacancyRow, {
                      unit: clock.unitLabel,
                      date: formatDate(clock.vacantSince, locale),
                      months: clock.monthsVacant,
                    })}
                  </p>
                  <Badge className="bg-red-100 text-red-700">{d.conformite.vacancyBadge}</Badge>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-soft">
                  {fmt(d.conformite.vacancyBody, { y1: formatNumber(clock.projectedTaxYear1Eur, locale) })}
                </p>
              </div>
            ))}
          </Panel>
          )}
      </div>
    </div>
  );
}
