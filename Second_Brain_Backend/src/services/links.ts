/** Rules for recognizing the same link, however it was copied. */

const TRACKING =
  /^(?:utm_[\w-]*|fbclid|gclid|dclid|gbraid|wbraid|msclkid|yclid|twclid|ttclid|igsh|igshid|mc_cid|mc_eid|_hsenc|_hsmi|vero_id|ref_src|ref_url)$/i;
// These short names mean something else on other sites, so they are only removed here.
const SITE_TRACKING: [RegExp, RegExp][] = [
  [/(?:^|\.)(?:x|twitter)\.com$/, /^(?:s|t)$/],
  [/(?:^|\.)(?:youtube\.com|youtu\.be)$/, /^(?:si|feature|pp)$/],
  [/(?:^|\.)linkedin\.com$/, /^(?:trk|trackingId|rcm|lipi)$/i],
  [/(?:^|\.)reddit\.com$/, /^(?:share_id|rdt)$/],
  [
    /(?:^|\.)tiktok\.com$/,
    /^(?:_r|_t|is_from_webapp|sender_device|sender_web_id|web_id)$/,
  ],
  [/(?:^|\.)spotify\.com$/, /^si$/],
];
const SAME_SITE = [
  ["x.com", "twitter.com"],
  ["youtube.com", "youtu.be"],
];

function siteHost(hostname: string): string {
  const host = hostname.toLowerCase().replace(/^www\./, "");
  const short = host.replace(/^(?:m|mobile|old|new)\./, "");
  return /^(?:x|twitter|youtube|instagram|linkedin|reddit|tiktok|facebook)\.com$/.test(
    short,
  )
    ? short
    : host;
}

/** Remove tracking parameters. All other parts keep their exact original form. */
export function stripTracking(link: string): string {
  const url = new URL(link);
  if (!url.search) return url.href;
  const host = siteHost(url.hostname);
  const site = SITE_TRACKING.find(([pattern]) => pattern.test(host))?.[1];
  const kept = url.search
    .slice(1)
    .split("&")
    .filter((part) => {
      const name = part.split("=")[0];
      return name !== "" && !TRACKING.test(name) && !site?.test(name);
    });
  url.search = kept.length ? `?${kept.join("&")}` : "";
  return url.href;
}

/** Two links with the same key open the same page. Used for comparison only, never as an address. */
export function linkKey(link: string): string {
  const url = new URL(stripTracking(link));
  let host = siteHost(url.hostname);
  if (host === "twitter.com") host = "x.com";
  let path = url.pathname.replace(/\/+$/, "");
  if (host === "youtube.com" || host === "youtu.be") {
    const id =
      host === "youtu.be"
        ? path.slice(1)
        : url.searchParams.get("v") ||
          path.match(/^\/(?:shorts|embed|live)\/([\w-]+)/)?.[1];
    if (id) return `youtube.com/watch/${id}`;
  }
  // A photo or language view of a post is still that post.
  const post = host === "x.com" && path.match(/\/status\/(\d+)/);
  if (post) return `x.com/status/${post[1]}`;
  const gram =
    host === "instagram.com" && path.match(/\/(?:p|reel|reels|tv)\/([\w-]+)/);
  if (gram) return `instagram.com/p/${gram[1]}`;
  if (url.port) host += `:${url.port}`;
  // Single-page apps use #/ or #! as part of the address; other fragments only scroll.
  const hash = /^#[/!]/.test(url.hash) ? url.hash : "";
  const query = url.search.slice(1).split("&").sort().join("&");
  return `${host}${path}${query ? `?${query}` : ""}${hash}`;
}

/** Stored domains that can hold a copy of this link. */
export function matchingDomains(domain: string): string[] {
  return SAME_SITE.find((group) => group.includes(domain)) || [domain];
}
