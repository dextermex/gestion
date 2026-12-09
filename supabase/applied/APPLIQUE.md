# Appliqué en production le 29 août 2026

Sur approbation explicite d'Alexandre (« I approve the supabase », « ship the
bank »), les fichiers 0001 à 0007 ont été appliqués au projet
lgmoocvumiuqjcqnrlej via l'outil de migration Supabase, dans l'ordre.

Empreinte de non-régression exécutée juste avant et juste après : chaque
ligne de `public` identique (comptes, listings, agences, membres, corps de
g_can = 60d98f80cccaa74f02b4afb1ebd6b859, 20 tables g_*, 69 policies,
structure et RLS inchangées). Nouveau : schéma gestion présent, 62 tables,
toutes sous RLS.

Exposition API : `alter role authenticator set pgrst.db_schemas = 'public,
graphql_public, gestion'` + reload PostgREST. Réversible par
`alter role authenticator reset pgrst.db_schemas`. L'équivalent cliquable vit
dans Supabase, Settings puis API, « Exposed schemas ».

Le repli complet reste 0099_rollback.sql (drop du seul schéma gestion).

## 0009 · 2026-08-29 · security_invoker sur la vue de statut

En branchant les écritures réelles, l'audit a montré que
`gestion.rent_period_status` s'exécutait avec les droits de son
propriétaire : tout utilisateur authentifié pouvait lire les échéances de
tous les espaces via l'API. `0009_rent_period_status_security_invoker.sql`
(migration `gestion_rent_period_status_security_invoker`) force la vue à
s'exécuter avec les droits de l'appelant (RLS des tables sous-jacentes) et
retire les droits d'écriture sans objet. Vérifié après application :
`reloptions = {security_invoker=true}`. Aucun objet de `public` touché.

## 0010 · 2026-08-29 · gestion.insurance_policies

La section Gestion locative > Assurances demandée pour la structure de
référence exige un vrai registre : `0010_insurance_policies.sql`
(migration `gestion_insurance_policies`) crée la table, ses index et ses
quatre politiques RLS sur le motif gestion.can existant. Additive, aucune
table existante touchée ; réversible par un drop de la seule table.

## 0011 · 2026-09-15 · chambres des lots et bucket média

La refonte de Patrimoine a besoin de deux choses que la base n'avait pas.
`gestion.units.bedrooms` (int, nullable) porte le nombre de chambres, que
`rooms` ne distinguait pas des pièces. Et le bucket privé `gestion-media`
stocke enfin les photos de biens : `gestion.properties.photo_url` existait
depuis 0003 sans aucun stockage derrière.

Le bucket est le septième du projet ; les six de Morada
(discovery-videos, discovery-thumbnails, documents, customer-documents,
listing-images, discovery-audio) ne sont pas touchés. Les quatre policies
ajoutées sur `storage.objects` sont PERMISSIVE et filtrées sur
`bucket_id = 'gestion-media'` : elles n'élargissent ni ne restreignent
l'accès aux autres buckets. Les quatorze policies existantes sont
inchangées (empreinte `bea6afc57e674006c12d00b38dc3f0cd`), et
`public.g_can` reste sur `60d98f80cccaa74f02b4afb1ebd6b859`.

Le chemin d'un objet est `<org_id>/<property_id>/<uuid>.<ext>` : la RLS lit
l'espace sur le premier segment via `gestion.media_org(text)`, qui renvoie
NULL si ce segment n'est pas un uuid. Bricoler une URL ne donne donc jamais
accès au bucket d'un autre cabinet. Vérifié après application : 7 buckets,
18 policies sur storage.objects, colonne `bedrooms` présente.

## 0014 · 2026-09-19 · un dossier et un bail par lot

Le cycle de vie d'un lot (libre, brouillon, location active, départ,
historique, libre) reposait sur l'application seule : deux brouillons sur le
même lot existaient déjà en production. `0014_one_lease_per_lot.sql`
(migration `gestion_one_lease_per_lot`) ajoute la fonction
`gestion.enforce_one_lease_per_lot()` (security definer, search_path vide) et
le déclencheur `leases_one_per_lot` sur `gestion.leases`, avant insertion et
avant tout changement de `status` ou de `unit_id`, sous un verrou consultatif
par lot : au plus un brouillon par lot, au plus un bail en cours par lot,
aucun brouillon sur un lot loué. Les refus portent le code 23505 et un
message stable que l'application traduit.

Les lignes existantes ne sont pas touchées : les deux brouillons du lot
« Maison » restent modifiables et se retirent depuis la fiche du bien.
Vérifié après application dans une transaction annulée : second bail actif
refusé, brouillon sur lot loué refusé, troisième brouillon refusé, mise à
jour d'un brouillon existant acceptée. `public.g_can` toujours sur
`60d98f80cccaa74f02b4afb1ebd6b859`, 3 baux, aucun objet de `public` touché.
Réversible : drop du déclencheur puis de la fonction.

## 0015 · 2026-09-19 · le portail locataire

`0015_tenant_portal.sql` (migrations `gestion_tenant_portal` puis
`gestion_invite_preview_public`) complète 0006 pour que l'espace locataire
lise le vrai dossier et que l'invitation soit réelle. Tout est additif :
colonnes `lease_id`, `revoked_at`, `sent_at`, `delivery` sur
`gestion.portal_invites` ; prédicats `portal_tenant_live_lease`,
`portal_tenant_property`, `portal_tenant_ticket`, `media_segment` ; policies
de lecture `*_portal` sur `deposits`, `edl_sessions`, `insurance_policies`,
`payment_allocations`, `documents`, `conversations`, `messages` et d'écriture
sur `tickets` (bail en cours, `source = tenant`), `documents` (photo d'une
demande), `conversations`, `messages` (au nom du compte) ; policies de
stockage sur `gestion-media` (photo du bien en lecture, dossier
`<org>/tickets/<bail>/` en lecture et dépôt) ; `my_home()` recréée avec les
colonnes de « Mon bail », `my_lease_parties()`, `my_managers()` ;
`portal_invite_lease`, `portal_invite_delivered`, `portal_revoke`,
`portal_invite_preview`, `portal_accept` (verrou de ligne, idempotente pour
le même compte, adresse du compte vérifiée). Le rôle `anon` ne reçoit aucun
droit sur le schéma `gestion` : `public.gestion_invite_preview` relaie la
prévisualisation, comme `public.gestion_onboard` relaie l'ouverture d'un
espace.

