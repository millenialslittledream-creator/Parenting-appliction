-- Little Dream. Everything lives in `parenting`, which the Supabase Data API does not expose.
create schema if not exists parenting;
set local search_path to parenting;

-- F01 accounts
create table users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  name text not null check (length(name) between 1 and 80),
  perspective text not null default 'parent' check (perspective in ('mom','dad','partner','parent')),
  interests text[] not null default '{}',
  email_opt_in boolean not null default false,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  user_id uuid not null references users on delete cascade,
  staff_unlocked boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 1,
  primary key (key, window_start)
);

-- One active link per adult. The link id is the sharing generation: re-linking makes a new one.
create table partner_links (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references users on delete cascade,
  user_b uuid not null references users on delete cascade,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (user_a <> user_b)
);
create unique index partner_links_a on partner_links (user_a) where ended_at is null;
create unique index partner_links_b on partner_links (user_b) where ended_at is null;

create table invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references users on delete cascade,
  email text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users on delete cascade,
  kind text not null check (kind in ('pregnancy','child')),
  name text not null check (length(name) between 1 and 60),
  due_date date,
  birth_date date,
  status text not null default 'active' check (status in ('active','paused','ended','transitioned')),
  revision int not null default 1,
  created_at timestamptz not null default now()
);

-- F02 tasks (shared with a linked partner) and F05 records (private until shared)
create table tasks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users on delete cascade,
  profile_id uuid references profiles on delete set null,
  content_id uuid,
  title text not null check (length(title) between 1 and 160),
  done_at timestamptz,
  done_by uuid references users on delete set null,
  revision int not null default 1,
  created_at timestamptz not null default now()
);

create table records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references users on delete cascade,
  profile_id uuid not null references profiles on delete cascade,
  kind text not null check (kind in ('milestone','dose')),
  item_key text,
  title text not null check (length(title) between 1 and 120),
  dose_label text check (length(dose_label) <= 40),
  on_date date,
  note text check (length(note) <= 500),
  shared_link_id uuid references partner_links on delete set null,
  revision int not null default 1,
  updated_by uuid references users on delete set null,
  created_at timestamptz not null default now()
);

-- F04 content. `published` is the live snapshot; the other columns are the working draft.
create table content (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  stage text not null check (stage in ('pregnancy','child')),
  from_point int not null,
  to_point int not null,
  topic text not null,
  format text not null default 'guide' check (format in ('guide','checklist','video','tutorial','qa')),
  perspective text not null default 'all' check (perspective in ('all','mom','dad')),
  title text not null,
  summary text not null,
  body text not null,
  author text not null,
  reviewer text,
  reviewed_on date,
  sources text not null default '',
  suggested_task text,
  status text not null default 'draft' check (status in ('draft','in_review','changes_requested','approved','published','withdrawn')),
  review_note text,
  published jsonb,
  replacement_slug text,
  revision int not null default 1,
  updated_at timestamptz not null default now()
);

create table content_log (
  id bigint generated always as identity primary key,
  content_id uuid not null references content on delete cascade,
  revision int not null,
  action text not null,
  actor_id uuid references users on delete set null,
  note text,
  at timestamptz not null default now()
);

-- F05 reference schedule. `from_point` is a pregnancy week or a child age in months.
create table schedule_items (
  key text primary key,
  kind text not null check (kind in ('vaccine','milestone')),
  stage text not null check (stage in ('pregnancy','child')),
  from_point int not null,
  to_point int not null,
  label text not null,
  detail text not null,
  version text not null,
  source text not null,
  reviewer text not null,
  active boolean not null default true
);

-- Snooze and "stop" survive schedule versions because they key on item_key.
create table reminder_prefs (
  user_id uuid not null references users on delete cascade,
  profile_id uuid not null references profiles on delete cascade,
  item_key text not null,
  suppressed boolean not null default false,
  snoozed_until date,
  primary key (user_id, profile_id, item_key)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users on delete cascade,
  kind text not null,
  title text not null,
  body text not null default '',
  link text,
  dedupe_key text unique,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- Outbound email and SMS (simulated delivery)
create table messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('email','sms')),
  recipient text not null,
  purpose text not null,
  event_id uuid,
  subject text not null default '',
  body text not null,
  status text not null check (status in ('sent','failed','suppressed')),
  dedupe_key text not null unique,
  created_at timestamptz not null default now()
);

create table suppressions (
  channel text not null,
  recipient text not null,
  source_guest uuid not null, -- one row per link; a link can only remove its own
  at timestamptz not null default now(),
  primary key (channel, recipient, source_guest)
);

-- F06 F07 F11 catalog, stock, orders
create table products (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null,
  category text not null,
  custom_max_len int not null default 0,
  return_terms text not null,
  delivery_note text not null default '',
  active boolean not null default true
);

create table variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products on delete cascade,
  sku text not null unique,
  label text not null,
  price_cents int not null check (price_cents >= 0),
  cost_cents int not null default 0 check (cost_cents >= 0),
  on_hand int not null default 0 check (on_hand >= 0),
  low_stock_at int not null default 2
);

create table stock_ledger (
  id bigint generated always as identity primary key,
  variant_id uuid not null references variants on delete cascade,
  delta int not null,
  reason text not null,
  ref text,
  actor_id uuid references users on delete set null,
  at timestamptz not null default now()
);

create table wishlist (
  user_id uuid not null references users on delete cascade,
  variant_id uuid not null references variants on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, variant_id)
);

create table discounts (
  code text primary key,
  percent int not null check (percent between 1 and 90),
  min_subtotal_cents int not null default 0,
  expires_on date,
  active boolean not null default true
);

