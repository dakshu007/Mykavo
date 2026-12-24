import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AUDIT_CHECK_COUNT } from "@mykavo/seo-audit";
import { AskBox } from "./kavo/ask-box";
import { eyebrow, fontDisplay } from "./style";

/** What the Site Engineer does. The AI Blog Writer is one part of it, not a product. */
const PARTS = [
  {
    title: "Audits the whole site",
    body: `${AUDIT_CHECK_COUNT} checks on every page it can reach, then one list in the order to fix it.`,
    href: "/site-audit",
    link: "See every check",
  },
  {
    title: "Finds the cause",
    body: "It opens the live page, then looks in the code, hosting and CMS you connect.",
    href: "/ask-kavo#connections",
    link: "See the connections",
  },
  {
    title: "Prepares the fix",
    body: "You see the exact change first. On Pro and Agency it arrives as a pull request.",
    href: "/ask-kavo",
    link: "How a fix goes live",
  },
  {
    title: "Drafts missing pages",
    body: "The AI Blog Writer finds searches your site can win and drafts the post for you to edit.",
    href: "/ai-blog-writer",
    link: "About the AI Blog Writer",
  },
] as const;

/** The second product on the homepage: monitoring says what changed, this helps fix it. */
export function SiteEngineerSection() {
  return (
    <section id="site-engineer" aria-labelledby="site-engineer-heading" className="scroll-mt-24 border-y border-black/10 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-20 lg:px-8 lg:py-28">
        <div className="mx-auto max-w-3xl text-center">
          <p className={`${eyebrow} mb-4`}>{"// site engineer //"}</p>
          <h2 id="site-engineer-heading" className={`${fontDisplay} text-4xl leading-[1.06] text-[#151515] sm:text-5xl`}>
            Monitoring tells you what broke.{" "}
            <span className="text-[#6B6B60]">Your Site Engineer helps you fix it.</span>
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-[15px] leading-7 text-[#6B6B60]">
            Type a question about your website. Kavo checks the site, explains what is wrong and prepares the fix.
            Nothing goes live without your approval.
          </p>
        </div>
        <div className="mx-auto mt-10 max-w-3xl">
          <AskBox placement="home_site_engineer" autoHint={false} />
        </div>
        <ul className="mt-16 grid gap-x-8 gap-y-10 border-t border-[#151515] pt-8 sm:grid-cols-2 lg:grid-cols-4">
          {PARTS.map((p) => (
            <li key={p.title} className="flex flex-col">
              <h3 className="text-[18px] font-semibold leading-6 text-[#151515]">{p.title}</h3>
              <p className="mt-2 text-[14.5px] leading-6 text-[#6B6B60]">{p.body}</p>
              <Link prefetch={false}
                href={p.href}
                className="group mt-auto inline-flex items-center gap-1.5 pt-4 text-[14px] font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-4"
              >
                {p.link}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
