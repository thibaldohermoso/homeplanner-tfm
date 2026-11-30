-- =====================================================================
-- HomePlanner — Migración 20261130000001
--  A) Mercado por artículo (en vez de por lista)
--  B) Presupuesto mensual (Previsto vs Real), responsable por categoría
--     y saldo inicial por mes: sustituye al Excel de presupuesto.
-- Requiere: 20261128000001_homeplanner_improvements.sql
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. Mercado por artículo
-- ---------------------------------------------------------------------
alter table public.shopping_items
  add column store_id uuid references public.stores(id) on delete set null;
create index on public.shopping_items (household_id, store_id);

-- Conserva lo ya registrado: cada artículo hereda el mercado de su lista.
update public.shopping_items i
set store_id = l.store_id
from public.shopping_lists l
where l.id = i.list_id and l.store_id is not null and i.store_id is null;

-- El mercado deja de ser propiedad de la lista.
drop trigger if exists shopping_lists_validate_store on public.shopping_lists;
drop function if exists public.validate_shopping_list_store();
alter table public.shopping_lists drop column store_id;

-- El mercado del artículo debe pertenecer al mismo hogar.
create or replace function public.validate_shopping_item_store()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.store_id is not null and not exists (
    select 1 from public.stores where id = new.store_id and household_id = new.household_id
  ) then
    raise exception 'El mercado no pertenece al hogar del artículo';
  end if;
  return new;
end;
$$;
create trigger shopping_items_validate_store before insert or update on public.shopping_items
  for each row execute function public.validate_shopping_item_store();

-- ---------------------------------------------------------------------
-- B. Presupuesto mensual
-- ---------------------------------------------------------------------

-- Responsable de la categoría (columna LEO / Thibal / AMBOS del Excel).
-- NULL = ambos / compartida.
alter table public.expense_categories
  add column responsible_id uuid references public.profiles(id) on delete set null;

create or replace function public.validate_category_responsible()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.responsible_id is not null and not exists (
    select 1 from public.household_members
    where household_id = new.household_id and user_id = new.responsible_id
  ) then
    raise exception 'El responsable no pertenece al hogar';
  end if;
  return new;
end;
$$;
create trigger expense_categories_validate_responsible
  before insert or update on public.expense_categories
  for each row execute function public.validate_category_responsible();

-- Importe PREVISTO por categoría y mes (month = día 1 del mes).
-- Sirve igual para categorías de gasto y de ingreso (según su kind).
create table public.category_budgets (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  category_id  uuid not null references public.expense_categories(id) on delete cascade,
  month        date not null check (month = date_trunc('month', month)::date),
  amount       numeric(12,2) not null default 0 check (amount >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (category_id, month)
);
create index on public.category_budgets (household_id, month);

create trigger category_budgets_updated_at before update on public.category_budgets
  for each row execute function public.set_updated_at();

create or replace function public.validate_category_budget_refs()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.expense_categories
    where id = new.category_id and household_id = new.household_id
  ) then
    raise exception 'La categoría no pertenece al hogar del presupuesto';
  end if;
  return new;
end;
$$;
create trigger category_budgets_validate_refs before insert or update on public.category_budgets
  for each row execute function public.validate_category_budget_refs();

-- Saldo inicial de cada mes (celda L8 del Excel). Puede ser negativo.
-- Si un mes no tiene fila, la app propone el saldo final del mes anterior.
create table public.month_balances (
  household_id    uuid not null references public.households(id) on delete cascade,
  month           date not null check (month = date_trunc('month', month)::date),
  opening_balance numeric(12,2) not null default 0,
  updated_at      timestamptz not null default now(),
  primary key (household_id, month)
);
create trigger month_balances_updated_at before update on public.month_balances
  for each row execute function public.set_updated_at();

-- Copia el presupuesto del mes anterior a p_month para las categorías
-- que aún no tienen importe ese mes (equivale a duplicar la hoja del Excel).
create or replace function public.copy_budget_from_previous_month(p_household uuid, p_month date)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare copied integer;
begin
  if not public.is_household_member(p_household) then
    raise exception 'No perteneces a este hogar';
  end if;
  if p_month <> date_trunc('month', p_month)::date then
    raise exception 'El mes debe ser el día 1';
  end if;

  insert into public.category_budgets (household_id, category_id, month, amount)
  select b.household_id, b.category_id, p_month, b.amount
  from public.category_budgets b
  where b.household_id = p_household
    and b.month = (p_month - interval '1 month')::date
  on conflict (category_id, month) do nothing;

  get diagnostics copied = row_count;
  return copied;
end;
$$;
revoke all on function public.copy_budget_from_previous_month(uuid, date) from public, anon;
grant execute on function public.copy_budget_from_previous_month(uuid, date) to authenticated;

-- RLS: acceso completo para los miembros del hogar
alter table public.category_budgets enable row level security;
alter table public.month_balances   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['category_budgets','month_balances']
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
