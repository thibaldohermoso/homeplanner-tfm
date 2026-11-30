begin;
select plan(41);

select has_table('public', 'tasks', 'existe la tabla de tareas');
select has_table('public', 'shopping_items', 'existe la tabla de artículos');
select has_table('public', 'expenses', 'existe la tabla de gastos');
select has_table('public', 'stores', 'existe la tabla de mercados');
select has_table('public', 'children', 'existe la tabla de hijos');
select has_table('public', 'canteen_days', 'existe la tabla de días de comedor');
select has_table('public', 'task_templates', 'existe la tabla de plantillas de tareas');
select has_table('public', 'dishes', 'existe la tabla de platos');
select has_table('public', 'notes', 'existe la tabla de notas');
select ok(exists (
  select 1 from pg_attribute
  where attrelid = 'public.shopping_items'::regclass
    and attname = 'store_id' and atttypid = 'uuid'::regtype and not attisdropped
), 'shopping_items tiene store_id para conservar el mercado heredado');
select ok(not exists (
  select 1 from pg_attribute
  where attrelid = 'public.shopping_lists'::regclass
    and attname = 'store_id' and not attisdropped
), 'shopping_lists ya no tiene store_id');
select ok((select relrowsecurity from pg_class where oid = 'public.stores'::regclass), 'stores tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.children'::regclass), 'children tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.canteen_days'::regclass), 'canteen_days tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.task_templates'::regclass), 'task_templates tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.dishes'::regclass), 'dishes tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.notes'::regclass), 'notes tiene RLS activo');
select ok(exists (
  select 1 from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname = 'transfer_household_ownership'
    and oidvectortypes(proargtypes) = 'uuid, uuid'
    and prosecdef
), 'existe la transferencia de propiedad');
select ok(exists (
  select 1 from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname = 'regenerate_household_invite_code'
    and oidvectortypes(proargtypes) = 'uuid'
    and prosecdef
), 'existe la regeneración de invitaciones');
select ok(exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'validate_task_household_refs' and pronargs = 0 and prosecdef), 'existe el trigger de tareas');
select ok(exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'validate_event_household_refs' and pronargs = 0 and prosecdef), 'existe el trigger de eventos');
select ok(exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'validate_expense_household_refs' and pronargs = 0 and prosecdef), 'existe el trigger de gastos');
select ok(exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'validate_shopping_item_household_refs' and pronargs = 0 and prosecdef), 'existe el trigger de artículos');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.tasks'::regclass and tgname = 'tasks_validate_household_refs' and not tgisinternal), 'tareas validan referencias de hogar');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.events'::regclass and tgname = 'events_validate_household_refs' and not tgisinternal), 'eventos validan referencias de hogar');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.expenses'::regclass and tgname = 'expenses_validate_household_refs' and not tgisinternal), 'gastos validan referencias de hogar');
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.shopping_items'::regclass and tgname = 'shopping_items_validate_household_refs' and not tgisinternal), 'artículos validan referencias de hogar');
select ok(exists (
  select 1 from pg_attribute
  where attrelid = 'public.profiles'::regclass and attname = 'phone'
    and atttypid = 'text'::regtype and not attisdropped
), 'profiles.phone es texto');
select ok(exists (
  select 1 from pg_constraint
  where conrelid = 'public.profiles'::regclass
    and conname = 'profiles_phone_check'
), 'phone acepta nulo o entre 6 y 20 caracteres');
select ok(exists (
  select 1 from pg_trigger
  where tgrelid = 'public.tasks'::regclass
    and tgname = 'tasks_completed_at'
    and tgfoid = 'public.tasks_set_completed_at()'::regprocedure
), 'completed_at usa su trigger');
select ok(exists (
  select 1 from pg_trigger
  where tgrelid = 'public.tasks'::regclass
    and tgname = 'tasks_updated_at'
    and tgfoid = 'public.set_updated_at()'::regprocedure
), 'updated_at usa su trigger');
select ok(
  exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'meal_plans'
  ),
  'meal_plans está en Realtime'
);
select ok(exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'expenses_one_per_shopping_list'), 'existe el índice único de gasto por lista');
select ok(exists (
  select 1 from pg_attribute
  where attrelid = 'public.expense_categories'::regclass
    and attname = 'responsible_id' and atttypid = 'uuid'::regtype and not attisdropped
), 'expense_categories tiene responsable_id');
select has_table('public', 'category_budgets', 'existe la tabla de presupuestos por categoría');
select has_table('public', 'month_balances', 'existe la tabla de saldos mensuales');
select ok((select relrowsecurity from pg_class where oid = 'public.category_budgets'::regclass), 'category_budgets tiene RLS activo');
select ok((select relrowsecurity from pg_class where oid = 'public.month_balances'::regclass), 'month_balances tiene RLS activo');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.category_budgets'::regclass and conname = 'category_budgets_month_check'), 'category_budgets exige mes día 1');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.month_balances'::regclass and conname = 'month_balances_month_check'), 'month_balances exige mes día 1');
select ok(exists (
  select 1 from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname = 'copy_budget_from_previous_month'
    and oidvectortypes(proargtypes) = 'uuid, date'
    and prosecdef
), 'existe la copia segura de presupuestos');

select * from finish();
rollback;
