-- =====================================================================
-- HomePlanner — Ajustes post-entrega
-- Mercados, comedor escolar, tareas semanales, notas privadas/compartidas,
-- repositorio de platos e ingresos. Idempotente donde es razonable.
-- Copiar a: supabase/migrations/20261128000001_homeplanner_improvements.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tipos
-- ---------------------------------------------------------------------
do $$ begin
  create type public.transaction_kind as enum ('expense', 'income');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.note_visibility as enum ('private', 'shared');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 2. Tablas nuevas
-- ---------------------------------------------------------------------

-- Mercados / supermercados del hogar (Mercadona, Lidl, Family Cash, …)
create table public.stores (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  created_at   timestamptz not null default now(),
  unique (household_id, name)
);

alter table public.shopping_lists
  add column store_id uuid references public.stores(id) on delete set null;
create index on public.shopping_lists (store_id);

-- Hijos/as (para el comedor escolar)
create table public.children (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 60),
  color        text not null default '#2563eb',
  created_at   timestamptz not null default now(),
  unique (household_id, name)
);

-- Días de comedor: una fila = ese niño va/fue al comedor ese día
create table public.canteen_days (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  child_id     uuid not null references public.children(id) on delete cascade,
  day          date not null,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (child_id, day)
);
create index on public.canteen_days (household_id, day);

