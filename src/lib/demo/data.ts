/**
 * Demo dataset: the app runs fully navigable on this typed, realistic
 * Luxembourg portfolio until a Supabase project is wired (see README).
 * "Today" is 2026-08-23. Every figure is engine-consistent: pages feed this
 * data through the real domain engines, never through hand-written results.
 */

import { cents } from "@/domain/money";
import { leaseRF } from "@/domain/banking/rf";
import type { CapitalComponent } from "@/domain/indexation/engine";
import type { AcquisitionFacts, TaxpayerProperty } from "@/domain/fiscal/amortisation";
import type { ExpenseEntry, RentReceipt, RepairSpreadCarry } from "@/domain/fiscal/taxpack";
import type { BankTransaction, IbanBinding, OpenInvoice } from "@/domain/banking/matching";
import type { WorkOrderStatus } from "@/lib/types";
import { periodFromSyndic, type DemoChargePeriod } from "./charges-seed";
import type { BillCategory } from "@/lib/gestion/bills";
import { DOCUMENT_KINDS, type DocumentKind } from "@/lib/documents/kinds";
import { templateVersion } from "@/lib/documents/wording";
import { summariseDocuments, type DocumentSummary } from "@/lib/documents/summary";
import type { PageInfo } from "./scope";
import { missingContact, missingLease, missingProperty, missingUnit } from "./missing";
import type { InviteRow } from "@/lib/portal/types";
import type { EnvelopeStatus, SignatureLevel, SignerRole, SignerStatus } from "@/lib/signature/envelope";
import type {
  BankTxStatus,
  ContactRole,
  DepositStatus,
  EdlStatus,
  LeaseStatus,
  LeaseTypeUi,
  MeterKind,
  RentStatus,
  TicketSeverity,
  TicketStatus,
  WorkflowKind,
} from "@/lib/types";

export const TODAY = "2026-08-23";
export const ORG = {
  id: "org-1",
  name: "Morada Gestion · Cabinet Reuter",
  shortName: "Cabinet Reuter",
  managerName: "Alex Reuter",
  managerEmail: "alex@cabinet-reuter.lu",
  billInbox: "factures@cabinet-reuter.morada.lu",
  kind: "manager",
  autorisationNumber: "10123456/2",
  autorisationExpiry: "2028-03-31",
  piInsuranceProvider: "Foyer Assurances",
  piInsuranceExpiry: "2026-11-30",
  vatNumber: "LU31245987",
};

// ─── Contacts ───────────────────────────────────────────────────────────────

/**
 * What a lease contract names of a contact beyond their name: a person's
 * civility, birth and nationality and where they live, or a company's form,
 * register number, seat and who represents it. Present once the base
 * carries these columns (migration 0028).
 */
export interface ContactIdentity {
  civility: string;
  birthDate: string;
  birthPlace: string;
  nationality: string;
  address: { street: string; number: string; postalCode: string; city: string; country: string };
  legalForm: string;
  rcsNumber: string;
  representativeName: string;
  representativeRole: string;
}

export interface DemoContact {
  id: string;
  kind: "natural" | "legal";
  name: string;
  /** The name as it is stored: a person's two parts, or a company's own name.
   *  An editor opens on these; the label above is for reading only. */
  firstName?: string;
  lastName?: string;
  legalName?: string;
  email: string | null;
  phone: string | null;
  language: string;
  roles: ContactRole[];
  iban?: string;
  bankHolderName?: string;
  residency?: "resident" | "non_resident";
  country?: string;
  amlTier?: "light" | "full_cdd";
  riskBand?: "low" | "medium" | "high";
  notes?: string;
  /** A Morada account is attached to this person: their tenant space is open. */
  portalLinked?: boolean;
  /** The day the record was created and how it came in, when the base says so. */
  createdAt?: string;
  source?: string;
  /** What a lease contract names of them, when the base carries it. */
  identity?: ContactIdentity;
}

/** The base carries the identity a contract names (migration 0028): the editors for it are offered. */
export const IDENTITY_READY: boolean = true;

/** The base carries the signature tables (migration 0027): a contract can be sent to be signed. */
export const SIGNATURE_READY: boolean = true;

/** The sample cabinet's subscription, as the subscription page shows it: a trial under way, no card yet. */
export interface DemoBilling {
  /** Days the trial has already run. */
  trialDay: number;
  rhythm: "quarter" | "year";
}

export const BILLING: DemoBilling = { trialDay: 12, rhythm: "quarter" };

export const CONTACTS: DemoContact[] = [
  { id: "c-muller", kind: "natural", name: "Jean Muller", firstName: "Jean", lastName: "Muller", email: "jean.muller@pt.lu", phone: "+352 621 123 456", language: "fr", roles: ["tenant"], portalLinked: true },
  { id: "c-jeanne", kind: "natural", name: "Jeanne Muller", firstName: "Jeanne", lastName: "Muller", email: "jeanne.muller@gmail.com", phone: "+352 621 654 321", language: "fr", roles: ["tenant"] },
  { id: "c-santos", kind: "natural", name: "Ana Santos", firstName: "Ana", lastName: "Santos", email: "ana.santos@gmail.com", phone: "+352 691 222 333", language: "pt", roles: ["tenant"] },
  { id: "c-weber", kind: "natural", name: "Lucas Weber", firstName: "Lucas", lastName: "Weber", email: "l.weber@education.lu", phone: "+352 621 888 111", language: "lu", roles: ["tenant"] },
  { id: "c-dubois", kind: "natural", name: "Claire Dubois", firstName: "Claire", lastName: "Dubois", email: "claire.dubois@outlook.com", phone: "+352 691 444 555", language: "fr", roles: ["tenant"] },
  { id: "c-hoffmann", kind: "natural", name: "Marc Hoffmann", firstName: "Marc", lastName: "Hoffmann", email: "marc.hoffmann@pt.lu", phone: "+352 621 777 999", language: "de", roles: ["tenant"], portalLinked: true },
  { id: "c-krier", kind: "natural", name: "Paul Krier", firstName: "Paul", lastName: "Krier", email: "p.krier@krier-fils.lu", phone: "+352 621 300 200", language: "lu", roles: ["artisan"], notes: "Chauffage et sanitaire, intervient sous 48 h" },
  { id: "c-da-silva", kind: "natural", name: "José Da Silva", firstName: "José", lastName: "Da Silva", email: "contact@dasilva-peinture.lu", phone: "+352 691 600 700", language: "pt", roles: ["artisan"], notes: "Peinture, sols" },
  { id: "c-elektro", kind: "legal", name: "Elektro Thill Sàrl", legalName: "Elektro Thill Sàrl", email: "info@elektrothill.lu", phone: "+352 26 44 55 66", language: "de", roles: ["artisan"] },
  {
    id: "c-sci-bealieu", kind: "legal", name: "SCI Beaulieu", legalName: "SCI Beaulieu", email: "sci.beaulieu@fiduciaire-reuter.lu", phone: null, language: "fr",
    roles: ["owner"], amlTier: "full_cdd", riskBand: "low",
    notes: "Société civile immobilière transparente (art. 175 LIR), modèle 200",
  },
  { id: "c-faber", kind: "natural", name: "Marie Faber", firstName: "Marie", lastName: "Faber", email: "marie.faber@pt.lu", phone: "+352 621 100 100", language: "fr", roles: ["owner"], residency: "resident" },
  { id: "c-faber-p", kind: "natural", name: "Pierre Faber", firstName: "Pierre", lastName: "Faber", email: "pierre.faber@pt.lu", phone: "+352 621 100 101", language: "fr", roles: ["owner"], residency: "resident" },
  {
    id: "c-lambert", kind: "natural", name: "Sophie Lambert", firstName: "Sophie", lastName: "Lambert", email: "sophie.lambert@skynet.be", phone: "+32 475 12 34 56", language: "fr",
    roles: ["owner"], residency: "non_resident", country: "Belgique",
    notes: "Non-résidente (BE), pack fiscal double : modèle 100 LU + cadre III BE",
    amlTier: "full_cdd", riskBand: "medium",
  },
  { id: "c-bock", kind: "legal", name: "Boulangerie Bock Sàrl", legalName: "Boulangerie Bock Sàrl", email: "info@bock.lu", phone: "+352 26 12 34 56", language: "lu", roles: ["tenant"], amlTier: "light" },
  { id: "c-schmit", kind: "natural", name: "Tom Schmit", firstName: "Tom", lastName: "Schmit", email: "tom.schmit@gmail.com", phone: "+352 691 010 203", language: "en", roles: ["lead"] },
  { id: "c-wagner", kind: "natural", name: "Lea Wagner", firstName: "Lea", lastName: "Wagner", email: "lea.wagner@gmail.com", phone: "+352 621 040 506", language: "de", roles: ["lead"] },
  { id: "c-notaire", kind: "natural", name: "Me Nathalie Thill", firstName: "Nathalie", lastName: "Thill", email: "etude@thill-notaire.lu", phone: "+352 26 00 11 22", language: "fr", roles: ["notary"] },
];

export const contactById = (id: string) => CONTACTS.find((c) => c.id === id) ?? missingContact(id);

// ─── Properties & units ─────────────────────────────────────────────────────

export interface DemoProperty {
  id: string;
  name: string;
  address: string;
  /** The address as it is stored, part by part. An editor opens on these: the
   *  printed line above is for reading and is never taken apart again. */
  addressParts: { street: string; number: string; postalCode: string; city: string; country: string };
  commune: string;
  cadastralRef: string;
  /** The cadastral reference as it is stored: commune, section, parcel. */
  cadastralParts: { commune: string; section: string; number: string };
  type: string;
  constructionYear: number;
  completionDate: string;
  energyClass: string;
  cpeIssuedOn: string;
  isCopropriete: boolean;
  syndicName?: string;
  syndicMandateStart?: string;
  nextAgDate?: string;
  smokeDetectorsConfirmed: boolean;
  ownerContactIds: string[];
  ownershipNote: string;
  unitsCount: number;
  /** Cover photograph, once one has been uploaded. Null renders the drawn
   *  placeholder: a portfolio without photos still has to look deliberate. */
  photoUrl: string | null;
  /** The same photograph at card size (a storage render), for the cards and the lists. */
  photoThumbUrl?: string | null;
}

