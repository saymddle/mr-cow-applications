import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { TogivaApiError } from "@mrcow/api-client";
import type { MyStaffInvitations, StaffDirectory, StaffInvitation, StaffMember, StaffRoleKey } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Field, LoadingState, Modal, StatusPill, Table, useToast } from "@mrcow/ui";
import { useSession } from "./session.js";

const asApiError = (e: unknown) => (e instanceof TogivaApiError ? e : new TogivaApiError(0, "client_error", String(e)));
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export const ROLE_LABELS: Record<StaffRoleKey, { name: string; blurb: string }> = {
  corporate_admin: { name: "Corporate administrator", blurb: "Runs everything in the corporate console, including staff." },
  corporate_analyst: { name: "Corporate analyst", blurb: "Sees reports and settings across all stores; can't change them." },
  general_manager: { name: "General manager", blurb: "Runs one store: its team, loyalty fixes and reports." },
  store_employee: { name: "Store employee", blurb: "Identifies members, links orders and checks rewards at the counter." },
};
const STORE_ROLES: StaffRoleKey[] = ["store_employee", "general_manager"];
const CORPORATE_ROLES: StaffRoleKey[] = ["corporate_analyst", "corporate_admin"];
const isStoreRole = (r: StaffRoleKey) => STORE_ROLES.includes(r);

export interface TeamManagerProps {
  organizationId: string;
  /** A single store's team (franchise portal). Omit for the whole organization (corporate console). */
  locationId?: string;
  /** Stores to choose from when inviting to a store role from the whole-organization view. */
  stores?: { id: string; name: string }[];
  canManage: boolean;
  /**
   * The sign-in page an invited person should open, by role (store staff use
   * the franchise portal, corporate staff the console). null when unknown.
   */
  joinLinkFor: (role: StaffRoleKey) => string | null;
}

/**
 * The team: who has staff access, pending invitations, inviting, cancelling
 * and removing. TOGIVA enforces every rule; this only offers what fits.
 */