Vérifié après application : `public.g_can` toujours sur
`60d98f80cccaa74f02b4afb1ebd6b859`, prévisualisation anonyme d'un jeton
inconnu = `{state: unknown}`, policies et fonctions présentes, aucune ligne
existante modifiée. Réversible : voir l'en-tête du fichier.

## 0016 · 2026-09-21 · la photo d'un lot

`0016_unit_photo.sql` (migration `gestion_unit_photo`) ajoute la colonne
nullable `gestion.units.photo_url` (chemin dans `gestion-media`, dossier du
bien, mêmes policies de stockage) et recrée `gestion.my_home()` à signature
identique pour préférer la photo du lot à celle du bien. Additif ; aucune
ligne modifiée. Vérifié après application : colonne présente, fonction
recréée, `public.g_can` toujours sur `60d98f80cccaa74f02b4afb1ebd6b859`.
Réversible : drop de la colonne, puis `my_home()` telle qu'en 0015.

## 0017 · 2026-09-21 · l'invitation d'un bail, et « est-il locataire ? »

`0017_portal_invite_scope.sql` (migration `gestion_portal_invite_scope`)
corrige deux points relevés en relecture du portail. `portal_invite_lease`
est recréée à signature identique : un nouvel envoi ne révoque plus que
l'invitation ouverte du même bail (ou une ancienne ligne sans bail), plus
celles des autres baux de la même personne. `gestion.is_tenant()` est
ajoutée (security definer, `authenticated` seulement) : vrai si le compte
courant est partie tenant ou colocataire d'au moins un bail, le prédicat de
`my_home()` sans en assembler les lignes ; la mise en page de l'espace de
gestion la demande à chaque requête à la place de `my_home()`. Additif ;
aucune ligne modifiée, aucune invitation ouverte au moment de l'application.
Vérifié après application : clause de révocation présente, `is_tenant()`
exécutable par `authenticated` seulement et d'accord avec `my_home()` pour
les quatre comptes en base (deux locataires : vrai, 1 logement ; deux
gestionnaires : faux, 0), `public.g_can` toujours sur
`60d98f80cccaa74f02b4afb1ebd6b859`. Réversible : `portal_invite_lease`
telle qu'en 0015, drop de `is_tenant()`.

## 0018 · 2026-09-21 · droits d'exécution explicites sur les fonctions

`0018_function_grants.sql` (migration `gestion_function_grants`) vient de la
première exécution de l'audit de sécurité de la base
(`e2e/db/rls-audit.sql`) sur le schéma complet rejoué localement : huit
fonctions du schéma gestion créées sans clause de droits gardaient le droit
d'exécution par défaut de PUBLIC (`can`, `member_orgs`, `role_extra_defaults`,
`portal_tenant_lease`, `portal_owner_property`, `portal_owner_lease`,
`media_org`, `media_segment`). Le rôle anon n'a pas d'USAGE sur le schéma,
rien n'était donc accessible ; la garantie ne reposait que sur ce seul verrou.
Même geste qu'en 0015 : révocation de PUBLIC et d'anon, droit explicite à
`authenticated` pour les sept fonctions que les policies (tables et stockage)
évaluent au nom de l'utilisateur connecté ; `role_extra_defaults`, appelée
seulement depuis `can()` (security definer), reste au propriétaire. Aucune
signature, aucun corps, aucune ligne modifiés. Vérifié après application :
aucune fonction de gestion exécutable par anon, vingt exécutables par
`authenticated` ; en se faisant passer pour un compte gestionnaire, 7 biens,
6 baux, 11 lignes de `rent_period_status`, 2 objets `gestion-media` visibles
et `can(org, 'properties.read')` vrai ; pour un compte locataire, 1 logement
dans `my_home()`, `is_tenant()` vrai, 1 objet `gestion-media` visible ;
`public.g_can` toujours sur `60d98f80cccaa74f02b4afb1ebd6b859`. Réversible :
`grant execute on function ... to public` pour chacune.

## 0019 · 2026-09-23 · une conversation par bail, les demandes y prennent place

`0019_conversation_par_bail.sql` (migration `gestion_conversation_par_bail`),
appliquée le 2026-09-23 avec l'accord explicite du propriétaire, après validation
par CI (schéma complet rejoué localement, audit RLS, suite de bout en bout). État
avant : deux demandes de locataire (« Lavabo » sur un bail, « Heitzung » sur un
autre), aucun message, une conversation de bail vide ouverte la veille depuis le
nouvel écran (son premier message avait échoué faute de colonne), aucun fil de
demande, aucun doublon. Ce qu'elle a fait : colonne `messages.ticket_id` (uuid,
nullable, référence `tickets`, mise à null à la suppression), index
`messages_ticket_idx`, index unique `conversations_lease_one` (un fil par bail),
les quatre policies du portail réécrites (lecture du fil de tout bail du
locataire, ouverture en son nom, messages en son nom, ancrage de son seul
ticket), une conversation créée pour le bail de « Lavabo », une ancre par
demande à la date de sa création, marquée lue, dans le fil de son bail
(« Heitzung » dans la conversation déjà ouverte). Rien d'autre modifié : tickets,
ordres de travail et baux intacts.

