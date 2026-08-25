import { describe, expect, it } from 'vitest';
import { parseOgTags } from '../src/parse.js';

describe('parseOgTags', () => {
  it('extracts a full tag set', () => {
    const tags = parseOgTags(`
      <html><head>
        <title>Fallback title</title>
        <meta property="og:title" content="Real title">
        <meta property="og:description" content="Real description">
        <meta property="og:image" content="https://example.com/card.png">
        <meta property="og:image:alt" content="A card">
        <meta property="og:site_name" content="Example">
        <meta property="og:url" content="https://example.com/page">
        <meta property="og:type" content="website">
        <meta name="twitter:card" content="summary_large_image">
        <meta name="twitter:title" content="X title">
        <meta name="twitter:description" content="X description">
        <meta name="twitter:image" content="https://example.com/x.png">
        <meta name="description" content="Meta description">
        <link rel="canonical" href="https://example.com/canonical">
      </head></html>
    `);

    expect(tags.title).toBe('Real title');
    expect(tags.description).toBe('Real description');
    expect(tags.image).toBe('https://example.com/card.png');
    expect(tags.imageAlt).toBe('A card');
    expect(tags.siteName).toBe('Example');
    expect(tags.url).toBe('https://example.com/page');
    expect(tags.type).toBe('website');
    expect(tags.twitterCard).toBe('summary_large_image');
    expect(tags.twitterTitle).toBe('X title');
    expect(tags.twitterDescription).toBe('X description');
    expect(tags.twitterImage).toBe('https://example.com/x.png');
    expect(tags.canonical).toBe('https://example.com/canonical');
    expect(tags.metaDescription).toBe('Meta description');
    expect(tags.htmlTitle).toBe('Fallback title');
  });

  it('prefers og:title over <title>', () => {
    const tags = parseOgTags('<title>Document</title><meta property="og:title" content="OG">');
    expect(tags.title).toBe('OG');
    expect(tags.htmlTitle).toBe('Document');
  });

  it('falls back to <title> when og:title is absent', () => {
    // Mirrors what the platforms themselves do, so the reported title is the
    // one that would actually appear on the card.
    const tags = parseOgTags('<title>Document</title>');
    expect(tags.title).toBe('Document');
  });

  it('falls back to meta description when og:description is absent', () => {
    const tags = parseOgTags('<meta name="description" content="Fallback">');
    expect(tags.description).toBe('Fallback');
  });

  it('reports absent tags as null, never undefined', () => {
    const tags = parseOgTags('<html><head></head></html>');
    for (const [key, value] of Object.entries(tags)) {
      expect(value, key).toBeNull();
    }
  });

  it('parses attributes in either order', () => {
    const forward = parseOgTags('<meta property="og:title" content="A">');
    const reverse = parseOgTags('<meta content="A" property="og:title">');
    expect(forward.title).toBe('A');
    expect(reverse.title).toBe('A');
  });

  it('parses single and double quotes', () => {
    expect(parseOgTags(`<meta property='og:title' content='Single'>`).title).toBe('Single');
    expect(parseOgTags(`<meta property="og:title" content="Double">`).title).toBe('Double');
  });

  it('decodes standard HTML entities', () => {
    const tags = parseOgTags('<meta property="og:title" content="Tom &amp; Jerry &lt;3">');
    expect(tags.title).toBe('Tom & Jerry <3');
  });

  it('does not double-decode an escaped entity', () => {
    // &amp;lt; is the literal text "&lt;", not "<".
    const tags = parseOgTags('<meta property="og:title" content="&amp;lt;">');
    expect(tags.title).toBe('&lt;');
  });

  it('collapses whitespace in a multi-line title', () => {
    const tags = parseOgTags('<title>\n  Spread\n  out\n</title>');
    expect(tags.title).toBe('Spread out');
  });

  it('treats an empty title element as absent', () => {
    expect(parseOgTags('<title></title>').title).toBeNull();
  });

  it('does not confuse og:image with og:image:alt', () => {
    const tags = parseOgTags(`
      <meta property="og:image:alt" content="Alt text">
      <meta property="og:image" content="https://example.com/i.png">
    `);
    expect(tags.image).toBe('https://example.com/i.png');
    expect(tags.imageAlt).toBe('Alt text');
  });
});
