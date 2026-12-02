import type { Dict } from "@/lib/i18n/fr";

/** A document's class in words, as the register files it and the upload offers it. */
export function documentClassLabels(d: Dict): Record<string, string> {
  return {
    lease: d.documents.clsLease,
    edl: d.documents.clsEdl,
    invoice: d.documents.clsInvoice,
    deed: d.documents.clsDeed,
    tax: d.documents.clsTax,
    registered_letter: d.documents.clsLetter,
    id_document: d.documents.clsKyc,
    decompte: d.documents.clsDecompte,
    receipt: d.documents.clsReceipt,
    insurance: d.documents.clsInsurance,
    loan: d.documents.clsLoan,
    subsidy: d.documents.clsSubsidy,
    bank_statement: d.documents.clsBank,
    photo: d.documents.clsPhoto,
    other: d.documents.clsOther,
  };
}
