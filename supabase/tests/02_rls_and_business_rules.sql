-- Crea tres usuarios temporales dentro de la transacción.
-- A y B empiezan en hogares separados; después B se une al hogar de A.
-- C permanece sin hogar. Todo se revierte al terminar.
begin;
select plan(69);

create temp table hp_test_users(n int, id uuid primary key);
insert into auth.users (id, aud, role, email, email_confirmed_at)
select id, 'authenticated', 'authenticated', 'hp-test-' || n || '-' || replace(id::text, '-', '') || '@example.test', now()
from (
  values (1, gen_random_uuid()), (2, gen_random_uuid()), (3, gen_random_uuid())
) as seed(n, id);
insert into hp_test_users
select row_number() over (order by id)::int, id
from auth.users
where email like 'hp-test-%@example.test';

select ok((select count(*) from hp_test_users) >= 3, 'existen A, B y C para probar RLS');

set local role postgres;
create temp table hp_test_households as
select gen_random_uuid() as a_id, gen_random_uuid() as b_id;
grant select on hp_test_users, hp_test_households to authenticated;
insert into public.profiles (id, display_name)
select id, 'Usuario de prueba ' || n from hp_test_users
on conflict (id) do nothing;
insert into public.households (id, name, created_by)
select a_id, 'HP Test A', (select id from hp_test_users where n = 1) from hp_test_households;
insert into public.households (id, name, created_by)
select b_id, 'HP Test B', (select id from hp_test_users where n = 2) from hp_test_households;
insert into public.household_members (household_id, user_id, role)
select a_id, (select id from hp_test_users where n = 1), 'owner' from hp_test_households;
insert into public.household_members (household_id, user_id, role)
select b_id, (select id from hp_test_users where n = 2), 'owner' from hp_test_households;
insert into public.expense_categories (household_id, name, color)
select a_id, 'Pruebas', '#000000' from hp_test_households;
insert into public.expense_categories (household_id, name, color)
select b_id, 'Pruebas B', '#111111' from hp_test_households;
insert into public.shopping_lists (household_id, name)
select a_id, 'Lista de pruebas' from hp_test_households;
insert into public.shopping_lists (household_id, name)
select b_id, 'Lista de pruebas B' from hp_test_households;
create temp table hp_invite_code as
select invite_code
from public.households
where id = (select a_id from hp_test_households);
grant select on hp_invite_code to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 1)::text, 'role', 'authenticated')::text, true);
create temp table hp_created_household(id uuid);
insert into hp_created_household select public.create_household('HP Test Seeded');

select is((select count(*)::int from public.expense_categories where household_id = (select id from hp_created_household)), 9, 'create_household siembra nueve categorías');
select throws_ok($$select public.join_household('NO-EXISTE')$$, 'Código de invitación no válido', 'join_household rechaza un código inválido');

set local role postgres;
insert into public.expense_categories (household_id, name, color, kind)
select a_id, 'Ingresos de prueba', '#00aa00', 'income' from hp_test_households;
insert into public.stores (household_id, name)
select a_id, 'Tienda A' from hp_test_households;
insert into public.stores (household_id, name)
select b_id, 'Tienda B' from hp_test_households;
insert into public.children (household_id, name)
select a_id, 'Hijo A' from hp_test_households;
insert into public.children (household_id, name)
select b_id, 'Hijo B' from hp_test_households;
insert into public.canteen_days (household_id, child_id, day, created_by)
select a_id, (select id from public.children where household_id = a_id), current_date, (select id from hp_test_users where n = 1)
from hp_test_households;
insert into public.canteen_days (household_id, child_id, day, created_by)
select b_id, (select id from public.children where household_id = b_id), current_date, (select id from hp_test_users where n = 2)
from hp_test_households;
insert into public.task_templates (household_id, title, weekdays, starts_on, assigned_to, created_by)
select a_id, 'Plantilla A', array[extract(isodow from current_date)::smallint], current_date,
       (select id from hp_test_users where n = 1), (select id from hp_test_users where n = 1)
