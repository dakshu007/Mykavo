/**
 * The Ask Kavo mark: an eye that watches your sites, with a spark for a
 * pupil. While Kavo is working the spark turns and pulses (unless the
 * person prefers reduced motion).
 */
export function KavoMark({
  size = 32,
  thinking = false,
  className = "",
  title,
}: {
  size?: number;
  thinking?: boolean;
  className?: string;
  /** Accessible name; omit when the mark is decorative. */
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      <rect width="32" height="32" rx="8" fill="#151515" />
      <path
        d="M4.5 16C9 8.6 23 8.6 27.5 16C23 23.4 9 23.4 4.5 16Z"
        fill="none"
        stroke="#FFD400"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        className={thinking ? "kavo-spark-thinking" : undefined}
        style={{ transformOrigin: "16px 16px" }}
        d="M16 10.6l1.7 3.7 3.7 1.7-3.7 1.7-1.7 3.7-1.7-3.7-3.7-1.7 3.7-1.7z"
        fill="#FFD400"
      />
    </svg>
  );
}
