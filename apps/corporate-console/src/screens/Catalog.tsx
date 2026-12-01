import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { TogivaApiError } from "@mrcow/api-client";
import { hasOrganizationPermission, useSession } from "@mrcow/auth";
import type { DealAdmin, DealInput, LocationSummary, RewardAdmin, RewardInput, StaffMembership } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Field, LoadingState, Modal, PageHeader, StatusPill, Table, useToast, type StatusTone } from "@mrcow/ui";
import { asApiError, Check, errorText, fromDateInput, fromMinor, money, Select, toDateInput, toMinor } from "./forms";

type Status = RewardAdmin["status"];
const STATUS: Record<Status, { label: string; tone: StatusTone }> = {
  draft: { label: "Draft", tone: "neutral" }, active: { label: "Live", tone: "success" }, paused: { label: "Paused", tone: "warning" }, retired: { label: "Retired", tone: "neutral" },
};
const CATEGORIES: RewardAdmin["category"][] = ["food", "drink", "side", "upgrade", "discount", "merchandise", "birthday", "exclusive", "limited_time", "surprise"];
const label = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

function useStores(organizationId: string) {
  const { api } = useSession();
  const [stores, setStores] = useState<LocationSummary[]>([]);
  useEffect(() => {
    void api.listLocations(organizationId, { limit: 200 }).then((p) => setStores(p.items.filter((l) => l.status !== "closed")), () => setStores([]));
  }, [api, organizationId]);
  return stores;
}

function StorePicker({ stores, value, onChange }: { stores: LocationSummary[]; value: string[] | null; onChange: (v: string[] | null) => void }) {
  return (
    <fieldset className="check-group">
      <legend>Stores</legend>
      <Check label="Every participating store" checked={value === null} onChange={(all) => onChange(all ? null : [])} />
      {value !== null ? stores.map((s) => (
        <Check key={s.id} label={s.name} checked={value.includes(s.id)} onChange={(on) => onChange(on ? [...value, s.id] : value.filter((x) => x !== s.id))} />
      )) : null}
    </fieldset>
  );
}

const storesText = (ids: string[] | null, stores: LocationSummary[]) =>
  ids === null ? "All stores" : ids.length === 0 ? "No stores" : ids.map((id) => stores.find((s) => s.id === id)?.name ?? "Unknown store").join(", ");

/** The reward menu (costs points) and deals (free, limited time, including the sign-up gift). */
export function CatalogScreen({ organizationId, membership }: { organizationId: string; membership: StaffMembership }) {
  const canManage = hasOrganizationPermission(membership, "rewards.manage");
  const stores = useStores(organizationId);
  return (
    <>
      <PageHeader title="Rewards & deals" description="What members can add to their order. Rewards cost points; deals are free for a limited time." />
      <div className="ui-stack">
        <Rewards organizationId={organizationId} canManage={canManage} stores={stores} />
        <Deals organizationId={organizationId} canManage={canManage} stores={stores} />
      </div>
    </>
  );
}

// ---- Rewards ------------------------------------------------------------------

type RewardForm = { name: string; description: string; category: RewardAdmin["category"]; points: string; status: Status; posRef: string; from: string; until: string; locationIds: string[] | null; holdMinutes: string };
const rewardForm = (r?: RewardAdmin): RewardForm => ({
  name: r?.name ?? "", description: r?.description ?? "", category: r?.category ?? "food", points: r ? String(r.pointsCost) : "", status: r?.status ?? "draft",
  posRef: r?.posDiscountRef ?? "", from: toDateInput(r?.availableFrom ?? null), until: toDateInput(r?.availableUntil ?? null), locationIds: r?.locationIds ?? null,
  holdMinutes: String((r?.holdTtlSeconds ?? 1800) / 60),
});
const rewardBody = (f: RewardForm): RewardInput => ({
  name: f.name.trim(), description: f.description.trim() || null, category: f.category, pointsCost: Math.round(Number(f.points)), status: f.status,
  posDiscountRef: f.posRef.trim() || null, availableFrom: fromDateInput(f.from), availableUntil: fromDateInput(f.until), locationIds: f.locationIds,
  holdTtlSeconds: Math.round(Number(f.holdMinutes) * 60),
});

