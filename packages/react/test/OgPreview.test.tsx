import type { InspectResult } from '@linkforty/og-core';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OgPreview } from '../src/OgPreview.js';

function tags(overrides: Record<string, string | null> = {}) {
  return {
    title: 'A title',
    description: 'A description',
    image: null,
    imageAlt: null,
    siteName: null,
    url: 'https://example.com/',
    type: null,
    twitterCard: 'summary_large_image',
    twitterTitle: null,
    twitterDescription: null,
    twitterImage: null,
    canonical: null,
    metaDescription: null,
    htmlTitle: null,
    ...overrides,
  };
}

function result(overrides: Partial<InspectResult> = {}): InspectResult {
  return {
    url: 'https://example.com/',
    platforms: [
      {
        platform: { key: 'facebook', label: 'Facebook', userAgent: 'facebookexternalhit/1.1' },
        chain: [{ url: 'https://example.com/', status: 200, location: null }],
        finalUrl: 'https://example.com/',
        finalStatus: 200,
        outcome: 'ok',
        tags: tags(),
        error: null,
      },
      {
        platform: { key: 'reddit', label: 'Reddit', userAgent: 'redditbot/1.0' },
        chain: [
          { url: 'https://example.com/', status: 302, location: 'https://dest.example/' },
          { url: 'https://dest.example/', status: 200, location: null },
        ],
        finalUrl: 'https://dest.example/',
        finalStatus: 200,
        outcome: 'ok',
        tags: tags({ title: 'Different title' }),
        error: null,
      },
    ],
    agreement: { identical: false, differingFields: ['title'] },
    ...overrides,
  } as InspectResult;
}

function stubFetch(payload: unknown, ok = true, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok, status, json: async () => payload } as Response),
  );
}

afterEach(() => {
  // Explicit, because vitest `globals` is off in this repo so testing-library's
  // automatic cleanup never registers — without this, renders stack up and
  // every query after the first test matches multiple elements.
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function scan(url = 'https://example.com/') {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/URL to check/i), url);
  await user.click(screen.getByRole('button', { name: /check/i }));
}

describe('OgPreview', () => {
  it('leads with the divergence banner when platforms disagree', async () => {
    stubFetch(result());
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByText(/Platforms disagree/i)).toBeTruthy());
    // The banner must name the field that differs, not just say "they differ".
    expect(screen.getByText(/These differ depending on which scraper asks/i).textContent).toContain(
      'title',
    );
  });

  it('stays quiet when every platform agrees', async () => {
    const agreeing = result({ agreement: { identical: true, differingFields: [] } });
    stubFetch(agreeing);
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() =>
      expect(screen.getByText(/Every platform sees the same metadata/i)).toBeTruthy(),
    );
    expect(screen.queryByText(/Platforms disagree/i)).toBeNull();
  });

  it('shows the redirect chain for a platform that was redirected', async () => {
    stubFetch(result());
    const user = userEvent.setup();
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByRole('tab', { name: /Reddit/ })).toBeTruthy());
    await user.click(screen.getByRole('tab', { name: /Reddit/ }));

    // Scoped to the label element: a bare regex also matches every ancestor
    // whose textContent happens to contain the phrase.
    expect(screen.getByText(/Redirected 1/, { selector: '.ogp-chain-label' })).toBeTruthy();
    expect(screen.getAllByText(/dest\.example/).length).toBeGreaterThan(0);
  });

  it('summarises the findings by severity', async () => {
    stubFetch(result());
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByText('Meta-tag inspector')).toBeTruthy());

    // The fixture has a title, description and twitter:card but no image,
    // canonical, alt text or site name — so it must show both an error count
    // and a warning count, not a single undifferentiated failure tally.
    expect(screen.getByText(/✕ \d/)).toBeTruthy();
    expect(screen.getByText(/! \d/)).toBeTruthy();
    expect(screen.getByText(/✓ \d/)).toBeTruthy();
  });

  it('grades a missing image as an error and a missing canonical as a warning', async () => {
    stubFetch(result());
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByText('Image is missing')).toBeTruthy());

    const imageRow = screen.getByText('Image is missing').closest('.ogp-finding');
    const canonicalRow = screen.getByText('No canonical URL').closest('.ogp-finding');

    expect(imageRow?.className).toContain('ogp-finding-error');
    expect(canonicalRow?.className).toContain('ogp-finding-warn');
  });

  it('renders a blocked platform as a neutral note, not an error', async () => {
    const blocked = result();
    blocked.platforms[1] = {
      ...blocked.platforms[1],
      outcome: 'blocked',
      finalStatus: 403,
      tags: null,
    } as (typeof blocked.platforms)[number];
    stubFetch(blocked);

    const user = userEvent.setup();
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByRole('tab', { name: /Reddit/ })).toBeTruthy());
    await user.click(screen.getByRole('tab', { name: /Reddit/ }));

    expect(screen.getByText(/bot filter, not a metadata problem/i)).toBeTruthy();
    expect(screen.queryByText(/Could not fetch as/i)).toBeNull();
  });

  it('surfaces a request failure', async () => {
    stubFetch({ error: 'Too many requests.' }, false, 429);
    render(<OgPreview endpoint="/api/og-inspect" />);
    await scan();

    await waitFor(() => expect(screen.getByText(/Too many requests/i)).toBeTruthy());
  });
});
