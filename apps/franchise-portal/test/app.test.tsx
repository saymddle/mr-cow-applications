import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TogivaApiError, type TogivaClient } from "@mrcow/api-client";
import type { AuthAdapter } from "@mrcow/auth";
import type { Permission } from "@mrcow/shared-types";
import { App } from "../src/App";
import { readConfig } from "../src/config";

const ORG = { id: "00000000-0000-4000-8000-000000000001", slug: "mr-cow", name: "Org Name", status: "active" as const, defaultCurrency: "USD", defaultTimezone: "UTC" };
const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const config = readConfig({ VITE_TOGIVA_API_URL: "https://api.example.test", VITE_TOGIVA_ORGANIZATION_SLUG: "mr-cow" });
const session = { accessToken: "t", userId: "u1", email: "kim@example.test", emailVerified: true };
const auth: AuthAdapter = {
  kind: "supabase", getSession: async () => session, getAccessToken: async () => "t", onChange: () => () => {},
  signInWithPassword: async () => ({ ok: true }), signUp: async () => ({ ok: true }), sendPasswordReset: async () => ({ ok: true }), signOut: async () => {},
};

const RES = "00000000-0000-4000-8000-0000000000c3";
const reward = { id: "00000000-0000-4000-8000-0000000000d4", kind: "reward", refId: "r1", name: "Mr. Cow Classic", locationId: A, status: "held", pointsCost: 5000,
  holdExpiresAt: "2026-11-26T20:00:00Z", appliedAt: null, deal: null, posDiscountRef: "LOYALTY-CLASSIC" };
const deal = { ...reward, id: "00000000-0000-4000-8000-0000000000e5", kind: "deal", refId: "d1", name: "Free milk tea", pointsCost: 0, posDiscountRef: null,
  deal: { dealType: "free_item", amountMinor: null, percentOff: null, currency: "USD", minPurchaseMinor: 0 } };
const checkout = {
  lookup: vi.fn(async (_o: string, _l: string, body: { code: string }) => {
    if (body.code !== "4821") throw new TogivaApiError(404, "connection_code_invalid", "bad");
    return { reservationId: RES, locationId: A, reservedAt: "2026-11-26T19:00:00Z", reservationExpiresAt: "2026-11-26T19:05:00Z",
      customer: { firstName: "Sam", membershipStatus: "active", membershipNumberLast4: "0057", tierName: null } };
  }),
  order: vi.fn(async () => ({ reservationId: RES, customer: { firstName: "Sam", membershipLast4: "0057" }, items: [reward, deal] })),
  apply: vi.fn(async (_o: string, _l: string, _r: string, itemId: string) => ({ ...(itemId === reward.id ? reward : deal), status: "applied", appliedAt: "2026-11-26T19:01:00Z" })),
  associate: vi.fn(async (_o: string, _l: string, _r: string, _body: object) => ({ id: "as-1", status: "pending_pos_confirmation", method: "order_reference", locationId: A, provider: "clover",
    externalOrderId: "1042", externalTransactionId: null, posTransactionId: null, createdAt: "2026-11-26T19:02:00Z" })),
  release: vi.fn(async (_o: string, _l: string, _r: string) => undefined),
};

const activityRow = { id: "purchase:1", kind: "purchase", occurredAt: "2026-11-26T19:02:00Z", membershipNumber: "4631987463", memberName: "Sam R.", points: 650,
  amountMinor: 650, orderReference: "1042", description: "Purchase", status: "earned" };
const store = {
  member: vi.fn(async (_o: string, _l: string, n: string) => {
    if (n !== "4631987463") throw new TogivaApiError(404, "not_found", "No member has that number");
    return { member: { organizationCustomerId: "oc1", membershipNumber: n, displayName: "Sam R.", status: "active", memberSince: "2026-10-01T00:00:00Z",
      availablePoints: 1000, pendingPoints: 0, lastVisitAt: "2026-11-26T19:02:00Z" }, activity: [activityRow] };
  }),
  activity: vi.fn(async () => ({ items: [activityRow, { ...activityRow, id: "request:1", kind: "points_request", description: "Missing points request", status: "pending", orderReference: "1077" }], nextCursor: null })),
  missingPoints: vi.fn(async (_o: string, _l: string, body: { membershipNumber: string }) => ({ id: "adj1", points: 725, membershipNumber: body.membershipNumber, status: "pending" })),
};