function Rewards({ organizationId, canManage, stores }: { organizationId: string; canManage: boolean; stores: LocationSummary[] }) {
  const { api } = useSession();
  const toast = useToast();
  const [rows, setRows] = useState<RewardAdmin[] | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: RewardForm } | null>(null);
  const [formError, setFormError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await api.admin.rewards.list(organizationId)).items); } catch (e) { setError(asApiError(e)); }
  }, [api, organizationId]);
  useEffect(() => void load(), [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const body = rewardBody(editing.form);
      const saved = editing.id ? await api.admin.rewards.update(organizationId, editing.id, body) : await api.admin.rewards.create(organizationId, body);
      toast(`${saved.name} saved.`, "success");
      setEditing(null);
      void load();
    } catch (err) {
      setFormError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const f = editing?.form;
  const set = <K extends keyof RewardForm>(k: K, v: RewardForm[K]) => setEditing((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));

  return (
    <Card>
      <div className="ui-row section-head">
        <h2 className="card-title">Reward menu</h2>
        {canManage ? <Button size="sm" onClick={() => { setFormError(null); setEditing({ id: null, form: rewardForm() }); }}>Add reward</Button> : null}
      </div>
      {error ? <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />
        : !rows ? <LoadingState label="Loading rewards" />
        : (
          <Table rows={rows} rowKey={(r) => r.id}
            empty={<EmptyState title="No rewards yet">Add the first reward members can spend points on.</EmptyState>}
            columns={[
              { key: "name", header: "Reward", render: (r) => <><strong>{r.name}</strong>{r.description ? <span className="ui-muted small cell-note">{r.description}</span> : null}</> },
              { key: "points", header: "Points", align: "right", render: (r) => r.pointsCost.toLocaleString("en-US") },
              { key: "category", header: "Type", render: (r) => label(r.category) },
              { key: "stores", header: "Stores", render: (r) => storesText(r.locationIds, stores) },
              { key: "status", header: "Status", render: (r) => <StatusPill tone={STATUS[r.status].tone}>{STATUS[r.status].label}</StatusPill> },
              ...(canManage ? [{ key: "edit", header: "", render: (r: RewardAdmin) => <Button size="sm" variant="ghost" onClick={() => { setFormError(null); setEditing({ id: r.id, form: rewardForm(r) }); }} aria-label={`Edit ${r.name}`}>Edit</Button> }] : []),
            ]} />
        )}

      <Modal open={Boolean(editing)} title={editing?.id ? `Edit ${editing.form.name || "reward"}` : "Add a reward"} onClose={() => setEditing(null)}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" form="reward-form" loading={busy}>Save</Button></>}>
        {f ? (
          <form id="reward-form" className="ui-form" onSubmit={(e) => void save(e)}>
            <Field label="Name" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} />
            <Field label="Description (optional)" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={500} />
            <Field label="Points" inputMode="numeric" value={f.points} onChange={(e) => set("points", e.target.value.replace(/\D/g, ""))} required />
            <Select label="Type" value={f.category} onChange={(e) => set("category", e.target.value as RewardForm["category"])}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{label(c)}</option>)}
            </Select>
            <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value as Status)} hint="Only live rewards show in the app.">
              {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </Select>
            <Field label="POS discount or button (optional)" value={f.posRef} onChange={(e) => set("posRef", e.target.value)} hint="What the cashier rings up, e.g. the Clover discount name." />
            <StorePicker stores={stores} value={f.locationIds} onChange={(v) => set("locationIds", v)} />
            <div className="form-pair">
              <Field label="Available from (optional)" type="date" value={f.from} onChange={(e) => set("from", e.target.value)} />
              <Field label="Available until (optional)" type="date" value={f.until} onChange={(e) => set("until", e.target.value)} />
            </div>
            <Field label="Stays on the order for (minutes)" inputMode="numeric" value={f.holdMinutes} onChange={(e) => set("holdMinutes", e.target.value.replace(/\D/g, ""))}
              hint="If it isn't used at the counter by then, the points go back." />
            {formError ? <p className="ui-field__error" role="alert">{errorText(formError)}</p> : null}
          </form>
        ) : null}
      </Modal>
    </Card>
  );
}

// ---- Deals --------------------------------------------------------------------

