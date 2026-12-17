import { describe, expect, it } from 'vitest';
import { daggerNodeDetails, type DetailSection } from './nodeDetails';
import type { DaggerNode } from '../types';

// The first triplet of the Ukraine dataset, trimmed to the fields the panel
// shows. Before this change the panel displayed none of them.
const TRIPLET = {
  node: '01m4g9ypt68mb6spegrhs90qt9_0001',
  label: 'Ukrainian armed forces → control → 80% of Irpin',
  hierarchy: 'TRIPLET',
  subject: 'Ukrainian armed forces',
  predicate: 'control',
  object: '80% of Irpin',
  confidence: 0.95,
  justification: 'The mayor said the armed forces "have 80% of our city under control."',
  attributes: { location: 'Irpin, Kyiv suburb' },
  eti_message: {
    timestamp: '2023-10-11T14:25:37Z',
    recommendation: "Monitor Irpin's control status",
    combat_element: 'Ukrainian Army',
    source: 'text, image',
    taxonomy: 'inaccurate',
    justification: 'Supported by the mayor but lacks independent verification.',
    uoi_value: 0.05,
    uoi_assessment: 'low',
  },
  triplet_categories: ['Military Operations', 'Territorial Control'],
  relationship_category: ['Conflict and Defense'],
  msg_text: 'Kyiv suburb Irpin now 80% under Ukrainian control, mayor says\nOleksandr Markushyn said…',
  event_name: '',
} as unknown as DaggerNode;

const section = (sections: DetailSection[], heading: string) => sections.find(s => s.heading === heading);
const allText = (sections: DetailSection[]) => JSON.stringify(sections);

describe('triplet details', () => {
  const sections = daggerNodeDetails(TRIPLET, TRIPLET.label);

  it('shows the statement as subject, predicate and object', () => {
    expect(section(sections, 'Statement')?.body).toEqual({
      type: 'fields',
      rows: [['Subject', 'Ukrainian armed forces'], ['Predicate', 'control'], ['Object', '80% of Irpin']],
    });
  });

  it('shows confidence as a percentage', () => {
    expect(section(sections, 'Confidence')?.body).toEqual({ type: 'text', text: '95%' });
  });

  it('shows the justification and the message text', () => {
    expect(section(sections, 'Justification')?.body).toEqual({ type: 'text', text: TRIPLET.justification });
    expect(section(sections, 'Source message')?.body).toEqual({ type: 'text', text: TRIPLET.msg_text });
  });

  it('shows attributes with readable names', () => {
    expect(section(sections, 'Attributes')?.body).toEqual({ type: 'fields', rows: [['Location', 'Irpin, Kyiv suburb']] });
  });

  it('shows both category lists', () => {
    expect(section(sections, 'Triplet categories')?.body).toEqual({ type: 'chips', items: ['Military Operations', 'Territorial Control'] });
    expect(section(sections, 'Relationship categories')?.body).toEqual({ type: 'chips', items: ['Conflict and Defense'] });
  });

  it('shows the assessment, without the access timestamp', () => {
    const body = section(sections, 'Assessment')?.body;
    expect(body?.type).toBe('fields');
    const rows = body?.type === 'fields' ? Object.fromEntries(body.rows) : {};
    expect(rows['Recommendation']).toBe("Monitor Irpin's control status");
    expect(rows['Taxonomy']).toBe('inaccurate');
    expect(rows['UOI assessment']).toBe('low (0.05)');
    expect(rows['Combat element']).toBe('Ukrainian Army');
    expect(rows['Source']).toBe('text, image');
    expect(rows['Assessment note']).toBe('Supported by the mayor but lacks independent verification.');
    expect(allText(sections)).not.toContain('2023-10-11T14:25:37Z');
  });

  it('puts the sections in reading order', () => {
    expect(sections.map(s => s.heading)).toEqual([
      'Statement', 'Confidence', 'Justification', 'Attributes',
      'Triplet categories', 'Relationship categories', 'Assessment', 'Source message',
    ]);
  });
});