const demoSale = { id: "00000000-0000-4000-8000-0000000000f6", orderNumber: "1007", currency: "USD",
  items: [{ name: "Classic", quantity: 2, unitPriceMinor: 550, totalMinor: 1100 }], subtotalMinor: 1100, discountMinor: 0, taxMinor: 0, totalMinor: 1100,
  refundedMinor: 0, status: "paid", purchasedAt: new Date().toISOString(), member: null, link: null, points: null };
const register = {
  demo: false,
  get: vi.fn(async () => (register.demo ? { provider: "demo", demo: true } : { provider: "clover", demo: false })),
  demoSales: vi.fn(async () => ({ items: [demoSale] })),
  ringUp: vi.fn(async (_o: string, _l: string, body: { items: { quantity: number; unitPriceMinor: number }[] }) => {
    const total = body.items.reduce((t, i) => t + i.quantity * i.unitPriceMinor, 0);
    return { ...demoSale, id: "00000000-0000-4000-8000-0000000000f7", orderNumber: "1008", subtotalMinor: total, totalMinor: total };
  }),
  refund: vi.fn(async () => ({ ...demoSale, status: "refunded", refundedMinor: 1100 })),
};

const INV = "00000000-0000-4000-8000-0000000000a9";
const staff = {
  accepted: false,
  invitations: [] as object[],
  myInvitations: vi.fn(async () => ({ emailVerified: true, invitations: staff.invitations })),
  accept: vi.fn(async () => { staff.accepted = true; return staff.invitations[0]; }),
  store: {
    list: vi.fn(async () => ({
      members: [
        { userId: "u1", email: "kim@example.test", firstName: "Kim", lastName: null, since: "2026-11-01T00:00:00Z",
          assignments: [{ roleKey: "general_manager", roleName: "General Manager", scope: "location", locationId: A, locationName: "Alpha Store" }] },
        { userId: "u2", email: "pat@example.test", firstName: null, lastName: null, since: "2026-11-20T00:00:00Z",
          assignments: [{ roleKey: "store_employee", roleName: "Store Employee", scope: "location", locationId: A, locationName: "Alpha Store" }] },
      ],
      invitations: [{ id: INV, email: "old@example.test", roleKey: "store_employee", roleName: "Store Employee", locationId: A, locationName: "Alpha Store",
        status: "pending", invitedByEmail: "kim@example.test", createdAt: "2026-11-30T00:00:00Z", expiresAt: "2026-12-14T00:00:00Z" }],
    })),
    invite: vi.fn(async (_o: string, _l: string, body: { email: string; roleKey: string }) => ({ id: "00000000-0000-4000-8000-0000000000aa", email: body.email, roleKey: body.roleKey,
      roleName: "Store Employee", locationId: A, locationName: "Alpha Store", status: "pending", invitedByEmail: "kim@example.test",
      createdAt: "2026-12-01T00:00:00Z", expiresAt: "2026-12-15T00:00:00Z" })),
    cancelInvite: vi.fn(async () => ({})),
    remove: vi.fn(async () => undefined),
  },
};

function api(locations: Record<string, Permission[]>, orgPerms: Permission[] = []) {
  return {
    checkout,
    register,
    store,
    staff,
    organizationBySlug: async () => ORG,
    getLocation: async (_o: string, id: string) => ({
      id, organizationId: ORG.id, storeCode: id === A ? "A-01" : "B-02", name: id === A ? "Alpha Store" : "Beta Store", status: "active", loyaltyParticipating: true,
      timezone: "UTC", address: { line1: null, line2: null, city: null, regionCode: null, postalCode: null, countryCode: null }, latitude: null, longitude: null, phone: null,
    }),
    me: async () => ({
      user: { id: "u1", email: "kim@example.test", emailVerified: true, firstName: "Kim", lastName: null },
      isPlatformAdmin: false, customerMemberships: [],
      staffMemberships: Object.keys(locations).length || orgPerms.length || staff.accepted ? [{
        organization: ORG, organizationPermissions: orgPerms,
        roles: [{ roleKey: "general_manager", roleName: "General manager", scope: "location", scopeId: A }],
        locations: Object.entries(staff.accepted ? { [A]: ["location.read", "customer.identify"] as Permission[] } : locations)
          .map(([locationId, permissions]) => ({ locationId, name: locationId === A ? "Alpha Store" : "Beta Store", permissions })),
      }] : [],
    }),
  } as unknown as TogivaClient;
}

