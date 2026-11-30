import { useCallback, useEffect, useState, type FormEvent } from "react";
import { TogivaApiError } from "@mrcow/api-client";
import { hasLocationPermission, useSession } from "@mrcow/auth";
import type { StaffMembership, StoreActivityItem, StoreMemberDetail } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Field, LoadingState, Modal, PageHeader, Stat, StatusPill, Table, useToast, type StatusTone } from "@mrcow/ui";

/** How far back a receipt can be claimed (TOGIVA enforces the same). */
const CLAIM_WINDOW_DAYS = 30;

const asApiError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));
const points = (n: number) => n.toLocaleString("en-US");
const signed = (n: number) => `${n > 0 ? "+" : ""}${points(n)}`;
const money = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(minor / 100);
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const localDate = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("en-CA");

function friendly(e: TogivaApiError): string {
  const issues = Array.isArray(e.details) ? (e.details as { message?: string }[]) : [];
  if (e.code === "validation_failed" && issues[0]?.message) return issues.map((i) => i.message).join(" ");
  switch (e.code) {
    case "not_found": return "No member has that number. Check it in their app under Account.";
    case "order_already_associated": return "That order is already linked to a member, so its points come from the register.";
    case "conflict": return "Points for this order have already been requested.";
    case "loyalty_program_unavailable": return "The rewards program wasn't running on that date.";
    case "forbidden": return "Your role at this store can't do this.";
    default: return e.message;
  }
}

const STATUS: Record<string, { label: string; tone: StatusTone }> = {
  waiting: { label: "Waiting for register", tone: "warning" },
  earned: { label: "Earned", tone: "success" },
  needs_review: { label: "Needs review", tone: "warning" },
  not_counted: { label: "Not counted", tone: "neutral" },
  pending: { label: "Waiting for corporate", tone: "info" },
  applied: { label: "Approved", tone: "success" },
  rejected: { label: "Not approved", tone: "danger" },
};

function ActivityTable({ rows, showMember }: { rows: StoreActivityItem[]; showMember: boolean }) {
  return (
    <Table rows={rows} rowKey={(r) => r.id}
      empty={<EmptyState title="Nothing yet">Linked orders, rewards and deals used, and points requests at this store show up here.</EmptyState>}
      columns={[
        { key: "when", header: "When", render: (r) => when(r.occurredAt) },
        ...(showMember ? [{ key: "member", header: "Member", render: (r: StoreActivityItem) => <>{r.memberName}<br /><span className="ui-muted small-inline">{r.membershipNumber}</span></> }] : []),
        { key: "what", header: "What", render: (r) => <>{r.description}{r.orderReference ? <><br /><span className="ui-muted small-inline">Order {r.orderReference}{r.amountMinor ? ` · ${money(r.amountMinor)}` : ""}</span></> : null}</> },
        { key: "points", header: "Points", align: "right", render: (r) => (r.points === null ? "–" : signed(r.points)) },
        { key: "status", header: "", render: (r) => (r.status && STATUS[r.status] ? <StatusPill tone={STATUS[r.status]!.tone}>{STATUS[r.status]!.label}</StatusPill> : null) },
      ]} />
  );
}

/**
 * Loyalty at this store: look up a member by membership number, ask
 * corporate for points a member missed, and (managers) see the store's
 * loyalty activity.
 */
export function LoyaltyScreen({ organizationId, locationId, membership }: { organizationId: string; locationId: string; membership: StaffMembership }) {
  const canLookUp = hasLocationPermission(membership, locationId, "customer.read_membership");
  const canRequest = hasLocationPermission(membership, locationId, "loyalty.adjust.request");
  const canSeeActivity = hasLocationPermission(membership, locationId, "loyalty.read");
  const [claimFor, setClaimFor] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  return (
    <>
      <PageHeader title="Loyalty" description="Look up a member, ask for points a member missed, and see rewards activity at this store."
        actions={canRequest ? <Button onClick={() => setClaimFor("")}>Request missing points</Button> : undefined} />
      <div className="ui-stack">
        {canLookUp ? <MemberLookup key={`lookup:${locationId}`} organizationId={organizationId} locationId={locationId} canRequest={canRequest} onClaim={(n) => setClaimFor(n)} /> : null}
        {canSeeActivity ? <StoreActivity key={`activity:${locationId}:${refresh}`} organizationId={organizationId} locationId={locationId} /> : null}
      </div>
      {claimFor !== null ? (
        <MissingPoints organizationId={organizationId} locationId={locationId} membershipNumber={claimFor}
          onClose={() => setClaimFor(null)} onDone={() => { setClaimFor(null); setRefresh((n) => n + 1); }} />
      ) : null}
    </>
  );
}

