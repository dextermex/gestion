"use client";

import { useState } from "react";
import type { PropertyKind } from "@/lib/gestion/portfolio";
import type { Cover } from "@/lib/gestion/cover";
import GlassHouse from "@/components/gestion/GlassHouse";
import PlaceArt from "@/components/gestion/PlaceArt";

/**
 * The cover image of a property.
 *
 * A portfolio is photographs first, so this is the largest element on a card.
 * Until a photograph has been uploaded the frame is never empty and never
 * grey: the glass house stands on the sky ground the overview uses, on
 * every screen and at every width, and the day a real photo lands it simply
 * takes the same frame. The drawing is a placeholder, said as such to a
 * screen reader by the frame's label; nothing here invents an image from
 * the network.
 *
 * Given a `cover` (src/lib/gestion/cover.ts), the placeholder is the
 * property's own: a block, a tower, a shop or the house, on one of six
 * grounds, with its street number or initials on a plate when `plate` is
 * set. Two properties without a photograph then never look the same.
 */

export default function PropertyPhoto({
  url,
  thumbUrl = null,
  kind,
  alt,
  className = "",
  rounded = "rounded-t-2xl",
  cover = null,
  plate = false,
}: {
  url: string | null;
  /** A card-sized render of the same photograph; the original stands in when it is missing or fails. */
  thumbUrl?: string | null;
  kind: PropertyKind;
  alt: string;
  className?: string;
  rounded?: string;
  /** What the placeholder draws for this property; without it, the glass house on the sky. */
  cover?: Cover | null;
  /** Show the cover's plate (street number or initials). For frames large enough to carry it. */
  plate?: boolean;
}) {
  // The render is tried first; should the storage refuse it, the original is
  // loaded instead; should that be refused too, the drawing stands in.
  const [src, setSrc] = useState(thumbUrl ?? url);
  const [failed, setFailed] = useState(false);
  if (url && !failed) {
    // The application's own address for a private photograph (its route
    // answers with a short-lived signed link), not a build-time asset:
    // next/image would have to proxy it on every render.
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src ?? url}
        alt={alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (src !== url) setSrc(url);
          else setFailed(true);
        }}
        className={`${rounded} ${className} h-full w-full bg-sand-100 object-cover`}
      />
    );
  }
  return (
    <div
      role="img"
      aria-label={alt}
      data-kind={kind}
      data-ground={cover ? cover.ground : undefined}
      data-shape={cover ? cover.shape : undefined}
      className={`${rounded} ${className} property-cover relative flex h-full w-full items-end justify-center overflow-hidden`}
    >
      {cover ? <PlaceArt cover={cover} className="property-cover-art" /> : <GlassHouse className="property-cover-art" />}
      {cover && plate && cover.mark ? (
        <span aria-hidden="true" data-cover-plate className="property-cover-plate">
          {cover.mark}
        </span>
      ) : null}
    </div>
  );
}
