import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { TogivaApiError } from "@mrcow/api-client";
import { hasOrganizationPermission, useSession } from "@mrcow/auth";
import type { AdjustmentRequestSummary, DemoRegisterSetting, LoyaltyProgramAdmin, ProgramSettingsRequest, StaffMembership } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Field, LoadingState, PageHeader, StatusPill, Table, useToast } from "@mrcow/ui";
import { asApiError, Check, errorText, money, Select } from "./forms";

type Component = ProgramSettingsRequest["eligibleAmountInclude"][number];
const COMPONENTS: { key: Component; label: string }[] = [
  { key: "subtotal", label: "Food and drink (subtotal)" },
  { key: "discount", label: "Minus discounts" },
  { key: "tax", label: "Tax" },
  { key: "tip", label: "Tips" },
  { key: "service_charge", label: "Service charges" },
  { key: "fee", label: "Fees" },
];

interface Form {
  name: string; pointsPerUnit: string; rounding: ProgramSettingsRequest["rounding"]; include: Component[];
  refundHours: string; inactivityMonths: string; earnExpiryMonths: string;
}

const toForm = (p: LoyaltyProgramAdmin | null): Form => p ? {
  name: p.settings.name, pointsPerUnit: String(p.settings.pointsPerUnit), rounding: p.settings.rounding, include: p.settings.eligibleAmountInclude,
  refundHours: String(p.settings.pendingPeriodSeconds / 3600), inactivityMonths: p.settings.inactivityExpiryMonths?.toString() ?? "",
  earnExpiryMonths: p.settings.pointsExpireAfterMonths?.toString() ?? "",
} : { name: "Rewards", pointsPerUnit: "", rounding: "floor", include: ["subtotal", "discount"], refundHours: "0", inactivityMonths: "", earnExpiryMonths: "" };

const months = (v: string) => (v.trim() ? Math.round(Number(v)) : null);

