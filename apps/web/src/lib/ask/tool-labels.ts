/** Short, human labels for what Kavo is doing. No server imports: the chat UI uses it too. */

/** What the chat shows while a tool runs, e.g. "Auditing example.com/pricing". */
export function toolActivityLabel(name: string, input: unknown): string {
  const url = typeof (input as { url?: unknown })?.url === "string" ? (input as { url: string }).url : "";
  const short = url.replace(/^https?:\/\//, "").replace(/\/$/, "").slice(0, 60);
  switch (name) {
    case "audit_page":
      return short ? `Auditing ${short}` : "Auditing the page";
    case "check_robots_txt":
      return short ? `Reading robots.txt for ${short.split("/")[0]}` : "Reading robots.txt";
    case "check_redirects":
      return short ? `Following redirects from ${short}` : "Following redirects";
    case "list_my_websites":
      return "Looking up your monitored websites";
    case "get_recent_changes":
      return "Reading the changes MyKavo detected";
    case "get_change":
      return "Reading the change MyKavo detected";
    case "get_search_traffic":
      return "Reading Search Console traffic";
    case "list_connected_services":
      return "Checking your connected services";
    case "cloudflare_zone":
      return "Reading Cloudflare settings";
    case "netlify_site":
      return "Reading Netlify deploys";
    case "github_repo":
      return "Reading the GitHub repository";
    case "github_read_file":
      return "Reading code on GitHub";
    case "github_search_code":
      return "Searching the code";
    case "propose_pull_request":
      return "Preparing a pull request for your approval";
    case "propose_hosting_action":
      return "Preparing an action for your approval";
    default:
      return "Working";
  }
}

