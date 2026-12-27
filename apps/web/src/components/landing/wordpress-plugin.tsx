import Link from "next/link";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { SHOPIFY_APP_PAGE_PATH } from "@/config/shopify-app";
import { WP_PLUGIN_PAGE_PATH } from "@/config/wordpress-plugin";
import { eyebrow, fontDisplay } from "./style";
import { PartnerLockup, PartnerLogo } from "./partner-lockup";
import { WpPluginInstall } from "./wp-plugin-download";
import { WpUpdateAnimation } from "./wp-update-animation";

const points = [
  "Every plugin, theme and WordPress update listed - automatic ones too",
  "Free on every plan: a quick crash check and one-click rollback",
  "Pro and Agency: a page check after every update that names the one that broke something",
  "Before-and-after screenshots and one-click decisions in wp-admin",
  "Nothing added to the pages your visitors load",
];

/** Homepage band for the WordPress plugin; the full story is on its own page. */
export function WordPressPluginSection() {
  return (
    <section id="wordpress" className="border-y border-black/10 bg-white">
      <div className="mx-auto max-w-6xl px-5 py-20 lg:px-8 lg:py-28">
        <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div>
            <PartnerLockup partner="wordpress" className="mb-7" />
            <p className={`${eyebrow} mb-4`}>{"// for wordpress //"}</p>
            <h2 className={`${fontDisplay} text-4xl leading-[1.06] text-[#151515] sm:text-5xl`}>
              Update WordPress{" "}
              <br />
              <span className="text-[#6B6B60]">without fear.</span>
            </h2>
            <p className="mt-5 max-w-md text-[15px] leading-7 text-[#6B6B60]">
              Updates are the number one way WordPress sites break. The free MyKavo plugin lists every
              update, does a quick crash check and gives you one-click rollback. On Pro and Agency,
              MyKavo also compares your key pages after each update and names the one that broke
              something.
            </p>
            <ul className="mt-8 space-y-3.5">
              {points.map((t) => (
                <li key={t} className="flex items-start gap-3 text-[15px] text-[#151515]/90">
                  <CheckCircle2
                    className="mt-0.5 size-5 shrink-0 rounded-full bg-[#FFD400] p-0.5 text-[#151515]"
                    aria-hidden
                  />
                  {t}
                </li>
              ))}
            </ul>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
              <WpPluginInstall placement="homepage" />
              <Link prefetch={false}
                href={WP_PLUGIN_PAGE_PATH}
                className="inline-flex items-center gap-2 px-2 py-3 text-sm font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-4"
              >
                See everything it does
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </div>
          </div>
          <Link prefetch={false}
            href={WP_PLUGIN_PAGE_PATH}
            aria-label="MyKavo for WordPress - see everything the plugin does"
            className="block min-w-0 overflow-hidden rounded-[18px] border-2 border-[#151515] bg-[#FBFAF6] shadow-[10px_10px_0_#FFD400] transition-transform hover:-translate-y-0.5"
          >
            <WpUpdateAnimation lazy />
          </Link>
        </div>

        {/* Shopify, next in line */}
        <Link prefetch={false}
          href={SHOPIFY_APP_PAGE_PATH}
          className="group mt-14 flex flex-col gap-5 rounded-2xl border border-black/10 bg-[#FBFAF3] p-6 transition-all hover:-translate-y-0.5 hover:border-[#151515] hover:shadow-[5px_5px_0_#151515] sm:flex-row sm:items-center sm:justify-between sm:px-8"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-7">
            <PartnerLogo partner="shopify" className="h-9 w-auto self-start sm:self-center" />
            <div>
              <p className="flex flex-wrap items-center gap-2.5 text-[16px] font-semibold text-[#151515]">
                MyKavo for Shopify
                <span className="rounded-full border border-[#151515] bg-[#FFD400] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-[0.12em]">
                  Coming soon
                </span>
              </p>
              <p className="mt-1 max-w-xl text-[14px] leading-6 text-[#6B6B60]">
                A check after every theme publish and edit, with before-and-after evidence in your
                Shopify admin. Nothing added to your storefront.
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-[#151515] underline decoration-[#FFD400] decoration-2 underline-offset-4">
            See the Shopify app
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </span>
        </Link>
      </div>
    </section>
  );
}
