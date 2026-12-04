import { Badge } from "@/components/pro/ui";
import { Icon } from "@/components/pro/icons";
import { SettingsCard, SettingsHead, SettingsRow, rowActionClass } from "@/components/gestion/settings/kit";
import { DemoAction } from "@/components/gestion/DemoAction";
import SaltEdgeConnect from "@/components/gestion/SaltEdgeConnect";
import SyncBank from "@/components/gestion/SyncBank";
import { getDatasetId, getDemo } from "@/lib/demo";
import { connectLabels, syncLabels } from "@/lib/banking/labels";
import { saltEdgeConfigured } from "@/lib/banking/saltedge";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { MORADA_URL } from "@/lib/constants";
import { signatureProvider, signatureProviderLabel } from "@/lib/signature/provider";
import Link from "next/link";

/**
 * Intégrations: the connections this workspace actually has. Only what is
 * wired appears here — an integration with no backend has no card.
 */
export default async function IntegrationsPage() {
  const { d } = await getI18n();
  const [{ BANK_ACCOUNTS }, datasetId] = await Promise.all([getDemo(), getDatasetId()]);
  const real = datasetId === "real";
  const configured = saltEdgeConfigured();
  const linked = BANK_ACCOUNTS;
  const signature = signatureProvider();

  const bankBadge =
    linked.length > 0 ? (
      <Badge className="bg-emerald-100 text-emerald-800">{d.integrations.connected}</Badge>
    ) : configured || !real ? (
      <Badge className="bg-sand-100 text-ink-soft">{d.integrations.notConnected}</Badge>
    ) : (
      <Badge className="bg-amber-100 text-amber-800">{d.banque.connectNotConfigured}</Badge>
    );

  return (
    <div className="max-w-3xl">
      <SettingsHead title={d.integrations.title} subtitle={d.integrations.subtitle} />

      {/* A real account opens the real consent journey; a sample cabinet opens the same journey on the fake bank when the credentials are there. */}
      <SettingsCard data-integration="bank">
        <SettingsRow
          icon="bank"
          strong
          label={d.integrations.saltName}
          hint={d.integrations.saltBody}
          action={bankBadge}
        />
        <SettingsRow
          icon={linked.length > 0 ? "check" : "plus"}
          tone={linked.length > 0 ? "ok" : "quiet"}
          strong
          wide
          label={linked.length > 0 ? fmt(d.integrations.saltAccounts, { n: linked.length }) : d.integrations.saltNone}
          action={
            <div className="flex flex-wrap items-start justify-end gap-2">
              {real || configured ? (
                <>
                  <SaltEdgeConnect label={d.banque.connectAccount} labels={connectLabels(d)} hint={real ? undefined : d.banque.connectDemo} />
                  {real && linked.length > 0 && <SyncBank label={d.banque.retrieve} labels={syncLabels(d)} />}
                </>
              ) : (
                <DemoAction label={d.banque.connectAccount} doneMessage={d.banque.connectDone} />
              )}
            </div>
          }
        />
      </SettingsCard>

      {/* The signature seam: which provider the deployment carries, and what the register does meanwhile. */}
      <SettingsCard data-integration="signature">
        <SettingsRow
          icon="contract"
          strong
          label={d.integrations.signatureName}
          hint={d.integrations.signatureBody}
          action={
            signature.configured ? (
              <Badge className="bg-emerald-100 text-emerald-800">{d.integrations.connected}</Badge>
            ) : (
              <Badge className="bg-sand-100 text-ink-soft">{d.integrations.notConnected}</Badge>
            )
          }
        />
        <SettingsRow
          icon={signature.configured ? "check" : "clock"}
          tone={signature.configured ? "ok" : "quiet"}
          strong
          wide
          label={signature.provider ? fmt(d.contrats.signatureOn, { provider: signatureProviderLabel(signature.provider) }) : d.integrations.signatureOffBody}
          action={
            <Link href="/app/contrats" className={rowActionClass()}>
              {d.contrats.registryTitle}
              <Icon name="chevron-right" size={13} />
            </Link>
          }
        />
      </SettingsCard>

      <SettingsCard title={d.integrations.ecosystemTitle} data-integration="ecosystem">
        <SettingsRow
          icon="home"
          strong
          label="Morada"
          hint={d.integrations.moradaBody}
          action={
            <a href={MORADA_URL} className={rowActionClass()}>
              {d.integrations.open}
              <Icon name="external" size={13} />
            </a>
          }
        />
      </SettingsCard>
    </div>
  );
}
