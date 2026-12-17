// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { sanitizeNodeHtml } from './sanitizeHtml';

// `all_info` comes from whatever file a viewer drops onto the upload screen,
// and it used to go straight into the page as HTML. These cases are the ways a
// shared file could run code in the viewer's browser.
describe('sanitizeNodeHtml: removes anything that can run code', () => {
  it('drops script elements', () => {
    const out = sanitizeNodeHtml('<b>ok</b><script>alert(1)</script>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('alert(1)');
    expect(out).toContain('<b>ok</b>');
  });

  it('drops event-handler attributes', () => {
    const out = sanitizeNodeHtml('<img src="a.jpg" onerror="alert(1)"><span onclick="x()">t</span>');
    expect(out).not.toMatch(/onerror|onclick/i);
  });

  it('drops javascript: links', () => {
    const out = sanitizeNodeHtml('<a href="javascript:alert(1)">click</a>');
    expect(out).not.toMatch(/javascript:/i);
  });

  it('drops iframes', () => {
    const out = sanitizeNodeHtml('<iframe src="https://example.com"></iframe><p>text</p>');
    expect(out).not.toContain('<iframe');
    expect(out).toContain('<p>text</p>');
  });
});

describe('sanitizeNodeHtml: keeps the pipeline formatting', () => {
  it('keeps bold, italic, spans, paragraphs, lists and line breaks', () => {
    const html = '<p><b>Bold</b> <i>it</i> <span style="color:red">red</span><br></p><ul><li>one</li></ul>';
    const out = sanitizeNodeHtml(html);
    for (const tag of ['<p>', '<b>', '<i>', '<span', '<br>', '<ul>', '<li>']) {
      expect(out).toContain(tag);
    }
  });

  it('keeps an image with an http(s) or relative source', () => {
    expect(sanitizeNodeHtml('<img src="https://example.com/a.jpg">')).toContain('src="https://example.com/a.jpg"');
    expect(sanitizeNodeHtml('<img src="images/a.jpg">')).toContain('src="images/a.jpg"');
  });
});

describe('sanitizeNodeHtml: input that is not usable HTML', () => {
  it('returns an empty string for empty or non-string input', () => {
    expect(sanitizeNodeHtml('')).toBe('');
    expect(sanitizeNodeHtml(null)).toBe('');
    expect(sanitizeNodeHtml(undefined)).toBe('');
    expect(sanitizeNodeHtml(42)).toBe('');
    expect(sanitizeNodeHtml({ html: '<b>x</b>' })).toBe('');
  });
});

// QA round 1 (DEF-T1.3-1): nothing executes, but a crafted file could still
// draw a fake prompt over the app with form controls and fixed positioning.
describe('sanitizeNodeHtml: removes what could imitate the app', () => {
  it('drops form controls', () => {
    const out = sanitizeNodeHtml('<p>Sign in</p><input type="password"><button>OK</button><textarea></textarea><select><option>a</option></select>');
    expect(out).not.toMatch(/<(input|button|textarea|select|option)\b/i);
    expect(out).toContain('<p>Sign in</p>');
  });

  it('drops inline styles that take an element out of the panel', () => {
    for (const css of ['position:fixed;inset:0', 'position: absolute; top:0', 'POSITION:Sticky']) {
      expect(sanitizeNodeHtml(`<div style="${css}">x</div>`)).not.toMatch(/position/i);
    }
  });

  it('keeps ordinary inline styles such as colour', () => {
    expect(sanitizeNodeHtml('<span style="color:red">red</span>')).toContain('style="color:red"');
  });
});
