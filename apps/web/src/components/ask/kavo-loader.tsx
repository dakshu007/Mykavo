/**
 * Kavo at work: the yellow "K" bursts into glowing dots, forms a star and
 * reassembles (a 10 second SMIL loop that runs inside <img> and shows a
 * still mark when the person prefers reduced motion). Used wherever Kavo is
 * thinking or loading; the static MyKavo logo (KavoMark) stays the brand mark.
 *
 * The art is yellow on transparent, so it sits on an ink tile: next to the
 * cream UI that reads clearly at every size and matches the KavoMark tile.
 * `tile={false}` drops the tile for use on a dark surface.
 */
export function KavoLoader({
  size = 28,
  tile = true,
  className = "",
  label,
}: {
  size?: number;
  tile?: boolean;
  className?: string;
  /** Accessible text announced for a full loading state; omit when decorative. */
  label?: string;
}) {
  const inner = tile ? Math.round(size * 0.8) : size;
  const img = (
    // A plain <img> keeps the 198KB animation out of the bundle and lets the browser cache it once.
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/ask/kavo-loader.svg" alt="" aria-hidden width={inner} height={inner} draggable={false} className="select-none" />
  );
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center ${tile ? "bg-[#151515]" : ""} ${className}`}
      style={{ width: size, height: size, borderRadius: tile ? Math.round(size * 0.25) : undefined }}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {img}
    </span>
  );
}
