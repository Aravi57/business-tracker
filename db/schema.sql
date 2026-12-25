-- Business tracker on Neon. Safe to run more than once.
create table if not exists bt_categories (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income','expense','office')),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (kind, name),
  unique (id, kind)
);

create table if not exists bt_entries (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income','expense')),
  amount numeric(14,2) not null check (amount > 0),
  gst numeric(14,2) not null default 0,
  occurred_on date not null,
  category_id uuid,
  party text not null default '' check (char_length(party) <= 120),
  note text not null default '' check (char_length(note) <= 1000),
  method text not null default 'UPI' check (method in ('UPI','Cash','Bank transfer','Card','Cheque','Other')),
  paid boolean not null default true,
  created_at timestamptz not null default now(),
  check (gst >= 0 and gst < amount),
  foreign key (category_id) references bt_categories (id) on delete set null
);
create index if not exists bt_entries_date on bt_entries (occurred_on desc);
create index if not exists bt_entries_category on bt_entries (category_id, kind);

-- One bill per order. Its sale and expenses are the entries that point to it.
create table if not exists bt_bills (
  id uuid primary key default gen_random_uuid(),
  bill_no text not null check (bill_no = btrim(bill_no) and char_length(bill_no) between 1 and 30),
  bill_date date not null,
  customer text not null default '' check (char_length(customer) <= 120),
  note text not null default '' check (char_length(note) <= 1000),
  created_at timestamptz not null default now()
);
create unique index if not exists bt_bills_no on bt_bills (lower(bill_no));
alter table bt_entries add column if not exists bill_id uuid references bt_bills (id) on delete cascade;
create index if not exists bt_entries_bill on bt_entries (bill_id);

-- Labourers and the fixed amount each is paid per bill. Someone with past work is hidden, not deleted.
create table if not exists bt_labourers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  salary numeric(12,2) not null check (salary > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists bt_labourers_name on bt_labourers (lower(name)) where active;
-- A labour payment is an expense entry that names its labourer. It keeps the amount paid at the time.
alter table bt_entries add column if not exists labourer_id uuid references bt_labourers (id) check (labourer_id is null or kind = 'expense');
create index if not exists bt_entries_labourer on bt_entries (labourer_id);

-- Money received or paid towards an entry, by date. One payment can cover several entries: they share a batch.
create table if not exists bt_payments (
  id uuid primary key default gen_random_uuid(),
  batch uuid not null,
  entry_id uuid not null references bt_entries (id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0),
  paid_on date not null,
  created_at timestamptz not null default now()
);
create index if not exists bt_payments_entry on bt_payments (entry_id);

-- GST owed to the government on income in a category, as a percentage of the amount. Entries keep the GST worked out when saved.
alter table bt_categories add column if not exists gst_rate numeric(5,2) not null default 0 check (gst_rate >= 0 and gst_rate < 100 and (kind = 'income' or gst_rate = 0));

-- Money lent to a labourer and money returned. A loan, so it is never an expense or part of the profit.
create table if not exists bt_advances (
  id uuid primary key default gen_random_uuid(),
  labourer_id uuid not null references bt_labourers (id),
  kind text not null check (kind in ('given','returned')),
  amount numeric(12,2) not null check (amount > 0),
  on_date date not null,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists bt_advances_labourer on bt_advances (labourer_id);

-- Stock. A product's stock is the sum of its moves: plus when added, minus when used on a bill or corrected down.
create table if not exists bt_products (
  id uuid primary key default gen_random_uuid(),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 80),
  unit text not null default '' check (char_length(unit) <= 20),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists bt_products_name on bt_products (lower(name)) where active;
create table if not exists bt_stock_moves (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references bt_products (id),
  bill_id uuid references bt_bills (id) on delete cascade, -- deleting a bill puts its products back
  qty numeric(12,3) not null check (qty <> 0 and (bill_id is null or qty < 0)),
  on_date date not null,
  note text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists bt_stock_moves_product on bt_stock_moves (product_id);
create index if not exists bt_stock_moves_bill on bt_stock_moves (bill_id);
-- Stock can never go below zero, even when two devices save at once.
create or replace function bt_check_stock() returns trigger language plpgsql as $$
declare p uuid := case when tg_op = 'DELETE' then old.product_id else new.product_id end;
begin
  perform 1 from bt_products where id = p for update;
  if (select sum(qty) from bt_stock_moves where product_id = p) < 0 then raise exception 'Not enough stock' using errcode = 'BT001'; end if;
  return null;
end $$;
create or replace trigger bt_stock_moves_check after insert or update or delete on bt_stock_moves for each row execute function bt_check_stock();

-- Replaces everything with a backup made by the app. One call, so it either all works or nothing changes.
-- When a column is added to a table, fill it in here for backups made before that.
create or replace function bt_restore(d jsonb) returns void language plpgsql as $$
begin
  delete from bt_payments; delete from bt_stock_moves; delete from bt_advances; delete from bt_entries;
  delete from bt_bills; delete from bt_labourers; delete from bt_products; delete from bt_categories;
  insert into bt_categories select * from jsonb_populate_recordset(null::bt_categories, d->'categories');
  insert into bt_labourers select * from jsonb_populate_recordset(null::bt_labourers, d->'labourers');
  insert into bt_products select * from jsonb_populate_recordset(null::bt_products, d->'products');
  insert into bt_bills select * from jsonb_populate_recordset(null::bt_bills, d->'bills');
  insert into bt_entries select * from jsonb_populate_recordset(null::bt_entries, d->'entries');
  insert into bt_payments select * from jsonb_populate_recordset(null::bt_payments, d->'payments');
  insert into bt_advances select * from jsonb_populate_recordset(null::bt_advances, d->'advances');
  insert into bt_stock_moves select * from jsonb_populate_recordset(null::bt_stock_moves, d->'stock_moves');
end $$;

-- Office categories are for office entries, income or expense, and for products. Other categories fit only their own kind.
alter table bt_categories drop constraint if exists bt_categories_kind_check;
alter table bt_categories add constraint bt_categories_kind_check check (kind in ('income','expense','office'));
do $$ declare c text; begin -- databases made before office categories tied the two kinds together
  for c in select conname from pg_constraint where conrelid = 'bt_entries'::regclass and confrelid = 'bt_categories'::regclass and cardinality(conkey) = 2 loop
    execute format('alter table bt_entries drop constraint %I', c);
    alter table bt_entries add foreign key (category_id) references bt_categories (id) on delete set null;
  end loop;
end $$;
create or replace function bt_check_category() returns trigger language plpgsql as $$
begin
  if exists (select 1 from bt_categories where id = new.category_id and kind not in (new.kind, 'office')) then raise exception 'Category of another kind' using errcode = '23514'; end if;
  return new;
end $$;
create or replace trigger bt_entries_category_check before insert or update of category_id, kind on bt_entries for each row execute function bt_check_category();
alter table bt_products add column if not exists category_id uuid references bt_categories (id) on delete set null;
-- Stock bought with an office entry. Deleting the entry takes the stock out again.
alter table bt_stock_moves add column if not exists entry_id uuid references bt_entries (id) on delete cascade check (entry_id is null or (qty > 0 and bill_id is null));
create index if not exists bt_stock_moves_entry on bt_stock_moves (entry_id);
