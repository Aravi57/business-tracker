-- Business tracker on Neon. Safe to run more than once.
create table if not exists bt_categories (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('income','expense')),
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
  -- a category can only be used on entries of its own kind
  foreign key (category_id, kind) references bt_categories (id, kind) on delete set null (category_id)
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
