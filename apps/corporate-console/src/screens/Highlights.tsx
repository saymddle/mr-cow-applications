import { useCallback, useEffect, useState, type FormEvent } from "react";
import { TogivaApiError } from "@mrcow/api-client";
import { hasOrganizationPermission, useSession } from "@mrcow/auth";
import { consumerTheme, themeToCssVariables } from "@mrcow/brand-config";
import type { HighlightTarget, HomeHighlightAdmin, HomeHighlightInput, StaffMembership } from "@mrcow/shared-types";
import { Button, Card, EmptyState, ErrorState, Field, LoadingState, Modal, PageHeader, PromoCard, StatusPill, useToast, type StatusTone } from "@mrcow/ui";
import { asApiError, Check, errorText, fromDateInput, Select, toDateInput } from "./forms";

/*
 * Home highlights: the promo cards at the top of the member app's Home
 * screen. Corporate adds, edits, orders and hides them; photos are resized in
 * the browser before upload.
 */

const MAX_LIVE = 8;
const TARGETS: { key: HighlightTarget; label: string; defaultLabel: string }[] = [
  { key: "none", label: "No button", defaultLabel: "" },
  { key: "rewards", label: "Rewards screen", defaultLabel: "See rewards" },
  { key: "deals", label: "Deals screen", defaultLabel: "See deals" },
  { key: "stores", label: "Find a store", defaultLabel: "Find a store" },
  { key: "order", label: "Show my code", defaultLabel: "Show my code" },
  { key: "url", label: "A web page", defaultLabel: "Learn more" },
];

type Form = {
  headline: string; body: string; imageId: string | null; imagePath: string | null; imageAlt: string;
  buttonTarget: HighlightTarget; buttonLabel: string; buttonUrl: string; starts: string; ends: string; publish: boolean;
};
const toForm = (h?: HomeHighlightAdmin): Form => ({
  headline: h?.headline ?? "", body: h?.body ?? "", imageId: h?.imageId ?? null, imagePath: h?.imagePath ?? null, imageAlt: h?.imageAlt ?? "",
  buttonTarget: h?.buttonTarget ?? "none", buttonLabel: h?.buttonLabel ?? "", buttonUrl: h?.buttonUrl ?? "",
  starts: toDateInput(h?.startsAt ?? null), ends: toDateInput(h?.endsAt ?? null), publish: h ? h.status === "published" : true,
});
const toBody = (f: Form, current?: HomeHighlightAdmin): HomeHighlightInput => ({
  headline: f.headline.trim(), body: f.body.trim() || null, imageId: f.imageId, imageAlt: f.imageId ? f.imageAlt.trim() || null : null,
  buttonTarget: f.buttonTarget, buttonLabel: f.buttonTarget === "none" ? null : f.buttonLabel.trim() || null,
  buttonUrl: f.buttonTarget === "url" ? f.buttonUrl.trim() || null : null,
  startsAt: fromDateInput(f.starts), endsAt: fromDateInput(f.ends),
  // Archived cards stay archived unless restored from the list.
  status: current?.status === "archived" ? "archived" : f.publish ? "published" : "draft",
});

type State = { label: string; tone: StatusTone };
function stateOf(h: HomeHighlightAdmin, now = Date.now()): State {
  if (h.status === "archived") return { label: "Hidden", tone: "neutral" };
  if (h.status === "draft") return { label: "Draft", tone: "neutral" };
  if (h.live) return { label: "Live", tone: "success" };
  if (h.startsAt && Date.parse(h.startsAt) > now) return { label: "Scheduled", tone: "info" };
  return { label: "Ended", tone: "warning" };
}
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const dates = (h: HomeHighlightAdmin) =>
  [h.startsAt ? `From ${day(h.startsAt)}` : null, h.endsAt ? `until ${day(h.endsAt)}` : null].filter(Boolean).join(" ") || "No end date";

/** Shrinks a photo to at most 1600px wide and re-encodes it as JPEG, returning base64. */
async function preparePhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Choose a photo (JPEG, PNG or WebP).");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
    if (blob && blob.size <= 1_500_000) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    }
  }
  throw new Error("That photo is too large even after resizing. Try a smaller one.");
}

