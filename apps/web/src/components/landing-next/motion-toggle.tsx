"use client";

import { useState } from "react";
import { STILL_EVENT } from "./film";
import { Glyph } from "./glyph";

/** Stops everything that moves on the page, and starts it again. */
export function MotionToggle() {
  const [still, setStill] = useState(false);
  return (
    <button
      type="button"
      className="gp-motion"
      onClick={(e) => {
        const next = !still;
        setStill(next);
        e.currentTarget.closest(".gp")?.classList.toggle("gp-still", next);
        window.dispatchEvent(new CustomEvent(STILL_EVENT, { detail: next }));
      }}
    >
      <Glyph name={still ? "play" : "pause"} />
      {still ? "Play motion" : "Pause motion"}
    </button>
  );
}