from hp_test_households;
insert into public.task_templates (household_id, title, weekdays, starts_on, assigned_to, created_by)
select b_id, 'Plantilla B', array[extract(isodow from current_date)::smallint], current_date,
       (select id from hp_test_users where n = 2), (select id from hp_test_users where n = 2)
from hp_test_households;
insert into public.dishes (household_id, title, default_meal_type, created_by)
select a_id, 'Plato A', 'lunch', (select id from hp_test_users where n = 1) from hp_test_households;
insert into public.dishes (household_id, title, default_meal_type, created_by)
select b_id, 'Plato B', 'lunch', (select id from hp_test_users where n = 2) from hp_test_households;
insert into public.notes (household_id, title, body, visibility, created_by)
select a_id, 'Nota privada A', 'Solo A', 'private', (select id from hp_test_users where n = 1) from hp_test_households;
insert into public.notes (household_id, title, body, visibility, created_by)
select a_id, 'Nota compartida A', 'Visible para el hogar', 'shared', (select id from hp_test_users where n = 1) from hp_test_households;
insert into public.notes (household_id, title, body, visibility, created_by)
select b_id, 'Nota privada B', 'Solo B', 'private', (select id from hp_test_users where n = 2) from hp_test_households;
insert into public.notes (household_id, title, body, visibility, created_by)
select b_id, 'Nota compartida B', 'Visible para B', 'shared', (select id from hp_test_users where n = 2) from hp_test_households;

create temp table hp_test_new_rows as
select
  (select id from public.stores where household_id = a_id and name = 'Tienda A') as a_store_id,
  (select id from public.stores where household_id = b_id and name = 'Tienda B') as b_store_id,
  (select id from public.children where household_id = a_id and name = 'Hijo A') as a_child_id,
  (select id from public.children where household_id = b_id and name = 'Hijo B') as b_child_id,
  (select id from public.task_templates where household_id = a_id and title = 'Plantilla A') as a_template_id,
  (select id from public.task_templates where household_id = b_id and title = 'Plantilla B') as b_template_id,
  (select id from public.dishes where household_id = a_id and title = 'Plato A') as a_dish_id,
  (select id from public.dishes where household_id = b_id and title = 'Plato B') as b_dish_id,
  (select id from public.expense_categories where household_id = b_id and name = 'Pruebas B' and kind = 'expense') as b_expense_category_id,
  (select id from public.notes where household_id = a_id and title = 'Nota privada A') as a_private_note_id,
  (select id from public.notes where household_id = a_id and title = 'Nota compartida A') as a_shared_note_id,
  (select id from public.notes where household_id = b_id and title = 'Nota privada B') as b_private_note_id,
  (select id from public.notes where household_id = b_id and title = 'Nota compartida B') as b_shared_note_id