export function HighlightsScreen({ organizationId, membership }: { organizationId: string; membership: StaffMembership }) {
  const { api } = useSession();
  const toast = useToast();
  const canManage = hasOrganizationPermission(membership, "campaigns.manage");
  const [rows, setRows] = useState<HomeHighlightAdmin[] | null>(null);
  const [error, setError] = useState<TogivaApiError | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const [editing, setEditing] = useState<{ current?: HomeHighlightAdmin; form: Form } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setRows((await api.admin.highlights.list(organizationId)).items); } catch (e) { setError(asApiError(e)); }
  }, [api, organizationId]);
  useEffect(() => void load(), [load]);

  const f = editing?.form;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setEditing((e) => (e ? { ...e, form: { ...e.form, [k]: v } } : e));
  const open = (current?: HomeHighlightAdmin) => { setFormError(null); setEditing({ current, form: toForm(current) }); };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setFormError(null);
    try {
      const body = toBody(editing.form, editing.current);
      const saved = editing.current ? await api.admin.highlights.update(organizationId, editing.current.id, body) : await api.admin.highlights.create(organizationId, body);
      toast(`"${saved.headline}" saved.`, "success");
      setEditing(null);
      void load();
    } catch (err) {
      setFormError(errorText(asApiError(err)));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setFormError(null);
    try {
      const dataBase64 = await preparePhoto(file);
      const img = await api.admin.highlights.uploadImage(organizationId, { contentType: "image/jpeg", dataBase64 });
      setEditing((e) => (e ? { ...e, form: { ...e.form, imageId: img.id, imagePath: img.path } } : e));
    } catch (err) {
      setFormError(err instanceof TogivaApiError ? errorText(err) : String((err as Error).message ?? err));
    } finally {
      setUploading(false);
    }
  }

  async function setStatus(h: HomeHighlightAdmin, status: HomeHighlightAdmin["status"]) {
    try {
      await api.admin.highlights.update(organizationId, h.id, { status });
      toast(status === "archived" ? `"${h.headline}" hidden.` : `"${h.headline}" restored as a draft.`, "success");
      void load();
    } catch (err) {
      toast(errorText(asApiError(err)), "danger");
    }
  }

  async function move(list: HomeHighlightAdmin[], index: number, by: -1 | 1) {
    const ids = list.map((h) => h.id);
    const j = index + by;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j]!, ids[index]!];
    try {
      setRows((await api.admin.highlights.reorder(organizationId, ids)).items);
    } catch (err) {
      toast(errorText(asApiError(err)), "danger");
    }
  }

  const visible = rows?.filter((h) => h.status !== "archived") ?? [];
  const hidden = rows?.filter((h) => h.status === "archived") ?? [];
  const liveCount = visible.filter((h) => h.live).length;
  const target = TARGETS.find((t) => t.key === f?.buttonTarget);

  return (
    <>
      <PageHeader title="Home highlights"
        description={`Promo cards at the top of the member app's Home screen: new items, launches, store openings. Members swipe through up to ${MAX_LIVE} live cards, in this order.`}
        actions={canManage ? <Button onClick={() => open()}>Add a card</Button> : undefined} />
      {error ? <ErrorState message={error.message} requestId={error.requestId} onRetry={() => void load()} />
        : !rows ? <LoadingState label="Loading highlights" />
        : (
          <div className="ui-stack">
            {liveCount > MAX_LIVE ? <p className="ui-field__error" role="status">{liveCount} cards are live; members see the first {MAX_LIVE}.</p> : null}
            {visible.length === 0 ? (
              <Card><EmptyState title="No highlights yet" action={canManage ? <Button onClick={() => open()}>Add a card</Button> : undefined}>
                Add a card to show a new product, a limited-time item, or a store opening on members' Home screen.
              </EmptyState></Card>
            ) : (
              <ol className="highlight-list">
                {visible.map((h, i) => {
                  const st = stateOf(h);
                  return (
                    <li key={h.id} className="highlight-row">
                      <div className="highlight-row__thumb">{h.imagePath ? <img src={api.contentUrl(h.imagePath)} alt="" /> : <span>Text only</span>}</div>
                      <div className="highlight-row__main">
                        <p className="highlight-row__title"><strong>{h.headline}</strong> <StatusPill tone={st.tone}>{st.label}</StatusPill></p>
                        {h.body ? <p className="highlight-row__body">{h.body}</p> : null}
                        <p className="ui-muted small-print">{dates(h)}{h.buttonTarget !== "none" ? ` · Button: ${h.buttonLabel}` : ""}</p>
                      </div>
                      {canManage ? (
                        <div className="highlight-row__actions">
                          <Button size="sm" variant="ghost" onClick={() => void move(visible, i, -1)} disabled={i === 0} aria-label={`Move ${h.headline} up`}>↑</Button>
                          <Button size="sm" variant="ghost" onClick={() => void move(visible, i, 1)} disabled={i === visible.length - 1} aria-label={`Move ${h.headline} down`}>↓</Button>
                          <Button size="sm" variant="secondary" onClick={() => open(h)} aria-label={`Edit ${h.headline}`}>Edit</Button>
                          <Button size="sm" variant="ghost" onClick={() => void setStatus(h, "archived")} aria-label={`Hide ${h.headline}`}>Hide</Button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
            {hidden.length ? (
              <Card>
                <Check label={`Show hidden cards (${hidden.length})`} checked={showHidden} onChange={setShowHidden} />
                {showHidden ? (
                  <ul className="highlight-hidden">
                    {hidden.map((h) => (
                      <li key={h.id}>
                        <span>{h.headline}</span>
                        {canManage ? <Button size="sm" variant="ghost" onClick={() => void setStatus(h, "draft")}>Restore</Button> : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </Card>
            ) : null}
          </div>
        )}

      <Modal wide open={Boolean(editing)} title={editing?.current ? "Edit card" : "Add a card"} onClose={() => setEditing(null)}
        footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button type="submit" form="highlight-form" loading={busy} disabled={uploading}>Save</Button></>}>
        {f ? (
          <div className="highlight-editor">
            <form id="highlight-form" className="ui-form" onSubmit={(e) => void save(e)}>
              <Field label="Headline" value={f.headline} onChange={(e) => set("headline", e.target.value)} required maxLength={80} placeholder="New: Hot Cheetos Corn Dog" />
              <Field label="Short text (optional)" value={f.body} onChange={(e) => set("body", e.target.value)} maxLength={200} placeholder="Crunchy, spicy, and only here through March." />
              <div className="ui-field">
                <label htmlFor="highlight-photo">Photo (optional)</label>
                <input id="highlight-photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading}
                  onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
                <p className="ui-field__hint">{uploading ? "Uploading…" : "Wide photos work best (about twice as wide as tall). Large photos are resized for you."}</p>
                {f.imageId ? <Button size="sm" variant="ghost" onClick={() => setEditing((e) => (e ? { ...e, form: { ...e.form, imageId: null, imagePath: null } } : e))}>Remove photo</Button> : null}
              </div>
              {f.imageId ? <Field label="Describe the photo (for screen readers)" value={f.imageAlt} onChange={(e) => set("imageAlt", e.target.value)} maxLength={160} placeholder="A Hot Cheetos corn dog held up" /> : null}
              <Select label="Button" value={f.buttonTarget}
                onChange={(e) => {
                  const t = e.target.value as HighlightTarget;
                  const prevDefault = TARGETS.find((x) => x.key === f.buttonTarget)?.defaultLabel;
                  setEditing((ed) => (ed ? { ...ed, form: { ...ed.form, buttonTarget: t, buttonLabel: !ed.form.buttonLabel || ed.form.buttonLabel === prevDefault ? TARGETS.find((x) => x.key === t)!.defaultLabel : ed.form.buttonLabel } } : ed));
                }}>
                {TARGETS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </Select>
              {f.buttonTarget !== "none" ? <Field label="Button text" value={f.buttonLabel} onChange={(e) => set("buttonLabel", e.target.value)} required maxLength={30} placeholder={target?.defaultLabel} /> : null}
              {f.buttonTarget === "url" ? <Field label="Link (https://…)" type="url" value={f.buttonUrl} onChange={(e) => set("buttonUrl", e.target.value)} required pattern="https://.+" placeholder="https://mrcowcorndog.com" /> : null}
              <div className="form-pair">
                <Field label="Show from (optional)" type="date" value={f.starts} onChange={(e) => set("starts", e.target.value)} />
                <Field label="Until (optional)" type="date" value={f.ends} onChange={(e) => set("ends", e.target.value)} hint="Stops showing at the start of this day." />
              </div>
              {editing?.current?.status === "archived" ? <p className="ui-muted small-print">This card is hidden. Restore it from the list to show it again.</p>
                : <Check label="Published (members can see it)" checked={f.publish} onChange={(v) => set("publish", v)} />}
              {formError ? <p className="ui-field__error" role="alert">{formError}</p> : null}
            </form>
            <div className="highlight-preview" style={themeToCssVariables(consumerTheme)} aria-label="Preview">
              <p className="highlight-preview__label">Preview</p>
              <PromoCard headline={f.headline || "Your headline"} body={f.body || null} imageUrl={f.imagePath ? api.contentUrl(f.imagePath) : null} imageAlt={f.imageAlt}
                action={f.buttonTarget !== "none" ? <span className="ui-btn ui-btn--primary ui-btn--sm">{f.buttonLabel || target?.defaultLabel}</span> : null} />
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  );
}
