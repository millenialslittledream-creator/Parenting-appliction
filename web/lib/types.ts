export type StageInfo = {
  stage: "pregnancy" | "child";
  point: number | null;
  label: string;
  eligible: boolean;
  aged_out?: boolean;
};

export type Profile = {
  id: string;
  kind: "pregnancy" | "child";
  name: string;
  due_date: string | null;
  birth_date: string | null;
  status: "active" | "paused" | "ended" | "transitioned";
  revision: number;
  mine: boolean;
  stage_info: StageInfo;
};

export type User = {
  id: string;
  email: string;
  name: string;
  perspective: "mom" | "dad" | "partner" | "parent";
  interests: string[];
  email_opt_in: boolean;
};

export type Me = {
  user: User | null;
  partner: { name: string; email: string } | null;
  profiles: Profile[];
  invites_sent: { id: string; email: string; expires_at: string; status: string }[];
  staff_roles: string[];
  staff_unlocked: boolean;
};

export type GuideCard = {
  slug: string;
  title: string;
  summary: string;
  topic: string;
  format: string;
  perspective: string;
  stage: "pregnancy" | "child";
  from_point: number;
  to_point: number;
};

export type Guide = GuideCard & {
  body: string;
  author: string;
  reviewer: string | null;
  reviewed_on: string | null;
  sources: string;
  suggested_task: string | null;
  withdrawn?: boolean;
  replacement_slug?: string | null;
};

export type Task = {
  id: string;
  title: string;
  profile_id: string | null;
  profile_name: string | null;
  done_at: string | null;
  done_by_name: string | null;
  owner_name: string;
  revision: number;
  mine: boolean;
};

export type CareRecord = {
  id: string;
  profile_id: string;
  profile_name: string;
  kind: "milestone" | "dose";
  item_key: string | null;
  title: string;
  dose_label: string | null;
  on_date: string | null;
  note: string | null;
  revision: number;
  mine: boolean;
  shared: boolean;
  owner_name: string;
  edited_by: string | null;
};

export type Suggestion = {
  key: string;
  kind: "vaccine" | "milestone";
  label: string;
  detail: string;
  version: string;
  source: string;
  reviewer: string;
  status: "recorded" | "stopped" | "snoozed" | "unknown";
  window: "upcoming" | "earlier" | "now";
  profile_id?: string;
  profile_name?: string;
};

export type Variant = { id: string; sku: string; label: string; price_cents: number; available: number };

export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  custom_max_len: number;
  return_terms: string;
  delivery_note: string;
  variants: Variant[];
};

export type OrderLine = {
  id: string;
  name: string;
  label: string;
  sku: string;
  unit_cents: number;
  qty: number;
  customization: string | null;
  shipped_qty: number;
  refunded_qty: number;
};

export type Totals = {
  subtotal_cents: number;
  discount_cents: number;
  shipping_cents: number;
  tax_cents: number;
  total_cents: number;
};

export type Order = Totals & {
  id?: string;
  number: number;
  token: string;
  status: string;
  payment_status: string;
  email: string;
  address: { name: string; line1: string; line2: string; city: string; state: string; zip: string };
  delivery: string;
  gift_message: string | null;
  reserved_until: string | null;
  created_at: string;
  lines: OrderLine[];
  shipments: { tracking: string; at: string; delivered_at: string | null }[];
  payments: { kind: string; amount_cents: number; outcome: string; at: string }[];
};

export type Template = { id: string; name: string; event_type: string; price_cents: number; theme: string };

export type EventData = {
  id: string;
  template_id: string;
  bespoke: boolean;
  title: string;
  host_name: string;
  starts_at: string;
  timezone: string;
  location: string;
  description: string;
  deadline: string;
  max_party: number;
  open_rsvp: boolean;
  status: "draft" | "published" | "cancelled";
  share_token: string | null;
  paid: boolean;
  revision: number;
};

export type Guest = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  token: string;
  email_ok: boolean;
  sms_ok: boolean;
  max_party: number;
  response: "invited" | "attending" | "declined";
  adults: number;
  children: number;
  note: string | null;
};

export type EventDetail = {
  event: EventData;
  template: Template;
  guests: Guest[];
  counts: Record<"invited" | "awaiting" | "attending" | "declined" | "adults" | "children", number>;
  design: {
    status: string;
    brief: string;
    price_cents: number | null;
    revisions_allowed: number;
    revisions_used: number;
    turnaround_days: number | null;
    proof_version: number;
    proof_text: string | null;
    change_note: string | null;
    approval_current: boolean | null;
  } | null;
  fee_due_cents: number | null;
  messages: { channel: string; purpose: string; recipient: string; status: string; created_at: string }[];
};