/** Program settings (each save publishes a new version) and point corrections waiting for approval. */
export function LoyaltyScreen({ organizationId, currency, membership }: { organizationId: string; currency: string; membership: StaffMembership }) {
  const { api } = useSession();
  const toast = useToast();
  const canConfigure = hasOrganizationPermission(membership, "loyalty.configure");
  const canRead = canConfigure || hasOrganizationPermission(membership, "loyalty.read");
  const canApprove = hasOrganizationPermission(membership, "loyalty.adjust.approve");
  const [program, setProgram] = useState<LoyaltyProgramAdmin | null | "loading">("loading");
  const [form, setForm] = useState<Form>(toForm(null));
  const [loadError, setLoadError] = useState<TogivaApiError | null>(null);
  const [saveError, setSaveError] = useState<TogivaApiError | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) return;
    setLoadError(null);
    try {
      const r = await api.admin.program.get(organizationId);
      setProgram(r.program);
      setForm(toForm(r.program));
    } catch (e) {
      setLoadError(asApiError(e));
    }
  }, [api, organizationId, canRead]);
  useEffect(() => void load(), [load]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await api.admin.program.save(organizationId, {
        name: form.name.trim(), currency: program && program !== "loading" ? program.currency : currency,
        pointsPerUnit: Number(form.pointsPerUnit), rounding: form.rounding, eligibleAmountInclude: form.include,
        pendingPeriodSeconds: Math.round(Number(form.refundHours || "0") * 3600),
        inactivityExpiryMonths: months(form.inactivityMonths), pointsExpireAfterMonths: months(form.earnExpiryMonths),
      });
      setProgram(saved);
      setForm(toForm(saved));
      toast(`Saved. Version ${saved.version} applies to purchases from now on.`, "success");
    } catch (err) {
      setSaveError(asApiError(err));
    } finally {
      setSaving(false);
    }
  }

  const p = program === "loading" ? null : program;
  const ro = !canConfigure;

  return (
    <>
      <PageHeader title="Loyalty program" description="How members earn points, and point corrections waiting for approval." />
      <div className="ui-stack">
        {canRead ? (
          loadError ? <ErrorState message={loadError.message} requestId={loadError.requestId} onRetry={() => void load()} />
          : program === "loading" ? <LoadingState label="Loading program" />
          : (
            <Card>
              <div className="ui-row program-head">
                <h2 className="card-title">Earning</h2>
                {p ? <StatusPill tone="success">Live · version {p.version}</StatusPill> : <StatusPill tone="warning">Not set up yet</StatusPill>}
              </div>
              {p?.publishedAt ? <p className="ui-muted small">Last published {new Date(p.publishedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}. Saving publishes a new version for purchases from that moment; earlier purchases keep the rules they earned under.</p> : null}
              {!p ? <p className="ui-muted small">Members start earning once you save these settings.</p> : null}
              <form className="ui-form settings-form" onSubmit={(e) => void save(e)}>
                <Field label="Program name" value={form.name} onChange={(e) => set("name", e.target.value)} disabled={ro} required maxLength={80} />
                <Field label={`Points per $1 spent`} inputMode="decimal" value={form.pointsPerUnit} onChange={(e) => set("pointsPerUnit", e.target.value)} disabled={ro} required
                  hint={Number(form.pointsPerUnit) > 0 ? `A $5.50 purchase earns ${Math.floor(5.5 * Number(form.pointsPerUnit)).toLocaleString("en-US")} points.` : undefined} />
                <fieldset className="check-group" disabled={ro}>
                  <legend>What counts toward points</legend>
                  {COMPONENTS.map((c) => (
                    <Check key={c.key} label={c.label} checked={form.include.includes(c.key)}
                      onChange={(v) => set("include", v ? [...form.include, c.key] : form.include.filter((x) => x !== c.key))} />
                  ))}
                </fieldset>
                <Select label="Rounding" value={form.rounding} onChange={(e) => set("rounding", e.target.value as Form["rounding"])} disabled={ro}>
                  <option value="floor">Round down</option>
                  <option value="round">Round to nearest</option>
                  <option value="ceil">Round up</option>
                </Select>
                <Field label="Points pending for (hours)" inputMode="decimal" value={form.refundHours} onChange={(e) => set("refundHours", e.target.value)} disabled={ro}
                  hint="Points become spendable after this long, so a refunded order can be taken back. 0 = right away." />
                <Field label="Balance expires after (months without a visit)" inputMode="numeric" value={form.inactivityMonths} onChange={(e) => set("inactivityMonths", e.target.value)} disabled={ro}
                  hint="Leave empty to never expire." />
                <Field label="Each purchase's points expire after (months)" inputMode="numeric" value={form.earnExpiryMonths} onChange={(e) => set("earnExpiryMonths", e.target.value)} disabled={ro}
                  hint="Leave empty to never expire." />
                {p && (p.otherRuleCount > 0 || p.tierCount > 0) ? (
                  <p className="ui-muted small">Also in effect and kept when you save: {p.otherRuleCount} bonus rule{p.otherRuleCount === 1 ? "" : "s"}, {p.tierCount} level{p.tierCount === 1 ? "" : "s"}.</p>
                ) : null}
                {saveError ? <p className="ui-field__error" role="alert">{errorText(saveError)}</p> : null}
                {canConfigure ? (
                  <div><Button type="submit" loading={saving} disabled={!form.name.trim() || !(Number(form.pointsPerUnit) > 0) || form.include.length === 0}>{p ? "Save and publish" : "Start the program"}</Button></div>
                ) : <p className="ui-muted small">Read only. Changing these needs the loyalty settings permission.</p>}
              </form>
            </Card>
          )
        ) : null}
        {canRead ? <DemoRegister organizationId={organizationId} canConfigure={canConfigure} /> : null}
        {canApprove ? <Corrections organizationId={organizationId} /> : null}
      </div>
    </>
  );
}

/**
 * The demo register stands in for the stores' POS until Clover is connected,
 * so stores can ring up orders and members earn points end to end.
 */
