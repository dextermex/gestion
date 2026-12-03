"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Modal, Select, Spinner } from "@/components/pro/ui";
import type { Dict } from "@/lib/i18n/fr";
import { fmt } from "@/lib/i18n/config";
import { callForm } from "./call";
import { ApiProblemNote } from "@/components/gestion/ApiErrors";
import { apiProblem, networkProblem, type ApiProblem } from "@/lib/api-errors";
import { invalidDayField } from "@/lib/forms";
import { MAX_DOCUMENT_BYTES } from "@/lib/gestion/documents-rules";
import { IN_REQUEST_MAX_BYTES, putInBucket } from "@/lib/gestion/upload-client";
import DateField from "./DateField";
import { HERO_ACTION, HERO_ACTION_LABEL, HERO_ROUND } from "./Hero";

/**
 * Bill intake for the finance module: forward-by-email inbox, a drop zone,
 * and the entry form. On a real account the dropped file is the piece
 * (stored in the register with the bill) and the form is written to the
 * books; on a sample cabinet the demo OCR pre-fills the form from the
 * recognised invoice and nothing is written. VAT rates are Luxembourg's:
 * 17 / 14 / 8 / 3 / exonéré.
 */
const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/avif,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface BillOcr {
  supplierId: string;
  subject: string;
  docNo: string;
  docDate: string; // yyyy-mm-dd for <input type=date>
  amountLabel: string;
  unitId: string;
}