from hp_test_households;
grant select on hp_test_new_rows to authenticated;

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 1)::text, 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.stores where household_id = (select a_id from hp_test_households)), 1, 'A ve sus mercados');
select is((select count(*)::int from public.children where household_id = (select a_id from hp_test_households)), 1, 'A ve sus hijos');
select is((select count(*)::int from public.canteen_days where household_id = (select a_id from hp_test_households)), 1, 'A ve sus días de comedor');
select is((select count(*)::int from public.task_templates where household_id = (select a_id from hp_test_households)), 1, 'A ve sus plantillas');
select is((select count(*)::int from public.dishes where household_id = (select a_id from hp_test_households)), 1, 'A ve sus platos');
select is((select count(*)::int from public.notes where household_id = (select a_id from hp_test_households)), 2, 'A ve sus notas del hogar');
select is((select count(*)::int from public.stores where household_id = (select b_id from hp_test_households)), 0, 'A no ve mercados de otro hogar');
select is((select count(*)::int from public.children where household_id = (select b_id from hp_test_households)), 0, 'A no ve hijos de otro hogar');
select is((select count(*)::int from public.canteen_days where household_id = (select b_id from hp_test_households)), 0, 'A no ve comedor de otro hogar');
select is((select count(*)::int from public.task_templates where household_id = (select b_id from hp_test_households)), 0, 'A no ve plantillas de otro hogar');
select is((select count(*)::int from public.dishes where household_id = (select b_id from hp_test_households)), 0, 'A no ve platos de otro hogar');
select is((select count(*)::int from public.notes where household_id = (select b_id from hp_test_households)), 0, 'A no ve notas de otro hogar');
select throws_ok($$insert into public.stores (household_id, name) select b_id, 'Mercado bloqueado' from hp_test_households$$, 'new row violates row-level security policy for table "stores"', 'A no puede escribir mercados de otro hogar');
select throws_ok($$insert into public.children (household_id, name) select b_id, 'Hijo bloqueado' from hp_test_households$$, 'new row violates row-level security policy for table "children"', 'A no puede escribir hijos de otro hogar');
select throws_ok($$insert into public.canteen_days (household_id, child_id, day) select b_id, (select b_child_id from hp_test_new_rows), current_date + 1 from hp_test_households$$, 'new row violates row-level security policy for table "canteen_days"', 'A no puede escribir comedor de otro hogar');
select throws_ok($$insert into public.task_templates (household_id, title, weekdays) select b_id, 'Plantilla bloqueada', array[1]::smallint[] from hp_test_households$$, 'new row violates row-level security policy for table "task_templates"', 'A no puede escribir plantillas de otro hogar');
select throws_ok($$insert into public.dishes (household_id, title) select b_id, 'Plato bloqueado' from hp_test_households$$, 'new row violates row-level security policy for table "dishes"', 'A no puede escribir platos de otro hogar');
select throws_ok($$insert into public.notes (household_id, title, visibility, created_by) select b_id, 'Nota bloqueada', 'shared', (select id from hp_test_users where n = 1) from hp_test_households$$, 'new row violates row-level security policy for table "notes"', 'A no puede escribir notas de otro hogar');

select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 2)::text, 'role', 'authenticated')::text, true);
select public.join_household((select invite_code from hp_invite_code));
select public.join_household((select invite_code from hp_invite_code));
select is((select count(*)::int from public.household_members where household_id = (select a_id from hp_test_households) and user_id = (select id from hp_test_users where n = 2)), 1, 'unirse dos veces no duplica la membresía');
select is((select count(*)::int from public.notes where id = (select a_private_note_id from hp_test_new_rows)), 0, 'B no ve una nota privada de otro miembro');
select is((select count(*)::int from public.notes where id = (select a_shared_note_id from hp_test_new_rows)), 1, 'B sí ve una nota compartida del hogar');
update public.notes set title = 'Edición no autorizada'
where id = (select a_shared_note_id from hp_test_new_rows);
select is((select title from public.notes where id = (select a_shared_note_id from hp_test_new_rows)), 'Nota compartida A', 'B no puede editar una nota de otro autor');
delete from public.notes where id = (select a_shared_note_id from hp_test_new_rows);
select is((select count(*)::int from public.notes where id = (select a_shared_note_id from hp_test_new_rows)), 1, 'B no puede borrar una nota de otro autor');
select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 1)::text, 'role', 'authenticated')::text, true);
update public.notes set title = 'Nota privada A editada'
where id = (select a_private_note_id from hp_test_new_rows);
select is((select title from public.notes where id = (select a_private_note_id from hp_test_new_rows)), 'Nota privada A editada', 'el autor sí puede editar su nota');
delete from public.notes where id = (select a_private_note_id from hp_test_new_rows);
select is((select count(*)::int from public.notes where id = (select a_private_note_id from hp_test_new_rows)), 0, 'el autor sí puede borrar su nota');

set local role postgres;
insert into public.category_budgets (household_id, category_id, month, amount)
select h.a_id, c.id, (date_trunc('month', current_date) - interval '1 month')::date,
       case when c.name = 'Pruebas' then 140.00 else 250.00 end
