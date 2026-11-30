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

function api(locations: Record<string, Permission[]>, orgPerms: Permission[] = []) {
  return {
    checkout,
    organizationBySlug: async () => ORG,
    getLocation: async (_o: string, id: string) => ({
      id, organizationId: ORG.id, storeCode: id === A ? "A-01" : "B-02", name: id === A ? "Alpha Store" : "Beta Store", status: "active", loyaltyParticipating: true,
      timezone: "UTC", address: { line1: null, line2: null, city: null, regionCode: null, postalCode: null, countryCode: null }, latitude: null, longitude: null, phone: null,
    }),
    me: async () => ({
      user: { id: "u1", email: "kim@example.test", emailVerified: true, firstName: "Kim", lastName: null },
      isPlatformAdmin: false, customerMemberships: [],
      staffMemberships: Object.keys(locations).length || orgPerms.length ? [{
        organization: ORG, organizationPermissions: orgPerms,
        roles: [{ roleKey: "general_manager", roleName: "General manager", scope: "location", scopeId: A }],
        locations: Object.entries(locations).map(([locationId, permissions]) => ({ locationId, name: locationId === A ? "Alpha Store" : "Beta Store", permissions })),
      }] : [],
    }),
  } as unknown as TogivaClient;
}

const renderAt = (path: string, c: TogivaClient) => render(<MemoryRouter initialEntries={[path]}><App config={config} auth={auth} api={c} /></MemoryRouter>);
const navLabels = () => within(screen.getAllByRole("navigation", { name: "Main" })[0]!).getAllByRole("link").map((a) => a.textContent);

beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); });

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
});
