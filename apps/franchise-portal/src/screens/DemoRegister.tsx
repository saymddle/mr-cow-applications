import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { TogivaApiError } from "@mrcow/api-client";
import { hasLocationPermission, useSession } from "@mrcow/auth";
import type { DemoSale, StaffMembership } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, LoadingState, PageHeader, StatusPill, Table, useToast, type StatusTone } from "@mrcow/ui";
import { demoMenu, type MenuItem } from "../demo-menu";

const money = (minor: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(minor / 100);
const time = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const asApiError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));

/** One line on the order being rung up. "Free" lines are a reward or deal the cashier applied. */
interface Line { item: MenuItem; quantity: number; free: boolean }

const LINK: Record<NonNullable<DemoSale["link"]>, { label: string; tone: StatusTone }> = {
  waiting: { label: "Waiting", tone: "warning" },
  earned: { label: "Earned", tone: "success" },
  needs_review: { label: "Needs review", tone: "danger" },
  not_counted: { label: "Not counted", tone: "neutral" },
};

/**
 * Demo register. Stands in for the store's POS (Clover) until it is
 * connected: the cashier rings up an order here and gets an order number,
 * then links a member to that number on Identify customer. Points, refunds
 * and reversals then run exactly as they will with Clover.
 */
export function DemoRegisterScreen({ organizationId, locationId, membership }: { organizationId: string; locationId: string; membership: StaffMembership }) {
  const { api } = useSession();
  const toast = useToast();
  const canRefund = hasLocationPermission(membership, locationId, "loyalty.adjust.request");
  const [lines, setLines] = useState<Line[]>([]);
  const [paid, setPaid] = useState<DemoSale | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sales, setSales] = useState<DemoSale[] | null>(null);
  const [loadError, setLoadError] = useState<TogivaApiError | null>(null);
  const key = useRef(crypto.randomUUID());

  const load = useCallback(async () => {
    try {
      setSales((await api.register.demoSales(organizationId, locationId)).items);
      setLoadError(null);
    } catch (e) {
      setLoadError(asApiError(e));
    }
  }, [api, organizationId, locationId]);

  useEffect(() => { setLines([]); setPaid(null); setSales(null); void load(); }, [load]);
  // Links confirm in the background; keep the list fresh while anything is waiting.
  useEffect(() => {
    if (!sales?.some((s) => s.link === "waiting")) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [sales, load]);

  const add = (item: MenuItem) => {
    setPaid(null);
    setLines((ls) => {
      const i = ls.findIndex((l) => l.item.ref === item.ref && !l.free);
      if (i < 0) return [...ls, { item, quantity: 1, free: false }];
      return ls.map((l, j) => (j === i ? { ...l, quantity: Math.min(20, l.quantity + 1) } : l));
    });
  };
  const change = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.flatMap((l, j) => (j !== i ? [l] : (patch.quantity ?? l.quantity) <= 0 ? [] : [{ ...l, ...patch }])));

  const subtotal = lines.reduce((s, l) => s + l.item.priceMinor * l.quantity, 0);
  const discount = lines.filter((l) => l.free).reduce((s, l) => s + l.item.priceMinor * l.quantity, 0);

  const pay = async () => {
    setBusy("pay");
    try {
      const sale = await api.register.ringUp(organizationId, locationId, {
        items: lines.map((l) => ({ name: l.free ? `${l.item.name} (reward or deal)` : l.item.name, productRef: l.item.ref, category: l.item.category, quantity: l.quantity, unitPriceMinor: l.item.priceMinor })),
        discountMinor: discount, taxMinor: 0, idempotencyKey: key.current,
      });
      setPaid(sale);
      setLines([]);
      key.current = crypto.randomUUID();
      await load();
    } catch (e) {
      toast(asApiError(e).message, "danger");
    } finally {
      setBusy(null);
    }
  };

  const refund = async (sale: DemoSale) => {
    setBusy(sale.id);
    try {
      await api.register.refund(organizationId, locationId, sale.id);
      toast(`Order ${sale.orderNumber} refunded.${sale.link === "earned" ? " The member's points for it are taken back." : ""}`, "success");
      await load();
    } catch (e) {
      toast(asApiError(e).message, "danger");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <PageHeader title="Demo register" eyebrow="Stands in for Clover"
        description="Ring up an order here to get an order number, then link the member on Identify customer. Points work exactly as they will once Clover is connected." />
      <div className="register">
        <Card className="register__menu">
          {demoMenu.map((group) => (
            <section key={group.label} aria-labelledby={`menu-${group.label}`}>
              <h2 id={`menu-${group.label}`} className="card-title">{group.label}</h2>
              <div className="register__items">
                {group.items.map((item) => (
                  <button key={item.ref} type="button" className="register__item" onClick={() => add(item)} aria-label={`Add ${item.name}, ${money(item.priceMinor)}`}>
                    <span>{item.name}</span><span className="ui-muted">{money(item.priceMinor)}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </Card>

        <Card className="register__ticket" aria-label="Current order">
          {paid ? (
            <div className="ui-stack register__paid" role="status">
              <StatusPill tone="success">Paid {money(paid.totalMinor)}</StatusPill>
              <p className="ui-muted small">Order number</p>
              <p className="register__number">{paid.orderNumber}</p>
              <p className="ui-muted small">Enter this number under "POS order number" when you link the member.</p>
              <div className="ui-row">
                <Link className="ui-btn ui-btn--primary" to={`/identify?order=${paid.orderNumber}`}>Link a member</Link>
                <Button variant="secondary" onClick={() => setPaid(null)}>New order</Button>
              </div>
            </div>
          ) : lines.length === 0 ? (
            <EmptyState title="New order">Tap menu items to add them.</EmptyState>
          ) : (
            <div className="ui-stack">
              <h2 className="card-title">Current order</h2>
              <ul className="register__lines">
                {lines.map((l, i) => (
                  <li key={`${l.item.ref}:${l.free}`} className="register__line">
                    <div>
                      <p>{l.item.name}</p>
                      <label className="register__free">
                        <input type="checkbox" checked={l.free} onChange={(e) => change(i, { free: e.target.checked })} />
                        Reward or deal (free)
                      </label>
                    </div>
                    <div className="register__qty">
                      <button type="button" aria-label={`One less ${l.item.name}`} onClick={() => change(i, { quantity: l.quantity - 1 })}>−</button>
                      <span aria-label="Quantity">{l.quantity}</span>
                      <button type="button" aria-label={`One more ${l.item.name}`} onClick={() => change(i, { quantity: Math.min(20, l.quantity + 1) })}>+</button>
                    </div>
                    <span className="register__price">{l.free ? <s>{money(l.item.priceMinor * l.quantity)}</s> : money(l.item.priceMinor * l.quantity)}</span>
                  </li>
                ))}
              </ul>
              <dl className="register__totals">
                <dt>Subtotal</dt><dd>{money(subtotal)}</dd>
                {discount ? <><dt>Rewards and deals</dt><dd>−{money(discount)}</dd></> : null}
                <dt className="register__total">Total</dt><dd className="register__total">{money(subtotal - discount)}</dd>
              </dl>
              <p className="ui-muted small">No tax is added on the demo register.</p>
              <div className="ui-row">
                <Button loading={busy === "pay"} disabled={busy !== null} onClick={() => void pay()}>Take payment</Button>
                <Button variant="secondary" disabled={busy !== null} onClick={() => setLines([])}>Clear</Button>
              </div>
            </div>
          )}
        </Card>
      </div>

      <Card>
        <h2 className="card-title">Recent sales at this store</h2>
        {loadError ? <ErrorState message={loadError.message} requestId={loadError.requestId} onRetry={() => void load()} />
          : !sales ? <LoadingState label="Loading sales" />
          : (
            <Table rows={sales} rowKey={(s) => s.id}
              empty={<EmptyState title="No sales yet">Orders you ring up show here with their order numbers.</EmptyState>}
              columns={[
                { key: "order", header: "Order", render: (s) => <><strong>{s.orderNumber}</strong><br /><span className="ui-muted small-inline">{time(s.purchasedAt)}</span></> },
                { key: "items", header: "Items", render: (s) => s.items.map((i) => `${i.quantity}× ${i.name}`).join(", ") },
                { key: "total", header: "Total", align: "right", render: (s) => (s.status === "refunded" ? <><s>{money(s.totalMinor)}</s><br /><span className="ui-muted small-inline">Refunded</span></> : money(s.totalMinor)) },
                { key: "member", header: "Member", render: (s) => (s.member ? <>{s.member.firstName ?? "Member"} · {s.member.membershipNumberLast4}</> : <span className="ui-muted">Not linked</span>) },
                { key: "points", header: "Points", align: "right", render: (s) => (s.points === null ? "–" : s.points.toLocaleString("en-US")) },
                { key: "link", header: "", render: (s) => (s.link === "earned" && s.status !== "paid" ? <StatusPill tone="neutral">Points taken back</StatusPill>
                  : s.link ? <StatusPill tone={LINK[s.link].tone}>{LINK[s.link].label}</StatusPill> : null) },
                ...(canRefund ? [{ key: "refund", header: "", render: (s: DemoSale) => (s.status === "paid"
                  ? <Button size="sm" variant="secondary" loading={busy === s.id} disabled={busy !== null} onClick={() => void refund(s)}>Refund</Button> : null) }] : []),
              ]} />
          )}
      </Card>
    </>
  );
}
