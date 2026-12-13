"use client";

import { ActionButton, Badge, Field, Form } from "@/components/ui";
import { api } from "@/lib/api";
import { cents, money, words } from "@/lib/format";
import { Loaded, type TabProps } from "./shared";

type Row = {
  variant_id: string;
  product_id: string;
  name: string;
  active: boolean;
  sku: string;
  label: string;
  price_cents: number;
  on_hand: number;
  reserved: number;
};

function VariantRow({ row, roles, reload }: { row: Row; reload: () => void } & TabProps) {
  const can = (role: string) => roles.includes(role) || roles.includes("owner");
  return (
    <li className="panel grid gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            {row.name}, {row.label}
          </p>
          <p className="muted">
            {row.sku}, {money(row.price_cents)}, {row.on_hand} on hand, {row.reserved} held
          </p>
        </div>
        {!row.active && <Badge tone="warn">Suspended</Badge>}
      </div>
      {can("merch") && (
        <ActionButton
          action={async () => {
            await api(`/staff/products/${row.product_id}`, "PATCH", { active: !row.active });
            reload();
          }}
        >
          {row.active ? "Suspend product" : "Sell product"}
        </ActionButton>
      )}
      {can("inventory") && (
        <Form
          submit="Adjust stock"
          resetOnSuccess
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={async ({ delta, reason }) => {
            await api(`/staff/variants/${row.variant_id}/adjust`, "POST", { delta: Number(delta), reason });
            reload();
          }}
        >
          <Field label="Change (+ or -)">
            <input className="input" type="number" name="delta" required />
          </Field>
          <Field label="Reason">
            <input className="input" name="reason" required minLength={3} maxLength={200} />
          </Field>
        </Form>
      )}
      {roles.includes("owner") && (
        <Form
          submit="Set price"
          resetOnSuccess
          onSubmit={async ({ price }) => {
            await api(`/staff/variants/${row.variant_id}`, "PATCH", { price_cents: cents(price) });
            reload();
          }}
        >
          <Field label="Price in dollars">
            <input className="input" type="number" name="price" required min={0} step="0.01" />
          </Field>
        </Form>
      )}
    </li>
  );
}

function NewProduct({ reload }: { reload: () => void }) {
  return (
    <details className="panel">
      <summary className="cursor-pointer font-medium">New product</summary>
      <div className="mt-3">
        <Form
          submit="Add product"
          resetOnSuccess
          onSubmit={async (values) => {
            await api("/staff/products", "POST", { ...values, custom_max_len: Number(values.custom_max_len) });
            reload();
          }}
        >
          {[["slug", "Address"], ["name", "Name"], ["category", "Category"], ["description", "Description"], ["return_terms", "Return terms"]].map(
            ([name, label]) => (
              <Field key={name} label={label}>
                <input className="input" name={name} required minLength={2} />
              </Field>
            ),
          )}
          <Field label="Delivery note">
            <input className="input" name="delivery_note" />
          </Field>
          <Field label="Personalisation length (0 for none)">
            <input className="input" type="number" name="custom_max_len" min={0} max={100} defaultValue={0} />
          </Field>
        </Form>
      </div>
    </details>
  );
}

