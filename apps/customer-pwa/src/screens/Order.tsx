import type { OrderItem } from "@mrcow/shared-types";
import { Button, Card, Icon } from "@mrcow/ui";
import { dealTerms } from "../data";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * What the member has added to their order. The cashier sees these items
 * after entering the four-digit code at the store they were added for.
 */
export function OrderCard({ items, storeName, title = "On your order", busyId, onRemove, footer }: {
  items: OrderItem[];
  storeName: (locationId: string) => string;
  title?: string;
  busyId?: string | null;
  onRemove?: (item: OrderItem) => void;
  footer?: React.ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <Card tone="accent" className="order-card" as="section" aria-label={title}>
      <h2 className="section-title order-card__title"><Icon name="gift" size={20} /> {title}</h2>
      <ul className="order-card__items">
        {items.map((i) => (
          <li key={i.id} className="order-card__item">
            <div>
              <p className="reward-row__name">{i.name}</p>
              <p className="small-print">
                {i.kind === "reward" ? `${i.pointsCost.toLocaleString("en-US")} points set aside` : i.deal ? dealTerms(i.deal) : "Deal"}
                {` · ${storeName(i.locationId)} · until ${time(i.holdExpiresAt)}`}
              </p>
            </div>
            {onRemove ? (
              <Button variant="ghost" size="sm" loading={busyId === i.id} disabled={Boolean(busyId)} onClick={() => onRemove(i)} aria-label={`Remove ${i.name}`}>Remove</Button>
            ) : null}
          </li>
        ))}
      </ul>
      {footer}
    </Card>
  );
}