function DemoRegister({ organizationId, canConfigure }: { organizationId: string; canConfigure: boolean }) {
  const { api } = useSession();
  const toast = useToast();
  const [setting, setSetting] = useState<DemoRegisterSetting | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.admin.demoRegister.get(organizationId).then(setSetting, (e) => setError(asApiError(e)));
  }, [api, organizationId]);

  const flip = async () => {
    if (!setting) return;
    setBusy(true);
    try {
      const next = await api.admin.demoRegister.set(organizationId, !setting.enabled);
      setSetting(next);
      toast(next.enabled ? "Demo register is on. Stores see it in their menu." : "Demo register is off.", "success");
    } catch (e) {
      toast(asApiError(e).message, "danger");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <div className="ui-row program-head">
        <h2 className="card-title">Demo register</h2>
        {setting ? <StatusPill tone={setting.enabled ? "warning" : "neutral"}>{setting.enabled ? "On" : "Off"}</StatusPill> : null}
      </div>
      <p className="ui-muted small">
        Stands in for Clover until it's connected. Stores ring up orders on it and link members to the order number, and points, refunds and
        reversals work exactly as they will with Clover. Turn it off before stores start using the real register.
      </p>
      {error ? <p className="ui-field__error" role="alert">{error.message}</p>
        : !setting ? <LoadingState label="Loading" />
        : canConfigure ? <div><Button variant={setting.enabled ? "secondary" : "primary"} loading={busy} onClick={() => void flip()}>{setting.enabled ? "Turn off" : "Turn on"}</Button></div>
        : null}
    </Card>
  );
}

/** Point corrections stores and support asked for. A second person approves; the requester can't approve their own. */
function Corrections({ organizationId }: { organizationId: string }) {
  const { api, session } = useSession();
  const toast = useToast();
  const me = session.status === "signed_in" ? session.me.user.id : null;
  const [rows, setRows] = useState<AdjustmentRequestSummary[] | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setRows((await api.admin.adjustments.list(organizationId, { status: "pending", limit: 100 })).items);
    } catch (e) {
      setError(asApiError(e));
    }
  }, [api, organizationId]);
  useEffect(() => void load(), [load]);

  async function decide(r: AdjustmentRequestSummary, decision: "approve" | "reject") {
    setBusy(r.id);
    try {
      await api.admin.adjustments.decide(organizationId, r.id, { decision });
      toast(decision === "approve" ? `Approved. ${r.points > 0 ? "+" : ""}${r.points.toLocaleString("en-US")} points for member ${r.membershipNumber}.` : "Rejected.", "success");
      setRows((rs) => rs?.filter((x) => x.id !== r.id) ?? null);
    } catch (e) {
      toast(errorText(asApiError(e)), "danger");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <h2 className="card-title">Point corrections to review</h2>
      {error ? <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />
        : !rows ? <LoadingState label="Loading corrections" />
        : (
          <Table rows={rows} rowKey={(r) => r.id}
            empty={<EmptyState title="Nothing to review">Missing points requests from stores, and other corrections, show up here.</EmptyState>}
            columns={[
              { key: "when", header: "Asked", render: (r) => new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" }) },
              { key: "member", header: "Member", render: (r) => r.membershipNumber },
              { key: "points", header: "Points", align: "right", render: (r) => `${r.points > 0 ? "+" : ""}${r.points.toLocaleString("en-US")}` },
              { key: "store", header: "Store", render: (r) => r.locationName ?? "Corporate" },
              { key: "reason", header: "Reason", render: (r) => r.kind === "missing_purchase" ? (
                <>Missing points: order {r.orderReference}, {r.purchasedOn ? new Date(`${r.purchasedOn}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""}
                  {r.purchaseAmountMinor ? `, ${money(r.purchaseAmountMinor)} food and drink` : ""}
                  {r.reason.includes(". ") ? <><br /><span className="ui-muted small">{r.reason.slice(r.reason.indexOf(". ") + 2)}</span></> : null}</>
              ) : r.reason },
              { key: "act", header: "", render: (r) => r.requestedBy === me ? <span className="ui-muted small">Your request</span> : (
                <div className="ui-row">
                  <Button size="sm" loading={busy === r.id} disabled={busy !== null} onClick={() => void decide(r, "approve")}>Approve</Button>
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void decide(r, "reject")}>Reject</Button>
                </div>
              ) },
            ]} />
        )}
    </Card>
  );
}
