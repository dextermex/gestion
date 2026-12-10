import { Badge } from "@/components/pro/ui";
import type { IconName } from "@/components/pro/icons";
import { SettingsCard, SettingsEmpty, SettingsHead, SettingsRow } from "@/components/gestion/settings/kit";
import { getDemo, isSampleData } from "@/lib/demo";
import { formatDateTime } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { fmt } from "@/lib/i18n/config";
import { mailConfigured, mailFrom } from "@/lib/mail";

/**
 * E-mails envoyés: what the deployment can send, said plainly, and every
 * e-mail the workspace composed, sent or not. A sample cabinet plays a
 * configured one.
 */
export default async function EnvoisPage() {
  const { locale, d } = await getI18n();
  const { DELIVERIES, LESSOR } = await getDemo({ audit: true });
  const sample = await isSampleData();
  const mailOn = sample || mailConfigured();
  const deliveryKinds = d.reglages.deliveryKinds as Record<string, string>;
  const deliveryStatus = d.reglages.deliveryStatus as Record<string, string>;

  const symbols: Record<string, IconName> = { document: "documents", message: "messages", request: "tasks" };
  const tones: Record<string, string> = { sent: "bg-emerald-100 text-emerald-800", not_configured: "bg-sand-100 text-ink-soft", rejected: "bg-red-100 text-red-800", unreachable: "bg-amber-100 text-amber-800" };

  return (
    <div className="max-w-3xl">
      <SettingsHead title={d.settingsHub.sections.mail} subtitle={d.reglages.mailBody} />
      <SettingsCard>
        <SettingsRow
          icon={mailOn ? "check" : "alert"}
          tone={mailOn ? "ok" : "warn"}
          strong
          label={mailOn ? fmt(d.reglages.mailConfigured, { from: sample ? LESSOR.email : mailFrom() }) : d.reglages.mailNotConfigured}
          data-mail-configured={mailOn ? "yes" : "no"}
        />
      </SettingsCard>
      {DELIVERIES.length === 0 ? (
        <SettingsEmpty icon="mail" title={d.reglages.deliveriesNone} data-deliveries-empty />
      ) : (
        <SettingsCard title={d.reglages.deliveriesTitle} data-deliveries>
          {DELIVERIES.map((x) => (
            <SettingsRow
              key={x.id}
              icon={symbols[x.kind] ?? "mail"}
              strong
              label={x.subject}
              hint={`${deliveryKinds[x.kind] ?? x.kind} · ${fmt(d.reglages.deliveryTo, { email: x.recipientEmail })} · ${formatDateTime(x.at, locale)}`}
              action={<Badge className={tones[x.status] ?? "bg-sand-100 text-ink-soft"}>{deliveryStatus[x.status] ?? x.status}</Badge>}
              data-delivery={x.kind}
              data-delivery-status={x.status}
            />
          ))}
        </SettingsCard>
      )}
    </div>
  );
}