export function TeamManager({ organizationId, locationId, stores = [], canManage, joinLinkFor }: TeamManagerProps) {
  const { api, session } = useSession();
  const toast = useToast();
  const [dir, setDir] = useState<StaffDirectory | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [inviting, setInviting] = useState(false);
  const [sent, setSent] = useState<StaffInvitation | null>(null);
  const [removing, setRemoving] = useState<StaffMember | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const me = session.status === "signed_in" ? session.me.user.id : null;

  const load = useCallback(async () => {
    try {
      setDir(locationId ? await api.staff.store.list(organizationId, locationId) : await api.staff.list(organizationId));
      setError(null);
    } catch (e) {
      setError(asApiError(e));
    }
  }, [api, organizationId, locationId]);
  useEffect(() => { setDir(null); void load(); }, [load]);

  async function cancel(inv: StaffInvitation) {
    setBusy(inv.id);
    try {
      if (locationId) await api.staff.store.cancelInvite(organizationId, locationId, inv.id);
      else await api.staff.cancelInvite(organizationId, inv.id);
      toast(`Invitation for ${inv.email} cancelled`, "success");
      await load();
    } catch (e) {
      toast(asApiError(e).message, "danger");
    } finally {
      setBusy(null);
    }
  }

  async function remove(m: StaffMember) {
    setBusy(m.userId);
    try {
      if (locationId) await api.staff.store.remove(organizationId, locationId, m.userId);
      else await api.staff.remove(organizationId, m.userId);
      toast(`${m.email} ${locationId ? "is off this store's team" : "no longer has staff access"}`, "success");
      setRemoving(null);
      await load();
    } catch (e) {
      toast(asApiError(e).message, "danger");
    } finally {
      setBusy(null);
    }
  }

  if (error) return <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />;
  if (!dir) return <LoadingState label="Loading the team" />;

  return (
    <div className="team">
      {canManage ? (
        <div className="team__actions">
          <Button onClick={() => { setSent(null); setInviting(true); }}>Invite someone</Button>
        </div>
      ) : null}

      <Card className="team__card">
        <h2 className="team__heading">Team <span className="ui-muted">({dir.members.length})</span></h2>
        <Table rows={dir.members} rowKey={(m) => m.userId}
          empty={<EmptyState title="Nobody yet">Invite your team to give them access.</EmptyState>}
          columns={[
            { key: "who", header: "Person", render: (m) => <><strong>{name(m) ?? m.email}</strong>{name(m) ? <><br /><span className="ui-muted">{m.email}</span></> : null}{m.userId === me ? <> <StatusPill>You</StatusPill></> : null}</> },
            { key: "roles", header: "Role", render: (m) => m.assignments.length
                ? m.assignments.map((a) => <div key={`${a.roleKey}-${a.locationId ?? a.scope}`}>{a.roleName}{a.locationName && !locationId ? <span className="ui-muted"> · {a.locationName}</span> : null}</div>)
                : <span className="ui-muted">No role</span> },
            { key: "since", header: "Since", render: (m) => day(m.since) },
            ...(canManage ? [{ key: "act", header: "", align: "right" as const, render: (m: StaffMember) => m.userId === me ? null
                : <Button size="sm" variant="secondary" onClick={() => setRemoving(m)}>Remove</Button> }] : []),
          ]} />
      </Card>

      <Card className="team__card">
        <h2 className="team__heading">Invitations waiting</h2>
        <Table rows={dir.invitations} rowKey={(i) => i.id}
          empty={<p className="ui-muted">No open invitations.</p>}
          columns={[
            { key: "email", header: "Email", render: (i) => i.email },
            { key: "role", header: "Role", render: (i) => <>{i.roleName}{i.locationName && !locationId ? <span className="ui-muted"> · {i.locationName}</span> : null}</> },
            { key: "exp", header: "Expires", render: (i) => day(i.expiresAt) },
            ...(canManage ? [{ key: "act", header: "", align: "right" as const, render: (i: StaffInvitation) =>
                <Button size="sm" variant="secondary" loading={busy === i.id} onClick={() => void cancel(i)}>Cancel</Button> }] : []),
          ]} />
      </Card>

      <InviteModal open={inviting} onClose={() => setInviting(false)} organizationId={organizationId} locationId={locationId} stores={stores}
        sent={sent} joinLinkFor={joinLinkFor}
        onSent={(inv) => { setSent(inv); void load(); }} />

      <Modal open={removing !== null} title={locationId ? "Remove from this store?" : "Remove staff access?"} onClose={() => setRemoving(null)}
        footer={<>
          <Button variant="secondary" onClick={() => setRemoving(null)}>Keep</Button>
          <Button variant="danger" loading={busy === removing?.userId} onClick={() => removing && void remove(removing)}>Remove</Button>
        </>}>
        <p>
          {removing?.email} {locationId ? "will lose access to this store right away." : "will lose access to the console and every store right away."}{" "}
          Their member account, points and rewards are not affected.
        </p>
      </Modal>
    </div>
  );
}

const name = (m: StaffMember) => [m.firstName, m.lastName].filter(Boolean).join(" ") || null;

