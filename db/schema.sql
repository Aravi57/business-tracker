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

create table if not exists bt_login_attempts (
  ip text primary key,
  failures int not null,
  window_start timestamptz not null default now()
);
