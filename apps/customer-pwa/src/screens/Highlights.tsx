import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useSession } from "@mrcow/auth";
import type { HighlightTarget, HomeHighlight } from "@mrcow/shared-types";
import { PromoCard } from "@mrcow/ui";

/** Member-app screen each button target opens. */
export const highlightRoutes: Record<Exclude<HighlightTarget, "none" | "url">, string> = {
  rewards: "/rewards",
  deals: "/rewards?tab=deals",
  stores: "/stores",
  order: "/code",
};

/**
 * Promo cards set by corporate (new items, launches, store openings). Quietly
 * shows nothing while loading, on error, or when there are no live cards, so
 * Home never waits on it.
 */
export function HomeHighlights({ organizationId }: { organizationId: string }) {
  const { api } = useSession();
  const [items, setItems] = useState<HomeHighlight[]>([]);
  const [active, setActive] = useState(0);
  const track = useRef<HTMLUListElement>(null);

  useEffect(() => {
    let live = true;
    api.homeHighlights(organizationId).then((r) => live && setItems(r.items), () => undefined);
    return () => {
      live = false;
    };
  }, [api, organizationId]);

  if (!items.length) return null;
  const onScroll = () => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    setActive(Math.round(el.scrollLeft / el.clientWidth));
  };
  const go = (i: number) => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: "smooth" });

  return (
    <section className="highlights" aria-roledescription="carousel" aria-label="What's new">
      <ul className="highlights__track" ref={track} onScroll={onScroll}>
        {items.map((h, i) => (
          <li key={h.id} className="highlight" aria-roledescription="slide" aria-label={`${i + 1} of ${items.length}`}>
            <HighlightCard highlight={h} imageUrl={h.imagePath ? api.contentUrl(h.imagePath) : null} />
          </li>
        ))}
      </ul>
      {items.length > 1 ? (
        <div className="highlights__dots">
          {items.map((h, i) => (
            <button key={h.id} type="button" className="highlights__dot" aria-current={i === active} aria-label={`Show ${h.headline}`} onClick={() => go(i)} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

/** One card: the photo, words and button corporate set. */
function HighlightCard({ highlight: h, imageUrl }: { highlight: HomeHighlight; imageUrl: string | null }) {
  const b = h.button;
  let action: React.ReactNode = null;
  if (b?.target === "url" && b.url) action = <a className="ui-btn ui-btn--primary ui-btn--sm" href={b.url} target="_blank" rel="noopener noreferrer">{b.label}</a>;
  else if (b && b.target !== "url" && b.target !== "none") action = <Link className="ui-btn ui-btn--primary ui-btn--sm" to={highlightRoutes[b.target]}>{b.label}</Link>;
  return <PromoCard headline={h.headline} body={h.body} imageUrl={imageUrl} imageAlt={h.imageAlt} action={action} />;
}