from hp_test_households h
join public.expense_categories c on c.household_id = h.a_id and c.name in ('Pruebas', 'Ingresos de prueba');
insert into public.category_budgets (household_id, category_id, month, amount)
select h.a_id, c.id, date_trunc('month', current_date)::date, 99.00
from hp_test_households h
join public.expense_categories c on c.household_id = h.a_id and c.name = 'Pruebas';
insert into public.category_budgets (household_id, category_id, month, amount)
select h.b_id, c.id, date_trunc('month', current_date)::date, 77.00
from hp_test_households h
join public.expense_categories c on c.household_id = h.b_id and c.name = 'Pruebas B';
insert into public.month_balances (household_id, month, opening_balance)
select a_id, date_trunc('month', current_date)::date, 1000.00 from hp_test_households;
insert into public.month_balances (household_id, month, opening_balance)
select b_id, date_trunc('month', current_date)::date, 200.00 from hp_test_households;
select throws_ok($$update public.expense_categories
  set responsible_id = (select id from hp_test_users where n = 3)
  where household_id = (select a_id from hp_test_households) and name = 'Pruebas'$$,
  'El responsable no pertenece al hogar', 'una categoría rechaza responsables ajenos al hogar');
update public.expense_categories
set responsible_id = (select id from hp_test_users where n = 1)
where household_id = (select a_id from hp_test_households) and name = 'Pruebas';
select is((select responsible_id from public.expense_categories where household_id = (select a_id from hp_test_households) and name = 'Pruebas'), (select id from hp_test_users where n = 1), 'una categoría acepta un responsable del hogar');
insert into public.tasks (household_id, title, assigned_to)
select b_id, 'Tarea B', (select id from hp_test_users where n = 2) from hp_test_households;
select throws_ok($$insert into public.tasks (household_id, title, assigned_to) select a_id, 'Tarea inválida', (select id from hp_test_users where n = 3) from hp_test_households$$, 'La persona asignada no pertenece al hogar de la tarea', 'tasks rechaza personas de otro hogar');
select throws_ok($$insert into public.events (household_id, title, starts_at, task_id) select a_id, 'Evento inválido', now(), (select id from public.tasks where household_id = b_id limit 1) from hp_test_households$$, 'La tarea enlazada no pertenece al hogar del evento', 'events rechaza tareas de otro hogar');
select throws_ok($$insert into public.expenses (household_id, category_id, amount, paid_by) select a_id, (select id from public.expense_categories where household_id = b_id and kind = 'expense' limit 1), 2.00, (select id from hp_test_users where n = 1) from hp_test_households$$, 'La categoría no pertenece al hogar o no coincide con el tipo (gasto/ingreso)', 'expenses rechaza categorías de otro hogar');
select throws_ok($$insert into public.expenses (household_id, category_id, amount, paid_by) select a_id, (select id from public.expense_categories where household_id = a_id and kind = 'expense' limit 1), 2.00, (select id from hp_test_users where n = 3) from hp_test_households$$, 'La persona pagadora no pertenece al hogar del gasto', 'expenses rechaza pagadores de otro hogar');
select throws_ok($$insert into public.expenses (household_id, category_id, amount, shopping_list_id, paid_by) select a_id, (select id from public.expense_categories where household_id = a_id and kind = 'expense' limit 1), 2.00, (select id from public.shopping_lists where household_id = b_id limit 1), (select id from hp_test_users where n = 1) from hp_test_households$$, 'La lista de compras del gasto no pertenece al hogar', 'expenses rechaza listas de otro hogar');
select throws_ok($$insert into public.shopping_items (household_id, list_id, name) select a_id, (select id from public.shopping_lists where household_id = b_id limit 1), 'Artículo inválido' from hp_test_households$$, 'La lista de compras no pertenece al hogar del artículo', 'shopping_items rechaza listas de otro hogar');
insert into public.tasks (household_id, title, assigned_to)
select a_id, 'Tarea A', (select id from hp_test_users where n = 1) from hp_test_households;
insert into public.shopping_items (household_id, list_id, name, store_id)
select a_id, (select id from public.shopping_lists where household_id = a_id limit 1), 'Artículo A', (select a_store_id from hp_test_new_rows) from hp_test_households;
select is((select store_id from public.shopping_items where household_id = (select a_id from hp_test_households) and name = 'Artículo A'), (select a_store_id from hp_test_new_rows), 'el artículo conserva el mercado heredado');
insert into public.meal_plans (household_id, plan_date, meal_type, title)
select a_id, current_date, 'lunch', 'Comida A' from hp_test_households;
insert into public.events (household_id, title, starts_at)
select a_id, 'Evento A', now() from hp_test_households;
insert into public.expenses (household_id, category_id, amount, paid_by, shopping_list_id)
select a_id, (select id from public.expense_categories where household_id = a_id and kind = 'expense' limit 1), 1.00, (select id from hp_test_users where n = 1), (select id from public.shopping_lists where household_id = a_id limit 1) from hp_test_households;
select throws_ok($$insert into public.expenses (household_id, category_id, amount, shopping_list_id, paid_by) select a_id, (select id from public.expense_categories where household_id = a_id and kind = 'expense' limit 1), 3.00, (select id from public.shopping_lists where household_id = a_id limit 1), (select id from hp_test_users where n = 1) from hp_test_households$$, 'duplicate key value violates unique constraint "expenses_one_per_shopping_list"', 'expenses limita a un gasto por lista');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 1)::text, 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.category_budgets where household_id = (select a_id from hp_test_households) and month = date_trunc('month', current_date)::date), 1, 'A ve sus presupuestos');
select is((select count(*)::int from public.category_budgets where household_id = (select b_id from hp_test_households)), 0, 'A no ve presupuestos de otro hogar');
select is((select count(*)::int from public.month_balances where household_id = (select a_id from hp_test_households)), 1, 'A ve su saldo mensual');
select is((select count(*)::int from public.month_balances where household_id = (select b_id from hp_test_households)), 0, 'A no ve saldos de otro hogar');
select throws_ok($$insert into public.category_budgets (household_id, category_id, month, amount)
  select b_id, (select b_expense_category_id from hp_test_new_rows), date_trunc('month', current_date)::date, 10.00
  from hp_test_households$$,
  'new row violates row-level security policy for table "category_budgets"', 'A no puede escribir presupuestos de otro hogar');