function InviteModal({ open, onClose, organizationId, locationId, stores, sent, onSent, joinLinkFor }: {
  open: boolean; onClose: () => void; organizationId: string; locationId?: string; stores: { id: string; name: string }[];
  sent: StaffInvitation | null; onSent: (inv: StaffInvitation) => void; joinLinkFor: (role: StaffRoleKey) => string | null;
}) {
  const { api } = useSession();
  const roles = locationId ? STORE_ROLES : [...STORE_ROLES, ...CORPORATE_ROLES];
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRoleKey>("store_employee");
  const [store, setStore] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roleId = useId();
  const storeId = useId();

  useEffect(() => { if (open) { setEmail(""); setRole("store_employee"); setStore(""); setError(null); } }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    if (!locationId && isStoreRole(role) && !store) return setError("Choose the store they'll work at.");
    setBusy(true);
    try {
      const inv = locationId
        ? await api.staff.store.invite(organizationId, locationId, { email: email.trim(), roleKey: role as "store_employee" | "general_manager" })
        : await api.staff.invite(organizationId, { email: email.trim(), roleKey: role, ...(isStoreRole(role) ? { locationId: store } : {}) });
      onSent(inv);
    } catch (err) {
      setError(asApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    const link = joinLinkFor(sent.roleKey as StaffRoleKey);
    return (
      <Modal open={open} title="Invitation ready" onClose={onClose} footer={<Button onClick={onClose}>Done</Button>}>
        <div className="invite-done">
          <p><strong>{sent.email}</strong> is invited as {sent.roleName}{sent.locationName ? ` at ${sent.locationName}` : ""}.</p>
          <p>Send them this link. They create an account (or sign in) with <strong>{sent.email}</strong>, confirm the email, then tap Accept.</p>
          {link ? <CopyLink link={link} /> : <p className="ui-muted">Send them the sign-in address for the {isStoreRole(sent.roleKey as StaffRoleKey) ? "store portal" : "corporate console"}.</p>}
          <p className="ui-muted">The invitation works for 14 days, until {day(sent.expiresAt)}.</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal open={open} title="Invite someone" onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="invite-form" loading={busy}>Create invitation</Button>
      </>}>
      <form id="invite-form" className="ui-form" onSubmit={submit} noValidate>
        <Field label="Their email" name="email" type="email" autoComplete="off" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <fieldset className="role-pick">
          <legend>Role</legend>
          {roles.map((r) => (
            <label key={r} className={`role-pick__option${role === r ? " role-pick__option--on" : ""}`}>
              <input type="radio" name={roleId} value={r} checked={role === r} onChange={() => setRole(r)} />
              <span><strong>{ROLE_LABELS[r].name}</strong><br /><span className="ui-muted">{ROLE_LABELS[r].blurb}</span></span>
            </label>
          ))}
        </fieldset>
        {!locationId && isStoreRole(role) ? (
          <div className="ui-field">
            <label htmlFor={storeId}>Store</label>
            <select id={storeId} value={store} onChange={(e) => setStore(e.target.value)} required>
              <option value="">Choose a store</option>
              {stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
        ) : null}
        {error ? <p className="ui-field__error" role="alert">{error}</p> : null}
      </form>
    </Modal>
  );
}

function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="copy-link">
      <input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} />
      <Button size="sm" variant="secondary" onClick={() => {
        void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
      }}>{copied ? "Copied" : "Copy"}</Button>
    </div>
  );
}

/**
 * For a signed-in person without staff access: invitations sent to their
 * confirmed email, with Accept. Renders `fallback` when there are none.
 */
export function PendingInvitations({ fallback }: { fallback: ReactNode }) {
  const { api, refresh, session } = useSession();
  const [mine, setMine] = useState<MyStaffInvitations | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setMine(await api.staff.myInvitations());
      setError(null);
    } catch (e) {
      setError(asApiError(e));
    }
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  async function accept(id: string) {
    setBusy(id);
    try {
      await api.staff.accept(id);
      await refresh();
    } catch (e) {
      setError(asApiError(e));
      setBusy(null);
    }
  }

  if (error) return <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />;
  if (!mine) return <LoadingState />;
  const email = session.status === "signed_in" ? session.me.user.email : "your email";
  if (!mine.emailVerified)
    return <EmptyState title="Confirm your email first">We sent a confirmation link to {email}. Open it, then come back and refresh this page to see your invitation.</EmptyState>;
  if (!mine.invitations.length) return <>{fallback}</>;
  return (
    <Card className="invites">
      <h2 className="team__heading">You're invited</h2>
      <ul className="invites__list">
        {mine.invitations.map((i) => (
          <li key={i.id}>
            <span>
              <strong>{i.roleName}</strong>{i.locationName ? <> at {i.locationName}</> : null}
              <br /><span className="ui-muted">{i.organizationName} · expires {day(i.expiresAt)}</span>
            </span>
            <Button loading={busy === i.id} onClick={() => void accept(i.id)}>Accept</Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
