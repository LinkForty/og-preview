import type { InspectResult, OgTags, PlatformResult } from '@linkforty/og-core';
import { useCallback, useId, useState } from 'react';

/**
 * Drop-in inspector UI.
 *
 * The component owns the input, the request and the rendering; the host page
 * supplies only an `endpoint`, so anyone can stand up their own backend rather
 * than depending on someone else's service.
 *
 * Everything rendered here comes from an arbitrary third-party page. It is all
 * emitted as React children so it is escaped by default — there is no
 * `dangerouslySetInnerHTML` in this file, and there must never be one.
 */

export interface OgPreviewProps {
  /** Backend running `inspect()` from `@linkforty/og-core`. */
  endpoint: string;
  initialUrl?: string;
  className?: string;
}

interface Finding {
  label: string;
  ok: boolean;
  detail: string;
}

function findingsFor(tags: OgTags): Finding[] {
  const title = tags.title ?? '';
  const titleLength = title.length;

  return [
    {
      label: 'og:title',
      ok: tags.title !== null,
      detail: tags.title ? `"${title}"` : 'Missing — the card will fall back to the URL.',
    },
    {
      label: 'og:description',
      ok: tags.description !== null,
      detail: tags.description ?? 'Missing — the card renders without supporting text.',
    },
    {
      label: 'og:image',
      ok: tags.image !== null,
      detail: tags.image ?? 'Missing — the card falls back to plain text or a favicon.',
    },
    {
      label: 'twitter:card',
      ok: tags.twitterCard !== null,
      detail:
        tags.twitterCard ??
        'Missing — X falls back to Open Graph. Set summary_large_image for a full-width image.',
    },
    {
      label: 'canonical',
      ok: tags.canonical !== null,
      detail: tags.canonical ?? 'Missing — recommended to avoid duplicate-content ambiguity.',
    },
    {
      label: 'title length',
      ok: titleLength >= 50 && titleLength <= 60,
      detail:
        titleLength === 0
          ? 'No title to measure.'
          : `${titleLength} characters. 50–60 renders without truncation on most platforms.`,
    },
  ];
}

function hostOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toUpperCase();
  } catch {
    return '';
  }
}

function CardPreview({ result }: { result: PlatformResult }) {
  const [imageFailed, setImageFailed] = useState(false);
  const tags = result.tags;
  if (!tags) return null;

  return (
    <div className="ogp-card">
      {tags.image && !imageFailed ? (
        // A plain img, deliberately: routing an arbitrary remote image through
        // a framework optimizer would re-serve hostile content from the host's
        // own domain.
        <img
          className="ogp-card-image"
          src={tags.image}
          alt={tags.imageAlt ?? ''}
          onError={() => setImageFailed(true)}
        />
      ) : (
        <div className="ogp-card-image ogp-card-image-empty">No image</div>
      )}
      <div className="ogp-card-body">
        <span className="ogp-card-host">{hostOf(tags.url ?? result.finalUrl)}</span>
        <strong className="ogp-card-title">{tags.title ?? 'Untitled'}</strong>
        {tags.description ? <span className="ogp-card-desc">{tags.description}</span> : null}
      </div>
    </div>
  );
}

function RedirectChain({ result }: { result: PlatformResult }) {
  // One hop is the ordinary case and not worth the noise. More than one is
  // often the entire diagnosis — it shows a scraper being sent somewhere else.
  if (result.chain.length < 2) return null;

  return (
    <div className="ogp-chain">
      <span className="ogp-chain-label">Redirect chain</span>
      <ol>
        {result.chain.map((hop, i) => (
          <li key={`${hop.url}-${i}`}>
            <code>{hop.status}</code> {hop.url}
            {hop.location ? <span className="ogp-chain-arrow"> → {hop.location}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function PlatformPanel({ result }: { result: PlatformResult }) {
  if (result.outcome === 'blocked') {
    return (
      <div className="ogp-panel">
        {/* Neutral, not an error: a WAF refusing an unknown bot says nothing
            about the page's metadata, and styling it as a failure would make
            the tool look wrong on perfectly ordinary sites. */}
        <p className="ogp-note">
          {result.platform.label} was refused by this site (HTTP {result.finalStatus}). That is a
          bot filter, not a metadata problem — this platform is excluded from the comparison.
        </p>
        <RedirectChain result={result} />
      </div>
    );
  }

  if (result.outcome === 'error' || !result.tags) {
    return (
      <div className="ogp-panel">
        <p className="ogp-error">
          Could not fetch as {result.platform.label}: {result.error ?? 'unknown error'}
        </p>
        <RedirectChain result={result} />
      </div>
    );
  }

  return (
    <div className="ogp-panel">
      <CardPreview result={result} />
      <RedirectChain result={result} />
      <ul className="ogp-findings">
        {findingsFor(result.tags).map((finding) => (
          <li key={finding.label} className={finding.ok ? 'ogp-pass' : 'ogp-fail'}>
            <code>{finding.label}</code>
            <span>{finding.detail}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function OgPreview({ endpoint, initialUrl = '', className }: OgPreviewProps) {
  const [url, setUrl] = useState(initialUrl);
  const [result, setResult] = useState<InspectResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const inputId = useId();

  const scan = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      if (!url.trim()) return;

      setLoading(true);
      setError(null);
      setResult(null);
      setActive(0);

      try {
        const response = await fetch(`${endpoint}?url=${encodeURIComponent(url.trim())}`);
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status})`);
        setResult(body as InspectResult);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong.');
      } finally {
        setLoading(false);
      }
    },
    [endpoint, url],
  );

  const activeResult = result?.platforms[active];
  const differing = new Set(result?.agreement.differingFields ?? []);

  return (
    <div className={className ? `ogp ${className}` : 'ogp'}>
      <form onSubmit={scan} className="ogp-form">
        <label htmlFor={inputId} className="ogp-label">
          URL to check
        </label>
        <input
          id={inputId}
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://example.com/page"
          className="ogp-input"
          required
        />
        <button type="submit" className="ogp-button" disabled={loading}>
          {loading ? 'Checking every platform…' : 'Check'}
        </button>
      </form>

      {error ? <p className="ogp-error">{error}</p> : null}

      {result ? (
        <>
          {result.agreement.identical ? (
            <p className="ogp-agree">Every platform sees the same metadata.</p>
          ) : (
            // The state no single-fetch tool can produce, so it leads.
            <div className="ogp-diverge">
              <strong>Platforms disagree.</strong> These differ depending on which scraper asks:{' '}
              {result.agreement.differingFields.join(', ')}. Compare the tabs below — a redirect
              chain on some platforms and not others is the usual cause.
            </div>
          )}

          <div className="ogp-tabs" role="tablist">
            {result.platforms.map((platform, index) => (
              <button
                key={platform.platform.key}
                type="button"
                role="tab"
                aria-selected={index === active}
                className={[
                  'ogp-tab',
                  index === active ? 'ogp-tab-active' : '',
                  platform.outcome !== 'ok' ? 'ogp-tab-muted' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setActive(index)}
              >
                {platform.platform.label}
                {!result.agreement.identical && platform.outcome === 'ok' && differing.size > 0 ? (
                  <span className="ogp-tab-flag" aria-label="differs">
                    •
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {activeResult ? <PlatformPanel result={activeResult} /> : null}
        </>
      ) : null}
    </div>
  );
}