select throws_ok($$insert into public.month_balances (household_id, month, opening_balance)
  select b_id, date_trunc('month', current_date)::date, 10.00 from hp_test_households$$,
  'new row violates row-level security policy for table "month_balances"', 'A no puede escribir saldos de otro hogar');
select throws_ok($$select public.copy_budget_from_previous_month((select a_id from hp_test_households), (date_trunc('month', current_date)::date + 1))$$, 'El mes debe ser el día 1', 'copy_budget rechaza meses que no son día 1');
select is(public.copy_budget_from_previous_month((select a_id from hp_test_households), date_trunc('month', current_date)::date), 1, 'copy_budget copia solo la categoría que falta');
select is((select amount from public.category_budgets where household_id = (select a_id from hp_test_households) and category_id = (select id from public.expense_categories where household_id = (select a_id from hp_test_households) and name = 'Pruebas') and month = date_trunc('month', current_date)::date), 99.00::numeric, 'copy_budget conserva el presupuesto existente');
select is((select amount from public.category_budgets where household_id = (select a_id from hp_test_households) and category_id = (select id from public.expense_categories where household_id = (select a_id from hp_test_households) and name = 'Ingresos de prueba') and month = date_trunc('month', current_date)::date), 250.00::numeric, 'copy_budget copia el importe anterior');
select throws_ok($$insert into public.expenses (household_id, category_id, amount, kind) select a_id, (select id from public.expense_categories where household_id = a_id and name = 'Pruebas' and kind = 'expense'), 2.00, 'income' from hp_test_households$$, 'La categoría no pertenece al hogar o no coincide con el tipo (gasto/ingreso)', 'un ingreso no puede usar una categoría de gasto');
select throws_ok($$insert into public.expenses (household_id, category_id, amount, kind) select a_id, (select id from public.expense_categories where household_id = a_id and name = 'Ingresos de prueba' and kind = 'income'), 2.00, 'expense' from hp_test_households$$, 'La categoría no pertenece al hogar o no coincide con el tipo (gasto/ingreso)', 'un gasto no puede usar una categoría de ingreso');
select throws_ok($$insert into public.shopping_items (household_id, list_id, name, store_id) select a_id, (select id from public.shopping_lists where household_id = a_id limit 1), 'Artículo de mercado ajeno', (select b_store_id from hp_test_new_rows) from hp_test_households$$, 'El mercado no pertenece al hogar del artículo', 'shopping_items rechaza mercados de otro hogar');
select is((select count(*)::int from public.tasks where household_id = (select a_id from hp_test_households)), 1, 'A ve sus tareas');
select is((select count(*)::int from public.shopping_items where household_id = (select a_id from hp_test_households)), 1, 'A ve sus compras');
select is((select count(*)::int from public.expenses where household_id = (select a_id from hp_test_households)), 1, 'A ve sus gastos');
select is((select count(*)::int from public.events where household_id = (select a_id from hp_test_households)), 1, 'A ve sus eventos');
select is((select count(*)::int from public.meal_plans where household_id = (select a_id from hp_test_households)), 1, 'A ve sus comidas');

