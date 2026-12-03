"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { Button, Field, Input, Select, Textarea, useLatest } from "@/components/pro/ui";
import { SCRIM_SETTLE, useDragToDismiss } from "@/lib/gesture";
import { useOverlayHistory } from "@/lib/overlay-history";
import { useMounted } from "@/lib/hooks";
import { METER_UNITS } from "@/lib/types";
import type { MeterKind } from "@/lib/types";
import type { Dict } from "@/lib/i18n/fr";
import { ApiProblemNote } from "@/components/gestion/ApiErrors";
import { networkProblem, readApiProblem, type ApiProblem } from "@/lib/api-errors";

/**
 * "Create meter" as a right-hand sheet (the immocloud pattern): general
 * information block, unit auto-derived from the meter type, sub-meter toggle.
 * On a real account submit persists through /api/compteurs/create; the
 * sample cabinets keep the explicitly-fake notice. Enters from the right and
 * leaves the same way; reduced motion crossfades.
 */

const KINDS: MeterKind[] = ["electricity", "gas", "water_cold", "water_hot", "heat"];

export default function MeterCreate({
  d,
  options,
  real,
}: {
  d: Dict;
  options: Array<{ id: string; label: string }>;
  real?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden>
          <path strokeLinecap="round" d="M12 5v14M5 12h14" />
        </svg>
        {d.compteurs.addMeter}
      </Button>
      <MeterSheet d={d} options={options} real={real} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function MeterSheet({
  d,
  options,
  real,
  open,
  onClose,
}: {
  d: Dict;
  options: Array<{ id: string; label: string }>;
  real?: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const reduced = useReducedMotion();
  const router = useRouter();
  // "Back" closes the sheet, as its button does.
  useOverlayHistory(open, onClose);
  const [kind, setKind] = useState<MeterKind>("electricity");
  const [secondary, setSecondary] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  // A refusal in words (src/lib/api-errors.ts), the sheet left as typed.
  const [error, setError] = useState<ApiProblem | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mounted = useMounted();
  // It came in from the right, so a pull to the right takes it back out: it
  // follows the finger, the scrim lightening with it; a flick or a pull past
  // halfway closes it, anything less puts it back.
  const x = useMotionValue(0);
  const scrim = useMotionValue(0);
  const drag = useDragToDismiss({
    value: x,
    toward: "right",
    enabled: open,
    reduced: Boolean(reduced),
    size: () => panelRef.current?.offsetWidth ?? 480,
    onProgress: (p) => {
      scrim.stop();
      scrim.set(1 - p);
    },
    onSettle: () => {
      animate(scrim, 1, reduced ? { duration: 0.15 } : SCRIM_SETTLE);
    },
    onDismiss: onClose,
  });

  const submitReal = async (form: HTMLFormElement) => {
    const f = new FormData(form);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/compteurs/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: String(f.get("target") ?? ""),
          serial: String(f.get("serial") ?? ""),
          supplier: String(f.get("supplier") ?? ""),
          kind,
        }),
      });
      if (!res.ok) {
        setError(await readApiProblem(res, d.apiErrors, { keepsInput: true, fallback: d.shell.createFailed }));
        setSaving(false);
        return;
      }
      onClose();
      router.refresh();
    } catch {
      setError(networkProblem(d.apiErrors));
      setSaving(false);
    }
  };

  // On the open transition only: see Modal in pro/ui.tsx for why `onClose`
  // is read through a ref rather than listed as a dependency.
  const close = useLatest(onClose);
  useEffect(() => {
    if (!open) return;
    setSubmitted(false);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    document.documentElement.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = "";
      previouslyFocused?.focus();
    };
  }, [open, close]);

  // The sheet lives at the end of <body>, as the house Modal does: the page's
  // animated wrapper would otherwise hold it under the app's bar, which then
  // covered its title and its close button.
  if (!mounted) return null;
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60]">
          <motion.div
            className="absolute inset-0 bg-ink/40 backdrop-blur-sm"
            style={{ opacity: scrim }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onPointerDown={onClose}
            aria-hidden
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal
            aria-label={d.compteurs.sheetTitle}
            tabIndex={-1}
            style={{ x }}
            // Clear of the notch and the rounded corners on a phone held sideways; a
            // horizontal pull is the sheet's (back out to the right), a vertical one the form's scroll.
            className="absolute inset-y-0 right-0 flex w-full max-w-lg touch-pan-y flex-col bg-white pr-(--safe-right) shadow-pop outline-none"
            initial={reduced ? { opacity: 0 } : { x: 480 }}
            animate={reduced ? { opacity: 1 } : { x: 0 }}
            exit={reduced ? { opacity: 0 } : { x: 480 }}
            transition={reduced ? { duration: 0.15 } : { type: "spring", stiffness: 340, damping: 34 }}
            {...drag}
          >
            <div className="flex items-center justify-between border-b border-sand-100 px-5 pb-4 pt-[max(1rem,var(--safe-top))]">
              <h2 className="font-display text-lg font-bold text-ink">{d.compteurs.sheetTitle}</h2>
              <button
                onClick={onClose}
                className="-m-2 flex h-11 w-11 items-center justify-center rounded-lg text-ink-soft hover:bg-sand-100"
                aria-label={d.common.close}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" aria-hidden>
                  <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            <form
              id="meter-sheet-form"
              className="flex-1 space-y-4 overflow-y-auto overscroll-contain touch-pan-y px-5 py-5"
              onSubmit={(e) => {
                e.preventDefault();
                if (real) void submitReal(e.currentTarget);
                else setSubmitted(true);
              }}
            >
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
                {d.compteurs.sheetGeneral}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetProperty}>
                    <Select name="target" defaultValue={options[0]?.id}>
                      {options.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetSerial}>
                    <Input name="serial" required maxLength={40} placeholder="LU-ENO-…" autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetKind}>
                    <Select value={kind} onChange={(e) => setKind(e.target.value as MeterKind)}>
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {d.status.meter[k]}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetUnit}>
                    <Input value={METER_UNITS[kind]} readOnly className="bg-sand-50 text-ink-soft" />
                  </Field>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={secondary}
                onClick={() => setSecondary((v) => !v)}
                className="flex items-center gap-3 text-sm font-medium text-ink"
              >
                <span
                  className={
                    "relative h-6 w-10 rounded-full transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] " +
                    (secondary ? "bg-brand-600" : "bg-sand-200")
                  }
                  aria-hidden
                >
                  <span
                    className={
                      "absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] " +
                      (secondary ? "translate-x-4" : "translate-x-0")
                    }
                  />
                </span>
                {d.compteurs.sheetSecondary}
              </button>

              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetName}>
                    <Input maxLength={80} />
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetLocation}>
                    <Input maxLength={120} />
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetSupplier}>
                    <Select name="supplier" defaultValue="Enovos">
                      <option>Enovos</option>
                      <option>Sudgaz</option>
                      <option>Ville de Luxembourg</option>
                      <option>Ville d&apos;Esch-sur-Alzette</option>
                      <option>ista</option>
                      <option>Techem</option>
                    </Select>
                  </Field>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <Field label={d.compteurs.sheetContractNo}>
                    <Input maxLength={40} />
                  </Field>
                </div>
                <div className="col-span-2">
                  <Field label={d.compteurs.sheetInterval}>
                    <Select defaultValue="annual">
                      <option value="annual">{d.compteurs.intervalAnnual}</option>
                      <option value="monthly">{d.compteurs.intervalMonthly}</option>
                      <option value="edl">{d.compteurs.intervalEdl}</option>
                    </Select>
                  </Field>
                </div>
                <div className="col-span-2">
                  <Field label={d.compteurs.sheetNote}>
                    <Textarea maxLength={1000} />
                  </Field>
                </div>
              </div>

              {submitted && !real && (
                <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
                  {d.common.demoCreateNotice}
                </p>
              )}
              <ApiProblemNote problem={error} />
            </form>

            <div className="flex justify-end gap-2 border-t border-sand-100 px-5 pb-[max(1rem,var(--safe-bottom))] pt-4">
              <Button variant="ghost" onClick={onClose}>
                {d.common.cancel}
              </Button>
              <Button type="submit" form="meter-sheet-form" disabled={saving}>
                {d.compteurs.sheetCreate}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