Vérifié après application : colonne, contrainte et index présents ; les quatre
policies avec leur nouvelle définition ; RLS active avec au moins une policy sur
chaque table du schéma ; chaque fonction definer avec `search_path` fixé ; aucune
fonction exécutable par anon ; `public.g_can` toujours sur
`60d98f80cccaa74f02b4afb1ebd6b859` ; une conversation par bail, une ancre par
demande. Puis le parcours complet joué sous les policies de production, dans une
transaction annulée à la fin, avec le compte gestionnaire de l'espace
« guillaume » et le compte locataire du bail concerné : message du gestionnaire
lu par le locataire, réponse, demande ancrée dans la même conversation (toujours
une seule pour le bail), réponse du gestionnaire lue, statut « en cours » lu par
le locataire, deuxième demande, ordre de travail, première demande résolue, même
chronologie des deux côtés (six messages distincts, une ancre par demande) ; le
gestionnaire d'un autre espace ne lit rien et ses écritures sont refusées
(42501, zéro ligne mise à jour) ; un autre locataire du même espace ne lit rien
et ses écritures, y compris l'ancrage d'un ticket étranger, sont refusées ; le
locataire ne peut ni écrire au nom du gestionnaire, ni ouvrir une deuxième
conversation sur son bail (23505), ni une conversation sur un autre bail ; après
la fin du bail (simulée dans la même transaction) il lit encore tout, peut
encore écrire, et ne peut plus ouvrir de demande. Après annulation : deux
messages, deux conversations, deux demandes, aucun ordre de travail, bail
actif, aucune ligne de test. Réversible : drop de la colonne et des index,
policies telles qu'en 0015.

## 0020 · 2026-09-25 · factures, pièces téléversées, lecture bornée

`0020_factures_documents_lecture.sql` (migration `gestion_factures_documents_lecture`,
version 20260925161357), appliquée le 2026-09-25 avec l'accord explicite du
propriétaire, après validation par CI (schéma complet rejoué localement, audit RLS,
suite de bout en bout, exécution 38 verte sur le commit f3729c1).

Audit avant application : projet ACTIVE_HEALTHY, PostgreSQL 17.6 ; journal des
migrations arrêté à `gestion_conversation_par_bail` ; `gestion.bills`,
`gestion.conversation_heads` et `gestion.edl_session_counts` absentes ; bucket
`gestion-media` privé, 10 Mo, quatre types d'image (exactement l'état que note le
repli en tête du fichier) ; toutes les colonnes lues par les vues présentes
(`messages` : conversation_id, sender_kind, sender_contact_id, sender_user_id, body,
sent_at, read_at, ticket_id ; `edl_items.session_id` ; `edl_media.item_id`) ;
`gestion.can(uuid,text)` présente ; 63 tables gestion, toutes sous RLS avec policy,
245 policies, 23 fonctions ; `public` : 59 tables, 141 policies, 20 tables g_*,
`public.g_can` sur `60d98f80cccaa74f02b4afb1ebd6b859` ; contrainte de classe de
`gestion.documents` acceptant les quinze classes que l'application écrit ; aucune
dérive entre production et les fichiers du dépôt.

Ce qu'elle a fait : bucket porté à 25 Mo et huit types (les quatre images, PDF,
CSV, xls, xlsx), policies de stockage intactes (six sur gestion-media, vingt au
total, deux objets présents) ; table `gestion.bills` (cinq index dont la clé, cinq
contraintes check, quatre clés étrangères vers contacts, properties, units et
documents), RLS active, quatre policies `bills_select/insert/update/delete` sur
`gestion.can(org_id, 'gestion.finance.view')` et `'gestion.finance.edit'`, droits
select/insert/update/delete à `authenticated` ; vues `conversation_heads` et
`edl_session_counts` en `security_invoker = true`, select à `authenticated`.
Aucune ligne écrite, aucune table existante modifiée, rien dans `public`.

Vérifié après application : `g_can` inchangée ; 64 tables gestion, toutes sous RLS
avec au moins une policy, 249 policies, 23 fonctions ; `public` strictement
identique (59 tables, 141 policies, 20 tables g_*) ; `anon` sans usage du schéma,
sans droit de table, sans fonction exécutable ; chaque definer avec `search_path`
fixé ; conseillers de sécurité Supabase sans remarque sur les nouveaux objets ni
sur le schéma gestion (les avertissements existants portent sur `public`). Un
point corrigé dans la foulée : les privilèges par défaut du schéma
(`authenticated=arwd` sur toute relation nouvelle) avaient posé insert/update/delete
sur les deux vues à leur création, et `edl_session_counts`, vue simple, était
modifiable ; `0021_vues_lecture_seule.sql` (migration `gestion_vues_lecture_seule`,
version 20260925161948) les retire, même hygiène que 0009 pour
`rent_period_status`. Après 0021 : select seul pour `authenticated` sur les trois
vues, droits de `bills` inchangés.

Parcours joué sous les policies de production, dans une transaction annulée à la
fin (aucune ligne conservée, `gestion.bills` à zéro ligne après) : le gestionnaire
de l'espace « guillaume » lit ses deux têtes de conversation (les deux avec leur
dernier message, zéro non-lu), ses deux états des lieux et 11 lignes de
`rent_period_status`, rien d'un autre espace ; il écrit une facture sur son lot, la
relit, la marque payée ; une facture pour un autre espace est refusée (42501), un
montant nul aussi (23514) ; le gestionnaire de l'autre espace ne voit pas cette
facture, ne lit aucune tête ni aucun décompte d'inventaire de « guillaume », ses
update et delete touchent zéro ligne ; le compte locataire de l'espace ne voit
aucune facture, lit la seule tête de son propre fil et aucun inventaire, son insert
est refusé (42501) ; `anon` est refusé sur la table comme sur les vues (42501) ;
après 0021, une écriture à travers `edl_session_counts` est refusée (42501).