select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 3)::text, 'role', 'authenticated')::text, true);
select is((select count(*)::int from public.tasks), 0, 'C sin hogar no ve tareas');
select is((select count(*)::int from public.shopping_items), 0, 'C sin hogar no ve compras');
select is((select count(*)::int from public.expenses), 0, 'C sin hogar no ve gastos');
select throws_ok($$select public.copy_budget_from_previous_month((select a_id from hp_test_households), date_trunc('month', current_date)::date)$$, 'No perteneces a este hogar', 'copy_budget rechaza a usuarios ajenos al hogar');
select throws_ok($$select public.generate_recurring_tasks((select a_id from hp_test_households), current_date, current_date)$$, 'No perteneces a este hogar', 'generate_recurring_tasks rechaza a usuarios ajenos al hogar');

select set_config('request.jwt.claims', json_build_object('sub', (select id from hp_test_users where n = 1)::text, 'role', 'authenticated')::text, true);
select is(public.generate_recurring_tasks((select a_id from hp_test_households), current_date, current_date), 1, 'generate_recurring_tasks crea la instancia semanal');
select is(public.generate_recurring_tasks((select a_id from hp_test_households), current_date, current_date), 0, 'generate_recurring_tasks es idempotente');
select is((select count(*)::int from public.tasks where template_id = (select a_template_id from hp_test_new_rows) and due_date = current_date), 1, 'la generación idempotente no duplica tareas');
select ok(public.regenerate_household_invite_code((select a_id from hp_test_households)) ~ '^[A-Z0-9]{8}$', 'el propietario regenera códigos de ocho caracteres');
select lives_ok($$select public.transfer_household_ownership((select a_id from hp_test_households), (select id from hp_test_users where n = 2))$$, 'el propietario puede transferir el hogar');
select is((select role::text from public.household_members where household_id = (select a_id from hp_test_households) and user_id = (select id from hp_test_users where n = 2)), 'owner', 'el nuevo propietario recibe el rol owner');
select is((select created_by from public.households where id = (select a_id from hp_test_households)), (select id from hp_test_users where n = 2), 'households.created_by sigue al propietario');
select throws_ok($$select public.transfer_household_ownership((select a_id from hp_test_households), (select id from hp_test_users where n = 1))$$, 'Solo el propietario actual puede transferir la propiedad', 'el propietario anterior ya no puede transferir');

select * from finish();
rollback;
