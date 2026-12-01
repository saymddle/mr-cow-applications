import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { TogivaApiError } from "@mrcow/api-client";
import { useSession } from "@mrcow/auth";
import type { DealIneligibleReason, DealSummary, MemberOrder, OrderItem, RewardIneligibleReason, RewardSummary } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Icon, LoadingState, Modal, StatusPill, useToast } from "@mrcow/ui";
import { dealTerms, orderItems, useMyStore, useStores } from "../data";
import { ScreenTitle, useMembership } from "./common";
import { ProgramNotLive } from "./Home";
import { OrderCard } from "./Order";

const REWARD_REASON: Record<RewardIneligibleReason, string> = {
  insufficient_points: "Not enough points yet",
  tier_required: "For a higher membership level",
  not_available_at_location: "Not offered at this store",
  limit_reached: "You've used this one already",
  out_of_stock: "Out of stock",
  not_yet_available: "Coming soon",
  expired: "No longer available",
};

const DEAL_REASON: Record<DealIneligibleReason, string> = {
  not_available_at_location: "Not offered at this store",
  limit_reached: "You've used this one already",
  not_yet_available: "Coming soon",
  expired: "Expired",
  already_used: "Already used",
};

function friendly(e: TogivaApiError): string {
  switch (e.code) {
    case "insufficient_points": return "You don't have enough points for this one yet.";
    case "reward_unavailable": return "This reward isn't available to you right now.";
    case "deal_unavailable": return "This deal isn't available to you right now.";
    case "order_slot_taken": return e.message;
    case "location_not_participating": return "That store isn't taking rewards right now. Choose another store.";
    default: return e.message;
  }
}

const asError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

type Tab = "rewards" | "deals";
type Data = { available: number; rewards: RewardSummary[]; deals: DealSummary[]; order: MemberOrder };
type Pick = { kind: "reward"; reward: RewardSummary; key: string } | { kind: "deal"; deal: DealSummary; key: string };

/**
 * Rewards (cost points) and deals (free, limited time), McDonald's-style. The
 * member adds one of each to their order; the cashier sees them after
 * entering the four-digit code. Everything is evaluated by TOGIVA Core.
 */