Côté application : le déploiement de production Vercel (`app.morada.lu`, projet
morada-gestion) est READY sur le commit f3729c1 de la branche, celui que CI a
validé, et lit désormais les deux vues et la table. Le domaine et les journaux
d'exécution Vercel ne sont pas joignables depuis l'environnement de la session
(proxy sortant, jeton sans droit de lecture des logs) : le parcours applicatif est
couvert par la suite de bout en bout de CI sur le même schéma et par le parcours
SQL ci-dessus. Réversible : les deux `grant` notés en tête de 0021, puis le repli
noté en tête de 0020 (drop des deux vues et de la table, bucket ramené à 10 Mo et
aux quatre images).

## 0022 · 2026-11-19 · la trace papier (appliquée, voir la fin du fichier)

`0022_trace_papier.sql` n'est pas appliquée en production : elle attend une
approbation explicite. Elle est rejouée sur la base jetable de CI par
`e2e/db/prepare.mjs`, où `paper.spec.ts` et l'audit RLS la vérifient. Tout est
additif : trois tables (`gestion.workspace_settings`, `gestion.template_validations`,
`gestion.generated_documents`, chacune sous RLS sur le motif gestion.can existant),
une colonne (`registered_letters.content`, jsonb), deux fonctions portail
(`gestion.my_payment_instructions()`, definer, search_path fixé, et
`gestion.portal_document_readable(text)`, aux droits de l'appelant ; exécution réservée à
`authenticated` pour les deux), une fonction de journal (`gestion.audit_row()`) et ses déclencheurs
sur les tables à effet juridique (alimentent `gestion.audit_log`, table de 0002),
un index sur `documents.storage_path`, et une seule policy existante recréée :
`gestion_media_portal_select` sur `storage.objects` (0015), qui lit en plus l'objet
`<org>/documents/<uuid>.<ext>` d'une ligne de `gestion.documents` que les policies
de l'appelant lui laissent lire (test porté par `portal_document_readable`, le chemin
passé en argument). Aucune table existante supprimée, renommée ni
réécrite ; rien dans `public` ; `g_can` non touchée. Le repli est noté en tête du
fichier. Avant application : ré-auditer la production (dérive de schéma, 64 tables,
policies, `g_can` à 60d98f80cccaa74f02b4afb1ebd6b859), appliquer, vérifier RLS et
grants des nouveaux objets, puis rejouer les parcours sous les policies de production
dans une transaction annulée, comme pour 0020.

## 0023 · 2026-11-19 · les envois (appliquée, voir la fin du fichier)

