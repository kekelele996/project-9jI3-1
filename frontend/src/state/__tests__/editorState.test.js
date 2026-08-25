import { describe, it, expect } from 'vitest';
import {
  createDocument, ensureSelection, selectFrame, selectLayer,
  resizeDocument, applyToolAt, applyLine,
  addFrame, removeFrame, duplicateFrame,
  addLayer, removeLayer, toggleLayerVisible, renameLayer, mergeDown
} from '../editorState.js';

// 可注入的确定性 ID 生成器
function makeIds() {
  let n = 0;
  return (prefix) => `${prefix}-${++n}`;
}

function selectionValid(doc) {
  const frame = doc.frames[doc.activeFrameIdx];
  return frame && frame.layers.some(l => l.id === doc.activeLayerId);
}

describe('editorState', () => {
  describe('createDocument', () => {
    it('should create a doc with exactly one frame and one layer', () => {
      const doc = createDocument(4, 4);
      expect(doc.width).toBe(4);
      expect(doc.height).toBe(4);
      expect(doc.frames).toHaveLength(1);
      expect(doc.frames[0].layers).toHaveLength(1);
      expect(doc.activeFrameIdx).toBe(0);
      expect(doc.activeLayerId).toBe(doc.frames[0].layers[0].id);
      expect(doc.frames[0].layers[0].pixels).toEqual(new Array(16).fill(null));
    });

    it('should use the injected id generator', () => {
      const doc = createDocument(2, 2, makeIds());
      expect(doc.frames[0].id).toBe('frame-1');
      expect(doc.frames[0].layers[0].id).toBe('layer-2');
      expect(doc.activeLayerId).toBe('layer-2');
    });
  });

  describe('ensureSelection / selectFrame / selectLayer', () => {
    it('should fix out-of-range frame index and unknown layer id', () => {
      const doc = createDocument(2, 2);
      const broken = { ...doc, activeFrameIdx: 9, activeLayerId: 'nope' };
      const fixed = ensureSelection(broken);
      expect(fixed.activeFrameIdx).toBe(0);
      expect(fixed.activeLayerId).toBe(doc.frames[0].layers[0].id);
    });

    it('should return the same reference when selection is already valid', () => {
      const doc = createDocument(2, 2);
      expect(ensureSelection(doc)).toBe(doc);
    });

    it('should clamp selectFrame into range', () => {
      const doc = addFrame(createDocument(2, 2));
      expect(selectFrame(doc, 99).activeFrameIdx).toBe(1);
      expect(selectFrame(doc, -3).activeFrameIdx).toBe(0);
    });

    it('should reset activeLayerId when switching to a frame that lacks it', () => {
      let doc = createDocument(2, 2);
      doc = addFrame(doc);
      const selected = selectFrame(doc, 0);
      expect(selectionValid(selected)).toBe(true);
      expect(selected.activeLayerId).toBe(doc.frames[0].layers[0].id);
    });

    it('should ignore selecting a layer that does not exist in the active frame', () => {
      const doc = createDocument(2, 2);
      expect(selectLayer(doc, 'ghost')).toBe(doc);
    });

    it('should select an existing layer', () => {
      let doc = createDocument(2, 2);
      doc = addLayer(doc);
      const bottom = doc.frames[0].layers[1].id;
      const selected = selectLayer(doc, bottom);
      expect(selected.activeLayerId).toBe(bottom);
    });
  });

  describe('resizeDocument', () => {
    it('should resize every layer of every frame and keep overlapped pixels', () => {
      let doc = createDocument(2, 2);
      doc = applyToolAt(doc, 1, 1, { tool: 'pencil', color: '#ff0000' });
      doc = addFrame(doc);
      const resized = resizeDocument(doc, 3, 3);
      expect(resized.width).toBe(3);
      expect(resized.height).toBe(3);
      for (const frame of resized.frames) {
        for (const layer of frame.layers) {
          expect(layer.pixels).toHaveLength(9);
        }
      }
      // 原 (1,1) 在新宽度 3 下的索引为 4
      expect(resized.frames[0].layers[0].pixels[4]).toBe('#ff0000');
      // 原 doc 不受影响
      expect(doc.frames[0].layers[0].pixels).toHaveLength(4);
    });
  });

  describe('applyToolAt', () => {
    it('should paint a pixel immutably', () => {
      const doc = createDocument(2, 2);
      const before = doc.frames[0].layers[0].pixels;
      const next = applyToolAt(doc, 1, 0, { tool: 'pencil', color: '#00ff00' });
      expect(next).not.toBe(doc);
      expect(next.frames[0]).not.toBe(doc.frames[0]);
      expect(next.frames[0].layers[0].pixels).not.toBe(before);
      expect(next.frames[0].layers[0].pixels[1]).toBe('#00ff00');
      expect(before[1]).toBe(null);
    });

    it('should erase a pixel', () => {
      let doc = createDocument(2, 2);
      doc = applyToolAt(doc, 0, 0, { tool: 'pencil', color: '#00ff00' });
      doc = applyToolAt(doc, 0, 0, { tool: 'eraser' });
      expect(doc.frames[0].layers[0].pixels[0]).toBe(null);
    });

    it('should flood fill with the fill tool', () => {
      let doc = createDocument(2, 2);
      doc = applyToolAt(doc, 0, 0, { tool: 'fill', color: '#0000ff' });
      expect(doc.frames[0].layers[0].pixels).toEqual(new Array(4).fill('#0000ff'));
    });

    it('should not produce an update when out of bounds', () => {
      const doc = createDocument(2, 2);
      expect(applyToolAt(doc, -1, 0, { tool: 'pencil', color: '#fff' })).toBe(doc);
      expect(applyToolAt(doc, 0, 2, { tool: 'pencil', color: '#fff' })).toBe(doc);
    });
  });

  describe('applyLine', () => {
    it('should commit a continuous segment as a single state update', () => {
      const doc = createDocument(4, 4);
      const next = applyLine(doc, 0, 0, 3, 0, { tool: 'pencil', color: '#ff0000' });
      expect(next).not.toBe(doc);
      const pixels = next.frames[0].layers[0].pixels;
      expect(pixels.slice(0, 4)).toEqual(['#ff0000', '#ff0000', '#ff0000', '#ff0000']);
      // 旧 doc 完全不变
      expect(doc.frames[0].layers[0].pixels).toEqual(new Array(16).fill(null));
    });

    it('should erase along the segment', () => {
      let doc = createDocument(4, 4);
      doc = applyLine(doc, 0, 0, 3, 0, { tool: 'pencil', color: '#ff0000' });
      doc = applyLine(doc, 1, 0, 2, 0, { tool: 'eraser' });
      const pixels = doc.frames[0].layers[0].pixels;
      expect(pixels.slice(0, 4)).toEqual(['#ff0000', null, null, '#ff0000']);
    });

    it('should clip points outside the canvas', () => {
      const doc = createDocument(2, 2);
      const next = applyLine(doc, -5, 0, 1, 0, { tool: 'pencil', color: '#ff0000' });
      expect(next.frames[0].layers[0].pixels.slice(0, 2)).toEqual(['#ff0000', '#ff0000']);
    });

    it('should return the same doc when the whole segment is out of bounds', () => {
      const doc = createDocument(2, 2);
      expect(applyLine(doc, -3, -3, -1, -1, { tool: 'pencil', color: '#fff' })).toBe(doc);
    });

    it('should delegate non-line tools to the end point', () => {
      const doc = createDocument(2, 2);
      const next = applyLine(doc, 0, 0, 1, 1, { tool: 'fill', color: '#00ff00' });
      expect(next.frames[0].layers[0].pixels).toEqual(new Array(4).fill('#00ff00'));
    });
  });

  describe('frame operations', () => {
    it('addFrame should insert a copy after the active frame and select it', () => {
      const ids = makeIds();
      let doc = createDocument(2, 2, ids);
      doc = applyToolAt(doc, 0, 0, { tool: 'pencil', color: '#ff0000' });
      const next = addFrame(doc, ids);
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
      expect(selectionValid(next)).toBe(true);
      expect(next.activeLayerId).toBe(next.frames[1].layers[0].id);
      // 深拷贝：内容相同但引用与 id 均不同
      expect(next.frames[1].layers[0].pixels[0]).toBe('#ff0000');
      expect(next.frames[1].layers[0].pixels).not.toBe(next.frames[0].layers[0].pixels);
      expect(next.frames[1].layers[0].id).not.toBe(next.frames[0].layers[0].id);
    });

    it('removeFrame should keep at least one frame', () => {
      const doc = createDocument(2, 2);
      expect(removeFrame(doc, 0)).toBe(doc);
    });

    it('removeFrame should keep the selection valid after removing the active frame', () => {
      let doc = createDocument(2, 2);
      doc = addFrame(doc);
      const removed = removeFrame(doc, 1);
      expect(removed.frames).toHaveLength(1);
      expect(removed.activeFrameIdx).toBe(0);
      expect(selectionValid(removed)).toBe(true);
    });

    it('removeFrame should shift the active index when removing a preceding frame', () => {
      let doc = createDocument(2, 2);
      doc = addFrame(doc);
      doc = addFrame(doc);
      expect(doc.activeFrameIdx).toBe(2);
      const removed = removeFrame(doc, 0);
      expect(removed.activeFrameIdx).toBe(1);
      expect(selectionValid(removed)).toBe(true);
    });

    it('removeFrame should ignore out-of-range index', () => {
      const doc = createDocument(2, 2);
      expect(removeFrame(doc, 5)).toBe(doc);
    });

    it('duplicateFrame should insert after the given index without changing selection', () => {
      let doc = createDocument(2, 2);
      doc = applyToolAt(doc, 0, 0, { tool: 'pencil', color: '#123456' });
      const next = duplicateFrame(doc, 0);
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(0);
      expect(next.activeLayerId).toBe(doc.activeLayerId);
      expect(next.frames[1].layers[0].pixels[0]).toBe('#123456');
      expect(next.frames[1].layers[0].pixels).not.toBe(next.frames[0].layers[0].pixels);
    });
  });

  describe('layer operations', () => {
    it('addLayer should put a named layer on top and select it', () => {
      const ids = makeIds();
      let doc = createDocument(2, 2, ids);
      doc = addLayer(doc, ids);
      const frame = doc.frames[0];
      expect(frame.layers).toHaveLength(2);
      expect(frame.layers[0].name).toBe('图层 2');
      expect(doc.activeLayerId).toBe(frame.layers[0].id);
    });

    it('removeLayer should keep at least one layer per frame', () => {
      const doc = createDocument(2, 2);
      expect(removeLayer(doc, doc.activeLayerId)).toBe(doc);
    });

    it('removeLayer should reselect the top layer when the active layer is removed', () => {
      let doc = createDocument(2, 2);
      doc = addLayer(doc);
      const topId = doc.activeLayerId;
      const next = removeLayer(doc, topId);
      expect(next.frames[0].layers).toHaveLength(1);
      expect(next.activeLayerId).toBe(next.frames[0].layers[0].id);
    });

    it('removeLayer should keep the selection when removing an inactive layer', () => {
      let doc = createDocument(2, 2);
      doc = addLayer(doc);
      const activeId = doc.activeLayerId;
      const bottomId = doc.frames[0].layers[1].id;
      const next = removeLayer(doc, bottomId);
      expect(next.activeLayerId).toBe(activeId);
    });

    it('toggleLayerVisible should flip visibility immutably', () => {
      const doc = createDocument(2, 2);
      const id = doc.activeLayerId;
      const next = toggleLayerVisible(doc, id);
      expect(next.frames[0].layers[0].visible).toBe(false);
      expect(doc.frames[0].layers[0].visible).toBe(true);
    });

    it('renameLayer should rename only the target layer', () => {
      let doc = createDocument(2, 2);
      doc = addLayer(doc);
      const [top, bottom] = doc.frames[0].layers;
      const next = renameLayer(doc, bottom.id, '背景');
      expect(next.frames[0].layers[1].name).toBe('背景');
      expect(next.frames[0].layers[0]).toBe(top);
    });

    it('mergeDown should merge into the layer below and remove the upper one', () => {
      let doc = createDocument(2, 2);
      doc = applyToolAt(doc, 0, 0, { tool: 'pencil', color: '#111111' });
      doc = addLayer(doc);
      doc = applyToolAt(doc, 1, 0, { tool: 'pencil', color: '#222222' });
      const topId = doc.activeLayerId;
      const next = mergeDown(doc, topId);
      expect(next.frames[0].layers).toHaveLength(1);
      const merged = next.frames[0].layers[0];
      expect(merged.pixels[0]).toBe('#111111');
      expect(merged.pixels[1]).toBe('#222222');
      expect(selectionValid(next)).toBe(true);
      expect(next.activeLayerId).toBe(merged.id);
    });

    it('mergeDown should be a no-op for the bottom layer', () => {
      const doc = createDocument(2, 2);
      expect(mergeDown(doc, doc.activeLayerId)).toBe(doc);
    });
  });

  describe('invariants hold across an operation sequence', () => {
    it('should keep selection valid and frame/layer minimums after mixed operations', () => {
      const ids = makeIds();
      let doc = createDocument(3, 3, ids);
      doc = addFrame(doc, ids);
      doc = addLayer(doc, ids);
      doc = applyLine(doc, 0, 0, 2, 2, { tool: 'pencil', color: '#ff0000' });
      doc = duplicateFrame(doc, 0, ids);
      doc = removeFrame(doc, 0);
      doc = removeLayer(doc, doc.activeLayerId);
      doc = mergeDown(doc, doc.frames[doc.activeFrameIdx].layers[0].id);
      doc = resizeDocument(doc, 4, 4);
      expect(doc.frames.length).toBeGreaterThanOrEqual(1);
      for (const frame of doc.frames) {
        expect(frame.layers.length).toBeGreaterThanOrEqual(1);
      }
      expect(selectionValid(doc)).toBe(true);
    });
  });
});
