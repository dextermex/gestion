"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import BackLink from "@/components/gestion/BackLink";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Button, Field, Input, Select } from "@/components/pro/ui";
import GlassHouse from "./GlassHouse";
import { DraftPrompt } from "@/components/gestion/WizardChrome";
import { useDraft, useUnloadGuard, type Draft } from "@/lib/draft";
import { shrinkPhotos } from "@/lib/photo";
import { networkProblem, readApiProblem, signInHref } from "@/lib/api-errors";
import { useStepHistory } from "@/lib/wizard-history";
import { Icon } from "@/components/pro/icons";
import LotSeries, { seriesOutcome } from "@/components/gestion/LotSeries";
import { lotSeriesLabels } from "@/lib/gestion/lot-series-labels";
import { EMPTY_SERIES, MAX_LOTS_PER_REQUEST, type SeriesDraft } from "@/lib/gestion/lot-series";
import type { Dict } from "@/lib/i18n/fr";
import { fmt, plural, type Locale } from "@/lib/i18n/config";

/**
 * Adding a property, as a guided journey rather than one long form.
 *
 * The owner is asked what they are creating, and every later step adapts to
 * that answer: a house is never asked how many lots it holds, a commercial
 * unit is never asked for bedrooms. Anything that can honestly wait is
 * skippable, because a half-known property is still worth having.
 *
 * On a real account each step's answers go to `/api/biens/create` in one
 * write, and the photographs follow into the private bucket. On a sample
 * cabinet the same journey ends on the standard notice: nothing is invented
 * and nothing is stored.
 */

export type PropertyType = "apartment" | "house" | "building" | "commercial" | "parking" | "other";

const TYPE_ICONS: Record<PropertyType, React.ReactNode> = {
  apartment: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <rect x="5" y="3" width="14" height="18" rx="1.5" />
      <path strokeLinecap="round" d="M9 7h2M13 7h2M9 11h2M13 11h2M9 15h2M13 15h2M12 18v3" />
    </svg>
  ),
  house: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="m3 11 9-7 9 7M5.5 9.5V21h13V9.5M10 21v-5.5h4V21" />
    </svg>
  ),
  building: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3 21h18M5 21V5.5A1.5 1.5 0 0 1 6.5 4h6A1.5 1.5 0 0 1 14 5.5V21M14 9h4.5A1.5 1.5 0 0 1 20 10.5V21M8 8h3M8 12h3M8 16h3M17 13h.01M17 17h.01"
      />
    </svg>
  ),
  parking: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M9.5 17V7h3.75a3 3 0 0 1 0 6H9.5" />
    </svg>
  ),
  commercial: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 9h16l-1-5H5zM5 9v11h14V9M9 20v-6h4v6M15 13h2v3h-2z" />
    </svg>
  ),
  other: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className="h-8 w-8" aria-hidden>
      <rect x="3.5" y="7" width="17" height="13" rx="1.5" />
      <path strokeLinecap="round" d="M8 7V4.5h8V7M8 12h8M8 16h5" />
    </svg>
  ),
};

/** Lots only exist as a question for a container. */
const NEEDS_UNITS: PropertyType = "building";
/** Rooms and bedrooms only make sense for a home. */
const DWELLING: PropertyType[] = ["apartment", "house", "other"];

type UnitDraft = { key: string; label: string; kind: string; floor: string; areaSqm: string };
type Photo = { key: string; file: File; url: string };
/** What the device keeps of a property being added (see src/lib/draft.ts). */
type PropertyDraft = {
  type: PropertyType | null;
  step: number;
  name: string;
  street: string;
  num: string;
  postal: string;
  city: string;
  country: string;
  areaSqm: string;
  rooms: string;
  bedrooms: string;
  floor: string;
  year: string;
  photos: File[];
  coverKey: string | null;
  units: UnitDraft[];
  energyClass: string;
  cadastralCommune: string;
  cadastralSection: string;
  cadastralNumber: string;
  syndicName: string;
};
const DRAFT_VERSION = 1;
const DRAFT_KEY = "bien:nouveau";

/** Lot rows open for editing at once in the wizard; the rest wait behind "show more". */
const UNITS_SHOWN = 12;
let seq = 0;
const nextKey = () => `u${++seq}`;

