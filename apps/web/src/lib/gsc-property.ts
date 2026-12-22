/**
 * The Search Console property that is clearly this website, or null when the
 * person should choose. A domain property for exactly this host wins (it
 * covers every protocol and subdomain), then a URL property for its homepage.
 * A parent domain's property is never picked: it would mix in other sites.
 */
export function matchProperty(
  properties: readonly { siteUrl: string; permissionLevel: string }[],
  websiteUrl: string,
): string | null {
  const bare = (host: string) => host.toLowerCase().replace(/^www\./, "");
  let site: URL;
  try {
    site = new URL(websiteUrl);
  } catch {
    return null;
  }
  const usable = properties.filter((p) => p.permissionLevel !== "siteUnverifiedUser").map((p) => p.siteUrl);
  const domain = usable.find((p) => p.toLowerCase() === `sc-domain:${bare(site.hostname)}`);
  if (domain) return domain;
  const homes = usable.flatMap((p) => {
    try {
      const u = new URL(p);
      return u.pathname === "/" && bare(u.hostname) === bare(site.hostname) ? [{ p, origin: u.origin }] : [];
    } catch {
      return [];
    }
  });
  const exact = homes.find((h) => h.origin === site.origin);
  return exact?.p ?? (homes.length === 1 ? homes[0]!.p : null);
}
