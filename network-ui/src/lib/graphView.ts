// network-ui/src/lib/graphView.ts
//
// How the graph canvas first presents a loaded file.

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

/** A zoom transform: scale `k`, then translate by (`x`, `y`). */
export interface ViewTransform {
  k: number;
  x: number;
  y: number;
}

/** The view a newly loaded file opens on. */
export function initialHierarchyView(isDaggerFile: boolean): HierarchyView {
  void isDaggerFile;
  return { hideAllTriplets: false, hideAllMessages: false };
}

/** The nodes in the order they are drawn. */
export function orderForDrawing<T extends { id: string }>(nodes: T[], kindOf: (id: string) => string | undefined): T[] {
  void kindOf;
  return nodes;
}

/** The box around every node that has a finite position, or null. */
export function nodeBounds(nodes: { x?: number; y?: number }[]): Bounds | null {
  void nodes;
  return null;
}

/** The transform that fits `bounds` inside the canvas. */
export function fitTransform(
  bounds: Bounds | null,
  width: number,
  height: number,
  padding: number,
  scaleExtent: [number, number],
): ViewTransform {
  void bounds; void width; void height; void padding; void scaleExtent;
  return { k: 1, x: 0, y: 0 };
}