function MemberLookup({ organizationId, locationId, canRequest, onClaim }: { organizationId: string; locationId: string; canRequest: boolean; onClaim: (n: string) => void }) {
  const { api } = useSession();
  const [number, setNumber] = useState("");
  const [found, setFound] = useState<StoreMemberDetail | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState(false);

  async function find(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setFound(await api.store.member(organizationId, locationId, number));
    } catch (err) {
      setFound(null);
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const m = found?.member;
  return (
    <Card>
      <h2 className="card-title">Find a member</h2>
      <form className="lookup-row" onSubmit={(e) => void find(e)}>
        <Field label="Membership number" inputMode="numeric" autoComplete="off" placeholder="10 digits, from Account in their app"
          value={number} onChange={(e) => { setNumber(e.target.value.replace(/[^\dA-Za-z-]/g, "")); setError(null); }}
          error={error ? friendly(error) : undefined} />
        <Button type="submit" loading={busy} disabled={number.length < 4}>Look up</Button>
      </form>
      {m ? (
        <div className="member-found">
          <div className="ui-row member-found__head">
            <div>
              <p className="member-found__name">{m.displayName}</p>
              <p className="ui-muted small">Member {m.membershipNumber} · since {new Date(m.memberSince).toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                {m.lastVisitAt ? ` · last visit ${new Date(m.lastVisitAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}</p>
            </div>
            {m.status !== "active" ? <StatusPill tone="danger">Membership {m.status}</StatusPill>
              : canRequest ? <Button variant="secondary" onClick={() => onClaim(m.membershipNumber)}>Request missing points</Button> : null}
          </div>
          <div className="member-found__stats">
            <Stat label="Points to spend" value={points(m.availablePoints)} />
            {m.pendingPoints > 0 ? <Stat label="Pending" value={points(m.pendingPoints)} /> : null}
          </div>
          <h3 className="card-subtitle">At this store</h3>
          <ActivityTable rows={found.activity} showMember={false} />
        </div>
      ) : null}
    </Card>
  );
}

function StoreActivity({ organizationId, locationId }: { organizationId: string; locationId: string }) {
  const { api } = useSession();
  const [rows, setRows] = useState<StoreActivityItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [more, setMore] = useState(false);

  const load = useCallback(async (after?: string) => {
    setError(null);
    try {
      const r = await api.store.activity(organizationId, locationId, { limit: 25, cursor: after });
      setRows((prev) => (after ? [...(prev ?? []), ...r.items] : r.items));
      setCursor(r.nextCursor);
    } catch (e) {
      setError(asApiError(e));
    }
  }, [api, organizationId, locationId]);
  useEffect(() => void load(), [load]);

  return (
    <Card>
      <h2 className="card-title">Rewards activity at this store</h2>
      {error ? <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />
        : !rows ? <LoadingState label="Loading activity" />
        : (
          <>
            <ActivityTable rows={rows} showMember />
            {cursor ? <div><Button variant="ghost" loading={more} onClick={() => { setMore(true); void load(cursor).finally(() => setMore(false)); }}>Show more</Button></div> : null}
          </>
        )}
    </Card>
  );
}

function MissingPoints({ organizationId, locationId, membershipNumber, onClose, onDone }: {
  organizationId: string; locationId: string; membershipNumber: string; onClose: () => void; onDone: () => void;
}) {
  const { api } = useSession();
  const toast = useToast();
  const [form, setForm] = useState({ membershipNumber, orderReference: "", purchasedOn: localDate(), amount: "", note: "" });
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form, v: string) => { setForm((f) => ({ ...f, [k]: v })); setError(null); };
  const amountMinor = Math.round(Number(form.amount.replace(/^\$/, "")) * 100);
  const ready = form.membershipNumber.length >= 4 && form.orderReference.trim() && form.purchasedOn && amountMinor > 0;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!ready) return;
    setBusy(true);
    try {
      const r = await api.store.missingPoints(organizationId, locationId, {
        membershipNumber: form.membershipNumber, orderReference: form.orderReference.trim(), purchasedOn: form.purchasedOn,
        purchaseAmountMinor: amountMinor, note: form.note.trim() || undefined,
      });
      toast(`Asked for ${points(r.points)} points for member ${r.membershipNumber}. Corporate will review it.`, "success");
      onDone();
    } catch (err) {
      setError(asApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open title="Request missing points" onClose={onClose}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ready} onClick={() => void submit()}>Send to corporate</Button></>}>
      <form className="ui-form" onSubmit={(e) => void submit(e)}>
        <p className="ui-muted small">For a purchase where the member forgot to show their code. Use the receipt. Corporate approves before the points show up.</p>
        <Field label="Membership number" inputMode="numeric" autoComplete="off" value={form.membershipNumber} onChange={(e) => set("membershipNumber", e.target.value.replace(/[^\dA-Za-z-]/g, ""))} required />
        <Field label="POS order number" autoComplete="off" value={form.orderReference} onChange={(e) => set("orderReference", e.target.value)} required maxLength={40} />
        <Field label="Receipt date" type="date" value={form.purchasedOn} min={localDate(-CLAIM_WINDOW_DAYS)} max={localDate()} onChange={(e) => set("purchasedOn", e.target.value)} required
          hint={`Up to ${CLAIM_WINDOW_DAYS} days back.`} />
        <Field label="Food and drink total" inputMode="decimal" placeholder="$0.00" value={form.amount} onChange={(e) => set("amount", e.target.value)} required
          hint="Before tax and tip. Points are worked out from this." />
        <Field label="Note for corporate (optional)" value={form.note} onChange={(e) => set("note", e.target.value)} maxLength={300} />
        {error ? <p className="ui-field__error" role="alert">{friendly(error)}</p> : null}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