`0023_envois.sql` n'est pas appliquée en production : elle attend une approbation
explicite, après 0022 dont elle dépend (`workspace_settings`). Elle est rejouée sur la
base jetable de CI, où `envois.spec.ts` et l'audit RLS la vérifient. Tout est additif :
deux colonnes sur `gestion.workspace_settings` (`notify_tenant_messages`,
`notify_manager_messages`, vraies par défaut), une table `gestion.deliveries` (journal
des e-mails composés, sous RLS sur le motif gestion.can : lecture `documents.view`,
insertion `documents.edit`, ni mise à jour ni suppression), et deux fonctions portail
definer à `search_path` fixé, exécution réservée à `authenticated` :
`gestion.portal_notification_target(uuid)` (l'adresse du bureau et ses deux préférences,
pour un bail dont l'appelant est locataire) et `gestion.portal_record_delivery(...)` (la
ligne du journal qu'un locataire laisse sur son propre bail, genre et statut contrôlés).
Aucune table existante supprimée, renommée ni réécrite ; rien dans `public` ; `g_can`
non touchée. Le repli est noté en tête du fichier. Côté serveur, l'envoi réel demande
`RESEND_API_KEY` et `MORADA_MAIL_FROM` dans les variables d'environnement Vercel
(aucune des deux n'est posée en production à ce jour) ; sans elles, chaque e-mail est
composé et consigné avec le statut « non configuré », et Réglages le dit.

## 0025 · 2026-11-19 · la lecture des pièces (appliquée, voir la fin du fichier)

`0025_documents_lecture.sql` n'est pas appliquée en production : elle attend une
approbation explicite. Elle est rejouée sur la base jetable de CI, où l'audit RLS la
vérifie. Tout est additif : six colonnes facultatives sur `gestion.documents`
(`document_date`, `amount_cents`, `summary`, `parties`, `reference`, `recognised_at`),
où l'application rangera ce que la lecture d'une pièce a relevé et que la personne a
confirmé à l'ajout. Aucune policy ne change, aucune valeur n'est écrite ; le code qui
remplit ces colonnes attend l'application (le dialogue d'ajout montre déjà les points
clés relevés, sans les conserver). Aucune table existante supprimée, renommée ni
réécrite ; rien dans `public` ; `g_can` non touchée. Le repli est noté en tête du
fichier. Côté serveur, la lecture elle-même demande `ANTHROPIC_API_KEY` dans les
variables d'environnement Vercel (non posée en production à ce jour) ; sans elle, le
dialogue d'ajout fonctionne sans proposition.

## 0026 · 2026-11-19 · un parking comme bien (appliquée, voir la fin du fichier)

`0026_properties_parking.sql` n'est pas appliquée en production : elle attend une
approbation explicite. Elle est rejouée sur la base jetable de CI, où l'audit RLS la
vérifie. Elle recrée la contrainte `properties_type_check` de `gestion.properties` avec la
valeur `parking` en plus (un emplacement, un box ou un garage loué seul, que l'assistant
« Nouveau bien » propose désormais comme catégorie, avec un lot de genre parking que
`gestion.units` accepte depuis 0003). Aucune ligne existante touchée, aucune policy
modifiée ; rien dans `public` ; `g_can` non touchée. Tant qu'elle n'est pas appliquée,
`POST /api/biens/create` répond 503 `schema_outdated` pour ce type, jamais une erreur de
saisie. Le repli est noté en tête du fichier.

## 0027 · 2026-11-19 · la signature électronique (appliquée, voir la fin du fichier)

`0027_signatures.sql` n'est pas appliquée en production : elle attend une approbation
explicite, après 0022 dont elle dépend (`gestion.audit_row()`, et les contrats produits
qu'un envoi fait signer). Elle est rejouée sur la base jetable de CI, où l'audit RLS la
vérifie. Tout est additif : trois tables sous RLS sur le motif gestion.can existant.
`gestion.signature_envelopes` (un envoi en signature chez Youtrust, ex-Yousign : lecture
`leases.view`, insertion et mise à jour `leases.edit`, aucune suppression ; un seul envoi
vivant par bail, garanti par un index unique partiel) ; `gestion.signature_signers` (les
signataires d'un envoi, rattachés par une clé étrangère composite à un envoi du même
espace ; mêmes droits ; téléphone au format international vérifié par la base) ;
`gestion.usage_charges` (les prestations facturées à l'usage, en centimes avec le coût du
prestataire : lecture `finance.view`, insertion `leases.edit`, ni mise à jour ni
suppression). Les deux premières sont journalisées par `gestion.audit_row()`. Aucune
fonction `security definer`, rien d'ouvert à `anon` : pas de webhook, l'état d'un envoi se
relit chez le prestataire sous la session de qui ouvre la page. Aucune table existante
supprimée, renommée ni réécrite ; rien dans `public` ; `g_can` non touchée. Le repli est
noté en tête du fichier. Vérifiée en local sur Postgres 16 avec des objets de substitution
(insertion pour un autre espace refusée, second envoi vivant refusé, signataire rattaché à
l'envoi d'un autre espace refusé, registre d'usage non modifiable, journal alimenté).
Côté serveur, l'envoi réel demande `YOUSIGN_API_KEY` dans les variables d'environnement
Vercel, et `YOUSIGN_ENV=production` pour sortir de l'environnement de test. Tant que 0027
n'est pas appliquée, Modèles & contrats n'offre aucun envoi, même avec la clé posée, et
dit que la base n'est pas encore prête.

## 0028 · 2026-11-19 · les parties au contrat de bail (appliquée, voir la fin du fichier)

`0028_parties_au_contrat.sql` n'est pas appliquée en production : elle attend une
approbation explicite, après 0022 dont elle dépend (`gestion.workspace_settings`). Elle
est rejouée sur la base jetable de CI, où `paper.spec.ts` et l'audit RLS la vérifient.
Tout est additif : des colonnes facultatives, sans réécriture de ligne. Sur
`gestion.contacts` : `civility` (m, f, x), `birth_date`, `birth_place`, `legal_form`
(liste fermée des formes luxembourgeoises, `other` pour n'en imprimer aucune),
`representative_name`, `representative_role`. Sur `gestion.workspace_settings` :
`lessor_kind` (personne ou société), `lessor_civility`, `lessor_birth_date`,
`lessor_birth_place`, `lessor_nationality`, `lessor_legal_form`, `lessor_rcs_number`,
`signatory_role`, vides par défaut. Aucune policy modifiée : les colonnes suivent celles
de leur table. Aucune table existante supprimée, renommée ni réécrite ; rien dans
`public` ; `g_can` non touchée. Le repli est noté en tête du fichier. Vérifiée en local
sur Postgres 16 avec des objets de substitution (lignes existantes intactes, valeurs par
défaut vides, chaque valeur hors liste refusée par sa contrainte). Tant qu'elle n'est pas
appliquée, l'éditeur « Identité au contrat » ne s'affiche pas, Réglages enregistre le
reste sans l'identité au contrat et le dit, et le contrat d'habitation n'est pas produit
(la réponse nomme les champs qui manquent).

## 0029 · 2026-11-19 · la date de passage lue par le locataire (appliquée, voir la fin du fichier)

`0029_portail_visites.sql` n'est pas appliquée en production : elle attend une
approbation explicite. Elle ajoute une seule fonction, `gestion.my_visits()` (security
definer, `search_path` fixé, exécutable par `authenticated` seulement), qui rend au
locataire connecté, pour les demandes posées sur ses propres baux, le statut de l'ordre
de travail, sa date planifiée et le nom de l'intervenant. Aucune table ni policy
modifiée : `gestion.work_orders` reste fermée au portail (montant, lien magique,
créneaux proposés et photos de fin de chantier ne sortent pas). Rien dans `public` ;
`g_can` non touchée. Le repli est noté en tête du fichier. Tant qu'elle n'est pas
appliquée, l'espace locataire fonctionne sans elle : le suivi d'une demande et la
rubrique « À venir » n'affichent simplement aucune date de passage.

Revue du 10 nov. 2026, sur une base PostgreSQL 16 locale où tout le schéma de test
(`e2e/supabase/migrations`, 0029 comprise) a été rejoué, avec des substituts pour les
rôles, `auth` et `storage` de la plateforme. Elle reste NON appliquée en production.

- L'audit `e2e/db/rls-audit.sql` passe avec la fonction en place.
- Deux locataires de deux baux : chacun ne lit que l'ordre daté et non refusé de sa
  propre demande. Un ordre refusé, un ordre sans date, l'ordre d'un autre locataire et
  l'ordre d'une demande sans bail ne sortent pas. Un compte sans bail lit zéro ligne.
- `anon` n'a ni l'usage du schéma ni l'exécution ; le locataire lit toujours zéro ligne
  de `gestion.work_orders` et de la fiche de l'intervenant en direct.
- Quatre colonnes rendues, pas une de plus. Le nom rendu est la raison sociale de
  l'intervenant, à défaut son nom affiché, à défaut rien.
- Le repli (`drop function if exists gestion.my_visits()`) s'exécute sans dépendance.
- À savoir : `gestion.work_orders` n'a pas d'index sur `ticket_id`. Sans effet aux
  volumes actuels ; à ajouter le jour où la table grossit. Non vérifié ici : la version
  de PostgreSQL du projet hébergé et son comportement sous charge.

## 0024 · 2026-09-28 · crédits immobiliers et projets d'achat

`0024_investment_workspace.sql` (migration `0024_investment_workspace`, version
20260928003631), appliquée le 2026-09-28 avec l'accord explicite du propriétaire,
après validation par CI sur le commit fd6e932 de la PR #6 (base à jour, schéma
complet rejoué localement, audit RLS, suite de bout en bout et parcours
d'inscription au vert). Le texte appliqué est identique octet pour octet au
fichier de ce commit ; seul l'en-tête commenté a été ajouté depuis.

Audit avant application : projet ACTIVE_HEALTHY, PostgreSQL 17.6 ; 64 tables dans
`gestion` ; `gestion.investment_loans`, `gestion.acquisition_projects` et
`gestion.investment_touch_updated_at()` absentes ; dépendances présentes
(`public.agencies`, `gestion.properties`, `gestion.units`, `gestion.can`).

Tout est additif : deux tables sous RLS sur le motif gestion.can (lecture
`gestion.finance.view`, insertion et mise à jour `gestion.finance.edit`), un index
`org_id` sur chacune, les contraintes d'étape et de statut de financement, un
déclencheur `updated_at` par table. Aucune table existante supprimée, renommée ni
réécrite ; rien dans `public` ; `g_can` non touchée.

Vérifié après application : 66 tables dans `gestion` ; RLS active sur les deux
tables ; six policies, toutes pour `authenticated`, conformes au fichier ; droits
`authenticated` limités à SELECT, INSERT, UPDATE, aucun droit pour `anon` ni
suppression ; les deux déclencheurs actifs ; la fonction du déclencheur à
`search_path` fixé, sans security definer, non exécutable par `anon` ni
`authenticated` ; tables vides. Conseiller de sécurité : aucun des 120 constats ne
porte sur les nouveaux objets. Conseiller de performance : quatre notes INFO,
attendues (index `org_id` encore inutilisés sur des tables vides ; `property_id` et
`unit_id` sans index couvrant, comme les 155 autres clés étrangères signalées).

Le repli ciblé est noté en tête du fichier et dans `0099_rollback.sql`.

## Backend partagé (schéma + Edge Functions) · 2026-11-19 · consolidé dans `supabase/shared/`

Décision du propriétaire (2026-11-19) : le backend du schéma `gestion` et les
Edge Functions, jusqu'ici tenus dans `dextermex/morada-mobile-app`, ont **ce dépôt
pour source de vérité**. Ils sont rapatriés dans `supabase/shared/` (voir son
README). Ils ne sont **pas** dans le jeu numéroté `supabase/applied/NNNN_*.sql` que
la CI rejoue : horodatés, dépendants de `vault`/`pg_cron`/`pg_net`, ils ont été
appliqués à la main sur le projet hébergé, instruction par instruction.

- `20261002120000_notifications_mobile.sql` — appliquée 2026-10-02 (hébergé).
- `20261010120000_referrals_mobile.sql` — datée 2026-10-10 (état prod à confirmer).
- `20261011120000_security_tenant_isolation.sql` — appliquée 2026-10-11 (hébergé) :
  le correctif d'isolation inter-locataires de l'audit du 11 oct. **Déjà en
  production** ; l'audit mené dans ce dépôt l'avait re-dérivé en doublon (ne pas
  ré-appliquer).
- `20261119120000_billing_status.sql` — **NON appliquée** ; à finir de câbler côté
  web (webhook Stripe en écriture, porte de facturation en lecture).

Edge Functions : `bank`, `notify`, `revenuecat`, `scan-receipt` (déployées par
`supabase functions deploy`). Rien dans `supabase/applied/` ni dans `public` n'est
modifié par ce rapatriement ; `g_can` reste intouchée. L'app mobile doit ensuite
retirer son `supabase/` et rester un pur client.

## Remise à niveau du 19 novembre 2026 · 0022, 0023, 0025 à 0029, puis 0030

Sur mandat écrit d'Alexandre du 19 novembre 2026 (« proceed with the necessary
code changes, database migrations, and fixes »), après l'audit du même jour.
Morada Gestion n'a pas encore de client : seules des données de test vivent
dans le schéma `gestion`.

Sauvegarde prise avant toute écriture : schéma `gestion_backup_20261119` dans
la base hébergée, soit les 72 tables de `gestion` copiées ligne pour ligne et
une table `_ddl` de 742 définitions (fonctions, policies de `gestion` et de
`storage.objects`, déclencheurs, vues, contraintes, registre des migrations).
Aucun droit pour `anon` ni `authenticated`, RLS active sans policy. À
supprimer (`drop schema gestion_backup_20261119 cascade`) une fois la remise
à niveau acceptée.

Appliquées dans cet ordre par l'outil de migration Supabase, chacune dans sa
transaction : `gestion_0022_trace_papier`, `gestion_0023_envois`,
`gestion_0025_documents_lecture`, `gestion_0026_properties_parking`,
`gestion_0027_signatures`, `gestion_0028_parties_au_contrat`,
`gestion_0029_portail_visites`, `gestion_0030_integrite`.

Deux fichiers ont été corrigés avant application (le texte de ce dépôt est
celui qui a été appliqué) :

- 0022 : `gestion.portal_document_readable(path)` exige désormais que la
  ligne soit celle d'un bail dont l'appelant est locataire et que le chemin
  soit dans le dossier de l'espace qui porte la ligne.
- 0023 : `gestion.portal_record_delivery` consigne le destinataire que
  l'espace désigne (`portal_notification_target`), plus celui que l'appelant
  annonce.

0030 (`0030_integrite.sql`) fait tenir dans la base ce qui ne tenait que par
l'application : le jour civil luxembourgeois (`gestion.today()`, vue
`rent_period_status`), l'appartenance d'une ligne fille à l'espace de sa
ligne mère (92 gardes posés par `gestion.install_org_guards()`, à rappeler
après toute migration qui crée une clé étrangère entre deux tables portant
`org_id`), le lien fiche / compte réservé à l'acceptation d'une invitation,
l'heure et le rattachement de ce qu'un locataire écrit, l'horloge des
conversations, l'archivage d'un bien avec ses lots, l'intangibilité de ce
qui est scellé, le journal étendu à cinq tables et les droits du dossier
`documents` du bucket. Sa section 2 reprend, sans rien changer sur la base
hébergée, les sections 1, 2 et 7 de
`supabase/shared/migrations/20261011120000_security_tenant_isolation.sql` :
la base de test de la CI porte ainsi les mêmes règles d'isolement que la
production.

Vérifié après application, dans des sous-transactions annulées : une
échéance, une conversation, une partie au bail écrites dans un espace sur le
bail d'un autre sont refusées (42501) ; un gestionnaire ne peut pas poser
`contacts.user_id` et peut le retirer ; archiver un bien archive ses lots,
le restaurer les rend, un bien loué ne s'archive pas (23514) ; le message
d'un locataire prend l'heure de la base et l'horloge de sa conversation le
suit. État du registre : 0001 à 0030 appliquées, sans exception. Aucune
ligne de `gestion` n'a été modifiée hors `conversations.last_message_at`
(recalé sur le dernier message réel). Rien de `public` n'a été touché.

`supabase/shared` : les trois migrations datées d'octobre sont bien en
production (objets constatés au catalogue le 19 novembre : `push_devices`,
`notifications`, `notification_prefs`, `referral_codes`, `referral_uses`,
`guard_link_org`, tâche `gestion-notify-tick`) ; `billing_status` ne l'est
pas. Fonctions Edge déployées : `bank` (v6), `notify` (v8), `scan-receipt`
(v5) ; `revenuecat` ne l'est pas.


## Remise à niveau du 22 novembre 2026 · 0031 à 0034

Même mandat que le 19 novembre, après la validation de la CI : les
migrations 0001 à 0035 rejouées sur une base neuve, l'audit RLS
(`e2e/db/rls-audit.sql`), l'audit d'isolement (`e2e/db/isolation-audit.sql`)
et la suite de bout en bout (bailleur et locataire sur des comptes séparés,
parcours de toutes les pages) au vert sur la branche
`remediation/audit-2026-11`.

Sauvegarde prise avant toute écriture : schéma `gestion_backup_20261122`,
79 tables de `gestion` copiées ligne pour ligne (comptes de lignes vérifiés
sur les paiements, les baux et les messages) et une table `_ddl` de 568
définitions (fonctions, policies de `gestion` et de `storage.objects`,
déclencheurs, vues, registre des migrations). Aucun droit pour `anon` ni
`authenticated`, RLS active sans policy. À supprimer avec celle du
19 novembre une fois la remise à niveau acceptée.

Vérifié avant application : aucune étape de relance en double, aucune place
en double sur un bail, aucun paiement en double sur une opération bancaire,
aucun bail en cours sans locataire présent. Les écritures de l'application
web en ligne et de l'iPhone passent les nouvelles règles (un bail se clôt
avant que ses locataires sortent ; l'iPhone crée un bail en brouillon puis
son locataire ; ses états des lieux sont rattachés à la séance, pas au bail).

Appliquées dans cet ordre par l'outil de migration Supabase, chacune dans sa
transaction : `gestion_0031_messaging_requests`, `gestion_0032_tenancy_money`,
`gestion_0033_api_auth`, `gestion_0034_gardes` (93 gardes d'espace après
coup). Le texte appliqué est celui de ce dépôt, sans ses lignes de
commentaire. Tâche planifiée ajoutée : `gestion-end-due-leases` (00:05).

En attente de l'accord du propriétaire : `0035_registres_portail.sql` (un
décompte émis garde ce qu'il a dit, l'ancienne fonction d'invitation est
retirée aux clients, une ligne d'activité reste dans son espace, le
locataire lit le contact déclaré par l'espace). L'application n'en dépend
pas.

## 0036 · 2026-11-27 · l'état d'abonnement partagé (appliquée)

Sur demande d'Alexandre du 27 novembre 2026 (« use the Stripe API and install
everything ») : `gestion_0036_billing_status` appliquée par l'outil de
migration Supabase. Elle n'ajoute que la table `gestion.billing_status` et sa
policy de lecture (un membre lit les lignes de ses espaces ; personne n'écrit
depuis un navigateur ou un téléphone). La fonction Edge `stripe`
(`supabase/shared/functions/stripe`, version 1, `verify_jwt` désactivé) est
déployée ; elle refuse tout appel tant que son secret `STRIPE_WEBHOOK_SECRET`
n'est pas posé. Restent à faire côté Stripe : le point de terminaison du
webhook et son secret (voir docs/WEB-ONBOARDING.md, partie B.3).
`0035_registres_portail.sql` attend toujours l'accord du propriétaire.

