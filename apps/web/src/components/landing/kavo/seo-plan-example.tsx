import { KavoPal } from "@/components/mascot/kavo-pal";

/** An example of the SEO Engineer's list. The numbers are made up, and labelled as an example. */
const EXAMPLE = [
  { title: "A broken page people still find", line: "1 page with 95 Google clicks", fix: "Bring the page back, or send visitors to the closest one that works." },
  { title: "Pages without a title", line: "3 pages, down from 9", fix: "Write a short title for each that says what the page is about." },
  { title: "No description on the pricing page", line: "1 page with 410 Google clicks", fix: "Tell people what they get and what it costs, in two lines." },
];
const SCORES = [52, 61, 74];

export function SeoPlanExample() {
  return (
    <figure>
      <div className="grid items-end gap-x-16 gap-y-12 lg:grid-cols-[320px_1fr]">
        <div aria-hidden className="flex h-[250px] items-end">
          {SCORES.map((s, i) => {
            const last = i === SCORES.length - 1;
            return (
              <span
                key={s}
                className={`relative flex flex-1 items-start justify-center border-t-4 border-[#151515] pt-3 ${last ? "bg-[#FFD400]" : "bg-[#151515]/8"}`}
                style={{ height: 12 + s * 2 }}
              >
                <span className="text-[26px] font-semibold leading-none tabular-nums">{s}</span>
                {last ? <KavoPal scale={5} outlined className="absolute bottom-full left-1/2 -translate-x-1/2" /> : null}
              </span>
            );
          })}
        </div>
        <ol className="divide-y divide-[#151515]/15 border-y border-[#151515]">
          {EXAMPLE.map((f, i) => (
            <li key={f.title} className="flex gap-5 py-5">
              <span className="w-6 shrink-0 text-[26px] font-semibold leading-8 tabular-nums">{i + 1}</span>
              <div>
                <p className="text-[19px] font-semibold leading-7">{f.title}</p>
                <p className="text-[14.5px] leading-6 text-[#5B5B52]">{f.line}</p>
                <p className="mt-1 text-[15.5px] leading-6">{f.fix}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      <figcaption className="mt-5 text-[13.5px] text-[#5B5B52]">An example list, and the score after three audits.</figcaption>
    </figure>
  );
}