function NewVariant({ rows, reload }: { rows: Row[]; reload: () => void }) {
  const products = [...new Map(rows.map((row) => [row.product_id, row.name]))];
  return (
    <details className="panel">
      <summary className="cursor-pointer font-medium">New option for a product</summary>
      <div className="mt-3">
        <Form
          submit="Add option"
          resetOnSuccess
          onSubmit={async ({ product_id, sku, label, price }) => {
            await api("/staff/variants", "POST", { product_id, sku, label, price_cents: cents(price) });
            reload();
          }}
        >
          <Field label="Product">
            <select className="input" name="product_id" required>
              {products.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="SKU">
            <input className="input" name="sku" required minLength={2} />
          </Field>
          <Field label="Option label">
            <input className="input" name="label" required />
          </Field>
          <Field label="Price in dollars">
            <input className="input" type="number" name="price" required min={0} step="0.01" />
          </Field>
        </Form>
      </div>
    </details>
  );
}

export function Stock({ roles }: TabProps) {
  return (
    <Loaded<Row[]> path="/staff/products">
      {(rows, reload) => (
        <div className="grid gap-4">
          {(roles.includes("owner") || roles.includes("merch")) && <NewProduct reload={reload} />}
          {roles.includes("owner") && <NewVariant rows={rows} reload={reload} />}
          <ul className="grid gap-3 lg:grid-cols-2">
            {rows.map((row) => <VariantRow key={row.variant_id} row={row} roles={roles} reload={reload} />)}
          </ul>
        </div>
      )}
    </Loaded>
  );
}

type Purchase = {
  id: string;
  number: number;
  supplier: string;
  supplier_id: string;
  status: string;
  lines: { id: string; sku: string; qty: number; received: number; rejected: number; damaged: number }[];
};
type Books = {
  suppliers: { id: string; name: string }[];
  purchase_orders: Purchase[];
  invoices: { id: string; supplier: string; number: string; total_cents: number; paid_cents: number; status: string; possible_duplicate: boolean }[];
};

function Receive({ order, reload }: { order: Purchase; reload: () => void }) {
  return (
    <Form
      submit="Receive"
      resetOnSuccess
      onSubmit={async (values) => {
        const lines = order.lines.map((line) => ({
          line_id: line.id,
          received: Number(values[`ok-${line.id}`] || 0),
          damaged: Number(values[`bad-${line.id}`] || 0),
        }));
        await api("/staff/receipts", "POST", { po_id: order.id, idempotency_key: crypto.randomUUID(), lines });
        reload();
      }}
    >
      {order.lines.map((line) => (
        <div key={line.id} className="grid grid-cols-2 gap-3">
          <Field label={`${line.sku}: accepted`}>
            <input className="input" type="number" name={`ok-${line.id}`} min={0} max={line.qty - line.received} defaultValue={0} />
          </Field>
          <Field label="Damaged">
            <input className="input" type="number" name={`bad-${line.id}`} min={0} defaultValue={0} />
          </Field>
        </div>
      ))}
    </Form>
  );
}

function NewPurchase({ suppliers, reload }: { suppliers: Books["suppliers"]; reload: () => void }) {
  return (
    <Loaded<Row[]> path="/staff/products">
      {(rows) => (
        <Form
          submit="Draft purchase order"
          resetOnSuccess
          onSubmit={async ({ supplier_id, variant_id, qty, cost }) => {
            await api("/staff/purchase-orders", "POST", {
              supplier_id,
              lines: [{ variant_id, qty: Number(qty), unit_cost_cents: cents(cost) }],
            });
            reload();
          }}
        >
          <Field label="Supplier">
            <select className="input" name="supplier_id" required>
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Item">
            <select className="input" name="variant_id" required>
              {rows.map((row) => (
                <option key={row.variant_id} value={row.variant_id}>
                  {row.name}, {row.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantity">
            <input className="input" type="number" name="qty" min={1} required />
          </Field>
          <Field label="Unit cost in dollars">
            <input className="input" type="number" name="cost" min={0} step="0.01" required />
          </Field>
        </Form>
      )}
    </Loaded>
  );
}

function Invoices({ books, reload }: { books: Books; reload: () => void }) {
  return (
    <section className="panel grid gap-3">
      <h2>Supplier invoices</h2>
      <p className="muted">Recording a payment here moves no money.</p>
      {books.suppliers.length > 0 && (
        <Form
          submit="Add invoice"
          resetOnSuccess
          className="grid gap-3 sm:grid-cols-3"
          onSubmit={async ({ supplier_id, number, total }) => {
            await api("/staff/invoices", "POST", { supplier_id, number, total_cents: cents(total) });
            reload();
          }}
        >
          <Field label="Supplier">
            <select className="input" name="supplier_id">
              {books.suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Invoice number">
            <input className="input" name="number" required />
          </Field>
          <Field label="Total in dollars">
            <input className="input" type="number" name="total" min={0} step="0.01" required />
          </Field>
        </Form>
      )}
      <ul className="divide-y divide-line">
        {books.invoices.map((invoice) => (
          <li key={invoice.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
            <span className="grow">
              {invoice.supplier} {invoice.number}: {money(invoice.paid_cents)} of {money(invoice.total_cents)}, {invoice.status}
            </span>
            {invoice.possible_duplicate && <Badge tone="warn">Possible duplicate</Badge>}
            {invoice.paid_cents < invoice.total_cents && (
              <ActionButton
                action={async () => {
                  await api(`/staff/invoices/${invoice.id}/pay`, "POST", { amount_cents: invoice.total_cents - invoice.paid_cents });
                  reload();
                }}
              >
                Record paid in full
              </ActionButton>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Purchasing() {
  return (
    <Loaded<Books> path="/staff/purchasing">
      {(books, reload) => (
        <div className="grid gap-5 lg:grid-cols-2">
          <section className="panel grid content-start gap-3">
            <h2>Suppliers</h2>
            <p className="text-sm">{books.suppliers.map((s) => s.name).join(", ") || "None yet."}</p>
            <Form
              submit="Add supplier"
              resetOnSuccess
              onSubmit={async (values) => {
                await api("/staff/suppliers", "POST", { ...values, lead_days: Number(values.lead_days) });
                reload();
              }}
            >
              <Field label="Name">
                <input className="input" name="name" required minLength={2} />
              </Field>
              <Field label="Contact">
                <input className="input" name="contact" />
              </Field>
              <Field label="Lead time in days">
                <input className="input" type="number" name="lead_days" defaultValue={14} min={0} />
              </Field>
            </Form>
          </section>
          <section className="panel grid content-start gap-3">
            <h2>Purchase orders</h2>
            {books.suppliers.length > 0 && <NewPurchase suppliers={books.suppliers} reload={reload} />}
            {books.purchase_orders.map((order) => (
              <div key={order.id} className="grid gap-2 border-t border-line pt-3 text-sm">
                <p className="font-medium">
                  PO {order.number}, {order.supplier}, {words(order.status)}
                </p>
                <p className="muted">
                  {order.lines.map((l) => `${l.sku}: ${l.received} of ${l.qty} received, ${l.damaged + l.rejected} damaged or rejected`).join("; ")}
                </p>
                {order.status === "draft" && (
                  <ActionButton
                    action={async () => {
                      await api(`/staff/purchase-orders/${order.id}/approve`, "POST");
                      reload();
                    }}
                  >
                    Approve
                  </ActionButton>
                )}
                {["approved", "partly_received"].includes(order.status) && <Receive order={order} reload={reload} />}
              </div>
            ))}
          </section>
          <div className="lg:col-span-2">
            <Invoices books={books} reload={reload} />
          </div>
        </div>
      )}
    </Loaded>
  );
}
