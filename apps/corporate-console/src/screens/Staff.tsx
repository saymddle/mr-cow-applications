import { useEffect, useState } from "react";
import { hasOrganizationPermission, TeamManager, useSession } from "@mrcow/auth";
import type { StaffMembership, StaffRoleKey } from "@mrcow/shared-types";
import { PageHeader } from "@mrcow/ui";

/**
 * Staff and roles: everyone with access to the console or a store, pending
 * invitations, and inviting to a corporate role or any store.
 */
export function StaffScreen({ organizationId, membership, franchisePortalUrl }: { organizationId: string; membership: StaffMembership; franchisePortalUrl: string | null }) {
  const { api } = useSession();
  const [stores, setStores] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    (async () => {
      const all: { id: string; name: string }[] = [];
      let cursor: string | undefined;
      do {
        const page = await api.listLocations(organizationId, { cursor, limit: 100 });
        all.push(...page.items.map((l) => ({ id: l.id, name: l.name })));
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      if (live) setStores(all);
    })().catch(() => {});
    return () => { live = false; };
  }, [api, organizationId]);

  const storeRole = (r: StaffRoleKey) => r === "store_employee" || r === "general_manager";
  return (
    <>
      <PageHeader title="Staff and roles"
        description="Everyone who can use the corporate console or the store portal. Invite people by email; they get access once they accept." />
      <TeamManager organizationId={organizationId} stores={stores}
        canManage={hasOrganizationPermission(membership, "staff.manage")}
        joinLinkFor={(r) => (storeRole(r) ? (franchisePortalUrl ? `${franchisePortalUrl}/join` : null) : `${window.location.origin}/join`)} />
    </>
  );
}
