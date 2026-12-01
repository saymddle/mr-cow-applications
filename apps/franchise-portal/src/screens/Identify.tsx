import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { TogivaApiError } from "@mrcow/api-client";
import { hasLocationPermission, useSession } from "@mrcow/auth";
import type { CheckoutOrder, ConnectionCodeReservation, DemoSale, LocationRegister, StaffMembership, TransactionAssociation } from "@mrcow/shared-types";
import { Button, Card, EmptyState, Field, LoadingState, PageHeader, StatusPill } from "@mrcow/ui";

/** The POS the stores will use, until the store reports which register it's on. Orders are linked by the number the POS prints on the ticket. */
const DEFAULT_POS_PROVIDER = "clover";

type CheckoutItem = CheckoutOrder["items"][number];

function friendly(e: TogivaApiError): string {
  switch (e.code) {
    case "connection_code_invalid": return "That code doesn't match a member. Ask the customer to check the code in their app.";
    case "connection_code_expired": return "That code has expired. Ask the customer to open the app for a fresh one.";
    case "connection_code_already_used": return "That code has already been used. Ask the customer to open the app for a fresh one.";
    case "connection_code_locked_out": return e.retryAfterSeconds
      ? `Too many wrong codes. Try again in ${Math.ceil(e.retryAfterSeconds / 60)} min.`
      : "Too many wrong codes. Wait a few minutes and try again.";
    case "connection_code_reservation_expired": return "This checkout timed out. Enter the customer's code again.";
    case "connection_code_not_reserved_by_you": return "Another cashier is serving this customer.";
    case "order_item_unavailable": return "This item is no longer on the customer's order.";
    case "order_already_associated": return "That POS order is already linked to a member.";
    case "forbidden": return "Your role at this store can't do this.";
    default: return e.message;
  }
}

const asApiError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const money = (minor: number, currency: string | null) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency ?? "USD" }).format(minor / 100);

/** What the cashier rings up for a deal, in words. */
export function dealTerms(d: NonNullable<CheckoutItem["deal"]>): string {
  const min = d.minPurchaseMinor > 0 ? ` with ${money(d.minPurchaseMinor, d.currency)}+ purchase` : " with any purchase";
  switch (d.dealType) {
    case "free_item": return `Free item${min}`;
    case "fixed_price": return `For ${money(d.amountMinor ?? 0, d.currency)}${min}`;
    case "amount_off": return `${money(d.amountMinor ?? 0, d.currency)} off${min}`;
    case "percent_off": return `${d.percentOff}% off${min}`;
  }
}

/**
 * Counter flow. The customer shows the four-digit code from their app; the
 * cashier enters it, sees the member and the reward and deal they added to
 * their order for this store, applies them in the POS and marks each applied,
 * then links the POS order so the purchase earns points.
 */