export function RewardsScreen() {
  const { api } = useSession();
  const toast = useToast();
  const { organization, membership } = useMembership();
  const [stores] = useStores(organization?.id);
  const [myStore, setMyStore] = useMyStore(membership?.preferredLocationId);
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (params.get("tab") === "deals" ? "deals" : "rewards"));
  const [state, setState] = useState<{ status: "loading" } | { status: "unavailable" } | { status: "error"; error: TogivaApiError } | { status: "ready"; data: Data }>({ status: "loading" });
  const [pick, setPick] = useState<Pick | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<TogivaApiError | null>(null);
  const orgId = organization?.id;

  const load = useCallback(async () => {
    if (!orgId) return;
    try {
      const where = myStore ? { locationId: myStore } : {};
      const [wallet, rewards, deals, order] = await Promise.all([
        api.loyalty.wallet(orgId),
        api.loyalty.rewards(orgId, { limit: 100, ...where }),
        api.deals.list(orgId, where),
        api.order.get(orgId),
      ]);
      setState({ status: "ready", data: { available: wallet.availablePoints, rewards: rewards.items, deals: deals.items, order } });
    } catch (e) {
      const err = asError(e);
      setState(err.code === "loyalty_program_unavailable" ? { status: "unavailable" } : { status: "error", error: err });
    }
  }, [api, orgId, myStore]);
  useEffect(() => {
    if (membership) void load();
  }, [membership, load]);

  if (!membership)
    return (
      <div className="ui-stack">
        <ScreenTitle eyebrow="Treats" title="Rewards & Deals" />
        <Card><EmptyState icon={<Icon name="gift" size={40} />} title="Join first" action={<Link className="ui-btn ui-btn--primary" to="/">Join on the home screen</Link>}>Rewards and deals are for members.</EmptyState></Card>
      </div>
    );

  async function add() {
    if (!orgId || !pick || !myStore) return;
    setBusy("add");
    setActionError(null);
    try {
      const refId = pick.kind === "reward" ? pick.reward.id : pick.deal.id;
      const item = await api.order.add(orgId, { kind: pick.kind, refId, locationId: myStore, idempotencyKey: pick.key });
      setPick(null);
      toast(`${item.name} is on your order. Show your code at the counter.`, "success");
      void load();
    } catch (e) {
      setActionError(asError(e));
    } finally {
      setBusy(null);
    }
  }

  async function remove(item: OrderItem) {
    if (!orgId) return;
    setBusy(item.id);
    try {
      await api.order.remove(orgId, item.id);
      toast(item.kind === "reward" ? "Removed. Your points are back." : "Removed from your order.", "success");
    } catch (e) {
      toast(friendly(asError(e)), "danger");
    } finally {
      setBusy(null);
      void load();
    }
  }

  const storeList = stores.status === "ready" ? stores.data : [];
  const storeName = (id: string) => storeList.find((s) => s.id === id)?.name ?? "your store";
  const data = state.status === "ready" ? state.data : null;
  const held = data ? orderItems(data.order) : [];
  const rewardHeld = held.some((i) => i.kind === "reward");
  const dealHeld = held.some((i) => i.kind === "deal");
  const heldRef = new Set(held.map((i) => i.refId));

  return (
    <div className="ui-stack">
      <ScreenTitle eyebrow="Treats" title="Rewards & Deals" />
      {state.status === "loading" ? <LoadingState /> : null}
      {state.status === "unavailable" ? <ProgramNotLive /> : null}
      {state.status === "error" ? <ErrorState title="Couldn't load rewards" message={state.error.message} requestId={state.error.requestId} onRetry={() => void load()} /> : null}
      {data ? (
        <>
          <Card tone="inverse" className="rewards-balance">
            <span className="member-card__label">Your points</span>
            <span className="points-card__value">{data.available.toLocaleString("en-US")}</span>
          </Card>

          <OrderCard items={held} storeName={storeName} busyId={busy} onRemove={(i) => void remove(i)}
            footer={<Link to="/code" className="ui-btn ui-btn--primary ui-btn--block order-card__cta">Show my code at the counter</Link>} />

          {storeList.length > 0 ? (
            <label className="code-start__store">
              <span>Ordering at</span>
              <select value={myStore ?? ""} onChange={(e) => setMyStore(e.target.value)}>
                {!myStore ? <option value="" disabled>Choose a store</option> : null}
                {storeList.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          ) : null}

          <div className="segmented" role="tablist" aria-label="Rewards or deals">
            <button type="button" role="tab" aria-selected={tab === "rewards"} className="segmented__btn" onClick={() => setTab("rewards")}>Rewards</button>
            <button type="button" role="tab" aria-selected={tab === "deals"} className="segmented__btn" onClick={() => setTab("deals")}>
              Deals{data.deals.length ? ` (${data.deals.length})` : ""}
            </button>
          </div>

          {tab === "rewards" ? (
            data.rewards.length === 0 ? (
              <Card><EmptyState icon={<Icon name="gift" size={40} />} title="No rewards yet">Rewards will appear here when they're added.</EmptyState></Card>
            ) : (
              <ul className="reward-list" role="tabpanel" aria-label="Rewards">
                {data.rewards.map((r) => {
                  const reasons = r.eligibility?.reasons ?? [];
                  const ok = r.eligibility?.eligible ?? false;
                  const onOrder = heldRef.has(r.id);
                  return (
                    <li key={r.id}>
                      <Card className="reward-row">
                        <div>
                          <p className="reward-row__name">{r.name}</p>
                          {r.description ? <p className="small-print">{r.description}</p> : null}
                          <p className="reward-row__cost">{r.pointsCost.toLocaleString("en-US")} pts</p>
                          {!ok && reasons[0] ? <StatusPill tone="neutral">{REWARD_REASON[reasons[0]]}</StatusPill> : null}
                        </div>
                        {onOrder ? <StatusPill tone="success">On your order</StatusPill> : (
                          <Button disabled={!ok || !myStore || rewardHeld} onClick={() => { setActionError(null); setPick({ kind: "reward", reward: r, key: crypto.randomUUID() }); }}>Add to order</Button>
                        )}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )
          ) : data.deals.length === 0 ? (
            <Card><EmptyState icon={<Icon name="tag" size={40} />} title="No deals right now">Limited-time deals show up here. Check back soon.</EmptyState></Card>
          ) : (
            <ul className="reward-list" role="tabpanel" aria-label="Deals">
              {data.deals.map((d) => {
                const reasons = d.eligibility?.reasons ?? [];
                const ok = d.eligibility?.eligible ?? false;
                const onOrder = heldRef.has(d.id);
                return (
                  <li key={d.id}>
                    <Card className={d.welcomeGift ? "reward-row deal-row--gift" : "reward-row"}>
                      <div>
                        {d.welcomeGift ? <p className="deal-row__badge">Sign-up gift</p> : null}
                        <p className="reward-row__name">{d.name}</p>
                        <p className="small-print">{dealTerms(d)}</p>
                        {d.description ? <p className="small-print">{d.description}</p> : null}
                        {d.expiresAt ? <p className="small-print deal-row__ends">Use by {day(d.expiresAt)}</p> : null}
                        {!ok && reasons[0] ? <StatusPill tone="neutral">{DEAL_REASON[reasons[0]]}</StatusPill> : null}
                      </div>
                      {onOrder ? <StatusPill tone="success">On your order</StatusPill> : (
                        <Button disabled={!ok || !myStore || dealHeld} onClick={() => { setActionError(null); setPick({ kind: "deal", deal: d, key: crypto.randomUUID() }); }}>Add to order</Button>
                      )}
                    </Card>
                  </li>
                );
              })}
            </ul>
          )}
          {(tab === "rewards" && rewardHeld) || (tab === "deals" && dealHeld) ? (
            <p className="ui-muted small-print">One reward and one deal per order. Remove the one on your order to pick another.</p>
          ) : null}
        </>
      ) : null}

      <Modal
        open={Boolean(pick)}
        title={pick ? `Add ${pick.kind === "reward" ? pick.reward.name : pick.deal.name} to your order?` : ""}
        onClose={() => setPick(null)}
        footer={<>
          <Button variant="ghost" onClick={() => setPick(null)}>Not now</Button>
          <Button loading={busy === "add"} onClick={() => void add()}>
            {pick?.kind === "reward" ? `Use ${pick.reward.pointsCost.toLocaleString("en-US")} points` : "Add to order"}
          </Button>
        </>}
      >
        <p>
          At the counter at {myStore ? storeName(myStore) : "your store"}, show your four-digit code and the cashier will apply it.
          {pick?.kind === "reward" ? " Your points are set aside now and come back automatically if you don't use it." : ""}
        </p>
        {actionError ? <p role="alert" className="ui-field__error">{friendly(actionError)}</p> : null}
      </Modal>
    </div>
  );
}
