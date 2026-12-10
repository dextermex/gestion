import { Badge } from "@/components/pro/ui";
import { SettingsCard, SettingsHead, SettingsNote, SettingsRow } from "@/components/gestion/settings/kit";
import { fmt } from "@/lib/i18n/config";
import { getDatasetId, getDemo } from "@/lib/demo";
import { authedClient, getSession } from "@/lib/supabase/server";
import { getIdentity } from "@/lib/workspace";
import { initials } from "@/lib/types";
import { getI18n } from "@/lib/i18n";
import { TEAM_EMAIL } from "@/lib/constants";

interface MemberRow {
  key: string;
  name: string;
  email: string;
  role: string;
  self: boolean;
}

/**
 * Utilisateurs & accès: who can open this workspace. Membership lives in
 * the shared Morada tables (crm_members), one identity across the whole
 * ecosystem, and this screen reads the rows RLS lets the caller see. Member
 * management is not built here yet: until it is, the team adds a member or
 * changes a role on request, and the screen says so with the address to
 * write to. No link leaves for a screen that does not exist.
 */
export default async function UtilisateursPage() {
  const { d } = await getI18n();
  const [demo, datasetId] = await Promise.all([getDemo(), getDatasetId()]);
  const real = datasetId === "real";

  let rows: MemberRow[] = [];
  if (real) {
    const session = await getSession();
    const identity = await getIdentity();
    if (session && identity?.active) {
      const { data, error } = await authedClient(session.accessToken)
        .from("crm_members")
        .select("user_id,display_name,email,role,status")
        .eq("agency_id", identity.active.id)
        .eq("status", "active")
        .order("created_at");
      if (error) console.error("members read failed:", error.code, error.message);
      rows = ((data as Array<Record<string, unknown>> | null) ?? []).map((m) => ({
        key: String(m.user_id),
        name: String(m.display_name ?? "") || String(m.email ?? ""),
        email: String(m.email ?? ""),
        role: String(m.role ?? ""),
        self: String(m.user_id) === session.userId,
      }));
      // RLS may only return the caller; the caller is always at least there.
      if (!rows.some((r) => r.self)) {
        rows.unshift({
          key: session.userId,
          name: identity.displayName,
          email: identity.email,
          role: identity.active.role,
          self: true,
        });
      }
    }
  } else {
    rows = [
      {
        key: "demo-manager",
        name: demo.ORG.managerName,
        email: demo.ORG.managerEmail,
        role: "owner",
        self: false,
      },
    ];
  }

  const h = d.settingsHub;
  const roles: Record<string, string> = { owner: h.roles.owner, admin: h.roles.admin, manager: h.roles.manager, agent: h.roles.agent, member: h.roles.member, viewer: h.roles.viewer };
  const [inviteBefore = "", inviteAfter = ""] = h.membersInvite.split("{email}");

  return (
    <div className="max-w-3xl">
      <SettingsHead title={h.sections.members} subtitle={d.utilisateurs.subtitle} />
      <SettingsCard title={fmt("{title} · {n}", { title: h.membersTitle, n: rows.length })} data-members>
        {rows.map((m) => (
          <SettingsRow
            key={m.key}
            strong
            lead={
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-100 text-sm font-bold text-brand-800" aria-hidden>
                {initials(m.name)}
              </span>
            }
            label={m.self ? `${m.name} ${d.utilisateurs.you}` : m.name}
            hint={m.email}
            action={<Badge className={m.role === "owner" ? "bg-brand-100 text-brand-800" : "bg-sand-100 text-ink-soft"}>{roles[m.role] ?? m.role}</Badge>}
            data-member-role={m.role}
          />
        ))}
      </SettingsCard>
      <div className="mt-5">
        <SettingsNote icon="team">
          {inviteBefore}
          <a href={`mailto:${TEAM_EMAIL}`}>{TEAM_EMAIL}</a>
          {inviteAfter}
        </SettingsNote>
      </div>
    </div>
  );
}
