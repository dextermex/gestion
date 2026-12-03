import BillActions from "@/components/gestion/BillActions";
import { FoldRow } from "@/components/gestion/Hero";
import type { DemoData } from "@/lib/demo";
import { billState, type BillCategory } from "@/lib/gestion/bills";
import { billDay } from "@/domain/finance/overview";
import { euros, eurosWhole, formatDate } from "@/lib/types";
import { fmt, type Locale } from "@/lib/i18n/config";
import type { Dict } from "@/lib/i18n/fr";

type Bill = DemoData["BILLS"][number];

/** The fiscal buckets in words (modèle 190), as the bill form offers them. */
export function billCategoryLabels(d: Dict): Record<BillCategory, string> {
  return {
    maintenance_repairs: d.finance.billCatRepair,
    permanent_charges: d.finance.billCatUtilities,
    insurance: d.finance.billCatInsurance,
    management_fees: d.finance.billCatFees,
    impot_foncier: d.finance.billCatTax,
    debt_interest: d.finance.billCatInterest,
    other_frais: d.finance.billCatOther,
  };
}

/**
 * One bill as Finances lists it and a property's Finances tab repeats it: who and what,
 * its state in words, the amount; open, the details, "Payée" and the piece. The same row
 * at both levels, so a bill paid on either is paid on both.
 */
export default function BillRow({ bill, today, locale, d, writable }: { bill: Bill; today: string; locale: Locale; d: Dict; writable: boolean }) {
  const f = d.finance;
  const state = billState(bill, today);
  const words =
    state === "paid" ? fmt(f.billPaidOn, { date: formatDate(bill.paidOn, locale) }) : state === "overdue" ? fmt(f.billLateSince, { date: formatDate(bill.dueOn, locale) }) : bill.dueOn ? fmt(f.billDueOn, { date: formatDate(bill.dueOn, locale) }) : f.billNoDue;
  const income = bill.direction === "income";
  const categories = billCategoryLabels(d);
  return (
    <FoldRow
      attrs={{ "data-bill": bill.id }}
      icon={income ? "euro" : "documents"}
      tone={state === "overdue" ? "late" : state === "paid" ? "quiet" : "plain"}
      title={bill.supplierName || bill.subject}
      sub={[words, bill.supplierName ? bill.subject : ""].filter(Boolean).join(" · ")}
      right={`${income ? "+" : "−"} ${eurosWhole(bill.amountCents, locale)}`}
      rightTone={income ? "in" : state === "overdue" ? "late" : state === "paid" ? "soft" : "plain"}
    >
      <dl className="grid grid-cols-1 gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
        {(
          [
            [f.billsColAmount, `${euros(bill.amountCents, locale)}${bill.vatCents > 0 ? ` · ${fmt(f.billVatOf, { vat: euros(bill.vatCents, locale) })}` : ""}`],
            [f.billsColDate, formatDate(billDay(bill), locale)],
            [f.billCategory, categories[bill.category]],
            ...(bill.unitLabel ? [[f.billUnit, bill.unitLabel] as [string, string]] : []),
            ...(bill.docNo ? [[f.billDocNo, bill.docNo] as [string, string]] : []),
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3">
            <dt className="text-ink-soft">{label}</dt>
            <dd className="text-right font-medium tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {state !== "paid" && <BillActions billId={bill.id} todayISO={today} locale={locale} writable={writable} labels={{ markPaid: f.billPaid, markedPaid: f.billMarkedPaid, failed: f.billFailed }} />}
        {bill.hasDocument && bill.documentId && (
          <a href={`/api/documents/${encodeURIComponent(bill.documentId)}/fichier`} className="inline-flex min-h-10 items-center text-sm font-semibold text-brand-700 hover:underline">
            {f.billOpenDoc}
          </a>
        )}
      </div>
    </FoldRow>
  );
}
