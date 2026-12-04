-- ===========================================================================
-- 0041 · Les dossiers du registre des documents.
--
-- Prérequis : 0005 (gestion.documents), 0002 (gestion.can), 0030
-- (gestion.install_org_guards).
--
-- Le registre range déjà chaque pièce par sa classe (bail, facture, acte) :
-- ce classement porte la durée de conservation et ne change pas. Cette
-- migration ajoute, à côté, les dossiers que le cabinet crée lui-même pour
-- retrouver ses pièces à sa façon : un dossier a un nom, peut se trouver
-- dans un autre dossier (quatre niveaux au plus), et une pièce se range dans
-- un seul dossier à la fois, ou dans aucun.
--
-- Tout est additif : une table, une colonne facultative sur
-- gestion.documents, deux fonctions de garde, et le garde d'espace de 0030
-- reposé sur les deux nouvelles liaisons. Aucune ligne existante n'est
-- lue ni modifiée, aucune policy existante ne change. Le scellé d'une pièce
-- ne couvre pas son dossier : ranger une pièce scellée ne réécrit rien de ce
-- que le scellé protège (0030, guard_sealed).
--
-- Supprimer un dossier ne supprime jamais une pièce : ses sous-dossiers
-- partent avec lui, les pièces qu'ils contenaient reviennent au registre,
-- sans dossier.
--
-- Pour revenir en arrière :
--   drop trigger guard_org_folder_id on gestion.documents;
--   drop trigger guard_document_folder_of on gestion.documents;
--   drop trigger guard_document_folder on gestion.document_folders;
--   drop function gestion.guard_document_folder_of();
--   drop function gestion.guard_document_folder();
--   alter table gestion.documents drop column folder_id;
--   drop table gestion.document_folders;
-- ===========================================================================

create table gestion.document_folders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.agencies(id) on delete cascade,
  parent_id uuid references gestion.document_folders(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
comment on table gestion.document_folders is 'Les dossiers que le cabinet crée dans son registre des documents. Une pièce se range dans un seul dossier à la fois.';

-- Deux dossiers du même nom au même endroit ne se distinguent pas : un seul.
create unique index document_folders_name_idx on gestion.document_folders
  (org_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
create index document_folders_parent_idx on gestion.document_folders (parent_id) where parent_id is not null;

alter table gestion.document_folders enable row level security;
create policy document_folders_select on gestion.document_folders
  for select to authenticated using (gestion.can(org_id, 'gestion.documents.view'));
create policy document_folders_insert on gestion.document_folders
  for insert to authenticated with check (gestion.can(org_id, 'gestion.documents.edit'));
create policy document_folders_update on gestion.document_folders
  for update to authenticated
  using (gestion.can(org_id, 'gestion.documents.edit'))
  with check (gestion.can(org_id, 'gestion.documents.edit'));
create policy document_folders_delete on gestion.document_folders
  for delete to authenticated using (gestion.can(org_id, 'gestion.documents.edit'));
grant select, insert, update, delete on gestion.document_folders to authenticated;

-- Un dossier reste dans son espace, ne se contient pas lui-même et ne
-- s'emboîte pas au-delà de quatre niveaux.
create function gestion.guard_document_folder()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_at uuid;
  v_depth int := 1;
begin
  if tg_op = 'UPDATE' and new.org_id is distinct from old.org_id then
    raise exception 'gestion: a folder stays in its workspace' using errcode = '42501';
  end if;
  v_at := new.parent_id;
  while v_at is not null loop
    if v_at = new.id then
      raise exception 'gestion: a folder cannot sit inside itself' using errcode = '22023';
    end if;
    v_depth := v_depth + 1;
    if v_depth > 4 then
      raise exception 'gestion: folders nest four levels at most' using errcode = '22023';
    end if;
    select f.org_id, f.parent_id into v_org, v_at from gestion.document_folders f where f.id = v_at;
    if v_org is null or v_org <> new.org_id then
      raise exception 'gestion: a folder sits inside a folder of its own workspace' using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function gestion.guard_document_folder() from public, anon, authenticated;
create trigger guard_document_folder before insert or update on gestion.document_folders
  for each row execute function gestion.guard_document_folder();

-- La pièce et son dossier.
alter table gestion.documents
  add column folder_id uuid references gestion.document_folders(id) on delete set null;
comment on column gestion.documents.folder_id is 'Le dossier où le cabinet a rangé la pièce ; aucun quand elle n''est que dans le registre.';
create index documents_folder_idx on gestion.documents (org_id, folder_id) where folder_id is not null;

-- Une pièce ne se range que dans un dossier de son propre espace.
create function gestion.guard_document_folder_of()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.folder_id is not null
     and not exists (select 1 from gestion.document_folders f where f.id = new.folder_id and f.org_id = new.org_id) then
    raise exception 'gestion: a document is filed in a folder of its own workspace' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function gestion.guard_document_folder_of() from public, anon, authenticated;
create trigger guard_document_folder_of before insert or update of folder_id, org_id on gestion.documents
  for each row execute function gestion.guard_document_folder_of();

-- Le garde d'espace de 0030 se pose par clé étrangère : il est reposé ici
-- pour les deux liaisons que cette migration crée (un dossier et son parent,
-- une pièce et son dossier).
select gestion.install_org_guards();
