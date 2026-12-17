import { describe, expect, it } from 'vitest';
import { fitTransform, initialHierarchyView, nodeBounds, orderForDrawing } from './graphView';

describe('initialHierarchyView', () => {
  it('opens a DAGGER file on the category skeleton', () => {
    expect(initialHierarchyView(true)).toEqual({ hideAllTriplets: true, hideAllMessages: true });
  });

  it('opens any other file with everything shown, as before', () => {
    expect(initialHierarchyView(false)).toEqual({ hideAllTriplets: false, hideAllMessages: false });
  });
});

describe('orderForDrawing', () => {
  const kinds = new Map([
    ['t1', 'triplet'], ['c1', 'category'], ['m1', 'cluster'], ['c2', 'category'], ['t2', 'triplet'],
  ]);
  const nodes = ['t1', 'c1', 'm1', 'c2', 't2', 'x'].map(id => ({ id }));

  it('puts category nodes first so they are drawn beneath the rest', () => {
    const ids = orderForDrawing(nodes, id => kinds.get(id)).map(n => n.id);
    expect(ids.slice(0, 2)).toEqual(['c1', 'c2']);
  });

  it('keeps the original order within each group', () => {
    const ids = orderForDrawing(nodes, id => kinds.get(id)).map(n => n.id);
    expect(ids).toEqual(['c1', 'c2', 't1', 'm1', 't2', 'x']);
  });

  it('returns a new array and leaves the input untouched', () => {
    const before = nodes.map(n => n.id);
    const out = orderForDrawing(nodes, id => kinds.get(id));
    expect(out).not.toBe(nodes);
    expect(nodes.map(n => n.id)).toEqual(before);
  });
});

describe('nodeBounds', () => {
  it('spans every positioned node', () => {
    expect(nodeBounds([{ x: -10, y: 5 }, { x: 30, y: -20 }, { x: 0, y: 40 }]))
      .toEqual({ minX: -10, minY: -20, maxX: 30, maxY: 40 });
  });

  it('ignores nodes without a finite position', () => {
    expect(nodeBounds([{ x: 1, y: 2 }, { x: undefined, y: 3 }, { x: NaN, y: 0 }, {}]))
      .toEqual({ minX: 1, minY: 2, maxX: 1, maxY: 2 });
  });

  it('returns null when no node has a position', () => {
    expect(nodeBounds([])).toBeNull();
    expect(nodeBounds([{}])).toBeNull();
  });
});

describe('fitTransform', () => {
  const EXTENT: [number, number] = [0.1, 8];

  it('scales the bounds to fill the canvas inside the padding', () => {
    // 200 wide x 100 tall into 440 x 240 with 20px padding → 400 x 200 room → k = 2
    const t = fitTransform({ minX: 0, minY: 0, maxX: 200, maxY: 100 }, 440, 240, 20, EXTENT);
    expect(t.k).toBeCloseTo(2);
  });

  it('centres the bounds in the canvas', () => {
    const b = { minX: 100, minY: 50, maxX: 300, maxY: 150 };
    const t = fitTransform(b, 440, 240, 20, EXTENT);
    const centreX = ((b.minX + b.maxX) / 2) * t.k + t.x;
    const centreY = ((b.minY + b.maxY) / 2) * t.k + t.y;
    expect(centreX).toBeCloseTo(220);
    expect(centreY).toBeCloseTo(120);
  });

  it('is limited by the tighter dimension', () => {
    // very wide bounds: width decides
    const t = fitTransform({ minX: 0, minY: 0, maxX: 1000, maxY: 10 }, 520, 520, 10, EXTENT);
    expect(t.k).toBeCloseTo(0.5);
  });

  it('clamps the scale to the zoom extent', () => {
    expect(fitTransform({ minX: 0, minY: 0, maxX: 1, maxY: 1 }, 800, 600, 20, EXTENT).k).toBe(8);
    expect(fitTransform({ minX: 0, minY: 0, maxX: 1e6, maxY: 1e6 }, 800, 600, 20, EXTENT).k).toBe(0.1);
  });

  it('returns the identity for missing or single-point bounds, or a canvas with no size', () => {
    const identity = { k: 1, x: 0, y: 0 };
    expect(fitTransform(null, 800, 600, 20, EXTENT)).toEqual(identity);
    expect(fitTransform({ minX: 5, minY: 5, maxX: 5, maxY: 5 }, 800, 600, 20, EXTENT)).toEqual(identity);
    expect(fitTransform({ minX: 0, minY: 0, maxX: 10, maxY: 10 }, 0, 0, 20, EXTENT)).toEqual(identity);
  });
});

// QA round 1 (DEF-T1.6-3).
describe('fitTransform with non-finite input', () => {
  const EXTENT: [number, number] = [0.1, 8];
  const identity = { k: 1, x: 0, y: 0 };

  it('returns the identity when any bound is NaN or infinite', () => {
    expect(fitTransform({ minX: NaN, minY: 0, maxX: 10, maxY: 10 }, 800, 600, 20, EXTENT)).toEqual(identity);
    expect(fitTransform({ minX: 0, minY: 0, maxX: Infinity, maxY: 10 }, 800, 600, 20, EXTENT)).toEqual(identity);
  });

  it('returns the identity when the canvas size or padding is not finite', () => {
    const b = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(fitTransform(b, NaN, 600, 20, EXTENT)).toEqual(identity);
    expect(fitTransform(b, 800, Infinity, 20, EXTENT)).toEqual(identity);
    expect(fitTransform(b, 800, 600, NaN, EXTENT)).toEqual(identity);
  });
});