const renderAt = (path: string, c: TogivaClient) => render(<MemoryRouter initialEntries={[path]}><App config={config} auth={auth} api={c} /></MemoryRouter>);
const navLabels = () => within(screen.getAllByRole("navigation", { name: "Main" })[0]!).getAllByRole("link").map((a) => a.textContent);

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); register.demo = false; staff.accepted = false; staff.invitations = []; });

describe("franchise portal", () => {
  it("shows a general manager the store tools their role allows, with live store data", async () => {
    renderAt("/", api({ [A]: ["location.read", "customer.identify", "connection.associate", "staff.read", "staff.manage", "analytics.location.read", "support.submit"] }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Alpha Store" })).toBeTruthy());
    expect(navLabels()).toEqual(["Today", "Identify customer", "Store performance", "Team", "Support"]);
    expect(screen.getByText("General manager")).toBeTruthy();
  });

  it("re-evaluates navigation when switching stores", async () => {
    renderAt("/", api({ [A]: ["location.read", "customer.identify"], [B]: ["location.read"] }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Alpha Store" })).toBeTruthy());
    expect(navLabels()).toEqual(["Today", "Identify customer"]);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: B } });
    await waitFor(() => expect(screen.getByRole("heading", { name: "Beta Store" })).toBeTruthy());
    expect(navLabels()).toEqual(["Today"]);
  });

  it("explains a direct link to a screen the role doesn't allow", async () => {
    renderAt("/team", api({ [A]: ["location.read"] }));
    await waitFor(() => expect(screen.getByText("Not available at this store")).toBeTruthy());
  });

  it("turns away users with no store access", async () => {
    renderAt("/", api({}, ["analytics.network.read"]));
    await waitFor(() => expect(screen.getByText("No store access yet")).toBeTruthy());
  });

  it("shows an invitation to someone without access and lets them accept it", async () => {
    staff.invitations = [{ id: INV, organizationId: ORG.id, organizationName: "Org Name", roleKey: "store_employee", roleName: "Store Employee",
      locationId: A, locationName: "Alpha Store", expiresAt: "2026-12-14T00:00:00Z" }];
    renderAt("/join", api({}));
    await waitFor(() => expect(screen.getByText("You're invited")).toBeTruthy());
    expect(screen.getByText("Alpha Store", { exact: false })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Alpha Store" })).toBeTruthy());
    expect(staff.accept).toHaveBeenCalledWith(INV);
  });

  it("opens the invitation link on account creation", async () => {
    const signedOut = { ...auth, getSession: async () => null };
    const loc = window.location.pathname;
    window.history.replaceState(null, "", "/join");
    try {
      render(<MemoryRouter initialEntries={["/join"]}><App config={config} auth={signedOut} api={api({})} /></MemoryRouter>);
      await waitFor(() => expect(screen.getByRole("heading", { name: "Create your account" })).toBeTruthy());
      expect(screen.getByText(/invited to a Mr. Cow store team/)).toBeTruthy();
    } finally {
      window.history.replaceState(null, "", loc);
    }
  });

  it("lets a general manager see the team, invite, cancel and remove", async () => {
    renderAt("/team", api({ [A]: ["location.read", "staff.read", "staff.manage"] }));
    await waitFor(() => expect(screen.getByText("pat@example.test")).toBeTruthy());
    expect(screen.getByText("old@example.test")).toBeTruthy();
    expect(staff.store.list).toHaveBeenCalledWith(ORG.id, A);

    fireEvent.click(screen.getByRole("button", { name: "Invite someone" }));
    fireEvent.change(await screen.findByLabelText("Their email"), { target: { value: "new@example.test" } });
    fireEvent.click(screen.getByLabelText(/General manager/));
    fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
    await waitFor(() => expect(screen.getByText("Invitation ready")).toBeTruthy());
    expect(staff.store.invite).toHaveBeenCalledWith(ORG.id, A, { email: "new@example.test", roleKey: "general_manager" });
    expect((screen.getByLabelText("Invitation link") as HTMLInputElement).value).toBe(`${window.location.origin}/join`);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(staff.store.cancelInvite).toHaveBeenCalledWith(ORG.id, A, INV));

    // Can't remove yourself; can remove others after confirming.
    expect(screen.getAllByRole("button", { name: "Remove" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.getByText(/will lose access to this store/)).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: "Remove" }).at(-1)!);
    await waitFor(() => expect(staff.store.remove).toHaveBeenCalledWith(ORG.id, A, "u2"));
  });

  it("shows a read-only team without staff.manage", async () => {
    renderAt("/team", api({ [A]: ["location.read", "staff.read"] }));
    await waitFor(() => expect(screen.getByText("pat@example.test")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Invite someone" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
  });

  it("offers sign-in without self sign-up", async () => {
    const signedOut = { ...auth, getSession: async () => null };
    render(<MemoryRouter><App config={config} auth={signedOut} api={api({})} /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Sign in" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Create an account" })).toBeNull();
  });

  it("lets a cashier find a member by code, apply what they hold and link the order", async () => {
    renderAt("/identify", api({ [A]: ["location.read", "customer.identify", "rewards.redeem.verify", "connection.associate"] }));
    const input = await screen.findByLabelText("Customer code");
    fireEvent.change(input, { target: { value: "12a99" } });
    expect((input as HTMLInputElement).value).toBe("1299");
    fireEvent.click(screen.getByRole("button", { name: "Find member" }));
    await waitFor(() => expect(screen.getByText(/doesn't match a member/)).toBeTruthy());
    fireEvent.change(input, { target: { value: "4821" } });
    fireEvent.click(screen.getByRole("button", { name: "Find member" }));
    await waitFor(() => expect(screen.getByText("Mr. Cow Classic")).toBeTruthy());
    expect(screen.getByText("Member ending 0057")).toBeTruthy();
    expect(screen.getByText("Reward · 5,000 points")).toBeTruthy();
    expect(screen.getByText("Deal · Free item with any purchase")).toBeTruthy();
    expect(screen.getByText("In the POS: LOYALTY-CLASSIC")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Mark applied" })[0]!);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Mark applied" })).toHaveLength(1));
    expect(checkout.apply).toHaveBeenCalledWith(ORG.id, A, RES, reward.id);
    fireEvent.change(screen.getByLabelText("POS order number"), { target: { value: " 1042 " } });
    fireEvent.click(screen.getByRole("button", { name: "Link order" }));
    await waitFor(() => expect(screen.getByText("Order linked")).toBeTruthy());
    expect(checkout.associate.mock.calls[0]![3]).toMatchObject({ method: "order_reference", provider: "clover", externalOrderId: "1042" });
    fireEvent.click(screen.getByRole("button", { name: "Next customer" }));
    await waitFor(() => expect(screen.getByLabelText("Customer code")).toBeTruthy());
    expect(checkout.release).not.toHaveBeenCalled();
  });

  it("on the demo register, rings up an order and links the member to its number", async () => {
    register.demo = true;
    const perms: Permission[] = ["location.read", "customer.identify", "rewards.redeem.verify", "connection.associate"];
    renderAt("/register", api({ [A]: perms }));
    await waitFor(() => expect(navLabels()).toContain("Demo register"));
    fireEvent.click(await screen.findByRole("button", { name: "Add Classic, $5.50" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Classic, $5.50" }));
    fireEvent.click(screen.getByRole("button", { name: "Add Milk Tea (regular), $5.50" }));
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Reward or deal (free)" })[1]!);
    expect(screen.getByText("−$5.50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Take payment" }));
    await waitFor(() => expect(screen.getByText("1008")).toBeTruthy());
    expect(register.ringUp.mock.calls[0]![2]).toMatchObject({
      items: [{ name: "Classic", productRef: "classic", quantity: 2, unitPriceMinor: 550 }, { name: "Milk Tea (regular) (reward or deal)", quantity: 1, unitPriceMinor: 550 }],
      discountMinor: 550, taxMinor: 0,
    });
    expect(screen.getByRole("link", { name: "Link a member" }).getAttribute("href")).toBe("/identify?order=1008");
    // A cashier can't refund.
    expect(screen.queryByRole("button", { name: "Refund" })).toBeNull();
  });

  it("links against the demo register when it is on, offering today's orders", async () => {
    register.demo = true;
    renderAt("/identify?order=1008", api({ [A]: ["location.read", "customer.identify", "connection.associate"] }));
    fireEvent.change(await screen.findByLabelText("Customer code"), { target: { value: "4821" } });
    fireEvent.click(screen.getByRole("button", { name: "Find member" }));
    await waitFor(() => expect((screen.getByLabelText("POS order number") as HTMLInputElement).value).toBe("1008"));
    fireEvent.click(await screen.findByRole("button", { name: "1007 · $11.00" }));
    fireEvent.click(screen.getByRole("button", { name: "Link order" }));
    await waitFor(() => expect(screen.getByText("Order linked")).toBeTruthy());
    expect(checkout.associate.mock.calls[0]![3]).toMatchObject({ provider: "demo", externalOrderId: "1007" });
  });

  it("hides the demo register when it is off", async () => {
    renderAt("/", api({ [A]: ["location.read", "customer.identify", "connection.associate"] }));
    await waitFor(() => expect(register.get).toHaveBeenCalled());
    expect(navLabels()).not.toContain("Demo register");
  });

  it("hands the code back when the cashier is done without linking an order", async () => {
    renderAt("/identify", api({ [A]: ["location.read", "customer.identify"] }));
    fireEvent.change(await screen.findByLabelText("Customer code"), { target: { value: "4821" } });
    fireEvent.click(screen.getByRole("button", { name: "Find member" }));
    await waitFor(() => expect(screen.getByText("Member ending 0057")).toBeTruthy());
    expect(screen.queryByText("On their order")).toBeNull();
    expect(screen.queryByText("Earn points")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(checkout.release).toHaveBeenCalledWith(ORG.id, A, RES));
  });

  it("lets a manager look up a member, see store activity and ask corporate for missing points", async () => {
    renderAt("/loyalty", api({ [A]: ["location.read", "customer.read_membership", "loyalty.read", "loyalty.adjust.request"] }));
    await waitFor(() => expect(screen.getByText("Rewards activity at this store")).toBeTruthy());
    expect(navLabels()).toContain("Loyalty");
    await waitFor(() => expect(screen.getByText("Waiting for corporate")).toBeTruthy());
    expect(store.activity).toHaveBeenCalledWith(ORG.id, A, { limit: 25, cursor: undefined });

    fireEvent.change(screen.getByLabelText("Membership number"), { target: { value: "0000000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => expect(screen.getByText(/No member has that number/)).toBeTruthy());

    fireEvent.change(screen.getByLabelText("Membership number"), { target: { value: "4631987463" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => expect(screen.getByText("Sam R.", { selector: ".member-found__name" })).toBeTruthy());
    expect(screen.getByText("1,000")).toBeTruthy();

    const found = document.querySelector(".member-found") as HTMLElement;
    fireEvent.click(within(found).getByRole("button", { name: "Request missing points" }));
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Membership number") as HTMLInputElement).value).toBe("4631987463");
    fireEvent.change(within(dialog).getByLabelText("POS order number"), { target: { value: "1099" } });
    fireEvent.change(within(dialog).getByLabelText("Food and drink total"), { target: { value: "7.25" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Send to corporate" }));
    await waitFor(() => expect(store.missingPoints).toHaveBeenCalled());
    expect(store.missingPoints.mock.calls[0]![2]).toMatchObject({ membershipNumber: "4631987463", orderReference: "1099", purchaseAmountMinor: 725 });
    await waitFor(() => expect(screen.getByText(/Asked for 725 points/)).toBeTruthy());
  });

  it("lets a cashier look up a member without store activity or requests", async () => {
    renderAt("/loyalty", api({ [A]: ["location.read", "customer.identify", "customer.read_membership"] }));
    fireEvent.change(await screen.findByLabelText("Membership number"), { target: { value: "4631987463" } });
    fireEvent.click(screen.getByRole("button", { name: "Look up" }));
    await waitFor(() => expect(screen.getByText("Sam R.", { selector: ".member-found__name" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Request missing points" })).toBeNull();
    expect(screen.queryByText("Rewards activity at this store")).toBeNull();
    expect(store.activity).not.toHaveBeenCalled();
  });
});
