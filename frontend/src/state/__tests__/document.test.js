import { describe, it, expect } from 'vitest';
import {
  createDocument,
  createSequentialIdGenerator,
  getActiveFrame,
  getActiveLayer,
  normalizeSelection,
  resizeDocument,
  applyPixel,
  paintStroke,
  addFrame,
  removeFrame,
  duplicateFrame,
  selectFrame,
  addLayer,
  removeLayer,
  toggleLayerVisible,
  renameLayer,
  mergeLayerDown,
  selectLayer
} from '../document.js';
import { bresenhamPoints } from '../../utils/drawLine.js';
import { TOOL_PENCIL, TOOL_ERASER, TOOL_FILL } from '../../constants/index.js';

const RED = '#ff0000';
const BLUE = '#0000ff';

function snapshot(doc) {
  return JSON.stringify(doc);
}

function expectValidDocument(doc) {
  expect(doc.frames.length).toBeGreaterThanOrEqual(1);
  for (const frame of doc.frames) {
    expect(frame.layers.length).toBeGreaterThanOrEqual(1);
    const ids = frame.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const layer of frame.layers) {
      expect(layer.pixels).toHaveLength(doc.width * doc.height);
    }
  }
  expect(doc.activeFrameIdx).toBeGreaterThanOrEqual(0);
  expect(doc.activeFrameIdx).toBeLessThan(doc.frames.length);
  const activeFrame = doc.frames[doc.activeFrameIdx];
  expect(activeFrame.layers.some((l) => l.id === doc.activeLayerId)).toBe(true);
}

