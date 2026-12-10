"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Field, Input, Select } from "@/components/pro/ui";
import { Icon, type IconName } from "@/components/pro/icons";
import type { DemoLessor } from "@/lib/demo/data";
import type { Locale } from "@/lib/i18n/config";
import { formatDate } from "@/lib/types";
import { callJson } from "./call";
import DateField from "./DateField";
import { ApiProblemNote, useApiProblems } from "./ApiErrors";
import type { ApiProblem } from "@/lib/api-errors";
import { invalidDayField } from "@/lib/forms";
import { todayISO } from "@/lib/clock";
import { SettingsCard, SettingsRow, rowActionClass } from "./settings/kit";

/**
 * The lessor's identity and the account tenants pay into, as the documents
 * print them. Read first: each group is a card of lines (a symbol, what the
 * line is, what it holds). A card opens in place for editing, a line with
 * nothing in it says "add" and opens its card. Several cards can be open at
 * once; what was changed is saved together from the bar at the foot, as one
 * row of the workspace. A sample cabinet shows its values and saves nothing.
 */
export interface SettingsLabels {
  fieldLegalName: string;
  fieldSignatory: string;
  fieldStreet: string;
  fieldNumber: string;
  fieldPostalCode: string;
  fieldCity: string;
  fieldCountry: string;
  fieldEmail: string;
  fieldPhone: string;
  fieldIban: string;
  fieldBic: string;
  fieldHolder: string;
  fieldDocLang: string;
  notifyTenant: string;
  notifyManager: string;
  save: string;
  saved: string;
  invalidName: string;
  invalidIban: string;
  invalidBic: string;
  invalidEmail: string;
  invalidBirthDate: string;
  failed: string;
  /** The lessor as a lease contract names them. */
  identityTitle: string;
  identityBody: string;
  identityPending: string;
  fieldLessorKind: string;
  kindNatural: string;
  kindLegal: string;
  choose: string;
  fieldCivility: string;
  civilityM: string;
  civilityF: string;
  civilityX: string;
  fieldBirthDate: string;
  /** How a day is typed: day, month, year. */
  datePlaceholder: string;
  fieldBirthPlace: string;
  fieldNationality: string;
  nationalityHint: string;
  fieldLegalForm: string;
  legalForms: Record<string, string>;
  fieldRcs: string;
  rcsHint: string;
  fieldSignatoryRole: string;
  signatoryRoleHint: string;
  /** The cards: a heading and a line saying what the lines are for. */
  groupIdentity: string;
  groupIdentityHint: string;
  groupAddress: string;
  groupAddressHint: string;
  groupContact: string;
  groupContactHint: string;
  groupPayment: string;
  groupPaymentHint: string;
  groupDocuments: string;
  groupDocumentsHint: string;
  groupNotifications: string;
  groupNotificationsHint: string;
  edit: string;
  add: string;
  close: string;
  cancel: string;
  unsaved: string;
}

type Group = "identity" | "address" | "contact" | "payment" | "contract" | "documents";

const BACK = "/app/reglages";

/** An IBAN as a person reads it: in fours. */
function ibanRead(iban: string): string {
  return iban.replace(/\s+/g, "").replace(/(.{4})(?=.)/g, "$1 ");
}

function EditButton({ group, open, labels, onToggle }: { group: Group; open: boolean; labels: SettingsLabels; onToggle: (g: Group) => void }) {
  return (
    <button type="button" className={rowActionClass()} onClick={() => onToggle(group)} aria-expanded={open} data-settings-edit={group}>
      {!open && <Icon name="edit" size={13} />}
      {open ? labels.close : labels.edit}
    </button>
  );
}

function Line({
  icon,
  label,
  value,
  name,
  group,
  labels,
  onAdd,
}: {
  icon: IconName;
  label: string;
  value: string;
  name: string;
  group: Group;
  labels: SettingsLabels;
  onAdd: (g: Group) => void;
}) {
  const empty = value.trim() === "";
  return (
    <SettingsRow
      icon={icon}
      tone={empty ? "quiet" : "brand"}
      label={label}
      value={empty ? undefined : <span data-settings-value={name}>{value}</span>}
      action={
        empty ? (
          <button type="button" className={rowActionClass("add")} onClick={() => onAdd(group)} data-settings-add={name}>
            <Icon name="plus" size={13} />
            {labels.add}
          </button>
        ) : undefined
      }
    />
  );
}

