import createClient from "openapi-fetch";
import type { ApiErrorBody, EnrollmentRequest, paths, RequestBodyOf } from "@mrcow/shared-types";

/** Error raised for any non-2xx response or network failure. `code` is TOGIVA's stable error code. */
export class TogivaApiError extends Error {
  override readonly name = "TogivaApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly retryAfterSeconds?: number,
    readonly details?: unknown,
  ) {
    super(message);
  }
  /** True when signing in again could fix it. */
  get isAuthError() {
    return this.status === 401;
  }
}

export interface TogivaClientOptions {
  /** TOGIVA Core base URL, without a trailing slash and without /v1. */
  baseUrl: string;
  /** Returns the current access token, or null for anonymous calls. Called per request so refreshed tokens are used. */
  getAccessToken: () => Promise<string | null> | string | null;
  /** Called when the API answers 401, so the app can end the session. */
  onUnauthenticated?: () => void;
  fetch?: typeof fetch;
}

type Result<T> = { data?: T; error?: unknown; response: Response };

export function createTogivaClient(options: TogivaClientOptions) {
  const raw = createClient<paths>({
    baseUrl: options.baseUrl.replace(/\/+$/, ""),
    // Resolve fetch lazily so tests and polyfills that replace globalThis.fetch work.
    fetch: (input: Request) => (options.fetch ?? globalThis.fetch)(input),
  });

  raw.use({
    async onRequest({ request }) {
      const token = await options.getAccessToken();
      if (token) request.headers.set("Authorization", `Bearer ${token}`);
      return request;
    },
  });

  async function call<T>(promise: Promise<Result<T>>): Promise<T> {
    let result: Result<T>;
    try {
      result = await promise;
    } catch (err) {
      throw new TogivaApiError(0, "network_error", "Could not reach TOGIVA. Check your connection and try again.", undefined, undefined, String(err));
    }
    const { data, error, response } = result;
    if (response.ok) return data as T;
    const body = (error ?? {}) as Partial<ApiErrorBody>;
    const e = body.error;
    if (response.status === 401) options.onUnauthenticated?.();
    const retryHeader = Number(response.headers.get("retry-after"));
    throw new TogivaApiError(
      response.status,
      e?.code ?? (response.status >= 500 ? "internal_error" : "http_error"),
      e?.message ?? `Request failed (${response.status})`,
      e?.requestId,
      e?.retryAfterSeconds ?? (Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : undefined),
      e?.details,
    );
  }

  const org = (organizationId: string) => ({ params: { path: { organizationId } } });

  return {
    /** The underlying typed openapi-fetch client, for routes without a helper below. */
    raw,
    health: () => call(raw.GET("/v1/health")),
    me: () => call(raw.GET("/v1/me")),
    organizationBySlug: (slug: string) => call(raw.GET("/v1/organizations/by-slug/{slug}", { params: { path: { slug } } })),
    enroll: (organizationId: string, body: EnrollmentRequest) =>
      call(raw.POST("/v1/me/organizations/{organizationId}/enrollment", { ...org(organizationId), body })),
    listLocations: (organizationId: string, page: { cursor?: string; limit?: number } = {}) =>
      call(raw.GET("/v1/organizations/{organizationId}/locations", { params: { path: { organizationId }, query: page } })),
    getLocation: (organizationId: string, locationId: string) =>
      call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}", { params: { path: { organizationId, locationId } } })),
    connectionCodes: {
      issue: (organizationId: string, body: RequestBodyOf<"issueConnectionCode">) =>
        call(raw.POST("/v1/me/organizations/{organizationId}/connection-codes", { ...org(organizationId), body })),
      current: (organizationId: string) => call(raw.GET("/v1/me/organizations/{organizationId}/connection-codes/current", org(organizationId))),
      cancel: (organizationId: string) => call(raw.DELETE("/v1/me/organizations/{organizationId}/connection-codes/current", org(organizationId))),
    },
    loyalty: {
      wallet: (organizationId: string) => call(raw.GET("/v1/me/organizations/{organizationId}/wallet", org(organizationId))),
      activity: (organizationId: string, page: { cursor?: string; limit?: number } = {}) =>
        call(raw.GET("/v1/me/organizations/{organizationId}/activity", { params: { path: { organizationId }, query: page } })),
      rewards: (organizationId: string, query: { cursor?: string; limit?: number; locationId?: string } = {}) =>
        call(raw.GET("/v1/me/organizations/{organizationId}/rewards", { params: { path: { organizationId }, query } })),
    },
    deals: {
      list: (organizationId: string, query: { locationId?: string } = {}) =>
        call(raw.GET("/v1/me/organizations/{organizationId}/deals", { params: { path: { organizationId }, query } })),
    },
    /** Promo cards for the Home screen (public; also shown before sign-in). */
    homeHighlights: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/home-highlights", org(organizationId))),
    /** Absolute URL of a content photo path returned by the API. */
    contentUrl: (path: string) => `${options.baseUrl.replace(/\/+$/, "")}${path}`,
    /** The member's order: at most one reward and one deal, carried on the four-digit code. */
    order: {
      get: (organizationId: string) => call(raw.GET("/v1/me/organizations/{organizationId}/order", org(organizationId))),
      add: (organizationId: string, body: RequestBodyOf<"addOrderItem">) =>
        call(raw.POST("/v1/me/organizations/{organizationId}/order/items", { ...org(organizationId), body })),
      remove: (organizationId: string, itemId: string) =>
        call(raw.DELETE("/v1/me/organizations/{organizationId}/order/items/{itemId}", { params: { path: { organizationId, itemId } } })),
      /** Past and current reward redemptions. */
      history: (organizationId: string, query: { cursor?: string; limit?: number; status?: "issued" | "completed" | "expired" | "cancelled" | "reversed" } = {}) =>
        call(raw.GET("/v1/me/organizations/{organizationId}/redemptions", { params: { path: { organizationId }, query } })),
    },
    /** Corporate: program settings, reward menu, deals and point corrections. */
    admin: {
      program: {
        get: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/loyalty/program", org(organizationId))),
        save: (organizationId: string, body: RequestBodyOf<"updateProgramSettings">) =>
          call(raw.PUT("/v1/organizations/{organizationId}/loyalty/program", { ...org(organizationId), body })),
      },
      rewards: {
        list: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/loyalty/rewards", org(organizationId))),
        create: (organizationId: string, body: RequestBodyOf<"createReward">) =>
          call(raw.POST("/v1/organizations/{organizationId}/loyalty/rewards", { ...org(organizationId), body })),
        update: (organizationId: string, rewardId: string, body: RequestBodyOf<"updateReward">) =>
          call(raw.PATCH("/v1/organizations/{organizationId}/loyalty/rewards/{rewardId}", { params: { path: { organizationId, rewardId } }, body })),
      },
      deals: {
        list: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/deals", org(organizationId))),
        create: (organizationId: string, body: RequestBodyOf<"createDeal">) =>
          call(raw.POST("/v1/organizations/{organizationId}/deals", { ...org(organizationId), body })),
        update: (organizationId: string, dealId: string, body: RequestBodyOf<"updateDeal">) =>
          call(raw.PATCH("/v1/organizations/{organizationId}/deals/{dealId}", { params: { path: { organizationId, dealId } }, body })),
      },
      highlights: {
        list: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/home-highlights/catalog", org(organizationId))),
        create: (organizationId: string, body: RequestBodyOf<"createHomeHighlight">) =>
          call(raw.POST("/v1/organizations/{organizationId}/home-highlights", { ...org(organizationId), body })),
        update: (organizationId: string, highlightId: string, body: RequestBodyOf<"updateHomeHighlight">) =>
          call(raw.PATCH("/v1/organizations/{organizationId}/home-highlights/{highlightId}", { params: { path: { organizationId, highlightId } }, body })),
        reorder: (organizationId: string, ids: string[]) =>
          call(raw.PUT("/v1/organizations/{organizationId}/home-highlights/order", { ...org(organizationId), body: { ids } })),
        uploadImage: (organizationId: string, body: RequestBodyOf<"uploadContentImage">) =>
          call(raw.POST("/v1/organizations/{organizationId}/content-images", { ...org(organizationId), body })),
      },
      /** The demo register that stands in for the POS until a real one is connected. */
      demoRegister: {
        get: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/demo-register", org(organizationId))),
        set: (organizationId: string, enabled: boolean) =>
          call(raw.PUT("/v1/organizations/{organizationId}/demo-register", { ...org(organizationId), body: { enabled } })),
      },
      adjustments: {
        list: (organizationId: string, query: { cursor?: string; limit?: number; status?: "pending" | "approved" | "rejected" | "applied" } = {}) =>
          call(raw.GET("/v1/organizations/{organizationId}/loyalty/adjustments", { params: { path: { organizationId }, query } })),
        decide: (organizationId: string, adjustmentId: string, body: RequestBodyOf<"decideAdjustment">) =>
          call(raw.POST("/v1/organizations/{organizationId}/loyalty/adjustments/{adjustmentId}/decision", { params: { path: { organizationId, adjustmentId } }, body })),
      },
    },
    /** Store staff: find a member by number, the store's loyalty activity, and missing-points claims. */
    store: {
      member: (organizationId: string, locationId: string, membershipNumber: string) =>
        call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/loyalty/members/{membershipNumber}", { params: { path: { organizationId, locationId, membershipNumber } } })),
      activity: (organizationId: string, locationId: string, query: { cursor?: string; limit?: number } = {}) =>
        call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/loyalty/activity", { params: { path: { organizationId, locationId }, query } })),
      missingPoints: (organizationId: string, locationId: string, body: RequestBodyOf<"requestMissingPoints">) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/loyalty/missing-points", { params: { path: { organizationId, locationId } }, body })),
    },
    /** Which register a store links orders against, and the demo register's sales. */
    register: {
      get: (organizationId: string, locationId: string) =>
        call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/register", { params: { path: { organizationId, locationId } } })),
      demoSales: (organizationId: string, locationId: string) =>
        call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/demo-register/sales", { params: { path: { organizationId, locationId } } })),
      ringUp: (organizationId: string, locationId: string, body: RequestBodyOf<"createDemoSale">) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/demo-register/sales", { params: { path: { organizationId, locationId } }, body })),
      refund: (organizationId: string, locationId: string, saleId: string) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/demo-register/sales/{saleId}/refund", { params: { path: { organizationId, locationId, saleId } } })),
    },
    /** Staff: team lists, invitations and removal (corporate and per store), and the invited person's side. */
    staff: {
      list: (organizationId: string) => call(raw.GET("/v1/organizations/{organizationId}/staff", org(organizationId))),
      invite: (organizationId: string, body: RequestBodyOf<"createStaffInvitation">) =>
        call(raw.POST("/v1/organizations/{organizationId}/staff-invitations", { ...org(organizationId), body })),
      cancelInvite: (organizationId: string, invitationId: string) =>
        call(raw.POST("/v1/organizations/{organizationId}/staff-invitations/{invitationId}/revoke", { params: { path: { organizationId, invitationId } } })),
      remove: (organizationId: string, userId: string) =>
        call(raw.POST("/v1/organizations/{organizationId}/staff/{userId}/remove", { params: { path: { organizationId, userId } } })),
      store: {
        list: (organizationId: string, locationId: string) =>
          call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/staff", { params: { path: { organizationId, locationId } } })),
        invite: (organizationId: string, locationId: string, body: RequestBodyOf<"createStoreInvitation">) =>
          call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/staff-invitations", { params: { path: { organizationId, locationId } }, body })),
        cancelInvite: (organizationId: string, locationId: string, invitationId: string) =>
          call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/staff-invitations/{invitationId}/revoke", { params: { path: { organizationId, locationId, invitationId } } })),
        remove: (organizationId: string, locationId: string, userId: string) =>
          call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/staff/{userId}/remove", { params: { path: { organizationId, locationId, userId } } })),
      },
      myInvitations: () => call(raw.GET("/v1/me/staff-invitations")),
      accept: (invitationId: string) => call(raw.POST("/v1/me/staff-invitations/{invitationId}/accept", { params: { path: { invitationId } } })),
    },
    /** Staff at the counter: identify a member by their four-digit code, then apply what they hold. */
    checkout: {
      lookup: (organizationId: string, locationId: string, body: RequestBodyOf<"lookupConnectionCode">) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/connection-codes/lookup", { params: { path: { organizationId, locationId } }, body })),
      release: (organizationId: string, locationId: string, reservationId: string) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/connection-reservations/{reservationId}/release", { params: { path: { organizationId, locationId, reservationId } } })),
      order: (organizationId: string, locationId: string, reservationId: string) =>
        call(raw.GET("/v1/organizations/{organizationId}/locations/{locationId}/connection-reservations/{reservationId}/order", { params: { path: { organizationId, locationId, reservationId } } })),
      apply: (organizationId: string, locationId: string, reservationId: string, itemId: string) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/connection-reservations/{reservationId}/order/items/{itemId}/apply", { params: { path: { organizationId, locationId, reservationId, itemId } } })),
      associate: (organizationId: string, locationId: string, reservationId: string, body: RequestBodyOf<"associateOrder">) =>
        call(raw.POST("/v1/organizations/{organizationId}/locations/{locationId}/connection-reservations/{reservationId}/associate", { params: { path: { organizationId, locationId, reservationId } }, body })),
    },
  };
}

export type TogivaClient = ReturnType<typeof createTogivaClient>;
