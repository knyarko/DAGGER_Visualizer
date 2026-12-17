// network-ui/src/lib/graphView.ts
//
// How the graph canvas first presents a loaded file.
//
// A DAGGER Graph_Viz used to open with every tier expanded and every node
// labelled: 3,723 nodes for the Ukraine file, with the category hexagons drawn
// on top of the triplets and the layout spilling past the canvas edge. The
// first screen was a tangle nobody could read. The helpers here give it a
// readable start:
//
//   1. open on the category skeleton (Triplets and Messages hidden), which is
//      the way into the data the pipeline's README recommends;
//   2. draw category nodes first, so they sit BENEATH messages and triplets
//      instead of covering them;
//   3. once the first layout settles, fit every node inside the canvas.
//
// Everything here is pure, so DirectedGraph and DataExplorer only wire it up.

/** Which tiers of a DAGGER hierarchy start hidden. */
export interface HierarchyView {
  hideAllTriplets: boolean;
  hideAllMessages: boolean;
}

/** Axis-aligned box around the positioned nodes, in layout coordinates. */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** A zoom transform: scale `k`, then translate by (`x`, `y`). Matches the
 *  fields of a d3 ZoomTransform, so it maps to `d3.zoomIdentity.translate(x, y).scale(k)`. */
export interface ViewTransform {
  k: number;
  x: number;
  y: number;
}

/**
 * The view a newly loaded file opens on. A DAGGER file starts on its category
 * skeleton, from which a viewer expands categories and messages by
 * double-clicking. Any other file has no hierarchy to collapse, so it opens
 * with everything shown, exactly as before.
 */
export function initialHierarchyView(isDaggerFile: boolean): HierarchyView {
  return { hideAllTriplets: isDaggerFile, hideAllMessages: isDaggerFile };
}

/**
 * The nodes in the order they are drawn. SVG paints later elements over
 * earlier ones, so category nodes come first and therefore sit beneath
 * messages and triplets. The order within each group is kept as given.
 *
 * @param nodes - The nodes to draw. Not modified.
 * @param kindOf - The node's kind (`'category'`, `'cluster'`, `'triplet'`), or
 *   undefined when it has none.
 * @returns A new array.
 */
export function orderForDrawing<T extends { id: string }>(nodes: T[], kindOf: (id: string) => string | undefined): T[] {
  const categories: T[] = [];
  const rest: T[] = [];
  for (const node of nodes) {
    (kindOf(node.id) === 'category' ? categories : rest).push(node);
  }
  return [...categories, ...rest];
}

/**
 * The box around every node that has a finite position. Nodes the layout has
 * not placed yet (missing or NaN coordinates) are ignored.
 *
 * @returns The bounds, or null when no node has a position.
 */
export function nodeBounds(nodes: { x?: number; y?: number }[]): Bounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of nodes) {
    if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

/**
 * The transform that fits `bounds` inside a `width` × `height` canvas, leaving
 * `padding` pixels on every side, centred, with the scale clamped to the
 * canvas's zoom extent.
 *
 * @returns The identity transform when there is nothing sensible to fit: no
 *   bounds, bounds that are a single point, a canvas with no room inside its
 *   padding, or any input that is NaN or infinite.
 *
 * @example
 *   fitTransform({ minX: 0, minY: 0, maxX: 200, maxY: 100 }, 440, 240, 20, [0.1, 8])
 *   // → { k: 2, x: 20, y: 20 }
 */
export function fitTransform(
  bounds: Bounds | null,
  width: number,
  height: number,
  padding: number,
  scaleExtent: [number, number],
): ViewTransform {
  const identity = { k: 1, x: 0, y: 0 };
  if (!bounds) return identity;
  const inputs = [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, width, height, padding];
  if (!inputs.every(Number.isFinite)) return identity;
  const boundsWidth = bounds.maxX - bounds.minX;
  const boundsHeight = bounds.maxY - bounds.minY;
  const roomWidth = width - 2 * padding;
  const roomHeight = height - 2 * padding;
  if (boundsWidth <= 0 && boundsHeight <= 0) return identity;
  if (roomWidth <= 0 || roomHeight <= 0) return identity;

  // A flat box (all nodes on one line) only constrains the other axis.
  const scaleX = boundsWidth > 0 ? roomWidth / boundsWidth : Infinity;
  const scaleY = boundsHeight > 0 ? roomHeight / boundsHeight : Infinity;
  const [minScale, maxScale] = scaleExtent;
  const k = Math.min(maxScale, Math.max(minScale, Math.min(scaleX, scaleY)));

  const centreX = (bounds.minX + bounds.maxX) / 2;
  const centreY = (bounds.minY + bounds.maxY) / 2;
  return { k, x: width / 2 - centreX * k, y: height / 2 - centreY * k };
}