export const PROPERTIES: DemoProperty[] = [
  {
    id: "p-beaulieu",
    name: "Résidence Beaulieu",
    address: "12, rue de la Gare, L-1611 Luxembourg",
    addressParts: { street: "rue de la Gare", number: "12", postalCode: "L-1611", city: "Luxembourg", country: "LU" },
    commune: "Luxembourg",
    cadastralRef: "Luxembourg / Section HoA / n° 372/1145",
    cadastralParts: { commune: "Luxembourg", section: "HoA", number: "372/1145" },
    type: "Immeuble de rapport",
    constructionYear: 2008,
    completionDate: "2008-09-01",
    energyClass: "C",
    cpeIssuedOn: "2017-03-01",
    isCopropriete: true,
    syndicName: "Syndic Lux-Gestion SA",
    syndicMandateStart: "2024-06-01",
    nextAgDate: "2026-10-20",
    smokeDetectorsConfirmed: true,
    ownerContactIds: ["c-sci-bealieu"],
    ownershipNote: "SCI Beaulieu (Marie Faber 60 %, Pierre Faber 40 %), transparente",
    unitsCount: 6,
    photoUrl: null,
  },
  {
    id: "p-bertrange",
    name: "Maison Bertrange",
    address: "8, rue des Champs, L-8053 Bertrange",
    addressParts: { street: "rue des Champs", number: "8", postalCode: "L-8053", city: "Bertrange", country: "LU" },
    commune: "Bertrange",
    cadastralRef: "Bertrange / Section B / n° 214/889",
    cadastralParts: { commune: "Bertrange", section: "B", number: "214/889" },
    type: "Maison",
    constructionYear: 2022,
    completionDate: "2022-05-15",
    energyClass: "A",
    cpeIssuedOn: "2022-05-20",
    isCopropriete: false,
    smokeDetectorsConfirmed: true,
    ownerContactIds: ["c-faber", "c-faber-p"],
    ownershipNote: "Marie et Pierre Faber, 50/50, imposition collective",
    unitsCount: 1,
    photoUrl: null,
  },
  {
    id: "p-kirchberg",
    name: "Bureaux Kirchberg",
    address: "4, avenue J.F. Kennedy, L-1855 Luxembourg",
    addressParts: { street: "avenue J.F. Kennedy", number: "4", postalCode: "L-1855", city: "Luxembourg", country: "LU" },
    commune: "Luxembourg",
    cadastralRef: "Luxembourg / Section EiB / n° 501/2231",
    cadastralParts: { commune: "Luxembourg", section: "EiB", number: "501/2231" },
    type: "Commercial",
    constructionYear: 2015,
    completionDate: "2015-11-01",
    energyClass: "B",
    cpeIssuedOn: "2019-06-15",
    isCopropriete: true,
    syndicName: "Syndic Kirchberg Facilities",
    syndicMandateStart: "2025-01-15",
    smokeDetectorsConfirmed: true,
    ownerContactIds: ["c-lambert"],
    ownershipNote: "Sophie Lambert (non-résidente BE), 100 %",
    unitsCount: 2,
    photoUrl: null,
  },
  {
    id: "p-gare",
    name: "Studio Quartier Gare",
    address: "31, rue de Strasbourg, L-2561 Luxembourg",
    addressParts: { street: "rue de Strasbourg", number: "31", postalCode: "L-2561", city: "Luxembourg", country: "LU" },
    commune: "Luxembourg",
    cadastralRef: "Luxembourg / Section HoA / n° 388/2020",
    cadastralParts: { commune: "Luxembourg", section: "HoA", number: "388/2020" },
    type: "Appartement",
    constructionYear: 2024,
    completionDate: "2024-04-30",
    energyClass: "A+",
    cpeIssuedOn: "2024-05-02",
    isCopropriete: true,
    syndicName: "Syndic Lux-Gestion SA",
    syndicMandateStart: "2024-09-01",
    smokeDetectorsConfirmed: false,
    ownerContactIds: ["c-lambert"],
    ownershipNote: "Sophie Lambert, VEFA 2024 (amortissement 6 %, base plafonnée)",
    unitsCount: 1,
    photoUrl: null,
  },
];

export type UnitKind = "dwelling" | "commercial" | "office" | "parking" | "cellar" | "other";

export interface DemoUnit {
  id: string;
  propertyId: string;
  label: string;
  kind: UnitKind;
  floor: string;
  areaSqm: number;
  /** Total habitable rooms ("pièces"). */
  rooms: number;
  /** Bedrooms, when the distinction is meaningful for the unit kind. */
  bedrooms?: number;
  furnished: boolean;
  vacantSince?: string;
  /** The lot's own photograph, once uploaded; the property's cover stands in otherwise. */
  photoUrl?: string | null;
  /** The same photograph at card size (a storage render). */
  photoThumbUrl?: string | null;
}

export const UNITS: DemoUnit[] = [
  { id: "u-b-3b", propertyId: "p-beaulieu", label: "Apt 3B", kind: "dwelling", floor: "3e", areaSqm: 72, bedrooms: 2, rooms: 3, furnished: false },
  { id: "u-b-3c", propertyId: "p-beaulieu", label: "Apt 3C", kind: "dwelling", floor: "3e", areaSqm: 71, bedrooms: 2, rooms: 3, furnished: false },
  { id: "u-b-2a", propertyId: "p-beaulieu", label: "Apt 2A", kind: "dwelling", floor: "2e", areaSqm: 85, bedrooms: 3, rooms: 4, furnished: false },
  { id: "u-b-1a", propertyId: "p-beaulieu", label: "Apt 1A", kind: "dwelling", floor: "1er", areaSqm: 96, bedrooms: 3, rooms: 4, furnished: false },
  { id: "u-b-rdc", propertyId: "p-beaulieu", label: "Studio RDC", kind: "dwelling", floor: "RDC", areaSqm: 38, bedrooms: 1, rooms: 2, furnished: true },
  { id: "u-b-p1", propertyId: "p-beaulieu", label: "Parking P1", kind: "parking", floor: "-1", areaSqm: 12, rooms: 0, furnished: false },
  { id: "u-bert", propertyId: "p-bertrange", label: "Maison", kind: "dwelling", floor: "—", areaSqm: 168, bedrooms: 4, rooms: 5, furnished: false },
  { id: "u-k-01", propertyId: "p-kirchberg", label: "Plateau 1er", kind: "commercial", floor: "1er", areaSqm: 240, rooms: 0, furnished: false },
  { id: "u-k-rdc", propertyId: "p-kirchberg", label: "Local RDC", kind: "commercial", floor: "RDC", areaSqm: 95, rooms: 0, furnished: false },
  { id: "u-gare", propertyId: "p-gare", label: "Studio 4A", kind: "dwelling", floor: "4e", areaSqm: 34, rooms: 1, furnished: true, vacantSince: "2026-01-10" },
];

export const propertyById = (id: string) => PROPERTIES.find((p) => p.id === id) ?? missingProperty(id);
export const unitById = (id: string) => UNITS.find((u) => u.id === id) ?? missingUnit(id);

/** A property taken off the screens: nothing of it is deleted, and it can be brought back. */
export interface DemoArchivedProperty {
  id: string;
  name: string;
  address: string;
  type: string;
  archivedOn: string;
  unitsCount: number;
}

export const ARCHIVED_PROPERTIES: DemoArchivedProperty[] = [];

// ─── Leases ─────────────────────────────────────────────────────────────────

export interface DemoLease {
  id: string;
  seq: number;
  unitId: string;
  type: LeaseTypeUi;
  status: LeaseStatus;
  tenantContactIds: string[];
  guarantorContactIds?: string[];
  colocation: boolean;
  startDate: string;
  endDate: string | null;
  rentCents: number;
  chargesCents: number;
  chargesRegime: "advances" | "forfait";
  depositMonths: number;
  depositForm: "cash" | "bank_guarantee" | "third_party_caution" | "insurance" | "state_guarantee";
  paymentDay: number;
  rfReference: string;
  lastAdjustmentOn: string | null;
  previousRentCents: number | null;
  furnitureSupplementCents?: number;
  furnitureInvoiceTotalCents?: number;
  capitalComponents: CapitalComponent[];
  vatRegime: "exempt" | "opted";
  vatOption?: { aedApprovalRef: string; decisionDate: string; effectiveFrom: string; tenantDeductionRatioPct: number };
  indexationClause?: { baseIndexValue: number; minMonthsBetween: number; series: string };
  noticeInfo?: { direction: "tenant" | "landlord"; ground: string; arReceivedOn: string; earliestEnd: string };
  /** A draft's memory of the guided rental: steps completed, the payer's name. */
  dossier?: { completed: string[]; step: string; payerName: string | null };
  /** The rooms and parts let, as the contract describes them; absent to describe the lot from its facts. */
  premises?: string;
  /** A rent recorded ahead of the month it applies from (cents), until that month. */
  rentChange?: { from: string; rentCents: number; chargesCents: number };
  /** A departure being recorded on a running lease: the step reached and what was entered. */
  departure?: {
    step: number;
    endDate: string | null;
    keysReturned: boolean;
    keysReturnedOn: string | null;
    depositOutcome: string;
    releasedAmount: string;
    decompteIssuedOn: string | null;
    metersDone: boolean;
  };
}

// RF refs are engine-generated (leaseRF) at seed time in the UI layer.
export const LEASES: DemoLease[] = [
  {
    id: "l-3b", seq: 1, unitId: "u-b-3b", type: "residential", status: "active",
    tenantContactIds: ["c-muller"], colocation: false,
    startDate: "2023-04-01", endDate: null,
    rentCents: cents(1520), chargesCents: cents(220), chargesRegime: "advances",
    depositMonths: 2, depositForm: "bank_guarantee", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: "2026-04-01", previousRentCents: cents(1450),
    capitalComponents: [
      { year: 2008, amount: cents(95_000), kind: "land" },
      { year: 2008, amount: cents(290_000), kind: "construction" },
    ],
    vatRegime: "exempt",
  },
  {
    id: "l-3c", seq: 2, unitId: "u-b-3c", type: "residential", status: "active",
    tenantContactIds: ["c-jeanne"], colocation: false,
    startDate: "2024-07-01", endDate: null,
    rentCents: cents(1450), chargesCents: cents(210), chargesRegime: "advances",
    depositMonths: 2, depositForm: "cash", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: null, previousRentCents: null,
    capitalComponents: [
      { year: 2008, amount: cents(94_000), kind: "land" },
      { year: 2008, amount: cents(285_000), kind: "construction" },
    ],
    vatRegime: "exempt",
  },
  {
    id: "l-2a", seq: 3, unitId: "u-b-2a", type: "residential", status: "active",
    tenantContactIds: ["c-santos", "c-weber"], colocation: true,
    startDate: "2025-09-01", endDate: null,
    rentCents: cents(1980), chargesCents: cents(260), chargesRegime: "advances",
    depositMonths: 2, depositForm: "state_guarantee", paymentDay: 3,
    rfReference: "", lastAdjustmentOn: null, previousRentCents: null,
    capitalComponents: [
      { year: 2008, amount: cents(110_000), kind: "land" },
      { year: 2008, amount: cents(340_000), kind: "construction" },
    ],
    vatRegime: "exempt",
  },
  {
    id: "l-1a", seq: 4, unitId: "u-b-1a", type: "residential", status: "notice",
    tenantContactIds: ["c-dubois"], colocation: false,
    startDate: "2019-10-01", endDate: "2026-11-14",
    rentCents: cents(2150), chargesCents: cents(290), chargesRegime: "advances",
    depositMonths: 2, depositForm: "cash", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: "2024-10-01", previousRentCents: cents(2050),
    capitalComponents: [
      { year: 2008, amount: cents(125_000), kind: "land" },
      { year: 2008, amount: cents(385_000), kind: "construction" },
    ],
    vatRegime: "exempt",
    noticeInfo: { direction: "tenant", ground: "tenant_notice", arReceivedOn: "2026-08-14", earliestEnd: "2026-11-14" },
  },
  {
    id: "l-rdc", seq: 5, unitId: "u-b-rdc", type: "residential", status: "active",
    tenantContactIds: ["c-hoffmann"], colocation: false,
    startDate: "2026-02-01", endDate: null,
    rentCents: cents(1180), chargesCents: cents(150), chargesRegime: "forfait",
    depositMonths: 2, depositForm: "insurance", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: null, previousRentCents: null,
    furnitureSupplementCents: cents(140), furnitureInvoiceTotalCents: cents(11_200),
    capitalComponents: [
      { year: 2008, amount: cents(52_000), kind: "land" },
      { year: 2008, amount: cents(160_000), kind: "construction" },
    ],
    vatRegime: "exempt",
  },
  {
    id: "l-bert", seq: 6, unitId: "u-bert", type: "residential", status: "active",
    tenantContactIds: ["c-dubois"], guarantorContactIds: [], colocation: false,
    startDate: "2026-12-01", endDate: null,
    rentCents: cents(3200), chargesCents: cents(0), chargesRegime: "forfait",
    depositMonths: 2, depositForm: "bank_guarantee", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: null, previousRentCents: null,
    capitalComponents: [
      { year: 2022, amount: cents(310_000), kind: "land" },
      { year: 2022, amount: cents(680_000), kind: "construction" },
    ],
    vatRegime: "exempt",
  },
  {
    id: "l-k01", seq: 7, unitId: "u-k-01", type: "commercial", status: "active",
    tenantContactIds: ["c-bock"], colocation: false,
    startDate: "2019-01-01", endDate: "2028-12-31",
    rentCents: cents(6800), chargesCents: cents(900), chargesRegime: "advances",
    depositMonths: 6, depositForm: "bank_guarantee", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: "2026-01-01", previousRentCents: cents(6560),
    capitalComponents: [],
    vatRegime: "opted",
    vatOption: { aedApprovalRef: "AED-OPT-2019-0142", decisionDate: "2018-11-20", effectiveFrom: "2018-12-01", tenantDeductionRatioPct: 100 },
    indexationClause: { baseIndexValue: 875.4, minMonthsBetween: 12, series: "STATEC IPCN" },
  },
  {
    id: "l-krdc", seq: 8, unitId: "u-k-rdc", type: "commercial", status: "draft",
    tenantContactIds: ["c-schmit"], colocation: false,
    startDate: "2026-10-01", endDate: "2031-09-30",
    rentCents: cents(3100), chargesCents: cents(420), chargesRegime: "advances",
    depositMonths: 6, depositForm: "bank_guarantee", paymentDay: 1,
    rfReference: "", lastAdjustmentOn: null, previousRentCents: null,
    capitalComponents: [],
    vatRegime: "exempt",
  },
];