type DealType = DealAdmin["dealType"];
const DEAL_TYPES: { key: DealType; label: string }[] = [
  { key: "free_item", label: "Free item" }, { key: "fixed_price", label: "Set price" }, { key: "amount_off", label: "Dollars off" }, { key: "percent_off", label: "Percent off" },
];
type DealForm = {
  name: string; description: string; dealType: DealType; amount: string; percent: string; minPurchase: string; gift: boolean; validDays: string;
  oncePerMember: boolean; starts: string; ends: string; locationIds: string[] | null; posRef: string; status: Status;
};
const dealForm = (d?: DealAdmin): DealForm => ({
  name: d?.name ?? "", description: d?.description ?? "", dealType: d?.dealType ?? "free_item", amount: fromMinor(d?.amountMinor ?? null),
  percent: d?.percentOff?.toString() ?? "", minPurchase: fromMinor(d?.minPurchaseMinor || null), gift: d?.audience === "new_members",
  validDays: d?.validDaysAfterJoin?.toString() ?? "7", oncePerMember: d ? d.perCustomerLimit === 1 && d.perCustomerLimitPeriod === "lifetime" : true,
  starts: toDateInput(d?.startsAt ?? null), ends: toDateInput(d?.endsAt ?? null), locationIds: d?.locationIds ?? null, posRef: d?.posDiscountRef ?? "", status: d?.status ?? "draft",
});
const dealBody = (f: DealForm, currency: string): DealInput => ({
  name: f.name.trim(), description: f.description.trim() || null, dealType: f.dealType,
  amountMinor: f.dealType === "fixed_price" || f.dealType === "amount_off" ? toMinor(f.amount) : null,
  percentOff: f.dealType === "percent_off" && f.percent ? Number(f.percent) : null, currency,
  minPurchaseMinor: toMinor(f.minPurchase) ?? 0, audience: f.gift ? "new_members" : "all_members", validDaysAfterJoin: f.gift ? Math.round(Number(f.validDays)) : null,
  perCustomerLimit: f.oncePerMember ? 1 : null, perCustomerLimitPeriod: f.oncePerMember ? "lifetime" : null,
  startsAt: fromDateInput(f.starts), endsAt: fromDateInput(f.ends), locationIds: f.locationIds, posDiscountRef: f.posRef.trim() || null, status: f.status,
});
const terms = (d: DealAdmin) => {
  const min = d.minPurchaseMinor > 0 ? ` over ${money(d.minPurchaseMinor, d.currency ?? "USD")}` : "";
  switch (d.dealType) {
    case "free_item": return `Free${min}`;
    case "fixed_price": return `${money(d.amountMinor ?? 0, d.currency ?? "USD")}${min}`;
    case "amount_off": return `${money(d.amountMinor ?? 0, d.currency ?? "USD")} off${min}`;
    case "percent_off": return `${d.percentOff}% off${min}`;
  }
};
const when = (d: DealAdmin) => d.audience === "new_members"
  ? `${d.validDaysAfterJoin} days after joining`
  : [d.startsAt ? `from ${new Date(d.startsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : null, d.endsAt ? `until ${new Date(d.endsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : null].filter(Boolean).join(" ") || "No end date";

function Deals({ organizationId, canManage, stores }: { organizationId: string; canManage: boolean; stores: LocationSummary[] }) {
  const { api, organization } = useSession();
  const toast = useToast();
  const currency = organization.status === "ready" ? organization.organization.defaultCurrency : "USD";
  const [rows, setRows] = useState<DealAdmin[] | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [editing, setEditing] = useState<{ id: string | null; form: DealForm } | null>(null);
  const [formError, setFormError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await api.admin.deals.list(organizationId)).items); } catch (e) { setError(asApiError(e)); }
  }, [api, organizationId]);
  useEffect(() => void load(), [load]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const body = dealBody(editing.form, currency);
      const saved = editing.id ? await api.admin.deals.update(organizationId, editing.id, body) : await api.admin.deals.create(organizationId, body);
      toast(`${saved.name} saved.`, "success");
      setEditing(null);
      void load();
    } catch (err) {
      setFormError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const f = editing?.form;
  const set = <K extends keyof DealForm>(k: K, v: DealForm[K]) => setEditing((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));

  return (
    <Card>
      <div className="ui-row section-head">
        <h2 className="card-title">Deals and sign-up gift</h2>
        {canManage ? <Button size="sm" onClick={() => { setFormError(null); setEditing({ id: null, form: dealForm() }); }}>Add deal</Button> : null}
      </div>
      {error ? <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />
        : !rows ? <LoadingState label="Loading deals" />
        : (
          <Table rows={rows} rowKey={(d) => d.id}
            empty={<EmptyState title="No deals yet">Add a limited-time deal or the gift new members get when they join.</EmptyState>}
            columns={[
              { key: "name", header: "Deal", render: (d) => <><strong>{d.name}</strong>{d.audience === "new_members" ? <span className="cell-note"><StatusPill tone="info">Sign-up gift</StatusPill></span> : null}</> },
              { key: "terms", header: "Terms", render: terms },
              { key: "when", header: "When", render: when },
              { key: "stores", header: "Stores", render: (d) => storesText(d.locationIds, stores) },
              { key: "status", header: "Status", render: (d) => <StatusPill tone={STATUS[d.status].tone}>{STATUS[d.status].label}</StatusPill> },
              ...(canManage ? [{ key: "edit", header: "", render: (d: DealAdmin) => <Button size="sm" variant="ghost" onClick={() => { setFormError(null); setEditing({ id: d.id, form: dealForm(d) }); }} aria-label={`Edit ${d.name}`}>Edit</Button> }] : []),
            ]} />
        )}

      <Modal open={Boolean(editing)} title={editing?.id ? `Edit ${editing.form.name || "deal"}` : "Add a deal"} onClose={() => setEditing(null)}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" form="deal-form" loading={busy}>Save</Button></>}>
        {f ? (
          <form id="deal-form" className="ui-form" onSubmit={(e) => void save(e)}>
            <Field label="Name" value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} placeholder="Free milk tea" />
            <Field label="Description (optional)" value={f.description} onChange={(e) => set("description", e.target.value)} maxLength={500} placeholder="Any regular milk tea with any purchase." />
            <Select label="Kind of deal" value={f.dealType} onChange={(e) => set("dealType", e.target.value as DealType)}>
              {DEAL_TYPES.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </Select>
            {f.dealType === "fixed_price" || f.dealType === "amount_off" ? (
              <Field label={f.dealType === "fixed_price" ? "Price ($)" : "Amount off ($)"} inputMode="decimal" value={f.amount} onChange={(e) => set("amount", e.target.value)} required />
            ) : null}
            {f.dealType === "percent_off" ? <Field label="Percent off" inputMode="decimal" value={f.percent} onChange={(e) => set("percent", e.target.value)} required /> : null}
            <Field label="Minimum purchase ($, optional)" inputMode="decimal" value={f.minPurchase} onChange={(e) => set("minPurchase", e.target.value)} hint="Empty means with any purchase." />
            <Check label="Sign-up gift: give it once to each new member when they join" checked={f.gift} onChange={(v) => set("gift", v)} />
            {f.gift ? <Field label="Usable for (days after joining)" inputMode="numeric" value={f.validDays} onChange={(e) => set("validDays", e.target.value.replace(/\D/g, ""))} required /> : null}
            <Check label="Once per member" checked={f.oncePerMember} onChange={(v) => set("oncePerMember", v)} />
            <div className="form-pair">
              <Field label="Starts (optional)" type="date" value={f.starts} onChange={(e) => set("starts", e.target.value)} />
              <Field label="Ends (optional)" type="date" value={f.ends} onChange={(e) => set("ends", e.target.value)} />
            </div>
            <StorePicker stores={stores} value={f.locationIds} onChange={(v) => set("locationIds", v)} />
            <Field label="POS discount or button (optional)" value={f.posRef} onChange={(e) => set("posRef", e.target.value)} />
            <Select label="Status" value={f.status} onChange={(e) => set("status", e.target.value as Status)} hint="Only live deals show in the app.">
              {(Object.keys(STATUS) as Status[]).map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
            </Select>
            {formError ? <p className="ui-field__error" role="alert">{errorText(formError)}</p> : null}
          </form>
        ) : null}
      </Modal>
    </Card>
  );
}
