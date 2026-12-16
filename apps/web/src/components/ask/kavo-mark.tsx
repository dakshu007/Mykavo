import { LogoTile } from "@/components/brand/logo";

/**
 * The Ask Kavo mark is the MyKavo logo itself: the gold spark on its black
 * tile. While Kavo works, the KavoLoader animation is shown instead.
 */
export function KavoMark({
  size = 32,
  className = "",
  title,
}: {
  size?: number;
  /** Kept for callers; the loading state uses KavoLoader. */
  thinking?: boolean;
  className?: string;
  /** Accessible name; omit when the mark is decorative. */
  title?: string;
}) {
  return (
    <LogoTile
      size={size}
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    />
  );
}
