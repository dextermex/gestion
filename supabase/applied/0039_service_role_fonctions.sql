-- ===========================================================================
-- 0039 · Les droits du rôle de service sur ce que lisent et écrivent les
-- fonctions Edge `notify` et `leads`.
--
-- Prérequis : 0001 (schéma gestion ; le rôle de service y a déjà l'usage),
-- 0037 (gestion.lead_alerts) ; en production, les tables des notifications
-- (supabase/shared/migrations/20261002120000_notifications_mobile.sql).
--
-- Constat du 3 décembre 2026, en lecture seule sur le projet hébergé : le rôle
-- de service contourne les RLS, mais il lui faut tout de même le droit sur
-- chaque table. Dans le schéma gestion il n'a de droits que sur billing_status
-- (0036) et sur l'exécution des fonctions notify_*. Chaque lecture des deux
-- fonctions Edge reçoit donc un refus (42501, 403 côté PostgREST) :
--
--   - `notify`, appelée toutes les quinze minutes, ne lit aucun espace : elle
--     n'écrit aucune notification et n'envoie aucun push. La table
--     gestion.notifications est vide, les rappels de fin d'essai et de mise en
--     route promis à l'inscription ne partent pas ;
--   - `leads` ne peut pas prendre sa ligne dans gestion.lead_alerts : l'alerte
--     à l'équipe à la fin d'une inscription de bailleur n'est jamais partie.
--
-- Ce fichier donne au rôle de service ce que ces deux fonctions font, table par
-- table, et rien d'autre : lire ce que `notify` lit, écrire les notifications,
-- désactiver un appareil dont le jeton est mort, tenir les lignes de
-- lead_alerts. Aucun droit n'est donné à anon ni à authenticated, aucune
-- policy n'est créée, modifiée ou supprimée, aucune table n'est touchée dans
-- sa structure ni dans ses lignes, et rien de `public` n'est concerné.
--
-- Les tables des notifications n'existent pas dans la base rejouée en CI
-- (migrations partagées, appliquées à la main) : un droit n'est donné qu'à une
-- table qui existe, pour que ce fichier se rejoue partout.
--
-- Réversible (les mêmes listes) :
--   revoke select on gestion.<table> from service_role;
--   revoke insert, update on gestion.notifications from service_role;
--   revoke update on gestion.push_devices from service_role;
--   revoke insert, delete on gestion.lead_alerts from service_role;
-- ===========================================================================

do $$
declare
  t text;
begin
  -- 1. Ce que `notify` lit pour composer ses messages, et la ligne que `leads` relit.
  foreach t in array array[
    'units', 'properties', 'leases', 'lease_parties', 'contacts', 'conversations', 'tickets',
    'notice_records', 'legal_deadlines', 'insurance_policies', 'work_orders', 'bank_accounts',
    'bank_transactions', 'portal_invites', 'deposits',
    'notification_prefs', 'notifications', 'push_devices',
    -- rent_period_status est une vue security_invoker : elle lit ces deux
    -- tables avec les droits de qui l'interroge.
    'rent_period_status', 'rent_periods', 'payment_allocations',
    'lead_alerts'
  ]
  loop
    if to_regclass('gestion.' || t) is not null then
      execute format('grant select on gestion.%I to service_role', t);
    end if;
  end loop;

  -- 2. Ce que `notify` écrit : ses notifications (la ligne, puis pushed_at),
  --    et un appareil dont le jeton ne répond plus (disabled_at).
  if to_regclass('gestion.notifications') is not null then
    execute 'grant insert, update on gestion.notifications to service_role';
  end if;
  if to_regclass('gestion.push_devices') is not null then
    execute 'grant update on gestion.push_devices to service_role';
  end if;

  -- 3. Ce que `leads` écrit : sa ligne, prise avant l'envoi et rendue si
  --    l'envoi échoue.
  if to_regclass('gestion.lead_alerts') is not null then
    execute 'grant insert, delete on gestion.lead_alerts to service_role';
  end if;
end
$$;