-- Plantillas de tareas semanales (weekdays: 1 = lunes … 7 = domingo, ISO)
create table public.task_templates (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  description  text,
  priority     public.task_priority not null default 'medium',
  assigned_to  uuid references public.profiles(id) on delete set null,
  weekdays     smallint[] not null
               check (cardinality(weekdays) between 1 and 7
                      and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  starts_on    date not null default current_date,
  ends_on      date,
  is_active    boolean not null default true,
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index on public.task_templates (household_id, is_active);

alter table public.tasks
  add column template_id uuid references public.task_templates(id) on delete set null;
create unique index tasks_template_day_uniq
  on public.tasks (template_id, due_date) where template_id is not null;

-- Notas privadas o compartidas con el hogar
create table public.notes (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  body         text not null default '',
  visibility   public.note_visibility not null default 'private',
  created_by   uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index on public.notes (household_id, visibility);
create index on public.notes (created_by);

-- Repositorio de platos reutilizables
create table public.dishes (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households(id) on delete cascade,
  title             text not null check (char_length(title) between 1 and 150),
  notes             text,
  default_meal_type public.meal_type,
  created_by        uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index dishes_household_title_uniq on public.dishes (household_id, lower(title));

-- meal_plans conserva su propio título (copia): borrar un plato del repositorio
-- no rompe planes ya hechos.
alter table public.meal_plans
  add column dish_id uuid references public.dishes(id) on delete set null;

-- ---------------------------------------------------------------------
-- 3. Ingresos: gastos e ingresos comparten tabla, distinguidos por kind
-- ---------------------------------------------------------------------
alter table public.expenses
  add column kind public.transaction_kind not null default 'expense';
alter table public.expense_categories
  add column kind public.transaction_kind not null default 'expense';

alter table public.expense_categories
  drop constraint if exists expense_categories_household_id_name_key;
alter table public.expense_categories
  add constraint expense_categories_household_kind_name_key unique (household_id, kind, name);

create index on public.expenses (household_id, kind, spent_on desc);

-- ---------------------------------------------------------------------
-- 4. Triggers de updated_at para tablas nuevas
-- ---------------------------------------------------------------------
create trigger task_templates_updated_at before update on public.task_templates
  for each row execute function public.set_updated_at();
create trigger notes_updated_at before update on public.notes
  for each row execute function public.set_updated_at();
create trigger dishes_updated_at before update on public.dishes
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- 5. Integridad entre hogares (mismo patrón que 20261122000004)
-- ---------------------------------------------------------------------
create or replace function public.validate_task_household_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and not exists (select 1 from public.household_members where household_id = new.household_id and user_id = new.assigned_to) then
    raise exception 'La persona asignada no pertenece al hogar de la tarea';
  end if;
  if new.template_id is not null and not exists (select 1 from public.task_templates where id = new.template_id and household_id = new.household_id) then
    raise exception 'La plantilla de la tarea no pertenece al hogar';
  end if;
  return new;
end;
$$;

create or replace function public.validate_expense_household_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.category_id is not null and not exists (
    select 1 from public.expense_categories
    where id = new.category_id and household_id = new.household_id and kind = new.kind
  ) then
    raise exception 'La categoría no pertenece al hogar o no coincide con el tipo (gasto/ingreso)';
  end if;
  if new.shopping_list_id is not null and not exists (select 1 from public.shopping_lists where id = new.shopping_list_id and household_id = new.household_id) then
    raise exception 'La lista de compras del gasto no pertenece al hogar';
  end if;
  if new.paid_by is not null and not exists (select 1 from public.household_members where household_id = new.household_id and user_id = new.paid_by) then
    raise exception 'La persona pagadora no pertenece al hogar del gasto';
  end if;
  return new;
end;
$$;

create or replace function public.validate_shopping_list_store()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.store_id is not null and not exists (select 1 from public.stores where id = new.store_id and household_id = new.household_id) then
    raise exception 'El mercado no pertenece al hogar de la lista';
  end if;
  return new;
end;
$$;
create trigger shopping_lists_validate_store before insert or update on public.shopping_lists
  for each row execute function public.validate_shopping_list_store();

create or replace function public.validate_canteen_day_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.children where id = new.child_id and household_id = new.household_id) then
    raise exception 'El niño o niña no pertenece al hogar';
  end if;
  return new;
end;
$$;
create trigger canteen_days_validate_refs before insert or update on public.canteen_days
  for each row execute function public.validate_canteen_day_refs();

create or replace function public.validate_task_template_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null and not exists (select 1 from public.household_members where household_id = new.household_id and user_id = new.assigned_to) then
    raise exception 'La persona asignada no pertenece al hogar';
  end if;
  return new;
end;
$$;
create trigger task_templates_validate_refs before insert or update on public.task_templates
  for each row execute function public.validate_task_template_refs();

create or replace function public.validate_meal_plan_dish()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.dish_id is not null and not exists (select 1 from public.dishes where id = new.dish_id and household_id = new.household_id) then
    raise exception 'El plato no pertenece al hogar';
  end if;
  return new;
end;
$$;
create trigger meal_plans_validate_dish before insert or update on public.meal_plans
  for each row execute function public.validate_meal_plan_dish();

-- ---------------------------------------------------------------------
-- 6. Datos por defecto: mercados y categorías de ingreso
-- ---------------------------------------------------------------------
create or replace function public.seed_household_defaults(hid uuid)
returns void language sql security definer set search_path = public as $$
  insert into public.stores (household_id, name) values
    (hid, 'Mercadona'), (hid, 'Lidl'), (hid, 'Family Cash')
  on conflict do nothing;

  insert into public.expense_categories (household_id, name, color, kind) values
    (hid, 'Nómina',          '#16a34a', 'income'),
    (hid, 'Extras',          '#0891b2', 'income'),
    (hid, 'Otros ingresos',  '#64748b', 'income')
  on conflict do nothing;
$$;
revoke all on function public.seed_household_defaults(uuid) from public, anon, authenticated;

-- Hogares ya existentes
select public.seed_household_defaults(id) from public.households;

-- create_household: misma versión endurecida de 20261026000002 + semillas nuevas
create or replace function public.create_household(p_name text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  hid uuid;
  clean_name text := trim(coalesce(p_name, ''));
begin
  if auth.uid() is null then
    raise exception 'No autenticado';
  end if;

  if char_length(clean_name) not between 1 and 80 then
    raise exception 'El nombre del hogar debe tener entre 1 y 80 caracteres';
  end if;

  perform public.ensure_my_profile();

  insert into public.households (name, created_by)
  values (clean_name, auth.uid())
  returning id into hid;

  insert into public.household_members (household_id, user_id, role)
  values (hid, auth.uid(), 'owner');

  insert into public.expense_categories (household_id, name, color) values
    (hid, 'Alimentación', '#16a34a'),
    (hid, 'Hogar',        '#2563eb'),
    (hid, 'Facturas',     '#dc2626'),
    (hid, 'Transporte',   '#ca8a04'),
    (hid, 'Ocio',         '#9333ea'),
    (hid, 'Otros',        '#64748b');

  perform public.seed_household_defaults(hid);

  return hid;
end;
$$;

revoke all on function public.create_household(text) from public, anon;
grant execute on function public.create_household(text) to authenticated;

-- ---------------------------------------------------------------------
-- 7. Tareas semanales: generación idempotente de instancias
--    Se llama desde la app al abrir /tasks (sin cron).
-- ---------------------------------------------------------------------
create or replace function public.generate_recurring_tasks(p_household uuid, p_from date, p_to date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare inserted integer;
begin
  if not public.is_household_member(p_household) then
    raise exception 'No perteneces a este hogar';
  end if;
  if p_to < p_from or p_to - p_from > 62 then
    raise exception 'Rango de fechas no válido (máximo 62 días)';
  end if;

  insert into public.tasks
    (household_id, title, description, priority, assigned_to, due_date, template_id, created_by)
  select t.household_id, t.title, t.description, t.priority, t.assigned_to, d::date, t.id, t.created_by
  from public.task_templates t
  cross join generate_series(
    greatest(p_from, t.starts_on)::timestamp,
    least(p_to, coalesce(t.ends_on, p_to))::timestamp,
    interval '1 day'
  ) as d
  where t.household_id = p_household
    and t.is_active
    and extract(isodow from d)::smallint = any (t.weekdays)
  on conflict (template_id, due_date) where template_id is not null do nothing;

  get diagnostics inserted = row_count;
  return inserted;
end;
$$;
revoke all on function public.generate_recurring_tasks(uuid, date, date) from public, anon;
grant execute on function public.generate_recurring_tasks(uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------
-- 8. Row Level Security
-- ---------------------------------------------------------------------
alter table public.stores         enable row level security;
alter table public.children       enable row level security;
alter table public.canteen_days   enable row level security;
alter table public.task_templates enable row level security;
alter table public.dishes         enable row level security;
alter table public.notes          enable row level security;

-- Tablas del hogar: acceso completo para miembros
do $$
declare t text;
begin
  foreach t in array array['stores','children','canteen_days','task_templates','dishes']
  loop
    execute format('create policy %1$s_select on public.%1$I for select to authenticated
                    using (public.is_household_member(household_id))', t);
    execute format('create policy %1$s_insert on public.%1$I for insert to authenticated
                    with check (public.is_household_member(household_id))', t);
    execute format('create policy %1$s_update on public.%1$I for update to authenticated
                    using (public.is_household_member(household_id))
                    with check (public.is_household_member(household_id))', t);
    execute format('create policy %1$s_delete on public.%1$I for delete to authenticated
                    using (public.is_household_member(household_id))', t);
  end loop;
end $$;

-- Notas: las compartidas las ve todo el hogar; las privadas solo su autor.
-- Solo el autor edita o borra (también las compartidas).
create policy notes_select on public.notes for select to authenticated
using (
  public.is_household_member(household_id)
  and (visibility = 'shared' or created_by = auth.uid())
);
create policy notes_insert on public.notes for insert to authenticated
with check (public.is_household_member(household_id) and created_by = auth.uid());
create policy notes_update on public.notes for update to authenticated
using (public.is_household_member(household_id) and created_by = auth.uid())
with check (public.is_household_member(household_id) and created_by = auth.uid());
create policy notes_delete on public.notes for delete to authenticated
using (public.is_household_member(household_id) and created_by = auth.uid());

-- ---------------------------------------------------------------------
-- 9. Realtime
-- ---------------------------------------------------------------------
do $$
declare table_name text;
begin
  foreach table_name in array array['notes', 'canteen_days', 'shopping_lists']
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    end if;
  end loop;
end $$;