// Permanent per-lease creditor references, engine-generated (ISO 11649).
for (const l of LEASES) {
  if (!l.rfReference) l.rfReference = leaseRF(1, l.seq);
}

export const leaseById = (id: string) => LEASES.find((l) => l.id === id) ?? missingLease(id);

export function leaseTenantNames(l: DemoLease): string[] {
  return l.tenantContactIds.map((id) => contactById(id).name);
}

export function leaseUnitLabel(l: DemoLease): string {
  const u = unitById(l.unitId);
  const p = propertyById(u.propertyId);
  return `${u.label} · ${p.name}`;
}

// ─── Rent periods (2026) ────────────────────────────────────────────────────

export interface DemoRentPeriod {
  id: string;
  leaseId: string;
  period: string; // YYYY-MM
  dueDate: string;
  rentCents: number;
  chargesCents: number;
  vatCents: number;
  totalCents: number;
  allocatedCents: number;
  status: RentStatus;
}

function mkPeriods(): DemoRentPeriod[] {
  const out: DemoRentPeriod[] = [];
  const months = ["2026-05", "2026-06", "2026-07", "2026-08", "2026-09"];
  for (const l of LEASES) {
    if (l.status === "draft" || l.startDate > "2026-09-30") continue;
    for (const m of months) {
      if (`${m}-01` < l.startDate.slice(0, 8) + "01") continue;
      const vat = l.vatRegime === "opted" && l.vatOption ? Math.round((l.rentCents + l.chargesCents) * 0.17) : 0;
      const total = l.rentCents + l.chargesCents + vat;
      const due = `${m}-${String(l.paymentDay).padStart(2, "0")}`;
      let allocated = total;
      let status: RentStatus = "paid";
      if (m === "2026-09") {
        allocated = 0;
        status = "upcoming";
      } else if (m === "2026-08") {
        // August: the live month. 3B paid at OLD rent (indexation lag);
        // 2A unpaid (late); 1A partial; others paid.
        if (l.id === "l-3b") {
          allocated = cents(1450) + l.chargesCents;
          status = "partial";
        } else if (l.id === "l-2a") {
          allocated = 0;
          status = "late";
        } else if (l.id === "l-1a") {
          allocated = Math.round(total / 2);
          status = "partial";
        }
      } else if (m === "2026-07" && l.id === "l-2a") {
        allocated = 0;
        status = "late";
      }
      out.push({
        id: `rp-${l.id}-${m}`,
        leaseId: l.id,
        period: m,
        dueDate: due,
        rentCents: l.rentCents,
        chargesCents: l.chargesCents,
        vatCents: vat,
        totalCents: total,
        allocatedCents: allocated,
        status,
      });
    }
  }
  return out;
}

export const RENT_PERIODS: DemoRentPeriod[] = mkPeriods();

/** A payment received on a tenancy, as the ledger keeps it. */
export interface DemoPayment {
  id: string;
  leaseId: string;
  receivedOn: string;
  amountCents: number;
  /** What of it sits on rent periods today; the rest is the tenancy's credit. */
  allocatedCents: number;
  /** The payment recognises a bank operation (it was matched, by hand or by the engine). */
  fromBank: boolean;
  /** The day it was cancelled, when it was; a cancelled payment counts for nothing. */
  cancelledOn: string | null;
  note: string | null;
}

/** The payments a sheet shows: read for the tenancy on screen, empty elsewhere. */
export const PAYMENTS: DemoPayment[] = [];

/** A person's place on a tenancy, with the days they came in and left. */
export interface DemoLeaseParty {
  id: string;
  leaseId: string;
  contactId: string;
  role: "tenant" | "colocataire" | "guarantor";
  movedInOn: string | null;
  movedOutOn: string | null;
}

/** Everyone on every tenancy, those who left included (dated). */
export const LEASE_PARTIES: DemoLeaseParty[] = LEASES.flatMap((l) => [
  ...l.tenantContactIds.map((contactId) => ({ id: `lp-${l.id}-${contactId}`, leaseId: l.id, contactId, role: "tenant" as const, movedInOn: l.startDate, movedOutOn: null })),
  ...(l.guarantorContactIds ?? []).map((contactId) => ({ id: `lp-${l.id}-${contactId}-g`, leaseId: l.id, contactId, role: "guarantor" as const, movedInOn: l.startDate, movedOutOn: null })),
]);

/**
 * Money received above what was due, by tenancy (cents): kept as a credit and
 * applied to the next periods as they open.
 */
export const LEASE_CREDITS: Record<string, number> = {};

/** The reads that failed while the dataset was assembled: the screens say their figures are incomplete. */
export const DEGRADED: string[] = [];

// ─── Bank ───────────────────────────────────────────────────────────────────

export const BANK_ACCOUNTS = [
  {
    id: "ba-op",
    label: "Compte de gérance (fonds de tiers)",
    iban: "LU28 0019 4006 4475 0000",
    bic: "BCEELULL",
    holderNameVerbatim: "CABINET REUTER GESTION SARL",
    kind: "third_party_receiving",
    provider: "camt",
    consentExpiresAt: null as string | null,
    balanceCents: cents(48_732.4),
  },
  {
    id: "ba-eb",
    label: "BGL · flux API (Enable Banking)",
    iban: "LU12 0030 1234 5678 9000",
    bic: "BGLLLULL",
    holderNameVerbatim: "CABINET REUTER GESTION SARL",
    kind: "operating",
    provider: "enable_banking",
    consentExpiresAt: "2026-09-12",
    balanceCents: cents(12_204.1),
  },
];

export interface DemoBankTx extends BankTransaction {
  status: BankTxStatus;
  matchTier?: string;
  matchExplain?: string;
  matchedLeaseId?: string;
  /** The payment a matched operation became (a real account only): the bank screen opens and cancels it. */
  paymentId?: string;
}

export const IBAN_BINDINGS: IbanBinding[] = [
  { payerIban: "LU120010001234567891", leaseId: "l-3b" },
  { payerIban: "LU980020009876543210", leaseId: "l-2a" }, // Ana's mother pays
  { payerIban: "LU550030001111222233", leaseId: "l-k01" },
];

export const BANK_TXS: DemoBankTx[] = [
  {
    id: "tx-01", bookedAt: "2026-08-03", amount: cents(1670),
    counterpartyName: "JEAN MULLER", counterpartyIban: "LU120001234567891",
    remittanceInfo: `LOYER AOUT ${LEASES[0].rfReference}`, endToEndId: null,
    status: "auto", matchTier: "rf", matchExplain: "Référence RF, rapprochement déterministe. Montant à l'ancien loyer : écart d'indexation détecté, ordre permanent pas à jour (manque 70,00 €).",
    matchedLeaseId: "l-3b",
  },
  {
    id: "tx-02", bookedAt: "2026-08-02", amount: cents(1660),
    counterpartyName: "JEANNE MULLER", counterpartyIban: "LU440010005555666677",
    remittanceInfo: "Loyer 3C aout", endToEndId: null,
    status: "auto", matchTier: "fuzzy", matchExplain: "Score 0,89 (marge 0,31) : montant exact + nom + libellé « 3C ».",
    matchedLeaseId: "l-3c",
  },
  {
    id: "tx-03", bookedAt: "2026-08-05", amount: cents(9009),
    counterpartyName: "BOULANGERIE BOCK SARL", counterpartyIban: "LU550030001111222233",
    remittanceInfo: "LOYER + CHARGES PLATEAU KIRCHBERG TVA", endToEndId: null,
    status: "auto", matchTier: "iban_binding", matchExplain: "IBAN payeur lié au bail. Allocation FIFO (loyer 6 800 + charges 900 + TVA 17 %).",
    matchedLeaseId: "l-k01",
  },
  {
    id: "tx-04", bookedAt: "2026-08-04", amount: cents(1330),
    counterpartyName: "M HOFFMANN", counterpartyIban: "LU770040004444333322",
    remittanceInfo: "loyer studio", endToEndId: null,
    status: "review", matchExplain: "Score 0,74 sous le seuil 0,85 : IBAN inconnu, libellé sans n° d'unité. Suggestion : lier l'IBAN au bail Studio RDC (une touche).",
  },
  {
    id: "tx-05", bookedAt: "2026-08-06", amount: cents(1220),
    counterpartyName: "CNAP PRESTATIONS", counterpartyIban: "LU160090008888777766",
    remittanceInfo: "AIDE LOGEMENT HOFFMANN MARC 08-2026", endToEndId: null,
    status: "review", matchExplain: "Tiers payeur (aide au logement), candidat Studio RDC à 0,71. Lier l'IBAN CNAP automatisera les mois suivants.",
  },
  {
    id: "tx-06", bookedAt: "2026-08-01", amount: cents(2240),
    counterpartyName: "C DUBOIS", counterpartyIban: "LU330010002222111100",
    remittanceInfo: "Loyer aout partiel, solde apres regularisation", endToEndId: null,
    status: "auto", matchTier: "fuzzy", matchExplain: "Score 0,86 : IBAN connu + nom. Paiement partiel alloué en FIFO, reliquat ouvert (préavis en cours).",
    matchedLeaseId: "l-1a",
  },
  {
    id: "tx-07", bookedAt: "2026-08-08", amount: -cents(1240),
    counterpartyName: "KRIER & FILS", counterpartyIban: "LU200020003333444455",
    remittanceInfo: "FACTURE 2026-0812 CHAUDIERE BEAULIEU", endToEndId: null,
    status: "ignored", matchExplain: "Sortant : facture artisan (rapprochée côté factures).",
  },
  {
    id: "tx-08", bookedAt: "2026-08-10", amount: cents(1980) + cents(260),
    counterpartyName: "MME SANTOS PAULA", counterpartyIban: "LU980020009876543210",
    remittanceInfo: "loyer ana + lucas aout", endToEndId: null,
    status: "auto", matchTier: "iban_binding", matchExplain: "IBAN payeur (mère d'Ana Santos) lié au bail colocation 2A. Juillet reste ouvert, relance en cours.",
    matchedLeaseId: "l-2a",
  },
];

// ─── Deposits ───────────────────────────────────────────────────────────────

export interface DemoDeposit {
  id: string;
  leaseId: string;
  form: DemoLease["depositForm"];
  amountCents: number;
  status: DepositStatus;
  /** The day the guarantee was received, when one is recorded. */
  receivedOn?: string | null;
  keyHandoverOn?: string;
  decompteIssuedOn?: string | null;
  miseEnDemeureArOn?: string | null;
  entryEdlExists: boolean;
  deductions: Array<{
    id: string;
    kind: "arrears" | "damage" | "charge_reserve";
    label: string;
    amountCents: number;
    justifiedAt?: string;
    justificationDocRef?: string;
    edlItemRef?: string;
  }>;
  releasedFirstTrancheCents: number;
  releasedBalanceCents: number;
}