export default function BillUpload({
  d,
  inbox,
  suppliers,
  unitOptions,
  ocr,
  writable,
  trigger = "button",
  triggerLabel,
  property = null,
  defaultUnitId = "",
  returnTo = "/app/finance",
}: {
  d: Dict;
  inbox: string;
  suppliers: Array<{ id: string; name: string }>;
  unitOptions: Array<{ id: string; label: string }>;
  /** The sample's recognised invoice; null on a real account, where the file is the piece. */
  ocr: BillOcr | null;
  writable: boolean;
  sampleNote: string | null;
  /** How the way in is drawn: a button, or the round action of a screen's head. */
  trigger?: "button" | "round";
  triggerLabel?: string;
  /** Opened from a property's page: a bill on no lot in particular is that property's. */
  property?: { id: string; name: string } | null;
  /** The lot the bill starts on (a lot's own page). */
  defaultUnitId?: string;
  /** Where a session that ended sends the person back to. */
  returnTo?: string;
}) {
  const [open, setOpen] = useState(false);
  const upload = (
    <svg className={trigger === "round" ? "h-[22px] w-[22px]" : "h-4 w-4"} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0 4 4m-4-4-4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
    </svg>
  );
  return (
    <>
      {trigger === "round" ? (
        <button type="button" onClick={() => setOpen(true)} data-bill-add aria-label={d.finance.addBill} className={HERO_ACTION}>
          <span className={HERO_ROUND}>{upload}</span>
          <span className={HERO_ACTION_LABEL}>{triggerLabel ?? d.finance.addBill}</span>
        </button>
      ) : (
        <Button onClick={() => setOpen(true)} data-bill-add>
          {upload}
          {d.finance.addBill}
        </Button>
      )}
      {open && (
        <BillModal
          d={d}
          inbox={inbox}
          suppliers={suppliers}
          unitOptions={unitOptions}
          ocr={ocr}
          writable={writable}
          property={property}
          defaultUnitId={defaultUnitId}
          returnTo={returnTo}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

type ScanState = "idle" | "scanning" | "done";

function BillModal({
  d,
  inbox,
  suppliers,
  unitOptions,
  ocr,
  writable,
  property,
  defaultUnitId,
  returnTo,
  onClose,
}: {
  d: Dict;
  inbox: string;
  suppliers: Array<{ id: string; name: string }>;
  unitOptions: Array<{ id: string; label: string }>;
  ocr: BillOcr | null;
  writable: boolean;
  property: { id: string; name: string } | null;
  defaultUnitId: string;
  returnTo: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [scan, setScan] = useState<ScanState>("idle");
  const [fileName, setFileName] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // A refusal in words (src/lib/api-errors.ts): which field, a piece too large, a session that ended.
  const [problem, setProblem] = useState<ApiProblem | null>(null);

  const [direction, setDirection] = useState<"income" | "expense">("expense");
  const [supplier, setSupplier] = useState("");
  const [subject, setSubject] = useState("");
  const [docNo, setDocNo] = useState("");
  const [docDate, setDocDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [paid, setPaid] = useState(false);
  const [cashflow, setCashflow] = useState(true);
  // No lot and no category are chosen for the person: a bill for a whole building sits on no lot,
  // and the category is the fiscal bucket the tax pack reads, so it is picked, never assumed.
  const [unitId, setUnitId] = useState(defaultUnitId);
  const [category, setCategory] = useState("");
  const [vat, setVat] = useState("17");
  const [amount, setAmount] = useState("");

  const fileInput = useRef<HTMLInputElement>(null);
  const scanTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inbox);
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The clipboard can be refused or absent: the address stays on screen, selectable, and the form says so.
      setCopyFailed(true);
    }
  };

  // On a real account the dropped file is the piece and nothing is guessed
  // from it; the sample plays its OCR and pre-fills the form.
  const ingest = (chosen: File | null, name: string) => {
    setFileName(name);
    setFile(chosen);
    setProblem(null);
    if (!ocr) {
      setScan("done");
      return;
    }
    setScan("scanning");
    if (scanTimer.current) clearTimeout(scanTimer.current);
    scanTimer.current = setTimeout(() => {
      setScan("done");
      setDirection("expense");
      setSupplier(ocr.supplierId);
      setSubject(ocr.subject);
      setDocNo(ocr.docNo);
      setDocDate(ocr.docDate);
      setPaid(false);
      setCashflow(true);
      setUnitId(ocr.unitId);
      setCategory("maintenance_repairs");
      setVat("17");
      setAmount(ocr.amountLabel);
    }, 900);
  };

  const categories: Array<{ id: string; label: string }> = [
    { id: "maintenance_repairs", label: d.finance.billCatRepair },
    { id: "permanent_charges", label: d.finance.billCatUtilities },
    { id: "insurance", label: d.finance.billCatInsurance },
    { id: "management_fees", label: d.finance.billCatFees },
    { id: "impot_foncier", label: d.finance.billCatTax },
    { id: "debt_interest", label: d.finance.billCatInterest },
    { id: "other_frais", label: d.finance.billCatOther },
  ];

  /** The route names the field it refuses (`problem`): the form says which one. */
  const fieldLabels: Record<string, string> = {
    subject: d.finance.billSubject,
    category: d.finance.billCategory,
    vat: d.finance.billVat,
    amount: d.finance.amountTotal,
    date: d.finance.billDocDate,
    unit: d.finance.billUnit,
    property: d.finance.billUnit,
    supplier: d.finance.billSupplier,
  };

  /** The bill, written; the books are re-read behind the dialog. */
  const submit = async (formEl: HTMLFormElement) => {
    setProblem(null);
    // A date typed that is not a day is corrected before anything is sent: it would otherwise be saved as no date.
    const badDay = invalidDayField(formEl);
    if (badDay) {
      badDay.focus();
      return;
    }
    if (!writable) {
      setSubmitted(true);
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      if (file && file.size > IN_REQUEST_MAX_BYTES) {
        // Larger than a request carries: straight to the bucket first, then the bill names it.
        const put = await putInBucket(file, returnTo);
        if (!put) return;
        if (!("path" in put)) {
          setProblem(apiProblem(put.status, put.payload, d.apiErrors, { fallback: d.finance.billFailed, maxMb: MAX_DOCUMENT_BYTES / (1024 * 1024), codes: { unsupported_type: d.finance.billBadType } }));
          setBusy(false);
          return;
        }
        form.set("uploadedPath", put.path);
        form.set("fileName", file.name);
      } else if (file) form.set("file", file);
      form.set("direction", direction);
      form.set("supplierContactId", supplier);
      form.set("subject", subject);
      form.set("docNo", docNo);
      form.set("docDate", docDate);
      form.set("dueOn", dueDate);
      form.set("paid", paid ? "true" : "false");
      form.set("cashflow", cashflow ? "true" : "false");
      form.set("unitId", unitId);
      if (property) form.set("propertyId", property.id);
      form.set("category", category);
      form.set("vatRate", vat);
      form.set("amount", amount);
      // The form holds a piece and what was typed: a session that ended is said here, never a page change.
      const res = await callForm("/api/finance/factures", form, null);
      if (!res) return;
      if (res.ok) {
        setSubmitted(true);
        router.refresh();
      } else {
        const refusal = apiProblem(res.status, res.payload, d.apiErrors, {
          keepsInput: true,
          returnTo,
          fallback: d.finance.billFailed,
          fields: fieldLabels,
          maxMb: MAX_DOCUMENT_BYTES / (1024 * 1024),
          codes: { unsupported_type: d.finance.billBadType },
        });
        // A refusal that names no field keeps the form's own reminder of what to check.
        setProblem(refusal.kind === "invalid" && !(refusal.field && fieldLabels[refusal.field]) ? { ...refusal, message: d.finance.billInvalid } : refusal);
      }
    } catch {
      setProblem(networkProblem(d.apiErrors));
    }
    setBusy(false);
  };

  const fileState =
    scan === "scanning" ? d.finance.billScanning : scan === "done" ? (ocr ? d.finance.billScanned : fmt(d.finance.billFileChosen, { name: fileName ?? "" })) : d.finance.attach;

  return (
    <Modal open onClose={onClose} title={d.finance.addBill} closeLabel={d.common.close}>
      <form
        className="space-y-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(e.currentTarget);
        }}
      >
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-sand-200 bg-sand-50 p-1" role="radiogroup">
          {(["expense", "income"] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              role="radio"
              aria-checked={direction === dir}
              onClick={() => setDirection(dir)}
              className={
                "min-h-10 rounded-lg px-3 py-1.5 text-sm font-semibold transition duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] " +
                (direction === dir ? "bg-brand-600 text-white shadow-sm" : "text-ink-soft hover:text-ink")
              }
            >
              {dir === "income" ? d.finance.billIncome : d.finance.billExpense}
            </button>
          ))}
        </div>

        {/* What every bill needs, in the order it is read off the paper. */}
        <Field label={d.finance.amountTotal}>
          <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" className="text-xl font-semibold tabular-nums" />
        </Field>
        <Field label={d.finance.billSubject}>
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={140} />
        </Field>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label={d.finance.billSupplier}>
            <Select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">{d.finance.billSupplierNone}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={d.finance.billUnit}>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
              <option value="">{property ? fmt(d.finance.billUnitWhole, { property: property.name }) : d.finance.billUnitNone}</option>
              {unitOptions.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label={d.finance.billDocDate}>
          <DateField value={docDate} onChange={setDocDate} placeholder={d.loyers.datePlaceholder} />
        </Field>
        {/* The fiscal bucket and the VAT are part of the bill: in sight, so neither is saved on a default nobody saw. */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label={d.finance.billCategory}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} required>
              <option value="">{d.finance.billSupplierNone}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={d.finance.billVat}>
            <Select value={vat} onChange={(e) => setVat(e.target.value)}>
              <option value="17">17 %</option>
              <option value="14">14 %</option>
              <option value="8">8 %</option>
              <option value="3">3 %</option>
              <option value="0">{d.finance.billVatExempt}</option>
            </Select>
          </Field>
        </div>

        {/* The paper itself: one line to tap or drop on. */}
        <div
          role="button"
          tabIndex={0}
          aria-label={d.finance.billDropTitle}
          onClick={() => fileInput.current?.click()}
          onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && fileInput.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            // Only a file is a piece: a dragged link or a line of text chooses nothing.
            const dropped = e.dataTransfer.files[0];
            if (dropped) ingest(dropped, dropped.name);
          }}
          className={
            "flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border border-dashed px-4 py-2.5 transition-colors duration-150 " +
            (dragOver ? "border-brand-400 bg-brand-50/60" : scan === "done" ? "border-emerald-300 bg-emerald-50/50" : "border-sand-300 bg-white hover:border-brand-300")
          }
        >
          <input ref={fileInput} id="bill-file" type="file" accept={ACCEPT} className="hidden" onChange={(e) => e.target.files?.[0] && ingest(e.target.files[0], e.target.files[0].name)} />
          <span className={"grid h-9 w-9 shrink-0 place-items-center rounded-full " + (scan === "done" ? "bg-emerald-100 text-emerald-700" : "bg-brand-50 text-brand-700")}>
            {scan === "scanning" ? (
              <Spinner size={18} />
            ) : scan === "done" ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-4 w-4" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="m5 13 4 4L19 7" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0 4 4m-4-4-4 4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
              </svg>
            )}
          </span>
          <span className="min-w-0 flex-1">
            <span role={scan === "done" ? "status" : undefined} className="block truncate text-sm font-semibold text-ink">{fileState}</span>
            <span className="block truncate text-xs text-ink-soft">{scan === "idle" ? d.finance.attachHint : (fileName ?? "")}</span>
          </span>
        </div>

        {/* What an accountant asks for; a bill is complete without it. */}
        <details className="group rounded-2xl border border-sand-200 bg-sand-50/50">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 [&::-webkit-details-marker]:hidden">
            {d.finance.moreDetails}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4 text-ink-soft transition-transform group-open:rotate-90" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6" />
            </svg>
          </summary>
          <div className="space-y-3.5 border-t border-sand-200 px-4 py-4">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <Field label={d.finance.billDocNo}>
                <Input value={docNo} onChange={(e) => setDocNo(e.target.value)} maxLength={40} />
              </Field>
              <Field label={d.finance.billDueDate}>
                <DateField value={dueDate} onChange={setDueDate} placeholder={d.loyers.datePlaceholder} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Toggle checked={paid} onChange={setPaid} label={d.finance.billPaid} />
              <Toggle checked={cashflow} onChange={setCashflow} label={d.finance.billCashflow} />
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-sand-200 pt-3">
              <p className="text-xs font-semibold text-ink-soft">{d.finance.billForwardTitle}</p>
              <code className="min-w-0 flex-1 select-all truncate rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-brand-800">{inbox}</code>
              <button type="button" onClick={copy} className="tactile shrink-0 rounded-lg border border-sand-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-soft hover:border-brand-300 hover:text-brand-700 max-sm:min-h-10">
                {copied ? d.finance.billCopied : d.finance.billCopy}
              </button>
              {copyFailed && (
                <p role="status" className="basis-full text-xs font-semibold text-amber-800">
                  {d.finance.billCopyFailed}
                </p>
              )}
            </div>
          </div>
        </details>

        {submitted && (
          <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            {writable ? d.finance.billCreated : d.common.demoCreateNotice}
          </p>
        )}
        <ApiProblemNote problem={problem} className="text-xs font-semibold text-red-700" />

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            {d.common.cancel}
          </Button>
          <Button type="submit" loading={busy} disabled={submitted && writable}>
            {d.finance.billCreate}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2.5 text-sm font-medium text-ink max-sm:min-h-11"
    >
      <span
        className={
          "relative h-6 w-10 rounded-full transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] " +
          (checked ? "bg-brand-600" : "bg-sand-200")
        }
        aria-hidden
      >
        <span
          className={
            "absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] " +
            (checked ? "translate-x-4" : "translate-x-0")
          }
        />
      </span>
      {label}
    </button>
  );
}
