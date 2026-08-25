import type { InspectResult, PlatformResult } from '@linkforty/og-core';
import { useCallback, useId, useMemo, useState } from 'react';
import { buildFindings, countBySeverity } from './findings.js';

/**
 * Drop-in inspector UI.
 *
 * The component owns the input, the request and the rendering; the host page
 * supplies only an `endpoint`, so anyone can stand up their own backend rather
 * than depending on someone else's service.
 *
 * Layout is preview on the left, per-tag verdicts on the right — the shape
 * people already expect from this class of tool. What is different is the
 * agreement banner: because the backend fetches once per platform, this can
 * report that platforms disagree with each other, which a single-fetch tool
 * cannot detect at all.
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
        <div className="ogp-card-image ogp-card-image-empty">
          <span>No og:image</span>
        </div>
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
      <span className="ogp-chain-label">
        Redirected {result.chain.length - 1}× before responding
      </span>
      <ol>
        {result.chain.map((hop, i) => (
          <li key={`${hop.url}-${i}`}>
            <code className="ogp-chain-status">{hop.status}</code>
            <span className="ogp-chain-url">{hop.url}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Inspector({ result }: { result: PlatformResult }) {
  const findings = useMemo(() => (result.tags ? buildFindings(result.tags) : []), [result.tags]);
  const counts = useMemo(() => countBySeverity(findings), [findings]);

  if (result.outcome === 'blocked') {
    return (
      <div className="ogp-inspector">
        <div className="ogp-inspector-head">
          <h3>Meta-tag inspector</h3>
        </div>
        {/* Neutral, not an error: a bot filter refusing an unknown user-agent
            says nothing about the page's metadata, and styling it as a failure
            would make the tool look wrong on perfectly ordinary sites. */}
        <p className="ogp-note">
          {result.platform.label} was refused by this site (HTTP {result.finalStatus}). That is a
          bot filter, not a metadata problem, so this platform is left out of the comparison.
        </p>
      </div>
    );
  }

  if (result.outcome === 'error' || !result.tags) {
    return (
      <div className="ogp-inspector">
        <div className="ogp-inspector-head">
          <h3>Meta-tag inspector</h3>
        </div>
        <p className="ogp-error">
          Could not fetch as {result.platform.label}: {result.error ?? 'unknown error'}
        </p>
      </div>
    );
  }

  return (
    <div className="ogp-inspector">
      <div className="ogp-inspector-head">
        <h3>Meta-tag inspector</h3>
        <div className="ogp-counts">
          {counts.error > 0 ? (
            <span className="ogp-count ogp-count-error">✕ {counts.error}</span>
          ) : null}
          {counts.warn > 0 ? (
            <span className="ogp-count ogp-count-warn">! {counts.warn}</span>
          ) : null}
          <span className="ogp-count ogp-count-pass">✓ {counts.pass}</span>
        </div>
      </div>

      <ul className="ogp-findings">
        {findings.map((finding) => (
          <li key={finding.tag} className={`ogp-finding ogp-finding-${finding.severity}`}>
            <span className="ogp-finding-icon" aria-hidden="true">
              {finding.severity === 'pass' ? '✓' : finding.severity === 'warn' ? '!' : '✕'}
            </span>
            <div className="ogp-finding-body">
              <div className="ogp-finding-head">
                <strong>{finding.title}</strong>
                <code>{finding.tag}</code>
              </div>
              <p>{finding.detail}</p>
            </div>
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

  return (
    <div className={className ? `ogp ${className}` : 'ogp'}>
      <form onSubmit={scan} className="ogp-form">
        <label htmlFor={inputId} className="ogp-label">
          URL to check
        </label>
        <div className="ogp-field">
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
            {loading ? 'Checking…' : 'Check'}
          </button>
        </div>
      </form>

      {error ? <p className="ogp-error ogp-error-block">{error}</p> : null}

      {result ? (
        <>
          {result.agreement.identical ? (
            <p className="ogp-agree">
              <span aria-hidden="true">✓</span> Every platform sees the same metadata.
            </p>
          ) : (
            // The state no single-fetch tool can produce, so it leads.
            <div className="ogp-diverge">
              <strong>Platforms disagree.</strong> These differ depending on which scraper asks:{' '}
              <em>{result.agreement.differingFields.join(', ')}</em>. Compare the tabs below — a
              redirect on some platforms and not others is the usual cause.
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
              </button>
            ))}
          </div>

          {activeResult ? (
            <div className="ogp-results">
              <div className="ogp-preview-col">
                <CardPreview result={activeResult} />
                <RedirectChain result={activeResult} />
              </div>
              <Inspector result={activeResult} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
