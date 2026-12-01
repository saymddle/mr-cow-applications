/**
 * Named types for the TOGIVA Core v1 API.
 *
 * Everything here is derived from `src/generated/schema.ts`, which
 * openapi-typescript generates from `openapi/v1.json` (a copy of TOGIVA Core's
 * published contract). To update: `pnpm api:sync && pnpm api:generate`.
 */
import type { operations, paths } from "./generated/schema";

export type { operations, paths };

type Ok<R> = R extends { 200: { content: { "application/json": infer B } } }
  ? B
  : R extends { 201: { content: { "application/json": infer B } } }
    ? B
    : never;

/** Success body of an operation, by operationId. */
export type ResponseOf<Op extends keyof operations> = Ok<operations[Op]["responses"]>;
/** JSON request body of an operation, by operationId. */
export type RequestBodyOf<Op extends keyof operations> = operations[Op] extends {
  requestBody?: { content: { "application/json": infer B } };
}
  ? B
  : never;

export type Me = ResponseOf<"getMe">;
export type StaffMembership = Me["staffMemberships"][number];
export type CustomerMembership = Me["customerMemberships"][number];
export type OrganizationSummary = ResponseOf<"getOrganizationBySlug">;
export type Permission = StaffMembership["organizationPermissions"][number];
export type LocationSummary = ResponseOf<"getLocation">;
export type LocationPage = ResponseOf<"listLocations">;
export type EnrollmentRequest = RequestBodyOf<"enroll">;
export type IssuedConnectionCode = ResponseOf<"issueConnectionCode">;
export type ConnectionCodeState = ResponseOf<"getCurrentConnectionCode">;
export type ConnectionCodeReservation = ResponseOf<"lookupConnectionCode">;
export type TransactionAssociation = ResponseOf<"associateOrder">;
export type Wallet = ResponseOf<"getWallet">;
export type ActivityPage = ResponseOf<"listActivity">;
export type RewardPage = ResponseOf<"listRewards">;
export type ActivityItem = ActivityPage["items"][number];
export type RewardSummary = RewardPage["items"][number];
export type RewardIneligibleReason = NonNullable<RewardSummary["eligibility"]>["reasons"][number];
export type CustomerRedemptionPage = ResponseOf<"listMyRedemptions">;
export type CustomerRedemption = CustomerRedemptionPage["items"][number];
export type DealPage = ResponseOf<"listDeals">;
export type DealSummary = DealPage["items"][number];
export type DealIneligibleReason = NonNullable<DealSummary["eligibility"]>["reasons"][number];
export type MemberOrder = ResponseOf<"getMyOrder">;
export type OrderItem = NonNullable<MemberOrder["reward"]>;
export type AddOrderItemRequest = RequestBodyOf<"addOrderItem">;
export type CheckoutOrder = ResponseOf<"getCheckoutOrder">;
export type AdjustmentRequestSummary = ResponseOf<"requestAdjustment">;
export type LoyaltyProgramAdmin = NonNullable<ResponseOf<"getProgramSettings">["program"]>;
export type StoreMemberDetail = ResponseOf<"getStoreMember">;
export type StoreMember = StoreMemberDetail["member"];
export type StoreActivityItem = StoreMemberDetail["activity"][number];
export type MissingPointsRequest = RequestBodyOf<"requestMissingPoints">;
export type ProgramSettingsRequest = RequestBodyOf<"updateProgramSettings">;
export type RewardAdmin = ResponseOf<"createReward">;
export type RewardInput = RequestBodyOf<"createReward">;
export type DealAdmin = ResponseOf<"createDeal">;
export type DealInput = RequestBodyOf<"createDeal">;
export type HomeHighlight = ResponseOf<"listHomeHighlights">["items"][number];
export type HomeHighlightAdmin = ResponseOf<"createHomeHighlight">;
export type HomeHighlightInput = RequestBodyOf<"createHomeHighlight">;
export type HomeHighlightPatch = RequestBodyOf<"updateHomeHighlight">;
export type HighlightTarget = HomeHighlightAdmin["buttonTarget"];
export type ContentImage = ResponseOf<"uploadContentImage">;
export type LocationRegister = ResponseOf<"getLocationRegister">;
export type DemoRegisterSetting = ResponseOf<"getDemoRegister">;
export type DemoSale = ResponseOf<"createDemoSale">;
export type CreateDemoSaleRequest = RequestBodyOf<"createDemoSale">;
export type StaffDirectory = ResponseOf<"listStaff">;
export type StaffMember = StaffDirectory["members"][number];
export type StaffAssignment = StaffMember["assignments"][number];
export type StaffInvitation = ResponseOf<"createStaffInvitation">;
export type CreateStaffInvitationRequest = RequestBodyOf<"createStaffInvitation">;
export type StaffRoleKey = CreateStaffInvitationRequest["roleKey"];
export type MyStaffInvitations = ResponseOf<"listMyStaffInvitations">;
export type MyStaffInvitation = MyStaffInvitations["invitations"][number];
export type HealthResponse = ResponseOf<"health">;

/** Error envelope every TOGIVA Core error response uses. */
export interface ApiErrorBody {
  error: { code: string; message: string; requestId?: string; details?: unknown; retryAfterSeconds?: number };
}
