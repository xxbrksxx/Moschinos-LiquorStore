-- Run this once in Supabase: SQL Editor > New query > paste > Run.
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null,
  created_at timestamptz not null default now(),
  name text not null,
  phone text not null,            -- stored as 233XXXXXXXXX
  email text,
  address text not null,
  notes text,
  items jsonb not null,           -- [{name, qty, price}]
  subtotal numeric(12,2) not null,
  delivery_fee numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  payment_method text not null check (payment_method in ('paystack','cod')),
  payment_status text not null default 'pending' check (payment_status in ('pending','paid','cod','failed','mismatch')),
  status text not null default 'new' check (status in ('new','confirmed','preparing','out_for_delivery','delivered','cancelled')),
  paystack_transaction_id text,
  paid_at timestamptz,
  rider_name text,
  rider_phone text,
  status_updated_at timestamptz not null default now(),
  age_confirmed boolean not null default true
);
create index if not exists orders_phone_idx on orders (phone, created_at desc);
create index if not exists orders_status_idx on orders (status, created_at desc);

create table if not exists order_messages (
  id bigint generated always as identity primary key,
  order_ref text,
  channel text,
  kind text,
  recipient text,
  ok boolean,
  detail text,
  created_at timestamptz not null default now()
);

-- Lock the tables: only the server (service role key) can read or write them.
alter table orders enable row level security;
alter table order_messages enable row level security;