describe('missing and malformed fields', () => {
  it('leaves out missing or empty fields', () => {
    const bare = { node: 't', label: 'x', hierarchy: 'TRIPLET', subject: 'A', event_name: '', triplet_categories: [] } as unknown as DaggerNode;
    const sections = daggerNodeDetails(bare, 'x');
    expect(sections.map(s => s.heading)).toEqual(['Statement']);
    expect(sections[0].body).toEqual({ type: 'fields', rows: [['Subject', 'A']] });
  });

  it('never shows undefined, null or [object Object]', () => {
    const odd = {
      node: 't', label: 'x', hierarchy: 'TRIPLET', subject: null, predicate: undefined, object: { a: 1 },
      confidence: 'high', attributes: { location: null, nested: { a: 1 }, tags: ['a', 'b'] },
      eti_message: { recommendation: null, taxonomy: { a: 1 } }, triplet_categories: [null, 'Real', ''],
    } as unknown as DaggerNode;
    const text = allText(daggerNodeDetails(odd, 'x'));
    expect(text).not.toMatch(/undefined|null|\[object Object\]/);
    expect(text).toContain('Real');
    expect(text).toContain('a, b');
  });
});

describe('message and category details', () => {
  it('describes a message by its headline, category and triplet count', () => {
    const cluster = { node: 'c_0001', label: '01M4…', hierarchy: 'CLUSTER', category: 'Military Operations', triplet_count: 2 } as unknown as DaggerNode;
    expect(daggerNodeDetails(cluster, 'Kyiv suburb Irpin now 80% under Ukrainian control')).toEqual([{
      heading: 'Message',
      body: { type: 'fields', rows: [
        ['Headline', 'Kyiv suburb Irpin now 80% under Ukrainian control'],
        ['Category', 'Military Operations'],
        ['Triplets', '2'],
      ] },
    }]);
  });

  it('describes a category by its name and tier', () => {
    const category = { node: 'military_operations', label: 'Military Operations', hierarchy: 'H000', tier: 0, misc: false } as unknown as DaggerNode;
    expect(daggerNodeDetails(category, 'Military Operations')).toEqual([{
      heading: 'Category',
      body: { type: 'fields', rows: [['Name', 'Military Operations'], ['Tier', '0']] },
    }]);
  });

  it('marks a category that never converged', () => {
    const misc = { node: 'm', label: 'Misc', hierarchy: 'H000', tier: 0, misc: true } as unknown as DaggerNode;
    const body = daggerNodeDetails(misc, 'Misc')[0].body;
    expect(body.type === 'fields' && body.rows).toContainEqual(['Unconverged', 'Yes']);
  });

  it('returns no sections for a missing node', () => {
    expect(daggerNodeDetails(undefined, '')).toEqual([]);
  });
});

// QA round 1.
describe('confidence and attribute edge cases', () => {
  const triplet = (extra: Record<string, unknown>) =>
    ({ node: 't', label: 'x', hierarchy: 'TRIPLET', ...extra }) as unknown as DaggerNode;

  it('shows a confidence stored as text as a percentage (DEF-T1.5-1)', () => {
    expect(section(daggerNodeDetails(triplet({ confidence: '0.9' }), 'x'), 'Confidence')?.body)
      .toEqual({ type: 'text', text: '90%' });
    expect(section(daggerNodeDetails(triplet({ confidence: ' 1 ' }), 'x'), 'Confidence')?.body)
      .toEqual({ type: 'text', text: '100%' });
  });

  it('shows the scale ends as 0% and 100%', () => {
    expect(section(daggerNodeDetails(triplet({ confidence: 0 }), 'x'), 'Confidence')?.body)
      .toEqual({ type: 'text', text: '0%' });
    expect(section(daggerNodeDetails(triplet({ confidence: 1 }), 'x'), 'Confidence')?.body)
      .toEqual({ type: 'text', text: '100%' });
  });

  it('never shows an attribute row without a name (DEF-T1.5-2)', () => {
    const body = section(daggerNodeDetails(triplet({ attributes: { '': 'orphan', '  ': 'blank', location: 'Irpin' } }), 'x'), 'Attributes')?.body;
    expect(body).toEqual({ type: 'fields', rows: [['Location', 'Irpin']] });
  });
});