export default function PropertyWizard({
  d,
  notice,
  noticeTone = "demo",
  real = false,
  initialType = null,
  returnTo = null,
  locale = "fr",
}: {
  d: Dict;
  /** The reader's language, for counts said in words. */
  locale?: Locale;
  /** The kind chosen before the form opened (the sign-up's answer): preselected, nothing else skipped. */
  initialType?: PropertyType | null;
  /** The guided first entry: finishing or leaving the form goes back there (a full load, so the space reads its new records). */
  returnTo?: string | null;
  /** Demo end-screen message (sample cabinets only). */
  notice: string;
  noticeTone?: "demo" | "pending";
  /** Real account: submitting WRITES to gestion.* and lands on the sheet. */
  real?: boolean;
}) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const shellRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const [type, setType] = useState<PropertyType | null>(initialType);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // One key per property being created: a retry after a lost answer finds the property it made.
  const [requestKey] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`));
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [createdUnits, setCreatedUnits] = useState<Array<{ id: string; label: string }>>([]);

  // Step 2
  const [name, setName] = useState("");
  const [street, setStreet] = useState("");
  const [num, setNum] = useState("");
  const [postal, setPostal] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("LU");
  const [areaSqm, setAreaSqm] = useState("");
  const [rooms, setRooms] = useState("");
  const [bedrooms, setBedrooms] = useState("");
  const [floor, setFloor] = useState("");
  const [year, setYear] = useState("");

  // Step 3
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [coverKey, setCoverKey] = useState<string | null>(null);

  // Step 4
  const [units, setUnits] = useState<UnitDraft[]>([]);
  // A series of lots (a name, floors, lots per floor), and how many of the list's rows are open for editing: a
  // building of two hundred lots is not two hundred forms on one page.
  const [series, setSeries] = useState<SeriesDraft | null>(null);
  const [unitsShown, setUnitsShown] = useState(UNITS_SHOWN);

  // Step 5
  const [energyClass, setEnergyClass] = useState("");
  const [cadastralCommune, setCadastralCommune] = useState("");
  const [cadastralSection, setCadastralSection] = useState("");
  const [cadastralNumber, setCadastralNumber] = useState("");
  const [syndicName, setSyndicName] = useState("");

  const needsUnits = type === NEEDS_UNITS;
  // What the open series would add to the list: names already in it are left out, and the request's limit holds.
  const seriesAdd = series
    ? seriesOutcome(series, units.map((u) => u.label), Math.max(0, MAX_LOTS_PER_REQUEST - units.filter((u) => u.label.trim() !== "").length))
    : { lots: [], skipped: 0, over: false, ready: false };
  const isDwelling = type !== null && DWELLING.includes(type);
  // Three user-facing stages. Optional sections never block creation.
  const flow = [1, 2, 8, 9];
  const position = flow.indexOf(step) + 1;
  const canSubmit = type !== null && name.trim() !== "" && street.trim() !== "" && city.trim() !== "";

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
    shellRef.current?.scrollTo({ top: 0 });
  }, [step]);

  const photoUrls = useRef(new Set<string>());
  useEffect(() => { const urls = photoUrls.current; return () => urls.forEach((url) => URL.revokeObjectURL(url)); }, []);

  const go = (delta: 1 | -1) => {
    const i = flow.indexOf(step);
    const next = flow[i + delta];
    if (next !== undefined) setStep(next);
  };

  const toPhoto = (file: File): Photo => {
    const url = URL.createObjectURL(file);
    photoUrls.current.add(url);
    return { key: `${file.name}-${file.size}-${file.lastModified}`, file, url };
  };
  // Brought down to the upload size as they are chosen: a phone's photograph is ten times too large as taken.
  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const picked = Array.from(files)
      .filter((f) => f.type.startsWith("image/"))
      .slice(0, 12);
    void shrinkPhotos(picked).then((ready) => {
      const added = ready.map(toPhoto);
      setPhotos((prev) => {
        const merged = [...prev];
        for (const p of added) if (!merged.some((m) => m.key === p.key)) merged.push(p);
        return merged.slice(0, 12);
      });
      setCoverKey((c) => c ?? added[0]?.key ?? null);
    });
  };

  const removePhoto = (key: string) => {
    setPhotos((prev) => {
      const gone = prev.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((p) => p.key !== key);
    });
    setCoverKey((c) => (c === key ? null : c));
  };

  // The form lives on the device until the property exists: a back gesture
  // or a dropped tab loses nothing. The draft starts with the first answer
  // and goes the moment the property is created.
  const dirty = type !== null || name.trim() !== "" || photos.length > 0 || units.length > 0;
  const draftData = useMemo<PropertyDraft>(
    () => ({
      type,
      step,
      name,
      street,
      num,
      postal,
      city,
      country,
      areaSqm,
      rooms,
      bedrooms,
      floor,
      year,
      photos: photos.map((p) => p.file),
      coverKey,
      units,
      energyClass,
      cadastralCommune,
      cadastralSection,
      cadastralNumber,
      syndicName,
    }),
    [type, step, name, street, num, postal, city, country, areaSqm, rooms, bedrooms, floor, year, photos, coverKey, units, energyClass, cadastralCommune, cadastralSection, cadastralNumber, syndicName],
  );
  const [pending, setPending] = useState<Draft<PropertyDraft> | null>(null);
  const clearDraft = useDraft(DRAFT_KEY, DRAFT_VERSION, draftData, dirty && step !== 9 && !saving && createdId === null, setPending);
  useUnloadGuard(dirty && step !== 9 && createdId === null);
  const resumeDraft = () => {
    if (!pending) return;
    const data = pending.data;
    for (const u of data.units) seq = Math.max(seq, Number(u.key.replace(/\D/g, "")) || 0);
    setType(data.type);
    setName(data.name);
    setStreet(data.street);
    setNum(data.num);
    setPostal(data.postal);
    setCity(data.city);
    setCountry(data.country);
    setAreaSqm(data.areaSqm);
    setRooms(data.rooms);
    setBedrooms(data.bedrooms);
    setFloor(data.floor);
    setYear(data.year);
    setPhotos(data.photos.map(toPhoto));
    setCoverKey(data.coverKey);
    setUnits(data.units);
    setEnergyClass(data.energyClass);
    setCadastralCommune(data.cadastralCommune);
    setCadastralSection(data.cadastralSection);
    setCadastralNumber(data.cadastralNumber);
    setSyndicName(data.syndicName);
    setStep(flow.includes(data.step) && data.step !== 9 ? data.step : 1);
    setPending(null);
  };
  const discardDraft = () => {
    void clearDraft();
    setPending(null);
  };
  useEffect(() => {
    if (step === 9) void clearDraft();
  }, [step, clearDraft]);

  // One history entry per step: the phone's back gesture returns to the previous step.
  const { back } = useStepHistory(step, setStep, (raw) => {
    const n = Number(raw);
    return raw !== null && flow.includes(n) && n !== 9 ? n : null;
  });

  /**
   * The photographs follow the property they belong to. A failed upload, a
   * refused one or a connection cut on the way never loses the property and
   * never sends the wizard back to "Créer": the sheet simply has no cover
   * yet, and the last screen says so.
   */
  const sendPhotos = async (propertyId: string) => {
    // A property has one photograph and each upload replaces the last: only the one chosen as cover is sent.
    const ordered = (coverKey ? photos.filter((p) => p.key === coverKey) : photos).slice(0, 1);
    try {
      for (const photo of ordered) {
        const body = new FormData();
        body.append("file", photo.file);
        body.append("propertyId", propertyId);
        const up = await fetch("/api/biens/photo", { method: "POST", body });
        if (!up.ok) {
          setSaveError(d.biens.wizPhotoFailed);
          return;
        }
      }
    } catch {
      setSaveError(d.biens.wizPhotoFailed);
    }
  };

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    // The property exists already (an earlier press went through): it is never
    // created a second time. Only what was left, the photographs, is sent.
    if (createdId) {
      await sendPhotos(createdId);
      setStep(9);
      setSaving(false);
      return;
    }
    let created: { id: string; units?: Array<{ id: string; label: string }> };
    try {
      const res = await fetch("/api/biens/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestKey,
          type,
          name,
          street,
          number: num,
          postal,
          city,
          country,
          constructionYear: year,
          energyClass: energyClass || undefined,
          cadastralCommune,
          cadastralSection,
          cadastralNumber,
          syndicName,
          isCopropriete: type === "apartment" || syndicName.trim() !== "",
          // The implied single lot for a home or a shop.
          unitLabel: name,
          floor,
          areaSqm,
          rooms: isDwelling ? rooms : "",
          bedrooms: isDwelling ? bedrooms : "",
          units: units
            .filter((u) => u.label.trim() !== "")
            .map((u) => ({ label: u.label, kind: u.kind, floor: u.floor, areaSqm: u.areaSqm })),
        }),
      });
      if (res.status === 401) {
        // What was typed is kept on the device (the draft) and offered back after signing in.
        window.location.assign(signInHref("/app/biens/nouveau"));
        return;
      }
      if (!res.ok) {
        // Said in words: a subscription, a role, a field, or a type the base does not carry yet (parking, before 0026).
        const problem = await readApiProblem(res, d.apiErrors, {
          fallback: d.biens.wizSaveFailed,
          codes: {
            ...(type === "parking" ? { schema_outdated: d.biens.wizParkingUnavailable } : {}),
            duplicate_lot: d.volume.lotDuplicate,
            too_many_lots: fmt(d.volume.tooManyLots, { max: MAX_LOTS_PER_REQUEST }),
          },
        });
        setSaveError(problem.message);
        setSaving(false);
        return;
      }
      created = (await res.json()) as { id: string; units?: Array<{ id: string; label: string }> };
    } catch {
      setSaveError(networkProblem(d.apiErrors).message);
      setSaving(false);
      return;
    }
    void clearDraft();
    setCreatedId(created.id);
    setCreatedUnits(created.units ?? []);
    await sendPhotos(created.id);
    setStep(9);
    setSaving(false);
    // The space's shell (the setup card, the pickers) reads the new property.
    router.refresh();
  };

  const submit = () => {
    if (!canSubmit || saving) return;
    if (real) void save();
    else setStep(9);
  };

  const slide = (dir: 1 | -1) => ({
    initial: { opacity: 0, x: reduced ? 0 : 8 * dir },
    animate: { opacity: 1, x: 0 },
    exit: { opacity: 0 },
    transition: { duration: reduced ? 0 : 0.14 },
    onAnimationComplete: () => headingRef.current?.focus({ preventScroll: true }),
  });

  const types: Array<{ id: PropertyType; title: string; body: string }> = [
    { id: "apartment", title: d.biens.wizTypeApartment, body: d.biens.wizTypeApartmentBody },
    { id: "house", title: d.biens.wizTypeHouse, body: d.biens.wizTypeHouseBody },
    { id: "building", title: d.biens.wizTypeBuilding, body: d.biens.wizTypeBuildingBody },
    { id: "commercial", title: d.biens.wizTypeCommercial, body: d.biens.wizTypeCommercialBody },
    { id: "parking", title: d.biens.wizTypeParking, body: d.biens.wizTypeParkingBody },
    { id: "other", title: d.biens.wizTypeOther, body: d.biens.wizTypeOtherBody },
  ];

  const stepTitle = step === 1 ? d.experience.propertyDetails : step === 2 ? d.experience.propertyExtras : d.biens.wizTitleReview;

  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const Heading = (
    <h1
      ref={headingRef}
      tabIndex={-1}
      className="journey-title font-display text-2xl font-bold tracking-tight text-ink outline-none sm:text-3xl"
    >
      {stepTitle}
    </h1>
  );

  const overlay = (
    <div ref={shellRef} className="journey-shell fixed inset-0 z-[60] overflow-y-auto bg-sand-50">
      <div className="journey-topbar sticky top-0 z-10 flex h-14 items-center gap-3 border-b border-sand-100 bg-white/90 px-4 backdrop-blur sm:px-6">
        {(step === 1 || step === 9) && returnTo ? (
          <a href={returnTo} className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink max-sm:min-h-11">
            <BackIcon />
            {d.nav.home}
          </a>
        ) : step === 1 ? (
          // Out of the wizard the way the person came in: the entry is popped, not doubled.
          <BackLink href="/app/biens" label={d.biens.wizBack} backLabel={d.common.back} icon={<BackIcon />} className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink max-sm:min-h-11" />
        ) : step === 9 ? (
          <Link href="/app/biens" className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink max-sm:min-h-11">
            <BackIcon />
            {d.biens.wizBack}
          </Link>
        ) : (
          <button onClick={() => back(() => go(-1))} className="flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink max-sm:min-h-11">
            <BackIcon />
            {d.common.back}
          </button>
        )}
        {step !== 9 && (
          <p className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-sm text-ink-soft max-sm:hidden">
            {d.biens.wizStepOf.replace("{n}", String(position)).replace("{total}", String(flow.length - 1))}
          </p>
        )}
        <div className="flex-1" />
        <span className="text-sm font-semibold text-ink">{d.experience.newProperty}</span>
      </div>

      <div className="journey-layout mx-auto w-full px-safe-4 py-10 sm:px-safe-6">
        {step !== 9 && <aside className="journey-guide">
          <GlassHouse />
          <nav aria-label={d.experience.journey}><ol>
            {[d.experience.essentials, d.experience.extras, d.experience.review].map((label, i) => <li key={label} aria-current={position === i + 1 ? "step" : undefined} className={position > i + 1 ? "is-complete" : ""}>
              <span>{position > i + 1 ? <Icon name="check" size={18} /> : i + 1}</span>{label}
            </li>)}
          </ol></nav>
        </aside>}
        <div className="journey-content">
        <AnimatePresence mode="wait" initial={false}>
          {step === 1 && (
            <motion.div key="essentials" {...slide(1)}>
              {Heading}
              <p className="journey-intro">{d.experience.propertyDetailsHint}</p>
              {pending && !dirty && <DraftPrompt d={d} savedAt={pending.savedAt} onResume={resumeDraft} onDiscard={discardDraft} />}
              <form className="journey-card" onSubmit={(e) => { e.preventDefault(); if (canSubmit) go(1); }}>
                <fieldset>
                  <legend className="mb-3 text-sm font-semibold text-ink">{d.biens.type} *</legend>
                  <div className="property-type-options">
                    {types.map((t) => <label key={t.id} className="property-type-option">
                      <input type="radio" name="property-type" value={t.id} checked={type === t.id} required onChange={() => setType(t.id)} />
                      <span className="property-type-symbol">{TYPE_ICONS[t.id]}</span>
                      <span>{t.title}</span>
                    </label>)}
                  </div>
                </fieldset>
                <div className="mt-7">
                  <Field label={`${d.biens.wizNameLabel} *`} hint={d.biens.wizNameHint}>
                    <Input aria-label={d.biens.wizNameLabel} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                </div>
                <fieldset className="mt-7">
                  <legend className="mb-3 text-sm font-semibold text-ink">{d.bien.address}</legend>
                <div className="property-address-grid grid grid-cols-3 gap-4">
                  <div className="col-span-2">
                    <Field label={`${d.biens.wizStreet} *`}>
                      <Input aria-label={d.biens.wizStreet} autoComplete="address-line1" required maxLength={160} value={street} onChange={(e) => setStreet(e.target.value)} />
                    </Field>
                  </div>
                  <Field label={d.biens.wizNumber}>
                    <Input maxLength={10} value={num} onChange={(e) => setNum(e.target.value)} />
                  </Field>
                  <Field label={d.biens.wizPostal}>
                    <Input autoComplete="postal-code" maxLength={10} placeholder="L-" value={postal} onChange={(e) => setPostal(e.target.value)} />
                  </Field>
                  <div className="col-span-2">
                    <Field label={`${d.biens.wizCity} *`}>
                      <Input aria-label={d.biens.wizCity} autoComplete="address-level2" required maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} />
                    </Field>
                  </div>
                  <div className="col-span-3">
                    <Field label={d.biens.wizCountry}>
                      <Select value={country} onChange={(e) => setCountry(e.target.value)}>
                        <option value="LU">Luxembourg</option>
                        <option value="FR">France</option>
                        <option value="BE">Belgique</option>
                        <option value="DE">Deutschland</option>
                      </Select>
                    </Field>
                  </div>
                </div>

                </fieldset>
                <p className="mt-4 text-sm text-ink-soft">{d.experience.required}</p>
                <div className="journey-footer"><Button type="submit" disabled={!canSubmit}>{d.common.next}<Icon name="chevron-right" size={18} /></Button></div>
              </form>
            </motion.div>
          )}
          {step === 2 && (
            <motion.div key="extras" {...slide(1)}>
              {Heading}
              <p className="journey-intro">{d.experience.propertyExtrasHint}</p>
              <div className="journey-card">
                <p className="mb-4 text-sm text-ink-soft">{d.experience.optional}</p>
<details className="journey-option" name="property-extras">
                  <summary><span className="crm-symbol"><Icon name="home" size={22} /></span><span>{d.biens.wizTitleRooms}</span><Icon name="chevron-down" size={18} /></summary>
                  <div className="journey-option-body">                <div className="grid grid-cols-2 gap-4">
                  {!needsUnits && (
                    <Field label={d.biens.wizSurface}>
                      <Input inputMode="decimal" value={areaSqm} onChange={(e) => setAreaSqm(e.target.value)} />
                    </Field>
                  )}
                  {isDwelling && (
                    <>
                      <Field label={d.biens.wizRooms}>
                        <Input inputMode="numeric" value={rooms} onChange={(e) => setRooms(e.target.value)} />
                      </Field>
                      <Field label={d.biens.wizBedrooms}>
                        <Input inputMode="numeric" value={bedrooms} onChange={(e) => setBedrooms(e.target.value)} />
                      </Field>
                    </>
                  )}
                  {type === "apartment" && (
                    <Field label={d.biens.wizFloor}>
                      <Input maxLength={20} value={floor} onChange={(e) => setFloor(e.target.value)} />
                    </Field>
                  )}
                  <Field label={d.biens.wizYear}>
                    <Input inputMode="numeric" maxLength={4} value={year} onChange={(e) => setYear(e.target.value)} />
                  </Field>
                </div>
</div>
                </details>
<details className="journey-option" name="property-extras">
                  <summary><span className="crm-symbol"><Icon name="properties" size={22} /></span><span>{d.biens.wizTitlePhotos}</span><Icon name="chevron-down" size={18} /></summary>
                  <div className="journey-option-body">                <p className="text-sm leading-relaxed text-ink-soft">{d.biens.wizPhotosHint}</p>
                <label className="tactile mt-4 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-sand-300 bg-sand-50 px-4 py-8 text-center transition hover:border-brand-300 hover:bg-brand-50/40">
                  <Icon name="plus" size={22} className="text-ink-soft" />
                  <span className="mt-2 text-sm font-semibold text-ink">{d.biens.wizAddPhotos}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    multiple
                    className="sr-only"
                    onChange={(e) => addPhotos(e.target.files)}
                  />
                </label>

                {photos.length > 0 && (
                  <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {photos.map((p) => (
                      <li key={p.key} className="group relative overflow-hidden rounded-xl border border-sand-200">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt="" className="aspect-[4/3] w-full object-cover" />
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-white/90 px-2 py-1.5 backdrop-blur">
                          {coverKey === p.key ? (
                            <span className="inline-flex min-h-10 items-center px-1 text-xs font-bold text-brand-700">{d.biens.wizCover}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setCoverKey(p.key)}
                              className="tactile inline-flex min-h-10 items-center rounded-lg px-1.5 text-xs font-semibold text-ink-soft hover:text-brand-700"
                            >
                              {d.biens.wizSetCover}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removePhoto(p.key)}
                            aria-label={d.common.delete}
                            className="tactile flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/95 text-ink-soft shadow-sm hover:text-red-600"
                          >
                            <Icon name="trash" size={16} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

</div>
                </details>
{needsUnits && (<details className="journey-option" name="property-extras">
                  <summary><span className="crm-symbol"><Icon name="key" size={22} /></span><span>{d.biens.wizTitleUnits}</span><Icon name="chevron-down" size={18} /></summary>
                  <div className="journey-option-body">                <p className="text-sm leading-relaxed text-ink-soft">{d.biens.wizUnitsHint}</p>

                {units.length > 0 && (
                  <ul className="mt-4 space-y-2">
                    {units.slice(0, unitsShown).map((u) => (
                      <li key={u.key} className="property-unit-draft grid grid-cols-2 items-end gap-4">
                        <div className="col-span-1">
                          <Field label={d.biens.wizUnitLabel}>
                            <Input
                              value={u.label}
                              maxLength={60}
                              onChange={(e) =>
                                setUnits((prev) => prev.map((x) => (x.key === u.key ? { ...x, label: e.target.value } : x)))
                              }
                            />
                          </Field>
                        </div>
                        <div className="col-span-1">
                          <Field label={d.biens.wizUnitKind}>
                            <Select
                              value={u.kind}
                              onChange={(e) =>
                                setUnits((prev) => prev.map((x) => (x.key === u.key ? { ...x, kind: e.target.value } : x)))
                              }
                            >
                              <option value="dwelling">{d.biens.wizKindDwelling}</option>
                              <option value="commercial">{d.biens.wizKindCommercial}</option>
                              <option value="office">{d.biens.wizKindOffice}</option>
                              <option value="parking">{d.biens.wizKindParking}</option>
                              <option value="cellar">{d.biens.wizKindCellar}</option>
                            </Select>
                          </Field>
                        </div>
                        <div className="col-span-1">
                          <Field label={d.biens.wizFloor}>
                            <Input
                              value={u.floor}
                              maxLength={20}
                              onChange={(e) =>
                                setUnits((prev) => prev.map((x) => (x.key === u.key ? { ...x, floor: e.target.value } : x)))
                              }
                            />
                          </Field>
                        </div>
                        <div className="col-span-1">
                          <Field label={d.biens.wizSurface}>
                            <Input
                              inputMode="decimal"
                              value={u.areaSqm}
                              onChange={(e) =>
                                setUnits((prev) => prev.map((x) => (x.key === u.key ? { ...x, areaSqm: e.target.value } : x)))
                              }
                            />
                          </Field>
                        </div>
                        <button
                          type="button"
                          onClick={() => setUnits((prev) => prev.filter((x) => x.key !== u.key))}
                          aria-label={d.common.delete}
                          className="tactile col-span-1 mb-2 flex h-11 w-11 items-center justify-center justify-self-center rounded-xl border border-sand-200 bg-white text-ink-soft hover:text-red-600"
                        >
                          <Icon name="trash" size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                {units.length > unitsShown && (
                  <Button type="button" variant="ghost" size="sm" className="mt-3" onClick={() => setUnitsShown((n) => n + 24)} data-units-more>
                    {fmt(d.volume.moreLots, { n: Math.min(24, units.length - unitsShown) })}
                  </Button>
                )}
                {units.length > 0 && (
                  <p className="mt-3 text-sm tabular-nums text-ink-soft" data-units-count>
                    {plural(locale, units.length, d.biens.lotOne, d.biens.lotMany)}
                  </p>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    // A lot added by hand is open for editing at once, wherever the list stands.
                    setUnitsShown((n) => Math.max(n, units.length + 1));
                    setUnits((prev) => [
                      ...prev,
                      { key: nextKey(), label: "", kind: "dwelling", floor: "", areaSqm: "" },
                    ]);
                  }}
                >
                  <Icon name="plus" size={15} />
                  {d.biens.wizAddUnit}
                </Button>
                {series === null && (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setSeries(EMPTY_SERIES)} data-series-open>
                    <Icon name="plus" size={15} />
                    {d.volume.seriesOpen}
                  </Button>
                )}
                </div>

                {series !== null && (
                  <div className="mt-5 rounded-2xl border border-sand-200 bg-white/70 p-4">
                    <p className="mb-3 text-sm font-semibold text-ink">{d.volume.seriesOpen}</p>
                    <LotSeries
                      draft={series}
                      onChange={setSeries}
                      taken={units.map((u) => u.label)}
                      limit={Math.max(0, MAX_LOTS_PER_REQUEST - units.filter((u) => u.label.trim() !== "").length)}
                      kinds={["dwelling", "commercial", "office", "parking", "cellar"]}
                      labels={lotSeriesLabels(d)}
                      locale={locale}
                    />
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={!seriesAdd.ready}
                        onClick={() => {
                          setUnits((prev) => [...prev, ...seriesAdd.lots.map((l) => ({ key: nextKey(), label: l.label, kind: l.kind, floor: l.floor, areaSqm: l.areaSqm }))]);
                          setSeries(null);
                        }}
                        data-series-add
                      >
                        {seriesAdd.ready ? fmt(d.volume.seriesAdd, { n: seriesAdd.lots.length }) : d.volume.seriesAddIdle}
                      </Button>
                      <Button type="button" variant="ghost" size="sm" onClick={() => setSeries(null)}>
                        {d.common.cancel}
                      </Button>
                    </div>
                  </div>
                )}

</div>
                </details>)}
<details className="journey-option" name="property-extras">
                  <summary><span className="crm-symbol"><Icon name="documents" size={22} /></span><span>{d.biens.wizTitleTech}</span><Icon name="chevron-down" size={18} /></summary>
                  <div className="journey-option-body">                <p className="text-sm leading-relaxed text-ink-soft">{d.biens.wizTechHint}</p>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <Field label={d.biens.wizEnergyClass}>
                    <Select value={energyClass} onChange={(e) => setEnergyClass(e.target.value)}>
                      <option value="">{d.biens.cpeMissing}</option>
                      {["A+", "A", "B", "C", "D", "E", "F", "G", "H", "I"].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={d.biens.syndic}>
                    <Input maxLength={120} value={syndicName} onChange={(e) => setSyndicName(e.target.value)} />
                  </Field>
                </div>
                <h2 className="mt-6 font-display text-lg font-bold text-ink">{d.bien.cadastral}</h2>
                <div className="mt-3 grid grid-cols-3 gap-3">
                  <Field label={d.bien.commune}>
                    <Input maxLength={80} value={cadastralCommune} onChange={(e) => setCadastralCommune(e.target.value)} />
                  </Field>
                  <Field label={d.biens.wizSection}>
                    <Input maxLength={20} value={cadastralSection} onChange={(e) => setCadastralSection(e.target.value)} />
                  </Field>
                  <Field label={d.biens.wizParcel}>
                    <Input maxLength={40} value={cadastralNumber} onChange={(e) => setCadastralNumber(e.target.value)} />
                  </Field>
                </div>

</div>
                </details>

                <div className="journey-footer"><Button onClick={() => go(1)}>{d.experience.skipExtras}<Icon name="chevron-right" size={18} /></Button></div>
              </div>
            </motion.div>
          )}
          {step === 8 && (
            <motion.div key="s8" {...slide(1)}>
              {Heading}
              <div className="journey-card mt-6">
                <p className="text-sm leading-relaxed text-ink-soft">{d.biens.wizReviewHint}</p>
                <dl className="mt-4 divide-y divide-sand-100">
                  {[
                    { k: d.biens.type, v: type ? types.find((t) => t.id === type)?.title ?? "" : "" },
                    { k: d.biens.wizNameLabel, v: name },
                    { k: d.bien.address, v: [num, street, postal, city].filter(Boolean).join(" ") },
                    ...(areaSqm ? [{ k: d.biens.wizSurface, v: areaSqm }] : []),
                    ...(isDwelling && rooms ? [{ k: d.biens.wizRooms, v: rooms }] : []),
                    ...(isDwelling && bedrooms ? [{ k: d.biens.wizBedrooms, v: bedrooms }] : []),
                    ...(photos.length > 0 ? [{ k: d.modify.photos, v: String(photos.length) }] : []),
                    ...(needsUnits
                      ? [{ k: d.bien.tabLots, v: String(units.filter((u) => u.label.trim() !== "").length) }]
                      : []),
                    ...(energyClass ? [{ k: d.biens.wizEnergyClass, v: energyClass }] : []),
                  ].map((r) => (
                    <div key={r.k} className="journey-review-row">
                      <dt className="text-sm text-ink-soft">{r.k}</dt>
                      <dd className="text-right text-sm font-semibold text-ink">{r.v || d.common.none}</dd>
                    </div>
                  ))}
                </dl>
                {saveError && (
                  <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
                    {saveError}
                  </p>
                )}
                <div className="journey-footer"><Button variant="ghost" onClick={() => setStep(1)}>{d.experience.editDetails}</Button>
                  <Button onClick={submit} disabled={!canSubmit} loading={saving}>
                    {d.biens.wizCreate}
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {step === 9 && (
            <motion.div key="s9" {...slide(1)} className="mx-auto max-w-xl text-center">
              <span
                className={
                  "mx-auto flex h-14 w-14 items-center justify-center rounded-full " +
                  (real || noticeTone === "demo" ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")
                }
              >
                <Icon name="check" size={28} />
              </span>
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="mt-5 font-display text-2xl font-bold tracking-tight text-ink outline-none"
              >
                {d.biens.wizDoneTitle.replace("{name}", name)}
              </h1>

              {real ? (
                <>
                  <p className="mt-2 text-sm text-ink-soft">{d.biens.wizDoneBody}</p>
                  {saveError && (
                    <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
                      {saveError}
                    </p>
                  )}
                  {returnTo ? (
                    <Button className="mt-6" onClick={() => window.location.assign(returnTo)}>
                      {d.onboarding.resume}
                    </Button>
                  ) : (
                  <div className="mt-6 flex flex-col gap-2.5">
                    {createdUnits.length > 0 && (
                      <Button onClick={() => router.push(`/app/biens/locataire?lot=${createdUnits[0].id}`)}>
                        {d.bien.addTenant}
                      </Button>
                    )}
                    <Button variant="secondary" onClick={() => router.push(`/app/biens/${createdId}?onglet=documents`)}>
                      {d.biens.wizDoneDocuments}
                    </Button>
                    <Button variant="secondary" onClick={() => router.push(`/app/biens/${createdId}?onglet=interventions`)}>
                      {d.biens.wizDoneIntervention}
                    </Button>
                    <Button type="button" variant="ghost" className="mt-1" onClick={() => router.push(`/app/biens/${createdId}`)}>
                      {d.biens.wizDoneFinish}
                    </Button>
                  </div>
                  )}
                </>
              ) : (
                <>
                  <p
                    role="status"
                    className={
                      "mt-3 rounded-xl px-4 py-3 text-sm font-semibold " +
                      (noticeTone === "demo" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900")
                    }
                  >
                    {notice}
                  </p>
                  <Button className="mt-6" onClick={() => (returnTo ? window.location.assign(returnTo) : router.push("/app/biens"))}>
                    {returnTo ? d.onboarding.resume : d.biens.wizBack}
                  </Button>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>
        </div>
      </div>
    </div>
  );

  return mounted ? createPortal(overlay, document.body) : overlay;
}

function BackIcon() {
  return (
    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7 7-7M3 12h18" />
    </svg>
  );
}