export const DEPOSITS: DemoDeposit[] = [
  { id: "dep-3b", leaseId: "l-3b", form: "bank_guarantee", amountCents: cents(2900), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
  { id: "dep-3c", leaseId: "l-3c", form: "cash", amountCents: cents(2900), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
  { id: "dep-2a", leaseId: "l-2a", form: "state_guarantee", amountCents: cents(3960), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
  { id: "dep-1a", leaseId: "l-1a", form: "cash", amountCents: cents(4100), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
  { id: "dep-rdc", leaseId: "l-rdc", form: "insurance", amountCents: cents(2360), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
  {
    // The settlement showcase: previous tenant of Studio Gare left 15 June.
    id: "dep-gare", leaseId: "l-gare-old", form: "cash", amountCents: cents(2600), status: "release_pending",
    keyHandoverOn: "2026-06-15", decompteIssuedOn: null, miseEnDemeureArOn: null, entryEdlExists: true,
    deductions: [
      { id: "dd-1", kind: "damage", label: "Porte placard rayée (EDL sortie L-12)", amountCents: cents(240), justifiedAt: "2026-07-02", justificationDocRef: "devis-dasilva-118", edlItemRef: "edl-exit-12" },
      { id: "dd-2", kind: "damage", label: "Trous non rebouchés séjour", amountCents: cents(180) },
      { id: "dd-3", kind: "charge_reserve", label: "Réserve décompte charges 2026", amountCents: cents(300), justifiedAt: "2026-06-20", justificationDocRef: "budget-syndic-2026" },
    ],
    releasedFirstTrancheCents: cents(1040), releasedBalanceCents: 0,
  },
  { id: "dep-k01", leaseId: "l-k01", form: "bank_guarantee", amountCents: cents(40_800), status: "held", entryEdlExists: true, deductions: [], releasedFirstTrancheCents: 0, releasedBalanceCents: 0 },
];

// A synthetic ended lease backing the settlement showcase.
export const ENDED_LEASES: Array<{ id: string; label: string; tenant: string; rentCents: number; unitId?: string }> = [
  { id: "l-gare-old", label: "Studio 4A · Studio Quartier Gare", tenant: "Nora Adam", rentCents: cents(1300), unitId: "u-gare" },
];

// ─── EDL ────────────────────────────────────────────────────────────────────

export interface DemoEdl {
  id: string;
  leaseId: string;
  unitLabel: string;
  kind: "entry" | "intermediate" | "exit";
  status: EdlStatus;
  scheduledAt: string | null;
  completedAt: string | null;
  itemsCount: number;
  photosCount: number;
  keyHandoverAt: string | null;
  hashSealed: boolean;
}

export const EDLS: DemoEdl[] = [
  { id: "edl-1", leaseId: "l-rdc", unitLabel: "Studio RDC · Résidence Beaulieu", kind: "entry", status: "sealed", scheduledAt: "2026-01-30", completedAt: "2026-01-30", itemsCount: 42, photosCount: 128, keyHandoverAt: "2026-01-30", hashSealed: true },
  { id: "edl-2", leaseId: "l-gare-old", unitLabel: "Studio 4A · Studio Quartier Gare", kind: "exit", status: "signed", scheduledAt: "2026-06-15", completedAt: "2026-06-15", itemsCount: 38, photosCount: 96, keyHandoverAt: "2026-06-15", hashSealed: true },
  { id: "edl-3", leaseId: "l-1a", unitLabel: "Apt 1A · Résidence Beaulieu", kind: "exit", status: "draft", scheduledAt: "2026-11-13", completedAt: null, itemsCount: 0, photosCount: 0, keyHandoverAt: null, hashSealed: false },
  { id: "edl-4", leaseId: "l-bert", unitLabel: "Maison · Maison Bertrange", kind: "entry", status: "draft", scheduledAt: "2026-11-28", completedAt: null, itemsCount: 0, photosCount: 0, keyHandoverAt: null, hashSealed: false },
  { id: "edl-5", leaseId: "l-2a", unitLabel: "Apt 2A · Résidence Beaulieu", kind: "entry", status: "sealed", scheduledAt: "2025-08-30", completedAt: "2025-08-30", itemsCount: 51, photosCount: 164, keyHandoverAt: "2025-08-30", hashSealed: true },
];

// ─── Tickets ────────────────────────────────────────────────────────────────

export interface DemoAttachment {
  id: string;
  name: string;
  url: string | null;
}

/** The artisan's side of an intervention: who, when, for how much, and where it stands. */
export interface DemoWorkOrder {
  id: string;
  status: WorkOrderStatus;
  artisanContactId: string | null;
  scheduledAt: string | null;
  amountCents: number | null;
  vatCents: number | null;
}

export interface DemoTicket {
  id: string;
  ref: string;
  /** The lot the intervention concerns: the link a property page follows. */
  unitId: string;
  unitLabel: string;
  leaseId: string | null;
  source: "tenant" | "manager" | "edl_defect" | "owner";
  category: string;
  severity: TicketSeverity;
  status: TicketStatus;
  title: string;
  /** What was asked, in the requester's words; the thread continues it. */
  description: string | null;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  slaDueAt: string | null;
  /** The thread of this request, once opened. Same row on both sides of the portal. */
  conversationId: string | null;
  /** The work order that makes this request an intervention; null until the owner decides it needs one. */
  interventionId: string | null;
  attachments: DemoAttachment[];
  artisanContactId?: string;
  amountCents?: number;
  rechargeDecision?: { decision: "owner" | "tenant" | "split"; note: string };
  /** The work order behind `interventionId`, with what the artisan side holds. */
  workOrder: DemoWorkOrder | null;
}

/** The sample tickets are written without their work order; it follows from the ticket's own state. */
function withWorkOrder(t: Omit<DemoTicket, "workOrder">): DemoTicket {
  if (!t.interventionId) return { ...t, workOrder: null };
  const status: WorkOrderStatus =
    t.status === "done" || t.status === "closed" ? (t.amountCents ? "invoiced" : "done") : t.status === "scheduled" ? "scheduled" : t.status === "in_progress" ? "accepted" : "offered";
  return {
    ...t,
    workOrder: { id: t.interventionId, status, artisanContactId: t.artisanContactId ?? null, scheduledAt: t.status === "scheduled" ? `${t.updatedAt}T09:00:00` : null, amountCents: t.amountCents ?? null, vatCents: t.amountCents ? Math.round(t.amountCents * 0.17) : null },
  };
}

const RAW_TICKETS: Array<Omit<DemoTicket, "workOrder">> = [
  {
    id: "t-1", unitId: "u-b-3b", ref: "INT-2026-0141", unitLabel: "Apt 3B · Résidence Beaulieu", leaseId: "l-3b",
    source: "tenant", category: "heating", severity: "urgent", status: "scheduled",
    title: "Chaudière en défaut, pression à 0,4 bar", description: "La pression de la chaudière retombe à 0,4 bar chaque matin. Le chauffage se coupe alors.",
    createdAt: "2026-08-19", updatedAt: "2026-08-21", closedAt: null, slaDueAt: "2026-08-25", conversationId: "conv-3", interventionId: "wo-1", attachments: [],
    artisanContactId: "c-krier", amountCents: cents(1240),
    rechargeDecision: { decision: "owner", note: "Grosse réparation, non refacturable au locataire (blocage légal)." },
  },
  {
    id: "t-2", unitId: "u-b-2a", ref: "INT-2026-0142", unitLabel: "Apt 2A · Résidence Beaulieu", leaseId: "l-2a",
    source: "tenant", category: "damp_mould", severity: "priority", status: "in_progress",
    title: "Trace d'humidité mur chambre 2", description: "Une trace sombre sur le mur de la chambre 2, sous la fenêtre.",
    createdAt: "2026-08-12", updatedAt: "2026-08-14", closedAt: null, slaDueAt: "2026-08-27", conversationId: "conv-2", interventionId: "wo-2", attachments: [],
    artisanContactId: "c-da-silva",
  },
  {
    id: "t-3", unitId: "u-k-01", ref: "INT-2026-0139", unitLabel: "Plateau 1er · Bureaux Kirchberg", leaseId: "l-k01",
    source: "tenant", category: "electrics", severity: "routine", status: "done",
    title: "Prise réseau défectueuse open space", description: "La prise réseau côté fenêtre de l'open space ne fonctionne plus.",
    createdAt: "2026-08-02", updatedAt: "2026-08-08", closedAt: "2026-08-08", slaDueAt: "2026-08-16", conversationId: "conv-5", interventionId: "wo-3", attachments: [],
    artisanContactId: "c-elektro", amountCents: cents(380),
    rechargeDecision: { decision: "tenant", note: "Bail commercial : refacturation selon la clause charges (équipement du preneur)." },
  },
  {
    id: "t-4", unitId: "u-b-rdc", ref: "INT-2026-0143", unitLabel: "Studio RDC · Résidence Beaulieu", leaseId: "l-rdc",
    source: "edl_defect", category: "plumbing", severity: "routine", status: "pending_tenant",
    title: "Joint silicone douche à refaire (défaut EDL n° 17)", description: null,
    createdAt: "2026-08-05", updatedAt: "2026-08-05", closedAt: null, slaDueAt: null, conversationId: null, interventionId: null, attachments: [],
  },
  {
    id: "t-5", unitId: "u-gare", ref: "INT-2026-0144", unitLabel: "Studio 4A · Studio Quartier Gare", leaseId: null,
    source: "manager", category: "common_areas", severity: "routine", status: "offered",
    title: "Remise en peinture avant relocation", description: null,
    createdAt: "2026-08-18", updatedAt: "2026-08-18", closedAt: null, slaDueAt: null, conversationId: null, interventionId: "wo-5", attachments: [],
    artisanContactId: "c-da-silva", amountCents: cents(2150),
    rechargeDecision: { decision: "owner", note: "Vétusté et remise en état entre deux locataires : charge propriétaire." },
  },
];

export const TICKETS: DemoTicket[] = RAW_TICKETS.map(withWorkOrder);

// ─── Meters ─────────────────────────────────────────────────────────────────

export interface DemoMeter {
  id: string;
  unitId: string | null;
  propertyId: string;
  kind: MeterKind;
  serial: string;
  supplier: string;
  lastReading: { date: string; value: number; source: string; tenantAck: boolean; managerAck: boolean } | null;
}

export const METERS: DemoMeter[] = [
  { id: "m-1", unitId: "u-b-3b", propertyId: "p-beaulieu", kind: "electricity", serial: "LU-ENO-448291", supplier: "Enovos", lastReading: { date: "2026-08-01", value: 34_812, source: "photo_ocr", tenantAck: true, managerAck: true } },
  { id: "m-2", unitId: "u-b-3b", propertyId: "p-beaulieu", kind: "water_cold", serial: "VDL-W-77120", supplier: "Ville de Luxembourg", lastReading: { date: "2026-08-01", value: 412.6, source: "photo_ocr", tenantAck: true, managerAck: false } },
  { id: "m-3", unitId: "u-b-2a", propertyId: "p-beaulieu", kind: "electricity", serial: "LU-ENO-448305", supplier: "Enovos", lastReading: { date: "2025-08-30", value: 12_040, source: "edl", tenantAck: true, managerAck: true } },
  { id: "m-4", unitId: "u-bert", propertyId: "p-bertrange", kind: "gas", serial: "SUDGAZ-90112", supplier: "Sudgaz", lastReading: null },
  { id: "m-5", unitId: "u-gare", propertyId: "p-gare", kind: "electricity", serial: "LU-ENO-501822", supplier: "Enovos", lastReading: { date: "2026-06-15", value: 8_921, source: "edl", tenantAck: true, managerAck: true } },
  { id: "m-6", unitId: null, propertyId: "p-beaulieu", kind: "heat", serial: "ISTA-COL-2210", supplier: "ista (répartition)", lastReading: { date: "2026-07-01", value: 148_220, source: "import", tenantAck: false, managerAck: true } },
];

// ─── Assurances ─────────────────────────────────────────────────────────────

export interface DemoInsurance {
  id: string;
  propertyId: string | null;
  leaseId: string | null;
  kind: "building" | "pno" | "liability" | "rent_guarantee" | "pi" | "other";
  provider: string;
  policyNumber: string;
  premiumCents: number;
  startsOn: string | null;
  expiresOn: string | null;
  notes: string;
}

export const INSURANCES: DemoInsurance[] = [
  { id: "ins-1", propertyId: "p-beaulieu", leaseId: null, kind: "building", provider: "Foyer Assurances", policyNumber: "IMM-482210", premiumCents: cents(3840), startsOn: "2026-01-01", expiresOn: "2026-12-31", notes: "Police souscrite par le syndic, quote-part refacturée aux copropriétaires." },
  { id: "ins-2", propertyId: "p-bertrange", leaseId: null, kind: "building", provider: "Baloise Assurances", policyNumber: "HAB-90114", premiumCents: cents(1260), startsOn: "2025-11-01", expiresOn: "2026-10-31", notes: "" },
  { id: "ins-3", propertyId: "p-gare", leaseId: null, kind: "pno", provider: "Lalux", policyNumber: "PNO-33871", premiumCents: cents(420), startsOn: "2026-02-01", expiresOn: "2027-01-31", notes: "Propriétaire non occupant pendant la vacance du studio." },
  { id: "ins-4", propertyId: null, leaseId: "l-rdc", kind: "rent_guarantee", provider: "AXA Luxembourg", policyNumber: "GLI-77120", premiumCents: cents(310), startsOn: "2026-02-01", expiresOn: "2027-01-31", notes: "Garantie loyers impayés sur le Studio RDC." },
];

// ─── Workflows ──────────────────────────────────────────────────────────────

export interface DemoWorkflow {
  id: string;
  kind: WorkflowKind;
  label: string;
  currentState: string;
  startedAt: string;
  blockedReason: string | null;
}

export const WORKFLOWS: DemoWorkflow[] = [
  { id: "wf-1", kind: "move_in", label: "Maison Bertrange · Claire Dubois", currentState: "PRE_MOVE_IN", startedAt: "2026-07-20", blockedReason: null },
  { id: "wf-2", kind: "move_in", label: "Studio 4A Gare · relocation", currentState: "MARKETING", startedAt: "2026-06-20", blockedReason: "CPE présent, photos en attente. Publication bloquée tant que l'annonce est incomplète" },
  { id: "wf-3", kind: "move_out", label: "Apt 1A · Claire Dubois (préavis)", currentState: "PRE_EXIT", startedAt: "2026-08-14", blockedReason: null },
  { id: "wf-4", kind: "move_out", label: "Studio 4A · Nora Adam", currentState: "SETTLEMENT", startedAt: "2026-06-15", blockedReason: "1 déduction sans justificatif, expire le 15/07 (forclose ensuite)" },
  { id: "wf-5", kind: "move_in", label: "Local RDC Kirchberg · Boulangerie-café", currentState: "LEASE", startedAt: "2026-08-01", blockedReason: null },
];

// ─── Messaging ──────────────────────────────────────────────────────────────

export interface DemoMessage {
  id: string;
  from: string;
  kind: "tenant" | "manager" | "owner" | "artisan" | "system";
  body: string;
  at: string;
  /** When the desk read it; null while it waits. Only the other side's messages carry one. */
  readAt: string | null;
  /** Set on a request's place in the conversation: the card reads the ticket. */
  ticketId: string | null;
}

export interface DemoConversation {
  id: string;
  subject: string;
  scopeLabel: string;
  /** What the thread is about; a ticket-scoped thread is a tenant request's. */
  scopeType: "lease" | "ticket" | "mandate" | "contact" | "general";
  scopeId: string | null;
  /** The person on the other side of the desk, as the list names the thread. */
  participantName: string;
  lastMessageAt: string;
  unread: number;
  /** True when the thread's messages are all here; a real account loads one thread at a time. */
  loaded: boolean;
  messages: DemoMessage[];
}

export const CONVERSATIONS: DemoConversation[] = [
  {
    loaded: true,
    id: "conv-3", subject: "Apt 3B · Résidence Beaulieu", scopeLabel: "Apt 3B · Résidence Beaulieu", scopeType: "lease", scopeId: "l-3b",
    participantName: "Jean Muller", lastMessageAt: "2026-08-21T16:40:00", unread: 1,
    messages: [
      { id: "msg-3-1", from: "Système", kind: "system", body: "Paiement d'août reçu à l'ancien montant (1 450,00 € au lieu de 1 520,00 €). Courrier pré-rempli « mettez à jour votre ordre permanent » prêt à envoyer.", at: "2026-08-18T09:30:00", readAt: "2026-08-18T09:45:00", ticketId: null },
      { id: "msg-3-2", from: "Jean Muller", kind: "tenant", body: "Chaudière en défaut, pression à 0,4 bar", at: "2026-08-19T08:12:00", readAt: "2026-08-19T08:40:00", ticketId: "t-1" },
      { id: "msg-3-3", from: "Jean Muller", kind: "tenant", body: "Bonjour, la pression est retombée à 0,4 ce matin. Photo jointe.", at: "2026-08-19T08:15:00", readAt: "2026-08-19T08:40:00", ticketId: null },
      { id: "msg-3-4", from: "Cabinet Reuter", kind: "manager", body: "Merci. Krier & Fils passe vendredi entre 8 h et 10 h, le créneau vous convient ?", at: "2026-08-19T09:05:00", readAt: null, ticketId: null },
      { id: "msg-3-5", from: "Paul Krier", kind: "artisan", body: "Créneau accepté. Prévoir accès à la cave (vase d'expansion).", at: "2026-08-21T16:40:00", readAt: null, ticketId: null },
    ],
  },
  {
    loaded: true,
    id: "conv-2", subject: "Apt 2A · Résidence Beaulieu", scopeLabel: "Apt 2A · Résidence Beaulieu", scopeType: "lease", scopeId: "l-2a",
    participantName: "Ana Santos, Lucas Weber", lastMessageAt: "2026-08-20T11:02:00", unread: 0,
    messages: [
      { id: "msg-2-1", from: "Ana Santos", kind: "tenant", body: "Trace d'humidité mur chambre 2", at: "2026-08-12T09:10:00", readAt: "2026-08-12T10:00:00", ticketId: "t-2" },
      { id: "msg-2-2", from: "Cabinet Reuter", kind: "manager", body: "Merci, José Da Silva passe jeudi matin pour un diagnostic.", at: "2026-08-12T10:05:00", readAt: null, ticketId: null },
      { id: "msg-2-3", from: "Ana Santos", kind: "tenant", body: "Bonjour, il me faut une attestation pour la commune (déclaration d'arrivée de Lucas).", at: "2026-08-20T10:48:00", readAt: "2026-08-20T10:55:00", ticketId: null },
      { id: "msg-2-4", from: "Système", kind: "system", body: "Attestation générée en libre-service (QR de vérification). Délai commune : 8 jours après l'emménagement.", at: "2026-08-20T11:02:00", readAt: "2026-08-20T11:10:00", ticketId: null },
    ],
  },
  {
    loaded: true,
    id: "conv-5", subject: "Plateau 1er · Bureaux Kirchberg", scopeLabel: "Plateau 1er · Bureaux Kirchberg", scopeType: "lease", scopeId: "l-k01",
    participantName: "Boulangerie Bock Sàrl", lastMessageAt: "2026-08-08T17:20:00", unread: 0,
    messages: [
      { id: "msg-5-1", from: "Boulangerie Bock Sàrl", kind: "tenant", body: "Prise réseau défectueuse open space", at: "2026-08-02T14:30:00", readAt: "2026-08-02T15:00:00", ticketId: "t-3" },
      { id: "msg-5-2", from: "Cabinet Reuter", kind: "manager", body: "Elektro Thill intervient mercredi matin.", at: "2026-08-04T09:00:00", readAt: null, ticketId: null },
      { id: "msg-5-3", from: "Boulangerie Bock Sàrl", kind: "tenant", body: "C'est réparé, merci.", at: "2026-08-08T17:20:00", readAt: "2026-08-08T17:45:00", ticketId: null },
    ],
  },
  {
    loaded: true,
    id: "conv-4", subject: "Décompte de gérance juillet", scopeLabel: "Mandat SCI Beaulieu", scopeType: "mandate", scopeId: null,
    participantName: "Marie Faber", lastMessageAt: "2026-08-05T15:01:00", unread: 0,
    messages: [
      { id: "msg-4-1", from: "Cabinet Reuter", kind: "manager", body: "Décompte de juillet joint : 5 loyers encaissés, honoraires 4 % + TVA 17 %, virement du solde exécuté le 5.", at: "2026-08-05T14:20:00", readAt: null, ticketId: null },
      { id: "msg-4-2", from: "Marie Faber", kind: "owner", body: "Bien reçu, merci. La facture Krier passera bien sur août ?", at: "2026-08-05T15:01:00", readAt: "2026-08-05T15:30:00", ticketId: null },
    ],
  },
];

// ─── Fiscal (amortisation showcase for Sophie Lambert) ──────────────────────

export const LAMBERT_PORTFOLIO: Array<{ propertyId: string; label: string; facts: AcquisitionFacts; ownershipShare: number }> = [
  {
    propertyId: "p-kirchberg",
    label: "Bureaux Kirchberg",
    ownershipShare: 1,
    facts: {
      acquiredOn: "2021-03-15", completedOn: "2015-11-01",
      totalPrice: cents(2_100_000), landPrice: cents(420_000), vatPaid: 0,
      deedCosts: cents(147_000), investments: cents(85_000),
      energyWorksCost: cents(120_000), energyWorksCompletedOn: "2024-09-15", klimabonusReceived: cents(38_000),
      vefa2024Eligible: false,
    },
  },
  {
    propertyId: "p-gare",
    label: "Studio Quartier Gare (VEFA 2024)",
    ownershipShare: 1,
    facts: {
      acquiredOn: "2024-06-01", completedOn: "2024-04-30",
      totalPrice: cents(640_000), landPrice: null, vatPaid: cents(19_200),
      deedCosts: cents(44_800), investments: 0,
      energyWorksCost: 0, energyWorksCompletedOn: null, klimabonusReceived: 0,
      vefa2024Eligible: true,
    },
  },
];

export const SCI_BEAULIEU_PORTFOLIO: Array<{ propertyId: string; label: string; facts: AcquisitionFacts; ownershipShare: number }> = [
  {
    propertyId: "p-beaulieu",
    label: "Résidence Beaulieu (via SCI, part Marie Faber 60 %)",
    ownershipShare: 0.6,
    facts: {
      acquiredOn: "2021-06-01", completedOn: "2021-03-15",
      totalPrice: cents(2_450_000), landPrice: cents(490_000), vatPaid: cents(73_500),
      deedCosts: cents(171_500), investments: 0,
      energyWorksCost: 0, energyWorksCompletedOn: null, klimabonusReceived: 0,
      vefa2024Eligible: false,
    },
  },
  {
    propertyId: "p-bertrange",
    label: "Maison Bertrange (part Marie Faber 50 %)",
    ownershipShare: 0.5,
    facts: {
      acquiredOn: "2022-06-01", completedOn: "2022-05-15",
      totalPrice: cents(990_000), landPrice: cents(310_000), vatPaid: cents(29_700),
      deedCosts: cents(69_300), investments: 0,
      energyWorksCost: 0, energyWorksCompletedOn: null, klimabonusReceived: 0,
      vefa2024Eligible: false,
    },
  },
  {
    propertyId: "p-x-echternach",
    label: "Appartement Echternach (hors mandat, déclaré par la propriétaire)",
    ownershipShare: 1,
    facts: {
      acquiredOn: "2023-02-01", completedOn: "2022-11-30",
      totalPrice: cents(720_000), landPrice: cents(144_000), vatPaid: cents(21_600),
      deedCosts: cents(50_400), investments: 0,
      energyWorksCost: 0, energyWorksCompletedOn: null, klimabonusReceived: 0,
      vefa2024Eligible: false,
    },
  },
];

/** Which portfolio each taxpayer's amortisation plan runs over. */
export const TAXPAYER_PORTFOLIOS: Record<string, TaxpayerProperty[]> = {
  "c-lambert": LAMBERT_PORTFOLIO,
  "c-faber": SCI_BEAULIEU_PORTFOLIO,
};

// ─── The fiscal years: what each owner's properties took in and paid out,
// the inputs of the modèle 190/210 statements. One closed year (to file
// by the end of the next) and the running year, provisional. ──────────────

export interface DemoFiscalExpense extends ExpenseEntry {
  id: string;
}

export interface DemoFiscalStatement {
  propertyId: string;
  monthsLet: number;
  vacancyMonths: number;
  receipts: RentReceipt[];
  expenses: DemoFiscalExpense[];
  electedSpreadYears: number | null;
  priorSpreads: RepairSpreadCarry[];
  /** The owner's share of this property's result, 0 to 1. */
  ownerShare: number;
  socialRentalManagement: boolean;
}

export interface DemoFiscalYear {
  id: string;
  ownerContactId: string;
  taxYear: number;
  jointlyTaxed: boolean;
  residency: "resident" | "non_resident";
  /** ISO country code of the residence state, for a non-resident. */
  residenceCountry: string | null;
  statements: DemoFiscalStatement[];
}

/** Twelve, or fewer, monthly receipts of one category. */
function monthlyReceipts(year: number, amount: number, category: RentReceipt["category"] = "dwelling", from = 1, to = 12): RentReceipt[] {
  return Array.from({ length: to - from + 1 }, (_, i) => ({ period: `${year}-${String(from + i).padStart(2, "0")}`, category, amount: cents(amount) }));
}

export const FISCAL_YEARS: DemoFiscalYear[] = [
  {
    id: "fy-lambert-2025",
    ownerContactId: "c-lambert",
    taxYear: 2025,
    jointlyTaxed: false,
    residency: "non_resident",
    residenceCountry: "BE",
    statements: [
      {
        propertyId: "p-kirchberg",
        monthsLet: 12,
        vacancyMonths: 0,
        receipts: monthlyReceipts(2025, 6_800),
        expenses: [
          { id: "fx-lk25-2", date: "2025-01-15", bucket: "debt_interest", label: "Intérêts prêt BGL (certificat)", amount: cents(5_400), rechargedToTenant: false },
          { id: "fx-lk25-3", date: "2025-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(1_450), rechargedToTenant: false },
          { id: "fx-lk25-4", date: "2025-12-31", bucket: "management_fees", label: "Honoraires de gérance", amount: cents(4_896), rechargedToTenant: false },
          { id: "fx-lk25-5", date: "2025-06-30", bucket: "insurance", label: "Assurance propriétaire non occupant", amount: cents(2_050), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 1,
        socialRentalManagement: false,
      },
      {
        propertyId: "p-gare",
        monthsLet: 12,
        vacancyMonths: 0,
        receipts: monthlyReceipts(2025, 1_300),
        expenses: [
          { id: "fx-lg25-1", date: "2025-01-15", bucket: "debt_interest", label: "Intérêts prêt BCEE (certificat)", amount: cents(11_640), rechargedToTenant: false },
          { id: "fx-lg25-2", date: "2025-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(210), rechargedToTenant: false },
          { id: "fx-lg25-3", date: "2025-12-31", bucket: "management_fees", label: "Honoraires de gérance", amount: cents(936), rechargedToTenant: false },
          { id: "fx-lg25-4", date: "2025-09-30", bucket: "permanent_charges", label: "Charges de copropriété non récupérables", amount: cents(1_120), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 1,
        socialRentalManagement: false,
      },
    ],
  },
  {
    id: "fy-lambert-2026",
    ownerContactId: "c-lambert",
    taxYear: 2026,
    jointlyTaxed: false,
    residency: "non_resident",
    residenceCountry: "BE",
    statements: [
      {
        propertyId: "p-kirchberg",
        monthsLet: 8,
        vacancyMonths: 0,
        receipts: monthlyReceipts(2026, 6_800, "dwelling", 1, 8),
        expenses: [
          { id: "fx-lk25-1", date: "2026-03-10", bucket: "maintenance_repairs", label: "Reprise étanchéité terrasse", amount: cents(9_400), rechargedToTenant: false },
          { id: "fx-lk26-1", date: "2026-01-15", bucket: "debt_interest", label: "Intérêts prêt BGL (certificat)", amount: cents(3_300), rechargedToTenant: false },
          { id: "fx-lk26-2", date: "2026-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(1_450), rechargedToTenant: false },
          { id: "fx-lk26-3", date: "2026-06-30", bucket: "insurance", label: "Assurance propriétaire non occupant", amount: cents(2_050), rechargedToTenant: false },
          { id: "fx-lk26-4", date: "2026-08-31", bucket: "management_fees", label: "Honoraires de gérance, janvier à août", amount: cents(3_264), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 1,
        socialRentalManagement: false,
      },
      {
        propertyId: "p-gare",
        monthsLet: 5,
        vacancyMonths: 3,
        receipts: monthlyReceipts(2026, 1_300, "dwelling", 1, 5),
        expenses: [
          { id: "fx-lg26-1", date: "2026-01-15", bucket: "debt_interest", label: "Intérêts prêt BCEE (certificat)", amount: cents(11_210), rechargedToTenant: false },
          { id: "fx-lg26-2", date: "2026-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(210), rechargedToTenant: false },
          { id: "fx-lg26-3", date: "2026-07-02", bucket: "maintenance_repairs", label: "Remise en peinture entre deux locataires", amount: cents(2_860), rechargedToTenant: false },
          { id: "fx-lg26-4", date: "2026-08-31", bucket: "management_fees", label: "Honoraires de gérance, janvier à août", amount: cents(390), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 1,
        socialRentalManagement: false,
      },
    ],
  },
  {
    id: "fy-faber-2025",
    ownerContactId: "c-faber",
    taxYear: 2025,
    jointlyTaxed: true,
    residency: "resident",
    residenceCountry: null,
    statements: [
      {
        propertyId: "p-beaulieu",
        monthsLet: 12,
        vacancyMonths: 0,
        receipts: [
          ...monthlyReceipts(2025, 1_450),
          ...monthlyReceipts(2025, 1_450),
          ...monthlyReceipts(2025, 2_150),
          ...monthlyReceipts(2025, 1_980, "dwelling", 9, 12),
          ...monthlyReceipts(2025, 1_120, "dwelling", 1, 10),
          ...monthlyReceipts(2025, 120, "garage_parking"),
        ],
        expenses: [
          { id: "fx-fb25-1", date: "2025-04-18", bucket: "maintenance_repairs", label: "Remplacement chaudière collective, part SCI", amount: cents(18_600), rechargedToTenant: false },
          { id: "fx-fb25-2", date: "2025-10-06", bucket: "maintenance_repairs", label: "Peinture cage d'escalier", amount: cents(4_310), rechargedToTenant: false },
          { id: "fx-fb25-3", date: "2025-01-15", bucket: "debt_interest", label: "Intérêts prêt BCEE (certificat)", amount: cents(27_300), rechargedToTenant: false },
          { id: "fx-fb25-4", date: "2025-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(1_980), rechargedToTenant: false },
          { id: "fx-fb25-5", date: "2025-12-31", bucket: "management_fees", label: "Honoraires de gérance", amount: cents(6_264), rechargedToTenant: false },
          { id: "fx-fb25-6", date: "2025-06-30", bucket: "insurance", label: "Assurance immeuble, part propriétaire", amount: cents(3_140), rechargedToTenant: false },
          { id: "fx-fb25-7", date: "2025-11-30", bucket: "permanent_charges", label: "Charges de copropriété non récupérables", amount: cents(2_760), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 0.6,
        socialRentalManagement: false,
      },
      {
        propertyId: "p-bertrange",
        monthsLet: 12,
        vacancyMonths: 0,
        receipts: monthlyReceipts(2025, 3_000),
        expenses: [
          { id: "fx-fm25-1", date: "2025-01-15", bucket: "debt_interest", label: "Intérêts prêt ING (certificat)", amount: cents(14_900), rechargedToTenant: false },
          { id: "fx-fm25-2", date: "2025-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(640), rechargedToTenant: false },
          { id: "fx-fm25-3", date: "2025-12-31", bucket: "management_fees", label: "Honoraires de gérance", amount: cents(2_160), rechargedToTenant: false },
          { id: "fx-fm25-4", date: "2025-06-30", bucket: "insurance", label: "Assurance habitation, part propriétaire", amount: cents(980), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 0.5,
        socialRentalManagement: false,
      },
    ],
  },
  {
    id: "fy-faber-2026",
    ownerContactId: "c-faber",
    taxYear: 2026,
    jointlyTaxed: true,
    residency: "resident",
    residenceCountry: null,
    statements: [
      {
        propertyId: "p-beaulieu",
        monthsLet: 8,
        vacancyMonths: 0,
        receipts: [
          ...monthlyReceipts(2026, 1_450, "dwelling", 1, 3),
          ...monthlyReceipts(2026, 1_520, "dwelling", 4, 8),
          ...monthlyReceipts(2026, 1_450, "dwelling", 1, 8),
          ...monthlyReceipts(2026, 2_150, "dwelling", 1, 8),
          ...monthlyReceipts(2026, 1_980, "dwelling", 1, 8),
          ...monthlyReceipts(2026, 1_180, "dwelling", 2, 8),
          ...monthlyReceipts(2026, 120, "garage_parking", 1, 8),
        ],
        expenses: [
          { id: "fx-fb26-1", date: "2026-08-08", bucket: "maintenance_repairs", label: "Entretien chaudière, Krier", amount: cents(1_240), rechargedToTenant: false },
          { id: "fx-fb26-2", date: "2026-01-15", bucket: "debt_interest", label: "Intérêts prêt BCEE (certificat)", amount: cents(26_400), rechargedToTenant: false },
          { id: "fx-fb26-3", date: "2026-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(1_980), rechargedToTenant: false },
          { id: "fx-fb26-4", date: "2026-08-31", bucket: "management_fees", label: "Honoraires de gérance, janvier à août", amount: cents(4_392), rechargedToTenant: false },
          { id: "fx-fb26-5", date: "2026-06-30", bucket: "insurance", label: "Assurance immeuble, part propriétaire", amount: cents(3_140), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 0.6,
        socialRentalManagement: false,
      },
      {
        propertyId: "p-bertrange",
        monthsLet: 8,
        vacancyMonths: 0,
        receipts: monthlyReceipts(2026, 3_000, "dwelling", 1, 8),
        expenses: [
          { id: "fx-fm26-1", date: "2026-01-15", bucket: "debt_interest", label: "Intérêts prêt ING (certificat)", amount: cents(14_300), rechargedToTenant: false },
          { id: "fx-fm26-2", date: "2026-02-01", bucket: "impot_foncier", label: "Impôt foncier", amount: cents(640), rechargedToTenant: false },
          { id: "fx-fm26-3", date: "2026-08-31", bucket: "management_fees", label: "Honoraires de gérance, janvier à août", amount: cents(1_440), rechargedToTenant: false },
        ],
        electedSpreadYears: null,
        priorSpreads: [],
        ownerShare: 0.5,
        socialRentalManagement: false,
      },
    ],
  },
];

// ─── Charges / décompte showcase ────────────────────────────────────────────

export const SYNDIC_DECOMPTE_2025 = {
  propertyId: "p-beaulieu",
  year: 2025,
  agApproved: true,
  tantiemesTotal: 1000,
  lines: [
    { label: "Chauffage collectif (ista)", category: "heating" as const, totalBuilding: cents(18_400) },
    { label: "Eau froide commune", category: "water" as const, totalBuilding: cents(4_100) },
    { label: "Entretien ascenseur", category: "lift_maintenance" as const, totalBuilding: cents(3_600) },
    { label: "Nettoyage communs", category: "cleaning_common" as const, totalBuilding: cents(5_200) },
    { label: "Électricité communs", category: "common_electricity" as const, totalBuilding: cents(2_300) },
    { label: "Honoraires syndic", category: "management_fee" as const, totalBuilding: cents(7_800) },
    { label: "Assurance immeuble", category: "building_insurance" as const, totalBuilding: cents(5_900) },
    { label: "Réfection toiture (fonds travaux)", category: "major_repair" as const, totalBuilding: cents(24_000) },
  ],
};

// ─── Charges: the décomptes as data ─────────────────────────────────────────
//
// Types and the syndic-to-period helper live in `charges-seed.ts` (a helper is
// not data); the sample's issued period is built below from the statement above.

export type { DemoChargeLine, DemoChargePeriod } from "./charges-seed";

export const LEASE_TANTIEMES: Record<string, number> = {
  "l-3b": 118,
  "l-3c": 116,
  "l-2a": 141,
  "l-1a": 158,
  "l-rdc": 64,
};

export const CHARGE_PERIODS: DemoChargePeriod[] = [
  periodFromSyndic(SYNDIC_DECOMPTE_2025, leaseById("l-3b"), LEASE_TANTIEMES["l-3b"], { issuedOn: "2026-06-15", dueOn: "2026-07-15" }),
];

// ─── Documents ──────────────────────────────────────────────────────────────

export interface DemoDocument {
  id: string;
  name: string;
  klass: string;
  /** Produced by the application: which document it is; null for an uploaded piece. */
  kind?: DocumentKind | null;
  /** The register's fingerprint of the file, shown for a sealed piece. */
  sha256?: string | null;
  retentionClass: string;
  retentionUntil: string | null;
  sealed: boolean;
  relatedLabel: string;
  sizeKb: number;
  createdAt: string;
  /** A file sits behind the row; a reference registered without one has nothing to hand over. */
  hasFile: boolean;
  /** What the piece hangs off ("lease", "property"…), when the register says. */
  relatedType?: string | null;
  /** The record it hangs off: what a property's tab and the register's property filter go by, never a name. */
  relatedId?: string | null;
  /** A piece of a tenancy: whether its tenants read it in their space; null when unknown or not a tenancy's. */
  sharedWithTenant?: boolean | null;
  /** The folder the desk filed it in; none when it is only on its shelf. */
  folderId?: string | null;
}

/** A folder the desk made in its register (migration 0041). */
export interface DemoFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export const DOCUMENT_FOLDERS: DemoFolder[] = [
  { id: "f-beaulieu", name: "Résidence Beaulieu", parentId: null },
  { id: "f-beaulieu-copro", name: "Copropriété", parentId: "f-beaulieu" },
  { id: "f-acquisitions", name: "Acquisitions", parentId: null },
  { id: "f-fiscal-2025", name: "Déclaration 2025", parentId: null },
];
/** The cabinet's register has the folders table. */
export const FOLDERS_READY: boolean = true;

export const DOCUMENTS: DemoDocument[] = [
  { id: "d-1", name: "Bail Apt 3B · Muller (signé AES).pdf", klass: "lease", kind: "lease_contract", sha256: "3b1f0c7e9a2d4e6f8b0a1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f", retentionClass: "accounting_10y", retentionUntil: "2036-04-01", sealed: true, relatedLabel: "Apt 3B", sizeKb: 842, createdAt: "2023-03-20", hasFile: false, relatedType: "lease", relatedId: "l-3b", folderId: "f-beaulieu" },
  { id: "d-2", name: "EDL entrée Studio RDC (scellé, manifeste SHA-256).pdf", klass: "edl", kind: "edl_report", sha256: "9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b", retentionClass: "accounting_10y", retentionUntil: "2036-02-01", sealed: true, relatedLabel: "Studio RDC", sizeKb: 12_400, createdAt: "2026-01-30", hasFile: false, relatedType: "lease", relatedId: "l-rdc" },
  { id: "d-3", name: "Facture Krier 2026-0812 · chaudière.pdf", klass: "invoice", retentionClass: "accounting_10y", retentionUntil: "2036-08-08", sealed: false, relatedLabel: "INT-2026-0141", sizeKb: 210, createdAt: "2026-08-08", hasFile: false, relatedType: "ticket", relatedId: "t-1" },
  { id: "d-4", name: "Acte notarié Studio Gare (VEFA 2024).pdf", klass: "deed", retentionClass: "permanent", retentionUntil: null, sealed: true, relatedLabel: "Studio Quartier Gare", sizeKb: 4_820, createdAt: "2024-06-01", hasFile: false, relatedType: "property", relatedId: "p-gare", folderId: "f-acquisitions" },
  { id: "d-5", name: "Certificat d'intérêts BCEE 2025 · SCI Beaulieu.pdf", klass: "tax", retentionClass: "accounting_10y", retentionUntil: "2036-01-15", sealed: false, relatedLabel: "SCI Beaulieu", sizeKb: 96, createdAt: "2026-01-15", hasFile: false, relatedType: "contact", relatedId: "c-sci-bealieu", folderId: "f-fiscal-2025" },
  { id: "d-6", name: "Mise en demeure Apt 2A · AR du 12/08 (scan).pdf", klass: "registered_letter", retentionClass: "accounting_10y", retentionUntil: "2036-08-12", sealed: true, relatedLabel: "Apt 2A", sizeKb: 380, createdAt: "2026-08-12", hasFile: false, relatedType: "lease", relatedId: "l-2a" },
  { id: "d-7", name: "CDD · SCI Beaulieu (RBE, registre associés, UBO).pdf", klass: "id_document", retentionClass: "aml_5y_from_end", retentionUntil: null, sealed: false, relatedLabel: "SCI Beaulieu", sizeKb: 1_240, createdAt: "2026-02-10", hasFile: false, relatedType: "contact", relatedId: "c-sci-bealieu", folderId: "f-fiscal-2025" },
  { id: "d-8", name: "Décompte syndic 2025 · Résidence Beaulieu (AG approuvé).pdf", klass: "decompte", retentionClass: "accounting_10y", retentionUntil: "2036-05-30", sealed: false, relatedLabel: "Résidence Beaulieu", sizeKb: 1_860, createdAt: "2026-05-30", hasFile: false, relatedType: "property", relatedId: "p-beaulieu", folderId: "f-beaulieu-copro" },
  { id: "d-9", name: "Dossier candidature T. Schmit (non retenu).zip", klass: "other", retentionClass: "applicant_3m", retentionUntil: "2026-10-30", sealed: false, relatedLabel: "Local RDC Kirchberg", sizeKb: 3_100, createdAt: "2026-07-30", hasFile: false, relatedType: "unit", relatedId: "u-k-rdc" },
  { id: "d-10", name: "Bail commercial Local RDC Kirchberg · Schmit (à signer).pdf", klass: "lease", kind: "lease_contract", sha256: "5d4c3b2a19f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928170605f", retentionClass: "accounting_10y", retentionUntil: "2036-10-01", sealed: true, relatedLabel: "Local RDC Kirchberg", sizeKb: 910, createdAt: "2026-08-20", hasFile: false, relatedType: "lease", relatedId: "l-krdc" },
];

// ─── The paper trail: the lessor as the documents print it, the templates the
// cabinet validated, the documents it produced, its journal ───────────────────

export interface DemoLessor {
  legalName: string;
  signatoryName: string;
  addressStreet: string;
  addressNumber: string;
  postalCode: string;
  city: string;
  country: string;
  email: string;
  phone: string;
  iban: string;
  bic: string;
  holderName: string;
  documentLang: "fr" | "en" | "de" | "lu";
  /** The desk's words to a tenant warn them by e-mail. */
  notifyTenantMessages: boolean;
  /** A tenant's word or request warns the desk by e-mail. */
  notifyManagerMessages: boolean;
  /** The lessor in a lease contract: a person or a company, said explicitly ("" until then). */
  lessorKind: "" | "natural" | "legal";
  civility: string;
  birthDate: string;
  birthPlace: string;
  nationality: string;
  legalForm: string;
  rcsNumber: string;
  /** The capacity the signatory signs in for a company ("gérant"). */
  signatoryRole: string;
  /** The base carries these columns (migration 0028). */
  identityReady: boolean;
  /** Name and address are there: a document can carry a sender. */
  complete: boolean;
  /** IBAN and holder are there: rent documents can print where to pay. */
  hasPayment: boolean;
}

export const LESSOR: DemoLessor = {
  legalName: "Cabinet Reuter s.à r.l.",
  signatoryName: "Alex Reuter",
  addressStreet: "Rue de Bonnevoie",
  addressNumber: "24",
  postalCode: "1260",
  city: "Luxembourg",
  country: "LU",
  email: "alex@cabinet-reuter.lu",
  phone: "+352 26 12 34 56",
  iban: "LU280019400644750000",
  bic: "BCEELULL",
  holderName: "Cabinet Reuter s.à r.l.",
  documentLang: "fr",
  notifyTenantMessages: true,
  notifyManagerMessages: true,
  lessorKind: "legal",
  civility: "",
  birthDate: "",
  birthPlace: "",
  nationality: "",
  legalForm: "sarl",
  rcsNumber: "B204517",
  signatoryRole: "gérant",
  identityReady: true,
  complete: true,
  hasPayment: true,
};

export interface DemoTemplate {
  kind: DocumentKind;
  lang: "fr" | "en" | "de" | "lu";
  /** The template's current version, as the registry carries it. */
  version: string;
  /** When the workspace validated it, null when never. */
  validatedOn: string | null;
  /** The validation is for the current version: documents can be produced. */
  current: boolean;
}

export const TEMPLATES: DemoTemplate[] = DOCUMENT_KINDS.map((kind) => ({
  kind,
  lang: "fr",
  version: templateVersion(kind, "fr") ?? "",
  validatedOn: "2026-08-01",
  current: true,
}));

export interface DemoGenerated {
  documentId: string;
  kind: DocumentKind;
  sourceId: string;
  lang: string;
  version: string;
  generatedAt: string;
  name: string;
  sha256: string;
}

export const GENERATED: DemoGenerated[] = [
  { documentId: "d-1", kind: "lease_contract", sourceId: "l-3b", lang: "fr", version: "2026-09-26.1", generatedAt: "2023-03-20", name: "Bail Apt 3B · Muller (signé AES).pdf", sha256: "3b1f0c7e9a2d4e6f8b0a1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f" },
  { documentId: "d-2", kind: "edl_report", sourceId: "edl-1", lang: "fr", version: "2026-09-26.1", generatedAt: "2026-01-30", name: "EDL entrée Studio RDC (scellé, manifeste SHA-256).pdf", sha256: "9c8b7a6f5e4d3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b" },
  // The draft commercial lease has its contract produced and sealed: the next step is the signature.
  { documentId: "d-10", kind: "lease_contract", sourceId: "l-krdc", lang: "fr", version: "2026-09-26.1", generatedAt: "2026-08-20", name: "Bail commercial Local RDC Kirchberg · Schmit (à signer).pdf", sha256: "5d4c3b2a19f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928170605f" },
];

/** The latest document of a kind produced for a record, or null. */
export function generatedFor(kind: DocumentKind, sourceId: string): DemoGenerated | null {
  return GENERATED.filter((g) => g.kind === kind && g.sourceId === sourceId).sort((a, b) => (a.generatedAt < b.generatedAt ? 1 : -1))[0] ?? null;
}

// ─── Signature: what went out to be signed electronically, and who signed ────

export interface DemoSignatureSigner {
  position: number;
  role: SignerRole;
  /** The tenant's contact; null for the lessor, who signs for the workspace. */
  contactId: string | null;
  name: string;
  email: string;
  status: SignerStatus;
  signedAt: string | null;
  level: SignatureLevel;
}

export interface DemoSignatureEnvelope {
  id: string;
  leaseId: string;
  /** The contract sent, as produced and sealed in the register. */
  documentId: string;
  status: EnvelopeStatus;
  /** The tenants' level; the lessor signs at the simple level. */
  level: SignatureLevel;
  providerEnv: "sandbox" | "production";
  sentAt: string | null;
  completedAt: string | null;
  expiresOn: string | null;
  /** The signed contract, sealed in the register once every signer has signed. */
  signedDocumentId: string | null;
  signers: DemoSignatureSigner[];
}

const signerOf = (position: number, contactId: string, status: SignerStatus, signedAt: string | null, level: SignatureLevel): DemoSignatureSigner => {
  const c = CONTACTS.find((x) => x.id === contactId);
  return { position, role: "tenant", contactId, name: c?.name ?? "", email: c?.email ?? "", status, signedAt, level };
};
const lessorSigner = (position: number, status: SignerStatus, signedAt: string | null): DemoSignatureSigner => ({
  position,
  role: "lessor",
  contactId: null,
  name: LESSOR.signatoryName,
  email: LESSOR.email,
  status,
  signedAt,
  level: "electronic_signature",
});

export const SIGNATURE_ENVELOPES: DemoSignatureEnvelope[] = [
  // The draft commercial lease went out the day after its contract was produced: the tenant signed, the lessor countersigns last.
  {
    id: "sig-krdc", leaseId: "l-krdc", documentId: "d-10", status: "ongoing", level: "electronic_signature", providerEnv: "production",
    sentAt: "2026-08-21", completedAt: null, expiresOn: "2026-09-20", signedDocumentId: null,
    signers: [signerOf(1, "c-schmit", "signed", "2026-08-22", "electronic_signature"), lessorSigner(2, "notified", null)],
  },
  // Apt 3B was signed at the advanced level before the lease began.
  {
    id: "sig-3b", leaseId: "l-3b", documentId: "d-1", status: "done", level: "advanced_electronic_signature", providerEnv: "production",
    sentAt: "2023-03-20", completedAt: "2023-03-21", expiresOn: "2023-04-19", signedDocumentId: "d-1",
    signers: [signerOf(1, "c-muller", "signed", "2023-03-21", "advanced_electronic_signature"), lessorSigner(2, "signed", "2023-03-21")],
  },
];

/** The latest sending of a lease's contract, or null. */
export function envelopeFor(leaseId: string): DemoSignatureEnvelope | null {
  return SIGNATURE_ENVELOPES.filter((e) => e.leaseId === leaseId).sort((a, b) => ((a.sentAt ?? "") < (b.sentAt ?? "") ? 1 : -1))[0] ?? null;
}

export interface DemoAuditEntry {
  id: string;
  at: string;
  actor: string | null;
  verb: string;
  objectType: string;
  objectId: string | null;
}

/** The sample plays nothing that would write: its journal stays empty. */
export const AUDIT: DemoAuditEntry[] = [];

/** One e-mail the workspace composed: to whom, about what, and what became of it. */
export interface DemoDelivery {
  id: string;
  at: string;
  kind: "document" | "message" | "request";
  recipientKind: "tenant" | "manager";
  recipientEmail: string;
  subject: string;
  status: "sent" | "not_configured" | "rejected" | "unreachable";
}

export const DELIVERIES: DemoDelivery[] = [
  { id: "dv-1", at: "2026-08-03T09:12:00Z", kind: "document", recipientKind: "tenant", recipientEmail: "j.muller@example.lu", subject: "Quittance de loyer · Apt 3B · Résidence Beaulieu", status: "sent" },
  { id: "dv-2", at: "2026-08-19T16:40:00Z", kind: "request", recipientKind: "manager", recipientEmail: "alex@cabinet-reuter.lu", subject: "Nouvelle demande de Jean Muller : Fuite sous l'évier", status: "sent" },
];

// ─── Bills: what the desk entered, in the fiscal bucket the pack reads ──────

export interface DemoBill {
  id: string;
  direction: "expense" | "income";
  supplierContactId: string | null;
  supplierName: string;
  propertyId: string | null;
  unitId: string | null;
  unitLabel: string;
  category: BillCategory;
  subject: string;
  docNo: string;
  docDate: string | null;
  dueOn: string | null;
  paidOn: string | null;
  cashflow: boolean;
  vatRatePct: number;
  /** The invoice's total, VAT included. */
  amountCents: number;
  vatCents: number;
  documentId: string | null;
  /** A file sits behind the piece. */
  hasDocument: boolean;
  createdAt: string;
}

export const BILLS: DemoBill[] = [
  { id: "bill-1", direction: "expense", supplierContactId: "c-krier", supplierName: "Paul Krier", propertyId: "p-beaulieu", unitId: "u-b-3b", unitLabel: "Apt 3B · Résidence Beaulieu", category: "maintenance_repairs", subject: "Chaudière en défaut, pression à 0,4 bar", docNo: "2026-0812", docDate: "2026-08-08", dueOn: "2026-09-07", paidOn: null, cashflow: true, vatRatePct: 17, amountCents: cents(1240), vatCents: 18017, documentId: "d-3", hasDocument: false, createdAt: "2026-08-08" },
  { id: "bill-2", direction: "expense", supplierContactId: "c-da-silva", supplierName: "José Da Silva", propertyId: "p-gare", unitId: "u-gare", unitLabel: "Studio 4A · Studio Quartier Gare", category: "maintenance_repairs", subject: "Remise en peinture Studio 4A", docNo: "DS-118", docDate: "2026-06-25", dueOn: "2026-07-25", paidOn: "2026-07-10", cashflow: true, vatRatePct: 17, amountCents: cents(480), vatCents: 6974, documentId: null, hasDocument: false, createdAt: "2026-06-25" },
  { id: "bill-3", direction: "expense", supplierContactId: null, supplierName: "Foyer Assurances", propertyId: "p-beaulieu", unitId: null, unitLabel: "Résidence Beaulieu", category: "insurance", subject: "Prime PNO 2026 · Résidence Beaulieu", docNo: "PNO-2026-4471", docDate: "2026-01-15", dueOn: "2026-02-15", paidOn: "2026-01-20", cashflow: true, vatRatePct: 0, amountCents: cents(1860), vatCents: 0, documentId: null, hasDocument: false, createdAt: "2026-01-15" },
];

// ─── Tenant portal invitations ──────────────────────────────────────────────
// One row per invitation, as the owner reads them: the token never appears.
// The states the owner sees derive from these dates (see inviteState()).

export type DemoInvite = InviteRow;

export const INVITES: DemoInvite[] = [
  { id: "inv-3b", contactId: "c-muller", leaseId: "l-3b", email: "jean.muller@pt.lu", expiresAt: "2023-04-19T09:00:00.000Z", acceptedAt: "2023-04-06T18:22:00.000Z", revokedAt: null, sentAt: "2023-04-05T09:00:00.000Z", delivery: "email", createdAt: "2023-04-05T09:00:00.000Z" },
  { id: "inv-3c", contactId: "c-jeanne", leaseId: "l-3c", email: "jeanne.muller@gmail.com", expiresAt: "2026-09-02T10:15:00.000Z", acceptedAt: null, revokedAt: null, sentAt: "2026-08-19T10:15:00.000Z", delivery: "email", createdAt: "2026-08-19T10:15:00.000Z" },
  { id: "inv-2a", contactId: "c-santos", leaseId: "l-2a", email: "ana.santos@gmail.com", expiresAt: "2026-06-15T08:00:00.000Z", acceptedAt: null, revokedAt: null, sentAt: "2026-06-01T08:00:00.000Z", delivery: "link", createdAt: "2026-06-01T08:00:00.000Z" },
  { id: "inv-1a", contactId: "c-weber", leaseId: "l-1a", email: "l.weber@education.lu", expiresAt: "2026-08-24T14:00:00.000Z", acceptedAt: null, revokedAt: "2026-08-12T16:40:00.000Z", sentAt: "2026-08-10T14:00:00.000Z", delivery: "email", createdAt: "2026-08-10T14:00:00.000Z" },
  { id: "inv-bert", contactId: "c-hoffmann", leaseId: "l-bert", email: "marc.hoffmann@pt.lu", expiresAt: "2026-08-20T11:00:00.000Z", acceptedAt: "2026-08-07T07:12:00.000Z", revokedAt: null, sentAt: "2026-08-06T11:00:00.000Z", delivery: "email", createdAt: "2026-08-06T11:00:00.000Z" },
];

// ─── Open invoices helper for the matching engine demo ──────────────────────

export function openInvoicesForMatching(): OpenInvoice[] {
  return RENT_PERIODS.filter((rp) => rp.allocatedCents < rp.totalCents && rp.period <= "2026-08").map((rp) => {
    const l = leaseById(rp.leaseId);
    return {
      id: rp.id,
      leaseId: l.id,
      tenantNames: leaseTenantNames(l),
      rfReference: l.rfReference,
      dueDate: rp.dueDate,
      totalAmount: rp.totalCents,
      openAmount: rp.totalCents - rp.allocatedCents,
      previousRentAmount: l.previousRentCents,
      unitLabel: leaseUnitLabel(l),
    };
  });
}

// ─── Arrears ladder ─────────────────────────────────────────────────────────
//
// What the desk has already done about an unpaid period, and the registered
// letters that carry legal effect. The ladder engine reads these rows; the
// Loyers page derives every stage from them, never from a click.

export type ArrearsStageKey = "friendly" | "formal" | "mise_en_demeure" | "justice_dossier";

export interface DemoRegisteredLetter {
  id: string;
  templateKey: string;
  relatedType: string;
  relatedId: string;
  recipientContactId: string | null;
  status: "draft" | "dispatched" | "ar_received" | "returned_undelivered";
  dispatchedOn: string | null;
  /** The AR date: the only date legal effect ever runs from. */
  arReceivedOn: string | null;
}

export interface DemoArrearsAction {
  id: string;
  leaseId: string;
  rentPeriodId: string | null;
  stage: ArrearsStageKey;
  executedOn: string;
  registeredLetterId: string | null;
}

export const REGISTERED_LETTERS: DemoRegisteredLetter[] = [
  // Apt 2A, July unpaid: the mise en demeure went out by LRAR and came back signed.
  { id: "rl-med-2a-07", templateKey: "mise_en_demeure", relatedType: "rent_period", relatedId: "rp-l-2a-2026-07", recipientContactId: "c-santos", status: "ar_received", dispatchedOn: "2026-08-05", arReceivedOn: "2026-08-12" },
];

export const ARREARS_ACTIONS: DemoArrearsAction[] = [
  { id: "aa-2a-07-friendly", leaseId: "l-2a", rentPeriodId: "rp-l-2a-2026-07", stage: "friendly", executedOn: "2026-07-07", registeredLetterId: null },
  { id: "aa-2a-07-formal", leaseId: "l-2a", rentPeriodId: "rp-l-2a-2026-07", stage: "formal", executedOn: "2026-07-14", registeredLetterId: null },
  { id: "aa-2a-07-med", leaseId: "l-2a", rentPeriodId: "rp-l-2a-2026-07", stage: "mise_en_demeure", executedOn: "2026-08-05", registeredLetterId: "rl-med-2a-07" },
];

// ─── Paging: what a list page says about itself. The sample is one page. ────

export const PAGING: { documents: PageInfo } = {
  documents: { page: 1, size: 50, total: DOCUMENTS.length, pages: 1 },
};

/** What the register says about itself at a glance (the Documents screen's lead figures). */
export const DOCUMENT_SUMMARY: DocumentSummary = summariseDocuments(DOCUMENTS, TODAY);
/** How many pieces are filed directly in each folder. */
export const DOCUMENT_FOLDER_COUNTS: Record<string, number> = DOCUMENTS.reduce<Record<string, number>>((acc, doc) => {
  if (doc.folderId) acc[doc.folderId] = (acc[doc.folderId] ?? 0) + 1;
  return acc;
}, {});