export function IdentifyScreen({ organizationId, locationId, membership, register = null }: { organizationId: string; locationId: string; membership: StaffMembership; register?: LocationRegister | null }) {
  const { api } = useSession();
  const [params] = useSearchParams();
  const provider = register?.provider ?? DEFAULT_POS_PROVIDER;
  const canApply = hasLocationPermission(membership, locationId, "rewards.redeem.verify");
  const canLink = hasLocationPermission(membership, locationId, "connection.associate");

  const [code, setCode] = useState("");
  const [member, setMember] = useState<ConnectionCodeReservation | null>(null);
  const [order, setOrder] = useState<CheckoutOrder | null>(null);
  const [orderError, setOrderError] = useState<TogivaApiError | null>(null);
  const [linked, setLinked] = useState<TransactionAssociation | null>(null);
  const [orderNumber, setOrderNumber] = useState(params.get("order") ?? "");
  const [demoSales, setDemoSales] = useState<DemoSale[]>([]);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const keys = useRef({ lookup: crypto.randomUUID(), link: crypto.randomUUID() });
  const codeInput = useRef<HTMLInputElement>(null);

  // Switching stores starts over.
  useEffect(() => {
    reset();
    // Arriving from the demo register with an order number fills it in.
    const fromRegister = params.get("order");
    if (fromRegister) setOrderNumber(fromRegister);
  }, [locationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadOrder = async (reservationId: string) => {
    if (!canApply) return;
    setOrderError(null);
    try {
      setOrder(await api.checkout.order(organizationId, locationId, reservationId));
    } catch (e) {
      setOrderError(asApiError(e));
    }
  };

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("lookup");
    setError(null);
    try {
      const r = await api.checkout.lookup(organizationId, locationId, { code, idempotencyKey: keys.current.lookup });
      setMember(r);
      await loadOrder(r.reservationId);
    } catch (err) {
      setError(asApiError(err));
      keys.current.lookup = crypto.randomUUID();
    } finally {
      setBusy(null);
    }
  };

  const apply = async (item: CheckoutItem) => {
    if (!member) return;
    setBusy(item.id);
    setError(null);
    try {
      const done = await api.checkout.apply(organizationId, locationId, member.reservationId, item.id);
      setOrder((o) => (o ? { ...o, items: o.items.map((i) => (i.id === done.id ? done : i)) } : o));
    } catch (err) {
      const ae = asApiError(err);
      setError(ae);
      if (ae.code === "order_item_unavailable") await loadOrder(member.reservationId);
    } finally {
      setBusy(null);
    }
  };

  const link = async (e: FormEvent) => {
    e.preventDefault();
    if (!member) return;
    setBusy("link");
    setError(null);
    try {
      setLinked(await api.checkout.associate(organizationId, locationId, member.reservationId, {
        method: "order_reference", provider, externalOrderId: orderNumber.trim(), idempotencyKey: keys.current.link,
      }));
    } catch (err) {
      setError(asApiError(err));
      keys.current.link = crypto.randomUUID();
    } finally {
      setBusy(null);
    }
  };

  // On the demo register, offer today's unlinked sales so the cashier can pick the order.
  useEffect(() => {
    setDemoSales([]);
    if (!register?.demo || !member || !canLink) return;
    let live = true;
    api.register.demoSales(organizationId, locationId).then((r) => {
      const today = new Date().toDateString();
      if (live) setDemoSales(r.items.filter((x) => !x.member && x.status === "paid" && new Date(x.purchasedAt).toDateString() === today).slice(0, 6));
    }, () => {});
    return () => { live = false; };
  }, [api, register?.demo, member, canLink, organizationId, locationId]);

  function reset() {
    setCode(""); setMember(null); setOrder(null); setOrderError(null); setLinked(null); setOrderNumber(""); setError(null); setBusy(null);
    keys.current = { lookup: crypto.randomUUID(), link: crypto.randomUUID() };
    codeInput.current?.focus();
  }

  /** Hands the code back to the customer if the order was never linked. */
  const finish = async () => {
    if (member && !linked) {
      setBusy("finish");
      try { await api.checkout.release(organizationId, locationId, member.reservationId); } catch { /* the hold times out on its own */ }
    }
    reset();
  };

  const held = order?.items.filter((i) => i.status === "held") ?? [];

  return (
    <>
      <PageHeader title="Identify customer" description="Enter the four-digit code from the customer's Mr. Cow app." />
      <div className="ui-grid">
        {!member ? (
          <Card>
            <form className="ui-stack" onSubmit={(e) => void lookup(e)}>
              <Field ref={codeInput} label="Customer code" placeholder="0000" inputMode="numeric" pattern="\d{4}" maxLength={4} autoComplete="off" autoFocus
                className="identify-code" value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "").slice(0, 4)); setError(null); }}
                error={error ? friendly(error) : undefined} />
              <Button type="submit" loading={busy === "lookup"} disabled={code.length !== 4}>Find member</Button>
            </form>
          </Card>
        ) : (
          <>
            <Card tone="accent" role="status">
              <h2 className="card-title">{member.customer.firstName ?? "Member"}</h2>
              <p>Member ending {member.customer.membershipNumberLast4}{member.customer.tierName ? ` · ${member.customer.tierName}` : ""}</p>
              {member.customer.membershipStatus !== "active" ? <StatusPill tone="danger">Membership {member.customer.membershipStatus}</StatusPill> : null}
              <p className="ui-muted small">Checkout held until {time(member.reservationExpiresAt)}</p>
              {error ? <p className="ui-field__error" role="alert">{friendly(error)}</p> : null}
              <div className="ui-row">
                <Button variant="secondary" loading={busy === "finish"} onClick={() => void finish()}>{linked ? "Next customer" : "Done"}</Button>
              </div>
            </Card>

            {canApply ? (
              <Card>
                <h2 className="card-title">On their order</h2>
                {orderError ? <p className="ui-field__error" role="alert">{friendly(orderError)}</p>
                  : !order ? <LoadingState label="Loading order" />
                  : order.items.length === 0 ? <EmptyState title="Nothing on their order">The customer hasn't added a reward or deal for this store.</EmptyState>
                  : (
                    <ul className="checkout-items">
                      {order.items.map((item) => (
                        <li key={item.id} className="checkout-item">
                          <div>
                            <p className="checkout-item__name">{item.name}</p>
                            <p className="ui-muted small">
                              {item.kind === "reward" ? `Reward · ${item.pointsCost.toLocaleString("en-US")} points` : `Deal · ${item.deal ? dealTerms(item.deal) : ""}`}
                            </p>
                            {item.posDiscountRef ? <p className="ui-muted small">In the POS: {item.posDiscountRef}</p> : null}
                          </div>
                          {item.status === "applied"
                            ? <StatusPill tone="success">Applied {item.appliedAt ? time(item.appliedAt) : ""}</StatusPill>
                            : item.status === "held"
                              ? <Button loading={busy === item.id} disabled={busy !== null} onClick={() => void apply(item)}>Mark applied</Button>
                              : <StatusPill>{item.status === "expired" ? "Expired" : "Removed"}</StatusPill>}
                        </li>
                      ))}
                    </ul>
                  )}
                {held.length > 0 ? <p className="ui-muted small">Ring it up in the POS first, then mark it applied. Rewards cover the base item; paid add-ons are extra.</p> : null}
              </Card>
            ) : null}

            {canLink ? (
              <Card>
                <h2 className="card-title">Earn points</h2>
                {linked ? (
                  <>
                    <StatusPill tone="success">Order linked</StatusPill>
                    <p className="ui-muted small">{register?.demo ? "Demo register" : "POS"} order {linked.externalOrderId}. Points arrive once the {register?.demo ? "register" : "POS"} confirms the sale, usually within a minute.</p>
                  </>
                ) : (
                  <form className="ui-stack" onSubmit={(e) => void link(e)}>
                    <Field label="POS order number" hint={register?.demo ? "From the Demo register, after payment." : "From the receipt or the order screen, after payment."} autoComplete="off"
                      value={orderNumber} onChange={(e) => setOrderNumber(e.target.value)} />
                    {demoSales.length ? (
                      <div className="ui-stack demo-picks">
                        <p className="ui-muted small">Today's demo register orders</p>
                        <div className="ui-row">
                          {demoSales.map((d) => (
                            <Button key={d.id} size="sm" variant={orderNumber === d.orderNumber ? "primary" : "secondary"} onClick={() => setOrderNumber(d.orderNumber)}>
                              {d.orderNumber} · {money(d.totalMinor, d.currency)}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <Button type="submit" loading={busy === "link"} disabled={!orderNumber.trim() || busy !== null}>Link order</Button>
                  </form>
                )}
              </Card>
            ) : null}
          </>
        )}
      </div>
    </>
  );
}
