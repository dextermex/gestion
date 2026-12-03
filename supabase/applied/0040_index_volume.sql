-- ===========================================================================
-- 0040 · Les index qu'un grand portefeuille demande.
--
-- Prérequis : 0001 à 0034 (les tables citées existent toutes dans le schéma
-- gestion). Aucune donnée n'est lue ni écrite, aucune table n'est modifiée
-- dans sa structure, aucune policy ni aucun droit ne change.
--
-- Constat du 3 décembre 2026, en lecture seule sur le projet hébergé : les
-- tables ci-dessous sont lues par l'application à travers une colonne qui n'a
-- pas d'index (la clé d'une table mère, ou l'espace et une date pour une
-- liste triée). Avec trente lots, la base parcourt la table entière et cela
-- ne se voit pas ; avec plusieurs centaines de lots et quelques années
-- d'opérations bancaires, de documents et de relevés, chaque écran paie ce
-- parcours. Les noms de colonnes ont été vérifiés sur la base hébergée.
--
-- Les tables sont petites aujourd'hui : la création est immédiate et le
-- verrou qu'elle pose ne dure pas. Sur une base devenue volumineuse, rejouer
-- chaque ligne avec `create index concurrently`, hors transaction.
--
-- Pour revenir en arrière : `drop index if exists gestion.<nom>` pour chacun.
-- ===========================================================================

-- Les lots d'un espace (le chargement lit par espace, pas seulement par bien).
create index if not exists units_org_idx on gestion.units (org_id) where archived_at is null;

-- Les opérations bancaires d'un espace, les plus récentes d'abord (la liste et sa pagination).
create index if not exists bank_tx_org_booked_idx on gestion.bank_transactions (org_id, booked_on desc);

-- Les paiements d'un espace par date de réception (l'historique, la fenêtre de lecture).
create index if not exists payments_org_received_idx on gestion.payments (org_id, received_on desc);

-- Le registre des documents d'un espace, les plus récents d'abord.
create index if not exists documents_org_created_idx on gestion.documents (org_id, created_at desc);

-- Les demandes d'un bail, d'un bien, d'un lot (la fiche lit les siennes).
create index if not exists tickets_lease_idx on gestion.tickets (lease_id) where lease_id is not null;
create index if not exists tickets_property_idx on gestion.tickets (property_id) where property_id is not null;
create index if not exists tickets_unit_idx on gestion.tickets (unit_id) where unit_id is not null;

-- Les ordres de travail d'une demande.
create index if not exists work_orders_ticket_idx on gestion.work_orders (ticket_id);

-- Les messages non lus d'une conversation (le compteur de la messagerie).
create index if not exists messages_unread_idx on gestion.messages (conversation_id) where read_at is null;

-- Les lignes d'un décompte de charges, les retenues d'une garantie, les photos d'un poste d'état des lieux.
create index if not exists charge_lines_period_idx on gestion.charge_lines (charge_period_id);
create index if not exists deposit_deductions_deposit_idx on gestion.deposit_deductions (deposit_id);
create index if not exists edl_media_item_idx on gestion.edl_media (item_id);

-- Les courriers recommandés et les étapes de relance d'un espace, par date.
create index if not exists registered_letters_org_created_idx on gestion.registered_letters (org_id, created_at desc);
create index if not exists arrears_actions_org_executed_idx on gestion.arrears_actions (org_id, executed_at desc);

-- Les relevés de compteurs d'un espace, par date.
create index if not exists meter_readings_org_read_idx on gestion.meter_readings (org_id, read_on desc);
