"use client";

import { useEffect, useRef, useState } from "react";
import { ImageOff, X } from "lucide-react";
import type { ImageRef, SentImage } from "@/lib/ask/images";
import { imageSrc } from "@/lib/ask/ui-images";

/* eslint-disable @next/next/no-img-element -- these pictures live in the browser as data: URLs, there is nothing to optimise */

/** The pictures waiting in the box, each with a way to take it out again. */
export function PendingImages({ images, preparing, onRemove }: { images: readonly SentImage[]; preparing: boolean; onRemove: (id: string) => void }) {
  if (images.length === 0 && !preparing) return null;
  return (
    <ul aria-label="Pictures to send" className="flex flex-wrap gap-2 px-3 pt-3">
      {images.map((image) => (
        <li key={image.id} className="ask-pop relative">
          <img src={imageSrc(image)} alt={image.name} title={image.name} className="size-16 rounded-xl border border-kv-ink/10 object-cover" />
          <button
            type="button"
            onClick={() => onRemove(image.id)}
            aria-label={`Remove ${image.name}`}
            title="Remove"
            className="absolute -right-1.5 -top-1.5 inline-flex size-6 items-center justify-center rounded-full bg-kv-ink text-kv-bg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </li>
      ))}
      {preparing ? <li className="size-16 animate-pulse rounded-xl bg-kv-ink/8 motion-reduce:animate-none" aria-label="Getting your picture ready" /> : null}
    </ul>
  );
}

/** The pictures of a sent question, from this device. One that is not here is only named. */
export function MessageImages({ refs, load }: { refs: readonly ImageRef[]; load: (refs: readonly ImageRef[]) => Promise<SentImage[]> }) {
  const [images, setImages] = useState<SentImage[] | null>(null);
  const [open, setOpen] = useState<SentImage | null>(null);
  const ids = refs.map((r) => r.id).join(" ");
  const latest = useRef(refs);
  useEffect(() => {
    latest.current = refs;
  });
  useEffect(() => {
    let live = true;
    void load(latest.current).then((found) => {
      if (live) setImages(found);
    });
    return () => {
      live = false;
    };
  }, [ids, load]);
  return (
    <div className="mb-1.5 flex max-w-[85%] flex-wrap justify-end gap-2">
      {refs.map((ref) => {
        const image = images?.find((i) => i.id === ref.id);
        if (image) {
          return (
            <button
              key={ref.id}
              type="button"
              onClick={() => setOpen(image)}
              aria-label={`Open ${image.name}`}
              className="overflow-hidden rounded-2xl border border-kv-ink/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kv-ink"
            >
              <img src={imageSrc(image)} alt={image.name} className={`${refs.length > 1 ? "size-28" : "max-h-56 max-w-[260px]"} object-cover`} />
            </button>
          );
        }
        if (images === null) return <span key={ref.id} className="size-28 rounded-2xl bg-kv-ink/6" />;
        return (
          <span key={ref.id} className="inline-flex max-w-full items-center gap-1.5 rounded-xl bg-kv-ink/6 px-3 py-2 text-[13px] text-kv-mut">
            <ImageOff className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{ref.name}</span>
            <span className="shrink-0">(not on this device)</span>
          </span>
        );
      })}
      {open ? <BigImage image={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}

function BigImage({ image, onClose }: { image: SentImage; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el && !el.open) el.showModal();
  }, []);
  return (
    <dialog
      ref={box}
      aria-label={image.name}
      onClose={onClose}
      onClick={() => box.current?.close()}
      // The chat's own keys (Esc stops an answer) stay out of it while this is open.
      onKeyDown={(e) => e.stopPropagation()}
      className="m-auto max-h-[94svh] max-w-[94vw] overflow-visible bg-transparent p-0 backdrop:bg-black/70"
    >
      <img src={imageSrc(image)} alt={image.name} className="max-h-[92svh] max-w-full rounded-xl object-contain" />
      <button
        type="button"
        aria-label="Close"
        className="absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-full bg-black/70 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <X className="size-5" aria-hidden />
      </button>
    </dialog>
  );
}