-- Missing destination means checkout is blocked, never guessed.
create table destinations (
  state text primary key,
  tax_bps int not null check (tax_bps >= 0),
  standard_cents int not null,
  express_cents int not null
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity (start with 1001),
  user_id uuid references users on delete set null,
  access_token text not null unique,
  idempotency_key text not null unique,
  payload_hash text not null,
  email text not null,
  address jsonb not null,
  delivery text not null,
  gift_message text,
  discount_code text,
  subtotal_cents int not null,
  discount_cents int not null,
  shipping_cents int not null,
  tax_cents int not null,
  total_cents int not null,
  status text not null check (status in ('pending_payment','paid','processing','shipped','delivered','cancelled','refunded','partially_refunded','needs_review')),
  payment_status text not null check (payment_status in ('pending','paid','declined','refunded','partially_refunded')),
  reserved_until timestamptz,
  created_at timestamptz not null default now()
);

create table order_lines (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders on delete cascade,
  variant_id uuid not null references variants,
  sku text not null,
  name text not null,
  label text not null,
  unit_cents int not null,
  qty int not null check (qty > 0),
  customization text,
  shipped_qty int not null default 0,
  refunded_qty int not null default 0,
  restocked_qty int not null default 0
);

create table payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders on delete cascade,
  event_id uuid,
  kind text not null check (kind in ('charge','refund')),
  amount_cents int not null,
  outcome text not null,
  reference text not null unique,
  at timestamptz not null default now()
);

create table shipments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders on delete cascade,
  tracking text not null,
  lines jsonb not null,
  delivered_at timestamptz,
  at timestamptz not null default now()
);

-- F08 F09 events and guests
create table templates (
  id text primary key,
  name text not null,
  event_type text not null,
  price_cents int not null default 0,
  theme text not null
);

create table events (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references users on delete cascade,
  template_id text not null references templates,
  bespoke boolean not null default false,
  title text not null,
  host_name text not null,
  starts_at timestamp not null,
  timezone text not null,
  location text not null,
  description text not null default '',
  deadline date not null,
  max_party int not null default 4 check (max_party between 1 and 20),
  open_rsvp boolean not null default false,
  status text not null default 'draft' check (status in ('draft','published','cancelled')),
  share_token text unique,
  tip_cents int not null default 0 check (tip_cents >= 0),
  paid boolean not null default false,
  revision int not null default 1,
  created_at timestamptz not null default now()
);

create table guests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  name text not null check (length(name) between 1 and 80),
  email text,
  phone text,
  token text not null unique,
  client_key text unique,
  email_ok boolean not null default false,
  sms_ok boolean not null default false,
  max_party int not null check (max_party between 1 and 20),
  response text not null default 'invited' check (response in ('invited','attending','declined')),
  adults int not null default 0 check (adults >= 0),
  children int not null default 0 check (children >= 0),
  note text check (length(note) <= 300),
  responded_at timestamptz,
  created_at timestamptz not null default now()
);

create table design_requests (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references events on delete cascade,
  brief text not null check (length(brief) between 1 and 2000),
  status text not null default 'requested' check (status in ('requested','quoted','proof_ready','changes','approved')),
  price_cents int,
  revisions_allowed int not null default 2,
  revisions_used int not null default 0,
  turnaround_days int,
  proof_version int not null default 0,
  proof_text text,
  change_note text,
  approved_hash text,
  updated_at timestamptz not null default now()
);

-- F10 F11 staff, suppliers, purchasing
create table staff_roles (
  user_id uuid not null references users on delete cascade,
  role text not null check (role in ('owner','editor','reviewer','merch','inventory','fulfillment','design')),
  primary key (user_id, role)
);

create table audit (
  id bigint generated always as identity primary key,
  actor_id uuid references users on delete set null,
  action text not null,
  entity text not null,
  entity_id text not null,
  at timestamptz not null default now()
);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact text not null default '',
  terms text not null default '',
  lead_days int not null default 14,
  active boolean not null default true
);

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity (start with 501),
  supplier_id uuid not null references suppliers,
  status text not null default 'draft' check (status in ('draft','approved','partly_received','received','cancelled')),
  expected_on date,
  created_at timestamptz not null default now()
);

create table po_lines (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references purchase_orders on delete cascade,
  variant_id uuid not null references variants,
  qty int not null check (qty > 0),
  unit_cost_cents int not null check (unit_cost_cents >= 0),
  received int not null default 0,
  rejected int not null default 0,
  damaged int not null default 0
);

create table receipts (
  id uuid primary key default gen_random_uuid(),
  po_id uuid not null references purchase_orders,
  idempotency_key text not null unique,
  lines jsonb not null,
  actor_id uuid references users on delete set null,
  at timestamptz not null default now()
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references suppliers,
  po_id uuid references purchase_orders,
  number text not null,
  total_cents int not null check (total_cents >= 0),
  paid_cents int not null default 0 check (paid_cents >= 0),
  possible_duplicate boolean not null default false,
  created_at timestamptz not null default now()
);

-- F12 local directory
create table providers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null check (category in ('photographer','decorator','event_manager')),
  city text not null,
  description text not null default '',
  phone text,
  email text,
  website text check (website is null or website like 'https://%'),
  offer text,
  offer_code text,
  offer_expires date,
  verified_on date,
  active boolean not null default true
);

create index profiles_owner on profiles (owner_id);
create index tasks_owner on tasks (owner_id);
create index records_owner on records (owner_id);
create index records_profile on records (profile_id);
create index events_host on events (host_id);
create index guests_event on guests (event_id);
create index order_lines_order on order_lines (order_id);
create index order_lines_variant on order_lines (variant_id);
create index variants_product on variants (product_id);
