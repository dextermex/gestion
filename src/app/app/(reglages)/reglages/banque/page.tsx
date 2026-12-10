import Link from "next/link";
import { Badge } from "@/components/pro/ui";
import { Icon, type IconName } from "@/components/pro/icons";
import { SettingsCard, SettingsEmpty, SettingsHead, SettingsNote, SettingsRow, rowActionClass } from "@/components/gestion/settings/kit";
import { DemoAction } from "@/components/gestion/DemoAction";
import SaltEdgeConnect from "@/components/gestion/SaltEdgeConnect";
import SyncBank from "@/components/gestion/SyncBank";
import { getDatasetId, getDemo } from "@/lib/demo";
import { connectLabels, syncLabels } from "@/lib/banking/labels";
import { saltEdgeConfigured } from "@/lib/banking/saltedge";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { euros, formatDate } from "@/lib/types";

/**
 * Connexions bancaires: the accounts this workspace reads, or the way to
 * link the first one. The connection is read-only (accounts and operations,
 * never a payment) and the credentials are typed on the provider's own page;
 * the screen says so before the button, not after. The operations themselves
 * live in Banque: this section is the connection, not the ledger.
 */
export default async function BankConnectionsPage() {
  const { locale, d } = await getI18n();
  const [{ BANK_ACCOUNTS }, datasetId] = await Promise.all([getDemo(), getDatasetId()]);
  const real = datasetId === "real";
  const configured = saltEdgeConfigured();
  const h = d.settingsHub;
  const benefits: Array<{ icon: IconName; text: string }> = [
    { icon: "check", text: h.bankBenefit1 },
    { icon: "clock", text: h.bankBenefit2 },
    { icon: "lock", text: h.bankBenefit3 },
  ];
  const connect =
    real || configured ? (
      <SaltEdgeConnect label={d.banque.connectAccount} labels={connectLabels(d)} hint={real ? undefined : d.banque.connectDemo} />
    ) : (
      <DemoAction label={d.banque.connectAccount} doneMessage={d.banque.connectDone} />
    );

  return (
    <div className="max-w-3xl">
      <SettingsHead title={h.sections.bank} subtitle={h.bankSubtitle} />

      {BANK_ACCOUNTS.length === 0 ? (
        <SettingsEmpty icon="bank" title={h.bankEmptyTitle} body={h.bankEmptyBody} benefits={benefits} data-bank-empty>
          {connect}
          {real && !configured && <p className="max-w-md text-xs leading-relaxed text-amber-800">{d.banque.connectNotConfigured}</p>}
        </SettingsEmpty>
      ) : (
        <>
          <SettingsCard
            title={h.bankAccounts}
            action={
              <Link href="/app/banque" className={rowActionClass()}>
                {h.bankOpen}
                <Icon name="chevron-right" size={13} />
              </Link>
            }
            data-bank-accounts
          >
            {BANK_ACCOUNTS.map((b) => (
              <SettingsRow
                key={b.id}
                icon="bank"
                strong
                wide
                label={b.label}
                hint={
                  <>
                    <span className="tabular-nums">{b.iban}</span>
                    {b.consentExpiresAt && <> · {fmt(h.bankConsent, { date: formatDate(b.consentExpiresAt.slice(0, 10), locale) })}</>}
                  </>
                }
                action={
                  <div className="text-right">
                    <p className="text-sm font-semibold tabular-nums text-ink">{euros(b.balanceCents, locale)}</p>
                    <Badge className="mt-1 bg-emerald-100 text-emerald-800">{d.integrations.connected}</Badge>
                  </div>
                }
              />
            ))}
            <SettingsRow icon="plus" tone="quiet" strong wide label={h.bankAdd} hint={h.bankAddHint} action={connect} data-bank-add />
          </SettingsCard>
          {real && (
            <div className="mt-4">
              <SyncBank label={d.banque.retrieve} labels={syncLabels(d)} />
            </div>
          )}
          <div className="mt-5">
            <SettingsNote icon="lock">{h.bankReadOnly}</SettingsNote>
          </div>
        </>
      )}
    </div>
  );
}
