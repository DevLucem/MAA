"use client";

import { type ReactNode, useState } from "react";
import { Icon } from "../assets/icons";
import { isCompactTextIcon, isImageIconUrl } from "../lib/icon-utils";

interface ItemIconProps {
  icon?: string;
  /** Tailwind size & shape classes applied to `<img>` when `icon` is an image URL. */
  imageClassName?: string;
  /** Extra classes applied to the text/emoji `<span>`. */
  textClassName?: string;
  /** Smaller typography override used automatically for 2–4 character keyboard icons. */
  compactTextClassName?: string;
  /** Fallback node rendered if `icon` is undefined/empty (or if image fails and `fallback` is provided). */
  fallback?: ReactNode;
}

/** Renders an emoji, keyboard symbol/monogram, or image URL icon consistently across surfaces. */
export function ItemIcon({
  icon,
  imageClassName = "size-4 rounded-sm",
  textClassName = "leading-none",
  compactTextClassName,
  fallback = null,
}: ItemIconProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!icon) {
    return <>{fallback}</>;
  }

  if (isImageIconUrl(icon)) {
    if (failedSrc === icon) {
      return (
        <>
          {fallback ?? (
            <Icon name="image" className={`shrink-0 text-muted ${imageClassName}`} />
          )}
        </>
      );
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element -- Arbitrary user-provided external/data URL icons cannot use static Next Image domain allowlists
      <img
        src={icon}
        alt=""
        aria-hidden="true"
        decoding="async"
        onError={() => setFailedSrc(icon)}
        className={`shrink-0 object-cover ${imageClassName}`}
      />
    );
  }

  const sizeClass =
    compactTextClassName && isCompactTextIcon(icon)
      ? compactTextClassName
      : textClassName;

  return (
    <span aria-hidden="true" className={`shrink-0 ${sizeClass}`}>
      {icon}
    </span>
  );
}