export default function SettingsForm({
  initial,
  languages,
  writable,
  sampleNote,
  locale,
  labels,
}: {
  initial: DemoLessor;
  /** The languages a template exists in: the only ones a document can be produced in. */
  languages: Array<{ value: string; label: string }>;
  writable: boolean;
  sampleNote: string | null;
  locale: Locale;
  labels: SettingsLabels;
}) {
  const router = useRouter();
  const start = () => ({
    legalName: initial.legalName,
    signatoryName: initial.signatoryName,
    addressStreet: initial.addressStreet,
    addressNumber: initial.addressNumber,
    postalCode: initial.postalCode,
    city: initial.city,
    country: initial.country || "LU",
    email: initial.email,
    phone: initial.phone,
    iban: initial.iban,
    bic: initial.bic,
    holderName: initial.holderName,
    documentLang: initial.documentLang,
    notifyTenantMessages: initial.notifyTenantMessages,
    notifyManagerMessages: initial.notifyManagerMessages,
    lessorKind: initial.lessorKind,
    lessorCivility: initial.civility,
    lessorBirthDate: initial.birthDate,
    lessorBirthPlace: initial.birthPlace,
    lessorNationality: initial.nationality,
    lessorLegalForm: initial.legalForm,
    lessorRcsNumber: initial.rcsNumber,
    signatoryRole: initial.signatoryRole,
  });
  const [form, setForm] = useState(start);
  // What the workspace holds: the lines read from it, and "changed" is measured against it.
  const [kept, setKept] = useState(start);
  const [open, setOpen] = useState<Group[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // A refusal in words (src/lib/api-errors.ts): the field at fault, a feature the base does not carry yet, a session that ended.
  const problems = useApiProblems();
  const [problem, setProblem] = useState<ApiProblem | null>(null);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const toggle = (g: Group) => {
    setNote(null);
    setOpen((o) => (o.includes(g) ? o.filter((x) => x !== g) : [...o, g]));
  };
  const openOne = (g: Group) => {
    setNote(null);
    setOpen((o) => (o.includes(g) ? o : [...o, g]));
  };
  const changed = (Object.keys(form) as Array<keyof typeof form>).some((k) => form[k] !== kept[k]);
  const pending = changed || open.length > 0;

  const cancel = () => {
    setForm(kept);
    setOpen([]);
    setProblem(null);
    setNote(null);
  };

  const save = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProblem(null);
    setNote(null);
    // A birth date typed that is not a day is corrected before the form is saved without it.
    const badDay = invalidDayField(e.currentTarget);
    if (badDay) {
      badDay.focus();
      return;
    }
    if (!writable) {
      setNote(sampleNote ?? "");
      return;
    }
    setBusy(true);
    try {
      // Several cards may be open: a session that ended is said here and signed in again beside it, nothing typed is lost.
      const res = await callJson("/api/reglages", "PATCH", form, null);
      if (!res) return;
      if (res.ok) {
        setNote(res.payload.identity === "pending" ? labels.identityPending : labels.saved);
        setKept({ ...form, iban: form.iban.replace(/\s+/g, "").toUpperCase() });
        setForm((f) => ({ ...f, iban: f.iban.replace(/\s+/g, "").toUpperCase() }));
        setOpen([]);
        router.refresh();
      } else {
        const known: Record<string, string> = { legalName: labels.invalidName, iban: labels.invalidIban, bic: labels.invalidBic, email: labels.invalidEmail, birthDate: labels.invalidBirthDate };
        const refusal = problems.of(res.status, res.payload, { keepsInput: true, returnTo: BACK, fallback: labels.failed });
        // The route names the field (`problem`): the form's own sentence for it says what is expected.
        setProblem(refusal.field && known[refusal.field] ? { ...refusal, message: known[refusal.field] } : refusal);
      }
    } catch {
      setProblem(problems.network({ fallback: labels.failed }));
    }
    setBusy(false);
  };

  const is = (g: Group) => open.includes(g);
  const head = (g: Group) => <EditButton group={g} open={is(g)} labels={labels} onToggle={toggle} />;
  const street = [kept.addressNumber, kept.addressStreet].filter((x) => x.trim() !== "").join(", ");
  const town = [kept.postalCode, kept.city].filter((x) => x.trim() !== "").join(" ");
  const address = [street, town, kept.country !== "LU" ? kept.country : ""].filter((x) => x.trim() !== "").join(", ");
  const civility: Record<string, string> = { m: labels.civilityM, f: labels.civilityF, x: labels.civilityX };
  const kindRead = kept.lessorKind === "natural" ? labels.kindNatural : kept.lessorKind === "legal" ? labels.kindLegal : "";
  const langRead = languages.find((l) => l.value === kept.documentLang)?.label ?? kept.documentLang;

  return (
    <form onSubmit={save} id="settings-form">
      <SettingsCard title={labels.groupIdentity} hint={labels.groupIdentityHint} action={head("identity")} data-settings-group="identity">
        {is("identity") ? (
          <div className="set-fields sm:grid-cols-2">
            <Field label={labels.fieldLegalName}>
              <Input value={form.legalName} maxLength={160} onChange={set("legalName")} disabled={busy} required />
            </Field>
            <Field label={labels.fieldSignatory}>
              <Input value={form.signatoryName} maxLength={160} onChange={set("signatoryName")} disabled={busy} />
            </Field>
          </div>
        ) : (
          <>
            <Line icon="id" label={labels.fieldLegalName} value={kept.legalName} name="legalName" group="identity" labels={labels} onAdd={openOne} />
            <Line icon="edit" label={labels.fieldSignatory} value={kept.signatoryName} name="signatoryName" group="identity" labels={labels} onAdd={openOne} />
          </>
        )}
      </SettingsCard>

      <SettingsCard title={labels.groupAddress} hint={labels.groupAddressHint} action={head("address")} data-settings-group="address">
        {is("address") ? (
          <div className="set-fields">
            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
              <Field label={labels.fieldStreet}>
                <Input value={form.addressStreet} maxLength={160} onChange={set("addressStreet")} disabled={busy} />
              </Field>
              <Field label={labels.fieldNumber}>
                <Input value={form.addressNumber} maxLength={20} onChange={set("addressNumber")} disabled={busy} />
              </Field>
            </div>
            <div className="grid grid-cols-[9.5rem_minmax(0,1fr)_6rem] gap-3 max-sm:grid-cols-1">
              <Field label={labels.fieldPostalCode}>
                <Input value={form.postalCode} maxLength={12} onChange={set("postalCode")} disabled={busy} />
              </Field>
              <Field label={labels.fieldCity}>
                <Input value={form.city} maxLength={80} onChange={set("city")} disabled={busy} />
              </Field>
              <Field label={labels.fieldCountry}>
                <Input value={form.country} maxLength={2} onChange={set("country")} disabled={busy} />
              </Field>
            </div>
          </div>
        ) : (
          <Line icon="pin" label={labels.groupAddress} value={street === "" && town === "" ? "" : address} name="address" group="address" labels={labels} onAdd={openOne} />
        )}
      </SettingsCard>

      <SettingsCard title={labels.groupContact} hint={labels.groupContactHint} action={head("contact")} data-settings-group="contact">
        {is("contact") ? (
          <div className="set-fields sm:grid-cols-2">
            <Field label={labels.fieldEmail}>
              <Input type="email" value={form.email} maxLength={160} onChange={set("email")} disabled={busy} />
            </Field>
            <Field label={labels.fieldPhone}>
              <Input type="tel" autoComplete="tel" value={form.phone} maxLength={40} onChange={set("phone")} disabled={busy} />
            </Field>
          </div>
        ) : (
          <>
            <Line icon="mail" label={labels.fieldEmail} value={kept.email} name="email" group="contact" labels={labels} onAdd={openOne} />
            <Line icon="phone" label={labels.fieldPhone} value={kept.phone} name="phone" group="contact" labels={labels} onAdd={openOne} />
          </>
        )}
      </SettingsCard>

      <SettingsCard title={labels.groupPayment} hint={labels.groupPaymentHint} action={head("payment")} data-settings-group="payment">
        {is("payment") ? (
          <div className="set-fields">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
              <Field label={labels.fieldIban}>
                <Input value={form.iban} maxLength={40} onChange={set("iban")} disabled={busy} autoCapitalize="characters" autoCorrect="off" spellCheck={false} className="tabular-nums" />
              </Field>
              <Field label={labels.fieldBic}>
                <Input value={form.bic} maxLength={11} onChange={set("bic")} disabled={busy} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
              </Field>
            </div>
            <Field label={labels.fieldHolder}>
              <Input value={form.holderName} maxLength={140} onChange={set("holderName")} disabled={busy} />
            </Field>
          </div>
        ) : (
          <>
            <Line icon="bank" label={labels.fieldIban} value={ibanRead(kept.iban)} name="iban" group="payment" labels={labels} onAdd={openOne} />
            <Line icon="key" label={labels.fieldBic} value={kept.bic} name="bic" group="payment" labels={labels} onAdd={openOne} />
            <Line icon="user" label={labels.fieldHolder} value={kept.holderName} name="holderName" group="payment" labels={labels} onAdd={openOne} />
          </>
        )}
      </SettingsCard>

      {initial.identityReady && (
        <SettingsCard title={labels.identityTitle} hint={labels.identityBody} action={head("contract")} data-settings-group="contract" data-lessor-identity>
          {is("contract") ? (
            <div className="set-fields">
              <Field label={labels.fieldLessorKind}>
                <Select value={form.lessorKind} onChange={set("lessorKind")} disabled={busy}>
                  <option value="">{labels.choose}</option>
                  <option value="natural">{labels.kindNatural}</option>
                  <option value="legal">{labels.kindLegal}</option>
                </Select>
              </Field>
              {form.lessorKind === "natural" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label={labels.fieldCivility}>
                    <Select value={form.lessorCivility} onChange={set("lessorCivility")} disabled={busy}>
                      <option value="">{labels.choose}</option>
                      <option value="m">{labels.civilityM}</option>
                      <option value="f">{labels.civilityF}</option>
                      <option value="x">{labels.civilityX}</option>
                    </Select>
                  </Field>
                  <Field label={labels.fieldBirthDate}>
                    <DateField value={form.lessorBirthDate} max={todayISO()} onChange={(day) => setForm((f) => ({ ...f, lessorBirthDate: day }))} placeholder={labels.datePlaceholder} disabled={busy} />
                  </Field>
                  <Field label={labels.fieldBirthPlace}>
                    <Input value={form.lessorBirthPlace} maxLength={120} onChange={set("lessorBirthPlace")} disabled={busy} />
                  </Field>
                  <Field label={labels.fieldNationality} hint={labels.nationalityHint}>
                    <Input value={form.lessorNationality} maxLength={80} onChange={set("lessorNationality")} disabled={busy} />
                  </Field>
                </div>
              )}
              {form.lessorKind === "legal" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label={labels.fieldLegalForm}>
                    <Select value={form.lessorLegalForm} onChange={set("lessorLegalForm")} disabled={busy}>
                      <option value="">{labels.choose}</option>
                      {Object.entries(labels.legalForms).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label={labels.fieldRcs} hint={labels.rcsHint}>
                    <Input value={form.lessorRcsNumber} maxLength={40} onChange={set("lessorRcsNumber")} disabled={busy} />
                  </Field>
                  <Field label={labels.fieldSignatoryRole} hint={labels.signatoryRoleHint}>
                    <Input value={form.signatoryRole} maxLength={80} onChange={set("signatoryRole")} disabled={busy} />
                  </Field>
                </div>
              )}
            </div>
          ) : (
            <>
              <Line icon="contract" label={labels.fieldLessorKind} value={kindRead} name="lessorKind" group="contract" labels={labels} onAdd={openOne} />
              {kept.lessorKind === "natural" && (
                <>
                  <Line icon="user" label={labels.fieldCivility} value={civility[kept.lessorCivility] ?? ""} name="lessorCivility" group="contract" labels={labels} onAdd={openOne} />
                  <Line icon="calendar" label={labels.fieldBirthDate} value={kept.lessorBirthDate ? formatDate(kept.lessorBirthDate, locale) : ""} name="lessorBirthDate" group="contract" labels={labels} onAdd={openOne} />
                  <Line icon="pin" label={labels.fieldBirthPlace} value={kept.lessorBirthPlace} name="lessorBirthPlace" group="contract" labels={labels} onAdd={openOne} />
                  <Line icon="globe" label={labels.fieldNationality} value={kept.lessorNationality} name="lessorNationality" group="contract" labels={labels} onAdd={openOne} />
                </>
              )}
              {kept.lessorKind === "legal" && (
                <>
                  <Line icon="properties" label={labels.fieldLegalForm} value={labels.legalForms[kept.lessorLegalForm] ?? ""} name="lessorLegalForm" group="contract" labels={labels} onAdd={openOne} />
                  <Line icon="id" label={labels.fieldRcs} value={kept.lessorRcsNumber} name="lessorRcsNumber" group="contract" labels={labels} onAdd={openOne} />
                  <Line icon="edit" label={labels.fieldSignatoryRole} value={kept.signatoryRole} name="signatoryRole" group="contract" labels={labels} onAdd={openOne} />
                </>
              )}
            </>
          )}
        </SettingsCard>
      )}

      <SettingsCard title={labels.groupDocuments} hint={labels.groupDocumentsHint} action={head("documents")} data-settings-group="documents">
        {is("documents") ? (
          <div className="set-fields sm:grid-cols-2">
            <Field label={labels.fieldDocLang}>
              <Select value={form.documentLang} onChange={set("documentLang")} disabled={busy}>
                {languages.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : (
          <Line icon="globe" label={labels.fieldDocLang} value={langRead} name="documentLang" group="documents" labels={labels} onAdd={openOne} />
        )}
      </SettingsCard>

      <SettingsCard title={labels.groupNotifications} hint={labels.groupNotificationsHint} data-settings-group="notifications">
        <label className="set-row set-row-title cursor-pointer">
          <span className="set-well set-well-brand" aria-hidden>
            <Icon name="send" size={18} />
          </span>
          <span className="set-row-label">{labels.notifyTenant}</span>
          <input
            type="checkbox"
            className="set-switch"
            checked={form.notifyTenantMessages}
            onChange={(e) => setForm((f) => ({ ...f, notifyTenantMessages: e.target.checked }))}
            disabled={busy}
            data-settings-notify-tenant
          />
        </label>
        <label className="set-row set-row-title cursor-pointer">
          <span className="set-well set-well-brand" aria-hidden>
            <Icon name="bell" size={18} />
          </span>
          <span className="set-row-label">{labels.notifyManager}</span>
          <input
            type="checkbox"
            className="set-switch"
            checked={form.notifyManagerMessages}
            onChange={(e) => setForm((f) => ({ ...f, notifyManagerMessages: e.target.checked }))}
            disabled={busy}
            data-settings-notify-manager
          />
        </label>
      </SettingsCard>

      {note && (
        <p role="status" className="set-status text-emerald-800">
          {note}
        </p>
      )}
      <ApiProblemNote problem={problem} className="set-status text-red-700" />

      {pending && (
        <div className="set-savebar" data-settings-savebar>
          <p className="set-savebar-text">{labels.unsaved}</p>
          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" onClick={cancel} disabled={busy}>
              {labels.cancel}
            </Button>
            <Button type="submit" loading={busy}>
              {labels.save}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
