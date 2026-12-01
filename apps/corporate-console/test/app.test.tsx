import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import type { TogivaClient } from "@mrcow/api-client";
import type { AuthAdapter } from "@mrcow/auth";
import type { Permission } from "@mrcow/shared-types";
import { App } from "../src/App";
import { readConfig } from "../src/config";

const ORG = { id: "00000000-0000-4000-8000-000000000001", slug: "mr-cow", name: "Org Name", status: "active" as const, defaultCurrency: "USD", defaultTimezone: "UTC" };
const config = readConfig({ VITE_TOGIVA_API_URL: "https://api.example.test", VITE_TOGIVA_ORGANIZATION_SLUG: "mr-cow" });
const auth: AuthAdapter = {
  kind: "supabase", getSession: async () => ({ accessToken: "t", userId: "u1", email: "lee@example.test", emailVerified: true }), getAccessToken: async () => "t",
  onChange: () => () => {}, signInWithPassword: async () => ({ ok: true }), signUp: async () => ({ ok: true }), sendPasswordReset: async () => ({ ok: true }), signOut: async () => {},
};
const loc = (n: number) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`, organizationId: ORG.id, storeCode: `S-0${n}`, name: `Store ${n}`, status: "active", loyaltyParticipating: true, timezone: "UTC",
  address: { line1: null, line2: null, city: "Town", regionCode: "ST", postalCode: null, countryCode: "US" }, latitude: null, longitude: null, phone: null,
});

const staff = {
  list: vi.fn(async () => ({ members: [], invitations: [] })),
  invite: vi.fn(async (_o: string, body: { email: string; roleKey: string; locationId?: string }) => ({ id: "00000000-0000-4000-8000-0000000000aa", email: body.email,
    roleKey: body.roleKey, roleName: "x", locationId: body.locationId ?? null, locationName: body.locationId ? "Store 1" : null, status: "pending",
    invitedByEmail: null, createdAt: "2026-12-01T00:00:00Z", expiresAt: "2026-12-15T00:00:00Z" })),
  cancelInvite: vi.fn(), remove: vi.fn(),
  myInvitations: vi.fn(async () => ({ emailVerified: true, invitations: [] })),
  accept: vi.fn(),
};

function api(orgPerms: Permission[], listLocations = vi.fn(async () => ({ items: [loc(1)], nextCursor: null })), extra: object = {}) {
  return {
    staff,
    ...extra,
    organizationBySlug: async () => ORG,
    listLocations,
    me: async () => ({
      user: { id: "u1", email: "lee@example.test", emailVerified: true, firstName: "Lee", lastName: null },
      isPlatformAdmin: false, customerMemberships: [],
      staffMemberships: [{ organization: ORG, organizationPermissions: orgPerms, roles: [{ roleKey: "corporate_analyst", roleName: "Corporate analyst", scope: "organization", scopeId: ORG.id }], locations: [] }],
    }),
  } as unknown as TogivaClient;
}
const renderAt = (path: string, c: TogivaClient) => render(<MemoryRouter initialEntries={[path]}><App config={config} auth={auth} api={c} /></MemoryRouter>);
const navLabels = () => within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link").map((a) => a.textContent);

describe("corporate console", () => {
  it("shows an analyst only the sections their permissions cover", async () => {
    renderAt("/", api(["organization.read", "location.read", "analytics.network.read", "campaigns.read"]));
    await waitFor(() => expect(screen.getByText("Welcome back, Lee")).toBeTruthy());
    expect(navLabels()).toEqual(["Overview", "Locations", "Reporting", "Home highlights", "Campaigns"]);
  });

  it("lists locations from the API and pages with the cursor", async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ items: [loc(1)], nextCursor: "c1" })
      .mockResolvedValueOnce({ items: [loc(2)], nextCursor: null });
    renderAt("/locations", api(["location.read"], list));
    await waitFor(() => expect(screen.getByRole("cell", { name: "Store 1" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() => expect(screen.getByRole("cell", { name: "Store 2" })).toBeTruthy());
    expect(list).toHaveBeenLastCalledWith(ORG.id, { limit: 50, cursor: "c1" });
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("blocks direct links outside the role", async () => {
    renderAt("/audit", api(["organization.read"]));
    await waitFor(() => expect(screen.getByText("Not part of your role")).toBeTruthy());
  });

  it("invites to a store role with a store, linking to the franchise portal, and to corporate roles", async () => {
    const withPortal = readConfig({ VITE_TOGIVA_API_URL: "https://api.example.test", VITE_TOGIVA_ORGANIZATION_SLUG: "mr-cow", VITE_FRANCHISE_PORTAL_URL: "https://portal.example.test/" });
    render(<MemoryRouter initialEntries={["/staff"]}><App config={withPortal} auth={auth} api={api(["staff.read", "staff.manage", "location.read"])} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Invite someone" }));
    fireEvent.change(await screen.findByLabelText("Their email"), { target: { value: "cashier@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
    await waitFor(() => expect(screen.getByText("Choose the store they'll work at.")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Store"), { target: { value: loc(1).id } });
    fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
    await waitFor(() => expect(screen.getByText("Invitation ready")).toBeTruthy());
    expect(staff.invite).toHaveBeenLastCalledWith(ORG.id, { email: "cashier@example.test", roleKey: "store_employee", locationId: loc(1).id });
    expect((screen.getByLabelText("Invitation link") as HTMLInputElement).value).toBe("https://portal.example.test/join");
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    fireEvent.click(screen.getByRole("button", { name: "Invite someone" }));
    fireEvent.change(await screen.findByLabelText("Their email"), { target: { value: "cfo@example.test" } });
    fireEvent.click(screen.getByLabelText(/Corporate analyst/));
    expect(screen.queryByLabelText("Store")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Create invitation" }));
    await waitFor(() => expect(screen.getByText("Invitation ready")).toBeTruthy());
    expect(staff.invite).toHaveBeenLastCalledWith(ORG.id, { email: "cfo@example.test", roleKey: "corporate_analyst" });
    expect((screen.getByLabelText("Invitation link") as HTMLInputElement).value).toBe(`${window.location.origin}/join`);
  });

  it("sends store-only staff to the franchise portal", async () => {
    renderAt("/", api([]));
    await waitFor(() => expect(screen.getByText("Corporate access required")).toBeTruthy());
  });
});

const programBody = (version: number, pointsPerUnit: number) => ({
  id: "00000000-0000-4000-8000-0000000000f1", status: "active", currency: "USD", version, publishedAt: "2026-11-30T18:00:00Z", otherRuleCount: 0, tierCount: 0,
  settings: { name: "Mr. Cow Rewards", pointsPerUnit, rounding: "floor", eligibleAmountInclude: ["subtotal", "discount"], pendingPeriodSeconds: 0, inactivityExpiryMonths: 12, pointsExpireAfterMonths: null },
});

function adminApi(perms: Permission[]) {
  const admin = {
    program: {
      get: vi.fn(async () => ({ program: null })),
      save: vi.fn(async (_o: string, body: { pointsPerUnit: number }) => programBody(1, body.pointsPerUnit)),
    },
    rewards: {
      list: vi.fn(async () => ({ items: [] as unknown[] })),
      create: vi.fn(async (_o: string, body: { name: string }) => ({ id: "r-new", ...body })),
      update: vi.fn(),
    },
    deals: {
      list: vi.fn(async () => ({ items: [] as unknown[] })),
      create: vi.fn(async (_o: string, body: { name: string }) => ({ id: "d-new", ...body })),
      update: vi.fn(),
    },
    adjustments: {
      list: vi.fn(async () => ({ nextCursor: null, items: [{ id: "adj-1", organizationCustomerId: "oc", membershipNumber: "4821930057", locationId: null, points: 1100,
        qualifyingAmountMinor: 1100, reason: "Forgot code, order 1042", status: "pending", requestedBy: "someone-else", reviewedBy: null, reviewedAt: null, ledgerEntryId: null, createdAt: "2026-11-30T17:00:00Z" }] })),
      decide: vi.fn(async () => ({})),
    },
    demoRegister: {
      get: vi.fn(async () => ({ enabled: false, enabledAt: null })),
      set: vi.fn(async (_o: string, enabled: boolean) => ({ enabled, enabledAt: enabled ? "2026-12-01T18:00:00Z" : null })),
    },
  };
  return { client: api(perms, undefined, { admin }), admin };
}

describe("loyalty administration", () => {
  it("starts the program from its settings", async () => {
    const { client, admin } = adminApi(["loyalty.read", "loyalty.configure"]);
    renderAt("/loyalty", client);
    await waitFor(() => expect(screen.getByText("Not set up yet")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Points per $1 spent"), { target: { value: "100" } });
    expect(screen.getByText("A $5.50 purchase earns 550 points.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Balance expires after (months without a visit)"), { target: { value: "12" } });
    fireEvent.click(screen.getByRole("button", { name: "Start the program" }));
    await waitFor(() => expect(screen.getByText("Live · version 1")).toBeTruthy());
    expect(admin.program.save).toHaveBeenCalledWith(ORG.id, {
      name: "Rewards", currency: "USD", pointsPerUnit: 100, rounding: "floor", eligibleAmountInclude: ["subtotal", "discount"],
      pendingPeriodSeconds: 0, inactivityExpiryMonths: 12, pointsExpireAfterMonths: null,
    });
  });

  it("turns the demo register on and off", async () => {
    const { client, admin } = adminApi(["loyalty.read", "loyalty.configure"]);
    renderAt("/loyalty", client);
    fireEvent.click(await screen.findByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Turn off" })).toBeTruthy());
    expect(admin.demoRegister.set).toHaveBeenCalledWith(ORG.id, true);
    expect(screen.getByText("On")).toBeTruthy();
  });

  it("shows settings read-only without the configure permission, and lets an approver review corrections", async () => {
    const { client, admin } = adminApi(["loyalty.read", "loyalty.adjust.approve"]);
    admin.program.get.mockResolvedValue({ program: programBody(3, 100) } as never);
    renderAt("/loyalty", client);
    await waitFor(() => expect(screen.getByText("Live · version 3")).toBeTruthy());
    expect((screen.getByLabelText("Points per $1 spent") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save and publish" })).toBeNull();
    await waitFor(() => expect(screen.getByRole("cell", { name: "4821930057" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(admin.adjustments.decide).toHaveBeenCalledWith(ORG.id, "adj-1", { decision: "approve" }));
    await waitFor(() => expect(screen.getByText("Nothing to review")).toBeTruthy());
  });

  it("adds a reward and the sign-up gift", async () => {
    const { client, admin } = adminApi(["rewards.read", "rewards.manage", "location.read"]);
    renderAt("/rewards", client);
    await waitFor(() => expect(screen.getByText("No rewards yet")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Add reward" }));
    let dialog = within(screen.getByRole("dialog", { name: "Add a reward" }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Mr. Cow Classic" } });
    fireEvent.change(dialog.getByLabelText("Points"), { target: { value: "5,000" } });
    fireEvent.change(dialog.getByLabelText("Status"), { target: { value: "active" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(admin.rewards.create).toHaveBeenCalled());
    expect(admin.rewards.create.mock.calls[0]![1]).toMatchObject({ name: "Mr. Cow Classic", pointsCost: 5000, category: "food", status: "active", locationIds: null, holdTtlSeconds: 1800 });

    fireEvent.click(screen.getByRole("button", { name: "Add deal" }));
    dialog = within(screen.getByRole("dialog", { name: "Add a deal" }));
    fireEvent.change(dialog.getByLabelText("Name"), { target: { value: "Free milk tea" } });
    fireEvent.click(dialog.getByLabelText("Sign-up gift: give it once to each new member when they join"));
    fireEvent.change(dialog.getByLabelText("Status"), { target: { value: "active" } });
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(admin.deals.create).toHaveBeenCalled());
    expect(admin.deals.create.mock.calls[0]![1]).toMatchObject({
      name: "Free milk tea", dealType: "free_item", audience: "new_members", validDaysAfterJoin: 7, perCustomerLimit: 1, perCustomerLimitPeriod: "lifetime",
      minPurchaseMinor: 0, amountMinor: null, currency: "USD", status: "active",
    });
  });
});

describe("Home highlights", () => {
  const card = (over: object = {}) => ({
    id: "h1", headline: "Spicy Dog is back", body: null, imageId: null, imagePath: null, imageAlt: null, buttonTarget: "none", buttonLabel: null, buttonUrl: null,
    status: "published", startsAt: null, endsAt: null, sortOrder: 0, live: true, updatedAt: "2026-12-01T00:00:00Z", ...over,
  });
  function highlightsApi(perms: Permission[], items: unknown[] = []) {
    const highlights = {
      list: vi.fn(async () => ({ items })),
      create: vi.fn(async (_o: string, body: { headline: string }) => card({ id: "h-new", ...body })),
      update: vi.fn(async () => card()),
      reorder: vi.fn(async (_o: string, ids: string[]) => ({ items: ids.map((id) => card({ id, headline: id })) })),
      uploadImage: vi.fn(),
    };
    return { client: api(perms, undefined, { admin: { highlights }, contentUrl: (p: string) => `https://api.example.test${p}` }), highlights };
  }

  it("adds a published card with a button and previews it", async () => {
    const { client, highlights } = highlightsApi(["campaigns.read", "campaigns.manage"]);
    renderAt("/highlights", client);
    await waitFor(() => expect(screen.getByText("No highlights yet")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: "Add a card" })[0]!);
    const dialog = within(screen.getByRole("dialog", { name: "Add a card" }));
    fireEvent.change(dialog.getByLabelText("Headline"), { target: { value: "New: Hot Cheetos Dog" } });
    fireEvent.change(dialog.getByLabelText("Button"), { target: { value: "deals" } });
    expect((dialog.getByLabelText("Button text") as HTMLInputElement).value).toBe("See deals");
    expect(dialog.getByRole("heading", { name: "New: Hot Cheetos Dog" })).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(highlights.create).toHaveBeenCalled());
    expect(highlights.create.mock.calls[0]![1]).toEqual({
      headline: "New: Hot Cheetos Dog", body: null, imageId: null, imageAlt: null, buttonTarget: "deals", buttonLabel: "See deals", buttonUrl: null,
      startsAt: null, endsAt: null, status: "published",
    });
  });

  it("reorders cards and is read-only without campaigns.manage", async () => {
    const two = [card({ id: "a", headline: "First" }), card({ id: "b", headline: "Second", sortOrder: 1 })];
    const { client, highlights } = highlightsApi(["campaigns.read", "campaigns.manage"], two);
    const { unmount } = renderAt("/highlights", client);
    await waitFor(() => expect(screen.getByText("First")).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Move Second up" }));
    await waitFor(() => expect(highlights.reorder).toHaveBeenCalledWith(ORG.id, ["b", "a"]));
    unmount();

    renderAt("/highlights", highlightsApi(["campaigns.read"], two).client);
    await waitFor(() => expect(screen.getByText("First")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Add a card" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit First" })).toBeNull();
  });
});
