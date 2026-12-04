/**
 * The real-account dataset: same shape as the demo, every collection empty.
 *
 * This is how the eighteen pages become data-driven without being rewritten.
 * They all read through `getDemo()`, so pointing that at this module makes
 * every screen fall back to its own empty state — no page-level change, no
 * fictitious figure, and no risk of a half-demo half-real screen.
 *
 * As each domain is connected to Supabase, its collection stops being `[]`
 * here and starts being the rows the signed-in user is allowed to read. The
 * pages still need no change: they were always reading through this seam.
 */

import type { DemoData } from "./index";
import * as reference from "./data";
import { DOCUMENT_KINDS } from "@/lib/documents/kinds";
import { availableLanguages, templateVersion } from "@/lib/documents/wording";
import { summariseDocuments } from "@/lib/documents/summary";
import { todayISO } from "@/lib/clock";
import { missingContact, missingLease, missingProperty, missingUnit } from "./missing";

export type Org = typeof reference.ORG;

/** The signed-in user's workspace, in the shape the pages already expect. */
export function orgFromWorkspace(input: {
  id: string;
  name: string;
  kind: string;
}): Org {
  return {
    id: input.id,
    name: input.name,
    shortName: input.name,
    // Identity comes from the session, never from a dataset: the shell is
    // passed the real name and e-mail separately.
    managerName: "",
    managerEmail: "",
    billInbox: "",
    kind: input.kind,
    autorisationNumber: "",
    autorisationExpiry: "",
    piInsuranceProvider: "",
    piInsuranceExpiry: "",
    vatNumber: "",
  };
}

/** Today, in the ISO form the engines expect. */
function isoToday(): string {
  return todayISO();
}

export function buildEmptyData(org: Org): DemoData {
  const CONTACTS: DemoData["CONTACTS"] = [];
  const PROPERTIES: DemoData["PROPERTIES"] = [];
  const UNITS: DemoData["UNITS"] = [];
  const LEASES: DemoData["LEASES"] = [];

  const today = isoToday();
  return {
    TODAY: today,
    ORG: org,
    CONTACTS,
    IDENTITY_READY: true,
    SIGNATURE_READY: true,
    // A workspace's real subscription is read from Stripe (src/lib/billing), never from a dataset.
    BILLING: { trialDay: 0, rhythm: "quarter" },
    PROPERTIES,
    UNITS,
    LEASES,
    RENT_PERIODS: [],
    ARCHIVED_PROPERTIES: [],
    PAYMENTS: [],
    LEASE_PARTIES: [],
    LEASE_CREDITS: {},
    DEGRADED: [],
    BANK_ACCOUNTS: [],
    IBAN_BINDINGS: [],
    BANK_TXS: [],
    REGISTERED_LETTERS: [],
    ARREARS_ACTIONS: [],
    DEPOSITS: [],
    ENDED_LEASES: [],
    EDLS: [],
    TICKETS: [],
    METERS: [],
    WORKFLOWS: [],
    INSURANCES: [],
    CONVERSATIONS: [],
    LAMBERT_PORTFOLIO: [],
    SCI_BEAULIEU_PORTFOLIO: [],
    TAXPAYER_PORTFOLIOS: {},
    FISCAL_YEARS: [],
    SYNDIC_DECOMPTE_2025: {
      propertyId: "",
      year: new Date().getFullYear(),
      agApproved: false,
      tantiemesTotal: 0,
      lines: [],
    },
    LEASE_TANTIEMES: {},
    CHARGE_PERIODS: [],
    DOCUMENTS: [],
    BILLS: [],
    LESSOR: { legalName: "", signatoryName: "", addressStreet: "", addressNumber: "", postalCode: "", city: "", country: "LU", email: "", phone: "", iban: "", bic: "", holderName: "", documentLang: "fr", notifyTenantMessages: true, notifyManagerMessages: true, lessorKind: "", civility: "", birthDate: "", birthPlace: "", nationality: "", legalForm: "", rcsNumber: "", signatoryRole: "", identityReady: true, complete: false, hasPayment: false },
    TEMPLATES: DOCUMENT_KINDS.flatMap((kind) => availableLanguages(kind).map((lang) => ({ kind, lang, version: templateVersion(kind, lang) ?? "", validatedOn: null, current: false }))),
    GENERATED: [],
    generatedFor: () => null,
    SIGNATURE_ENVELOPES: [],
    envelopeFor: () => null,
    AUDIT: [],
    DELIVERIES: [],
    INVITES: [],
    PAGING: { documents: { page: 1, size: 50, total: 0, pages: 1 } },
    DOCUMENT_SUMMARY: summariseDocuments([], today),
    DOCUMENT_FOLDERS: [],
    DOCUMENT_FOLDER_COUNTS: {},
    FOLDERS_READY: true,

    // The dataset's lookup helpers, closed over the empty collections above.
    // They are total: an id nothing carries answers an empty record of the
    // same shape, never `undefined`, so a screen prints an empty cell.
    contactById: (id: string) => CONTACTS.find((c) => c.id === id) ?? missingContact(id),
    propertyById: (id: string) => PROPERTIES.find((p) => p.id === id) ?? missingProperty(id),
    unitById: (id: string) => UNITS.find((u) => u.id === id) ?? missingUnit(id),
    leaseById: (id: string) => LEASES.find((l) => l.id === id) ?? missingLease(id),
    leaseTenantNames: () => [],
    leaseUnitLabel: () => "",
    openInvoicesForMatching: () => [],
  } satisfies DemoData;
}