## 0037 · 2026-11-29 · l'alerte à l'équipe à la fin d'une inscription (appliquée, tenue hors de ce dépôt)

Sur demande du propriétaire du 29 novembre 2026, la migration 0037 est
appliquée en production (`gestion_0037_lead_alerts`, par l'outil de migration
Supabase) : la table `gestion.lead_alerts`, fermée à tout client,
`gestion.leads_post` et le déclencheur `lead_signup_done` sur `auth.users`,
qui ne lève jamais. La fonction Edge `leads` est déployée (`verify_jwt`
désactivé).

Le même jour, le propriétaire a demandé que les outils de l'équipe ne vivent
pas dans le dépôt du produit : le texte de la migration, la fonction et ses
tests sont tenus dans le dépôt des outils de l'équipe, avec le relevé de ce
qui est en production. Le numéro 0037 reste réservé ici. La base jetable des
tests de bout en bout est construite à partir de ce dossier : elle ne
contient donc pas ce déclencheur.

## 0038 · 2026-11-29 · le choix sur les messages commerciaux (appliquée)

Même demande, même jour : `gestion_0038_marketing_consent` appliquée par
l'outil de migration Supabase. Elle ajoute `gestion.marketing_consents` (une
ligne par décision, datée par la base, que chacun lit et écrit pour lui-même,
jamais modifiée) et `gestion.marketing_choice` (la dernière décision d'une
personne, pour les envois). L'application web y écrit à l'inscription (case
non cochée sous l'adresse e-mail) et depuis « Mon compte ». Sans ligne :
aucun message commercial.

## 0039 · 2026-12-03 · les droits du rôle de service pour `notify` et `leads` (appliquée)

Constat du 3 décembre 2026, en lecture seule sur le projet hébergé : dans le
schéma `gestion`, le rôle de service n'avait de droits que sur `billing_status`
et `lead_alerts`. La fonction Edge `notify` (toutes les quinze minutes)
recevait un refus sur chacune de ses lectures : `gestion.notifications` était
vide, aucun push, aucun rappel de fin d'essai ni de mise en route n'était
parti.

Appliquée le même jour avec l'accord du propriétaire, par l'outil de migration
Supabase (`gestion_0039_service_role_fonctions`), après une copie des 85
tables dans `gestion_backup_20261203` (aucun droit client, RLS activée).
Vérifié ensuite : le rôle de service lit 23 tables du schéma, écrit
`notifications` (insertion, mise à jour), met à jour `push_devices`, tient
`lead_alerts` ; aucun droit de suppression ailleurs. Elle ne touche ni policy,
ni structure, ni ligne, ni `public`.

## 0040 · 2026-12-03 · les index d'un grand portefeuille (appliquée)

`gestion_0040_index_volume`, appliquée le même jour, même accord, même copie
préalable. Elle crée quinze index sur des colonnes que l'application lisait
sans index (les lots, les opérations bancaires, les paiements et les documents
d'un espace par date, les demandes d'un bail, d'un bien ou d'un lot, les
ordres de travail d'une demande, les messages non lus, les lignes d'un
décompte, les retenues d'une garantie, les photos d'un état des lieux, les
recommandés, les relances et les relevés par date). Elle ne lit ni n'écrit
aucune ligne, ne change aucune structure, aucune policy, aucun droit. Les
quinze index sont présents en production.

## 0042 · 2026-12-08 · le droit d'accès décidé une fois par requête (appliquée)

Constat du 7 décembre 2026 sur le projet hébergé : avec un portefeuille de 350
biens, une lecture de l'état des loyers dépassait la limite de huit secondes
du rôle `authenticated`, sur le web comme sur l'application mobile. Chaque
policy appelait `gestion.can` pour chaque ligne lue, et les policies de lecture
du portail appelaient de même une fonction par ligne.

`0042_permissions_par_requete.sql` ne change aucune règle : il réécrit les 255
policies qui appellent `gestion.can` et les douze policies de lecture du
portail pour que la base décide une fois par requête, puis compare chaque
ligne à un tableau. Aucune ligne n'est lue ni écrite, aucune structure ne
change, `gestion.can`, les fonctions `public.crm_*` et les policies du
stockage ne sont pas touchées.

Répété sur le projet hébergé dans une transaction annulée : pour chaque
compte, chaque espace et chaque droit, la nouvelle fonction répond comme
l'ancienne (20 691 cas, aucun écart) ; le gestionnaire du grand portefeuille
voit les mêmes lignes dans chaque table ; un compte inconnu n'en voit aucune ;
un locataire et un propriétaire fabriqués pour l'essai lisent exactement ce
que les anciennes fonctions leur accordaient. La lecture complète du grand
portefeuille passe de 10,1 s à 0,8 s, l'état des loyers de 2,9 s à 0,1 s.

L'audit de la suite (`e2e/db/rls-audit.sql`, point 7) refuse désormais une
policy qui décide un droit ligne par ligne. Une migration qui en ajoute se
met à la forme de 0042, ou rejoue ce fichier après elle.

Appliquée le 8 décembre 2026 sous le nom `gestion_0042_permissions_par_requete`,
après la suite verte sur la branche et une copie préalable des 85 tables dans
`gestion_backup_20261208` (aucun droit client, RLS activée), avec le texte des
290 policies de `gestion` et du stockage dans `_policies` pour pouvoir les
remettre à l'identique. Vérifié ensuite sur le projet hébergé : aucune policy
de `gestion` n'appelle plus `gestion.can` par ligne, 255 décident une fois par
requête, aucune policy de lecture du portail n'appelle une fonction par ligne ;
le gestionnaire du grand portefeuille lit les mêmes nombres de lignes qu'avant
(369 biens, 881 lots, 524 baux, 2 593 échéances, 1 902 paiements) en 0,6 s
pour douze tables ; un compte inconnu ne lit aucune ligne dans quinze tables.
