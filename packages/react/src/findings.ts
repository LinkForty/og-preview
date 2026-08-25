import type { OgTags } from '@linkforty/og-core';

/**
 * The per-tag verdict list shown beside the card preview.
 *
 * Severity is graded rather than binary because these are not equally
 * important. A missing `og:image` visibly guts the card; a missing `canonical`
 * is a nice-to-have. Reporting both as "fail" trains people to ignore the list.
 */
export type Severity = 'pass' | 'warn' | 'error';

export interface Finding {
  /** The tag this is about, shown as a code chip. */
  tag: string;
  /** One-line verdict. */
  title: string;
  /** What it means, or the value found. */
  detail: string;
  severity: Severity;
}

const IDEAL_TITLE_MIN = 50;
const IDEAL_TITLE_MAX = 60;

export function buildFindings(tags: OgTags): Finding[] {
  const findings: Finding[] = [];

  if (tags.title) {
    const length = tags.title.length;
    const inRange = length >= IDEAL_TITLE_MIN && length <= IDEAL_TITLE_MAX;
    findings.push({
      tag: 'og:title',
      title: inRange ? 'Title present' : 'Title length is off',
      detail: inRange
        ? `"${tags.title}" — ${length} characters.`
        : `"${tags.title}" — ${length} characters. ${IDEAL_TITLE_MIN}–${IDEAL_TITLE_MAX} avoids truncation on most platforms.`,
      severity: inRange ? 'pass' : 'warn',
    });
  } else {
    findings.push({
      tag: 'og:title',
      title: 'Title is missing',
      detail: 'With no og:title and no <title>, the card falls back to showing the bare URL.',
      severity: 'error',
    });
  }

  findings.push(
    tags.description
      ? {
          tag: 'og:description',
          title: 'Description present',
          detail: tags.description,
          severity: 'pass',
        }
      : {
          tag: 'og:description',
          title: 'Description is missing',
          detail: 'The card renders without supporting text, which reads as an unfinished link.',
          severity: 'error',
        },
  );

  findings.push(
    tags.image
      ? { tag: 'og:image', title: 'Image present', detail: tags.image, severity: 'pass' }
      : {
          tag: 'og:image',
          title: 'Image is missing',
          detail:
            'Without og:image the link renders as a plain text card or falls back to a favicon.',
          severity: 'error',
        },
  );

  findings.push(
    tags.twitterCard
      ? {
          tag: 'twitter:card',
          title: 'Card type set',
          detail: tags.twitterCard,
          severity: 'pass',
        }
      : {
          tag: 'twitter:card',
          title: 'No card type',
          detail:
            'X falls back to Open Graph. Set twitter:card="summary_large_image" to guarantee a full-width image.',
          severity: 'warn',
        },
  );

  findings.push(
    tags.canonical
      ? { tag: 'canonical', title: 'Canonical set', detail: tags.canonical, severity: 'pass' }
      : {
          tag: 'canonical',
          title: 'No canonical URL',
          detail: 'Recommended so shares of tracking-parameter variants consolidate to one URL.',
          severity: 'warn',
        },
  );

  findings.push(
    tags.imageAlt
      ? {
          tag: 'og:image:alt',
          title: 'Image alt text set',
          detail: tags.imageAlt,
          severity: 'pass',
        }
      : {
          tag: 'og:image:alt',
          title: 'No image alt text',
          detail: 'Screen readers announce the card without a description of its image.',
          severity: 'warn',
        },
  );

  findings.push(
    tags.siteName
      ? { tag: 'og:site_name', title: 'Site name set', detail: tags.siteName, severity: 'pass' }
      : {
          tag: 'og:site_name',
          title: 'No site name',
          detail: 'Platforms fall back to the domain, which is usually fine but less branded.',
          severity: 'warn',
        },
  );

  return findings;
}

export function countBySeverity(findings: readonly Finding[]): Record<Severity, number> {
  return {
    pass: findings.filter((f) => f.severity === 'pass').length,
    warn: findings.filter((f) => f.severity === 'warn').length,
    error: findings.filter((f) => f.severity === 'error').length,
  };
}