describe('document.js state module', () => {
  describe('createDocument', () => {
    it('should start with exactly one frame containing one layer and valid selection', () => {
      const doc = createDocument(8, 8, createSequentialIdGenerator());
      expect(doc.frames).toHaveLength(1);
      expect(doc.frames[0].layers).toHaveLength(1);
      expect(doc.activeFrameIdx).toBe(0);
      expect(doc.activeLayerId).toBe(doc.frames[0].layers[0].id);
      expectValidDocument(doc);
    });

    it('should support injected deterministic ID generator', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      expect(doc.frames[0].layers[0].id).toBe('layer_0');
      expect(doc.frames[0].id).toBe('frame_1');
      expect(doc.activeLayerId).toBe('layer_0');
    });
  });

  describe('structural invariants', () => {
    it('should never remove the last frame', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      const next = removeFrame(doc, 0);
      expect(next).toBe(doc);
      expect(next.frames).toHaveLength(1);
      expectValidDocument(next);
    });

    it('should ignore removeFrame with out-of-range index', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addFrame(doc);
      const before = snapshot(doc);
      expect(removeFrame(doc, 99)).toBe(doc);
      expect(removeFrame(doc, -1)).toBe(doc);
      expect(snapshot(doc)).toBe(before);
    });

    it('should never remove the last layer of a frame', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      const onlyLayerId = doc.frames[0].layers[0].id;
      const next = removeLayer(doc, onlyLayerId);
      expect(next).toBe(doc);
      expect(next.frames[0].layers).toHaveLength(1);
      expectValidDocument(next);
    });

    it('should keep selection valid after every operation', () => {
      const idGen = createSequentialIdGenerator();
      let doc = createDocument(4, 4, idGen);
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: RED });
      doc = addFrame(doc);
      doc = addLayer(doc);
      doc = addLayer(doc);
      doc = resizeDocument(doc, 6, 6);
      doc = duplicateFrame(doc, 0);
      doc = removeFrame(doc, 0);
      doc = paintStroke(doc, 0, 0, 3, 3, { tool: TOOL_PENCIL, color: BLUE });
      doc = mergeLayerDown(doc, doc.activeLayerId);
      doc = removeLayer(doc, doc.activeLayerId);
      expectValidDocument(doc);
    });
  });

  describe('selection normalization', () => {
    it('should clamp out-of-range frame selection', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addFrame(doc);
      doc = addFrame(doc);
      expect(selectFrame(doc, 99).activeFrameIdx).toBe(2);
      expect(selectFrame(doc, -5).activeFrameIdx).toBe(0);
    });

    it('should fall back to first layer when selecting an unknown layer', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      const next = selectLayer(doc, 'does-not-exist');
      expect(next.activeLayerId).toBe(doc.frames[0].layers[0].id);
    });

    it('should repair invalid frame/layer selection via normalizeSelection', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      const broken = { ...doc, activeFrameIdx: 7, activeLayerId: 'ghost' };
      const fixed = normalizeSelection(broken);
      expect(fixed.activeFrameIdx).toBe(0);
      expect(fixed.activeLayerId).toBe(doc.frames[0].layers[0].id);
    });

    it('should move active frame selection when removing frames at or before it', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addFrame(doc);
      doc = addFrame(doc);
      expect(doc.activeFrameIdx).toBe(2);

      const removedBefore = removeFrame(doc, 0);
      expect(removedBefore.activeFrameIdx).toBe(1);
      expectValidDocument(removedBefore);

      const removedAfter = removeFrame(selectFrame(doc, 0), 2);
      expect(removedAfter.activeFrameIdx).toBe(0);
      expectValidDocument(removedAfter);

      const removedActiveLast = removeFrame(doc, 2);
      expect(removedActiveLast.activeFrameIdx).toBe(1);
      expectValidDocument(removedActiveLast);
    });

    it('should select first remaining layer when the active layer is removed', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addLayer(doc);
      doc = addLayer(doc);
      const activeId = doc.activeLayerId;
      const next = removeLayer(doc, activeId);
      expect(next.activeLayerId).toBe(next.frames[0].layers[0].id);
      expect(next.activeLayerId).not.toBe(activeId);
      expectValidDocument(next);
    });

    it('should keep selection when removing a non-active layer', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addLayer(doc);
      const activeId = doc.activeLayerId;
      const otherId = doc.frames[0].layers.find((l) => l.id !== activeId).id;
      const next = removeLayer(doc, otherId);
      expect(next.activeLayerId).toBe(activeId);
    });

    it('should select the merged layer when merging the active layer down', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addLayer(doc);
      const topId = doc.activeLayerId;
      const before = doc.frames[0].layers;
      const merged = mergeLayerDown(doc, topId);
      expect(merged.frames[0].layers).toHaveLength(before.length - 1);
      expect(merged.activeLayerId).toBe(merged.frames[0].layers[0].id);
      expectValidDocument(merged);
    });
  });

  describe('immutability', () => {
    it('should not mutate the previous document on applyPixel', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      const before = snapshot(doc);
      const pixelsBefore = doc.frames[0].layers[0].pixels.slice();
      applyPixel(doc, 1, 1, { tool: TOOL_PENCIL, color: RED });
      expect(snapshot(doc)).toBe(before);
      expect(doc.frames[0].layers[0].pixels).toEqual(pixelsBefore);
    });

    it('should return the same reference for no-op transitions', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      expect(applyPixel(doc, -1, 0, { tool: TOOL_PENCIL, color: RED })).toBe(doc);
      expect(applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: null })).toBe(doc);
      expect(applyPixel(doc, 0, 0, { tool: TOOL_ERASER, color: null })).toBe(doc);
      expect(applyPixel(doc, 0, 0, { tool: TOOL_FILL, color: null })).toBe(doc);
      expect(paintStroke(doc, 0, 0, 0, 0, { tool: TOOL_ERASER, color: null })).toBe(doc);
      expect(removeFrame(doc, 0)).toBe(doc);
      expect(removeLayer(doc, doc.activeLayerId)).toBe(doc);
      expect(mergeLayerDown(doc, doc.activeLayerId)).toBe(doc);
      expect(duplicateFrame(doc, 42)).toBe(doc);
    });

    it('should not share pixel arrays between source and copied frames', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: RED });
      const next = addFrame(doc);
      const sourcePixels = doc.frames[0].layers[0].pixels;
      const copiedPixels = next.frames[1].layers[0].pixels;
      expect(copiedPixels).not.toBe(sourcePixels);
      expect(copiedPixels).toEqual(sourcePixels);
      copiedPixels[0] = BLUE;
      expect(sourcePixels[0]).toBe(RED);
    });
  });

  describe('drawing', () => {
    it('should paint a single pixel with the pencil tool', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 2, 1, { tool: TOOL_PENCIL, color: RED });
      const layer = getActiveLayer(doc);
      expect(layer.pixels[1 * 4 + 2]).toBe(RED);
      expectValidDocument(doc);
    });

    it('should erase a painted pixel', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 2, 1, { tool: TOOL_PENCIL, color: RED });
      doc = applyPixel(doc, 2, 1, { tool: TOOL_ERASER });
      expect(getActiveLayer(doc).pixels[1 * 4 + 2]).toBe(null);
    });

    it('should fill the whole empty layer with the fill tool', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 0, 0, { tool: TOOL_FILL, color: BLUE });
      expect(getActiveLayer(doc).pixels.every((p) => p === BLUE)).toBe(true);
    });

    it('should ignore drawing outside the canvas bounds', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      expect(applyPixel(doc, 4, 0, { tool: TOOL_PENCIL, color: RED })).toBe(doc);
      expect(applyPixel(doc, 0, 4, { tool: TOOL_PENCIL, color: RED })).toBe(doc);
    });

    it('should commit a continuous line segment as a single state transition', () => {
      let doc = createDocument(8, 8, createSequentialIdGenerator());
      let commits = 0;
      const commit = (fn) => {
        commits += 1;
        doc = fn(doc);
      };
      commit((d) => paintStroke(d, 0, 0, 5, 0, { tool: TOOL_PENCIL, color: RED }));
      expect(commits).toBe(1);
      const layer = getActiveLayer(doc);
      for (let x = 0; x <= 5; x++) {
        expect(layer.pixels[x]).toBe(RED);
      }
    });

    it('should paint the same pixels as applying every Bresenham point individually', () => {
      const idGenA = createSequentialIdGenerator();
      const idGenB = createSequentialIdGenerator();
      let strokeDoc = createDocument(8, 8, idGenA);
      let pointDoc = createDocument(8, 8, idGenB);
      strokeDoc = paintStroke(strokeDoc, 1, 1, 6, 4, { tool: TOOL_PENCIL, color: RED });
      for (const [x, y] of bresenhamPoints(1, 1, 6, 4)) {
        pointDoc = applyPixel(pointDoc, x, y, { tool: TOOL_PENCIL, color: RED });
      }
      expect(getActiveLayer(strokeDoc).pixels).toEqual(getActiveLayer(pointDoc).pixels);
    });

    it('should erase along a whole stroke in one transition', () => {
      let doc = createDocument(8, 8, createSequentialIdGenerator());
      doc = paintStroke(doc, 0, 0, 5, 0, { tool: TOOL_PENCIL, color: RED });
      doc = paintStroke(doc, 1, 0, 3, 0, { tool: TOOL_ERASER });
      const pixels = getActiveLayer(doc).pixels;
      expect(pixels[0]).toBe(RED);
      expect(pixels[1]).toBe(null);
      expect(pixels[2]).toBe(null);
      expect(pixels[3]).toBe(null);
      expect(pixels[4]).toBe(RED);
      expect(pixels[5]).toBe(RED);
    });

    it('should fall back to a single dot for non-pencil tools on stroke', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = paintStroke(doc, 0, 0, 3, 3, { tool: TOOL_FILL, color: BLUE });
      expect(getActiveLayer(doc).pixels.every((p) => p === BLUE)).toBe(true);
    });
  });

  describe('resize', () => {
    it('should update dimensions and remap pixels for every frame and layer', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 1, 1, { tool: TOOL_PENCIL, color: RED });
      doc = addFrame(doc);
      doc = resizeDocument(doc, 6, 6);
      expect(doc.width).toBe(6);
      expect(doc.height).toBe(6);
      expectValidDocument(doc);
      expect(getActiveLayer(doc).pixels[1 * 6 + 1]).toBe(RED);
      for (const frame of doc.frames) {
        for (const layer of frame.layers) {
          expect(layer.pixels).toHaveLength(36);
        }
      }
    });

    it('should use the current document dimensions when chained (no stale size)', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = resizeDocument(doc, 8, 8);
      doc = applyPixel(doc, 7, 7, { tool: TOOL_PENCIL, color: RED });
      doc = resizeDocument(doc, 4, 4);
      expect(doc.width).toBe(4);
      expect(getActiveLayer(doc).pixels).toHaveLength(16);
      expectValidDocument(doc);
    });
  });

  describe('frame operations', () => {
    it('should duplicate the active frame content and select the new frame', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: RED });
      const next = addFrame(doc);
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
      expect(next.frames[1].layers[0].pixels[0]).toBe(RED);
      expect(next.frames[1].id).not.toBe(doc.frames[0].id);
      expect(next.frames[1].layers[0].id).not.toBe(doc.frames[0].layers[0].id);
      expectValidDocument(next);
    });

    it('should duplicate a specific frame next to it while keeping selection valid', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: RED });
      doc = addFrame(doc);
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: BLUE });
      const activeBefore = doc.activeFrameIdx;
      const next = duplicateFrame(doc, 0);
      expect(next.frames).toHaveLength(3);
      expect(next.frames[1].layers[0].pixels[0]).toBe(RED);
      expect(next.frames[2].layers[0].pixels[0]).toBe(BLUE);
      expect(next.activeFrameIdx).toBe(activeBefore);
      expectValidDocument(next);
    });
  });

  describe('layer operations', () => {
    it('should prepend a new layer, select it, and name it by order', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      doc = addLayer(doc);
      expect(doc.frames[0].layers).toHaveLength(2);
      expect(doc.activeLayerId).toBe(doc.frames[0].layers[0].id);
      expect(doc.frames[0].layers[0].name).toBe('图层 2');
      doc = addLayer(doc);
      expect(doc.frames[0].layers[0].name).toBe('图层 3');
      expectValidDocument(doc);
    });

    it('should toggle visibility and rename layers immutably', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      const layerId = doc.activeLayerId;
      doc = toggleLayerVisible(doc, layerId);
      expect(getActiveLayer(doc).visible).toBe(false);
      doc = toggleLayerVisible(doc, layerId);
      expect(getActiveLayer(doc).visible).toBe(true);
      doc = renameLayer(doc, layerId, '背景');
      expect(getActiveLayer(doc).name).toBe('背景');
    });

    it('should merge upper layer pixels into the layer below', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      const bottomId = doc.frames[0].layers[0].id;
      doc = applyPixel(doc, 0, 0, { tool: TOOL_PENCIL, color: BLUE });
      doc = addLayer(doc);
      doc = applyPixel(doc, 1, 0, { tool: TOOL_PENCIL, color: RED });
      doc = mergeLayerDown(doc, doc.activeLayerId);
      expect(doc.frames[0].layers).toHaveLength(1);
      const merged = doc.frames[0].layers[0];
      expect(merged.id).toBe(bottomId);
      expect(merged.pixels[0]).toBe(BLUE);
      expect(merged.pixels[1]).toBe(RED);
      expectValidDocument(doc);
    });

    it('should not merge the bottom layer', () => {
      const doc = createDocument(4, 4, createSequentialIdGenerator());
      expect(mergeLayerDown(doc, doc.activeLayerId)).toBe(doc);
    });
  });

  describe('selectors', () => {
    it('should resolve active frame and layer', () => {
      let doc = createDocument(4, 4, createSequentialIdGenerator());
      expect(getActiveFrame(doc)).toBe(doc.frames[0]);
      expect(getActiveLayer(doc)).toBe(doc.frames[0].layers[0]);
      doc = addFrame(doc);
      expect(getActiveFrame(doc)).toBe(doc.frames[1]);
    });
  });
});
