/**
 * The platforms we fetch as, and the exact user-agent each one sends.
 *
 * These strings are the whole point of the tool. Every other Open Graph
 * inspector fetches a URL once and re-renders that single response in different
 * card frames, so it cannot see a site that answers different scrapers
 * differently — a redirect service, a paywall, a UA-gated preview handler.
 * Fetching as each platform in turn is what surfaces that.
 *
 * Do not paraphrase these. A wrong user-agent produces a tool that reports the
 * wrong thing with complete confidence.
 */

export interface Platform {
  /** Stable identifier used in results and by consumers as a tab key. */
  key: string;
  /** Human-readable name for display. */
  label: string;
  /** The exact `User-Agent` header this platform's fetcher sends. */
  userAgent: string;
}

export const PLATFORMS: readonly Platform[] = [
  {
    key: 'facebook',
    label: 'Facebook',
    // Also serves Instagram and Threads previews — Meta uses one crawler.
    userAgent: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  },
  {
    key: 'x',
    label: 'X',
    userAgent: 'Twitterbot/1.0',
  },
  {
    key: 'linkedin',
    label: 'LinkedIn',
    userAgent: 'LinkedInBot/1.0 (compatible; Mozilla/5.0; +https://www.linkedin.com)',
  },
  {
    key: 'slack',
    label: 'Slack',
    userAgent: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  },
  {
    key: 'imessage',
    label: 'iMessage',
    userAgent: 'Applebot/0.1 (+http://www.apple.com/go/applebot)',
  },
  {
    key: 'reddit',
    label: 'Reddit',
    userAgent: 'redditbot/1.0 (+https://www.reddit.com/robots.txt)',
  },
  {
    key: 'bluesky',
    label: 'Bluesky',
    // CardyB deliberately masquerades as Chrome; this is what it actually sends.
    // Worth checking carefully: Bluesky bakes the fetched card into the post
    // record permanently, so a post that captured a wrong card can never be
    // re-scraped the way a Facebook or LinkedIn share can.
    userAgent:
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app) Chrome/120.0.0.0 Safari/537.36',
  },
];
