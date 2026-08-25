import { describe, it, expect } from 'vitest';
import {
  ActionTypes,
  createEditorReducer,
  createInitialState,
  createLayer,
  createFrame,
  getActiveFrame,
  getActiveLayer,
  clampFps,
  defaultIdGenerator
} from '../editorState.js';
import { TOOL_PENCIL, TOOL_ERASER, TOOL_FILL, MIN_FPS, MAX_FPS, DEFAULT_FPS } from '../../constants/index.js';

function createCounterIdGenerator() {
  const counts = {};
  return (prefix = 'id') => {
    counts[prefix] = (counts[prefix] || 0) + 1;
    return `${prefix}_${counts[prefix]}`;
  };
}

function setup(w = 4, h = 4) {
  const idGen = createCounterIdGenerator();
  const reducer = createEditorReducer(idGen);
  const state = createInitialState(w, h, idGen);
  return { idGen, reducer, state, w, h };
}

function reduce(reducer, state, actions) {
  return actions.reduce(reducer, state);
}

describe('editorState', () => {
  describe('createInitialState', () => {
    it('starts with exactly one frame and one layer', () => {
      const { state } = setup();
      expect(state.frames).toHaveLength(1);
      expect(state.frames[0].layers).toHaveLength(1);
    });

    it('selects the first frame and first layer', () => {
      const { state } = setup();
      expect(state.activeFrameIdx).toBe(0);
      expect(state.activeLayerId).toBe(state.frames[0].layers[0].id);
    });

    it('uses injected id generator for frame and layer ids', () => {
      const idGen = createCounterIdGenerator();
      const state = createInitialState(4, 4, idGen);
      expect(state.frames[0].id).toBe('frame_1');
      expect(state.frames[0].layers[0].id).toBe('layer_1');
    });

    it('initializes tool, color and fps to defaults', () => {
      const { state } = setup();
      expect(state.currentTool).toBe(TOOL_PENCIL);
      expect(state.currentColor).toBe(state.palette[0]);
      expect(state.fps).toBe(DEFAULT_FPS);
    });
  });

  describe('createLayer / createFrame factories', () => {
    it('createLayer produces a visible layer with blank pixels', () => {
      const idGen = createCounterIdGenerator();
      const layer = createLayer(idGen, 3, 5, '自定义');
      expect(layer.id).toBe('layer_1');
      expect(layer.name).toBe('自定义');
      expect(layer.visible).toBe(true);
      expect(layer.pixels).toHaveLength(15);
      expect(layer.pixels.every((p) => p === null)).toBe(true);
    });

    it('createFrame wraps a single default layer', () => {
      const idGen = createCounterIdGenerator();
      const frame = createFrame(idGen, 4, 4);
      expect(frame.id).toBe('frame_1');
      expect(frame.layers).toHaveLength(1);
    });
  });

  describe('invariants', () => {
    it('never allows removing the last frame', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.REMOVE_FRAME, idx: 0 });
      expect(next.frames).toHaveLength(1);
      expect(next).toBe(state);
    });

    it('never allows removing the last layer of a frame', () => {
      const { reducer, state } = setup();
      const layerId = state.frames[0].layers[0].id;
      const next = reducer(state, { type: ActionTypes.REMOVE_LAYER, layerId });
      expect(next.frames[0].layers).toHaveLength(1);
    });

    it('clamps activeFrameIdx when removing the active frame', () => {
      const { reducer, state } = setup(4, 4);
      let next = reduce(reducer, state, [
        { type: ActionTypes.ADD_FRAME },
        { type: ActionTypes.ADD_FRAME }
      ]);
      expect(next.frames).toHaveLength(3);
      expect(next.activeFrameIdx).toBe(2);
      next = reducer(next, { type: ActionTypes.REMOVE_FRAME, idx: 2 });
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
    });

    it('decrements activeFrameIdx when a frame before it is removed', () => {
      const { reducer, state } = setup();
      let next = reduce(reducer, state, [
        { type: ActionTypes.ADD_FRAME },
        { type: ActionTypes.ADD_FRAME },
        { type: ActionTypes.SELECT_FRAME, idx: 2 }
      ]);
      next = reducer(next, { type: ActionTypes.REMOVE_FRAME, idx: 0 });
      expect(next.activeFrameIdx).toBe(1);
    });

    it('resets activeLayerId to first layer when active layer is removed', () => {
      const { reducer, state } = setup();
      let next = reducer(state, { type: ActionTypes.ADD_LAYER });
      const topLayerId = next.frames[0].layers[0].id;
      const bottomLayerId = next.frames[0].layers[1].id;
      expect(next.activeLayerId).toBe(topLayerId);
      next = reducer(next, { type: ActionTypes.REMOVE_LAYER, layerId: topLayerId });
      expect(next.activeLayerId).toBe(bottomLayerId);
    });

    it('keeps activeLayerId valid after switching frames (normalize)', () => {
      const { reducer, state } = setup();
      let next = reducer(state, { type: ActionTypes.ADD_LAYER });
      const secondLayerId = next.frames[0].layers[1].id;
      next = reducer(next, { type: ActionTypes.SELECT_LAYER, layerId: secondLayerId });
      next = reducer(next, { type: ActionTypes.ADD_FRAME });
      expect(next.frames[next.activeFrameIdx].layers.some((l) => l.id === secondLayerId)).toBe(false);
      expect(next.activeLayerId).toBe(next.frames[next.activeFrameIdx].layers[0].id);
    });

    it('normalizeSelection falls back when an out-of-range layer is selected', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.SELECT_LAYER, layerId: 'does-not-exist' });
      expect(next.activeLayerId).toBe(state.frames[0].layers[0].id);
    });

    it('normalizeSelection clamps an out-of-range frame index', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.SELECT_FRAME, idx: 99 });
      expect(next.activeFrameIdx).toBe(0);
    });
  });

  describe('frames', () => {
    it('addFrame inserts after the active frame and selects it', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.ADD_FRAME });
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
      expect(next.frames[1].layers).toHaveLength(1);
    });

    it('addFrame deep-copies layer pixels (independent mutation)', () => {
      const { reducer, state } = setup();
      const painted = reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 });
      const next = reducer(painted, { type: ActionTypes.ADD_FRAME });
      const srcPixel = painted.frames[0].layers[0].pixels[0];
      const copyPixel = next.frames[1].layers[0].pixels[0];
      expect(copyPixel).toBe(srcPixel);
      next.frames[1].layers[0].pixels[0] = '#changed';
      expect(painted.frames[0].layers[0].pixels[0]).toBe(srcPixel);
    });

    it('duplicateFrame inserts a copy after the source without changing selection', () => {
      const { reducer, state } = setup();
      const withSecond = reducer(state, { type: ActionTypes.ADD_FRAME });
      const prevIdx = withSecond.activeFrameIdx;
      const next = reducer(withSecond, { type: ActionTypes.DUPLICATE_FRAME, idx: 0 });
      expect(next.frames).toHaveLength(3);
      expect(next.frames[1].id).not.toBe(next.frames[0].id);
      expect(next.activeFrameIdx).toBe(prevIdx);
    });

    it('duplicateFrame produces independent pixel arrays', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.DUPLICATE_FRAME, idx: 0 });
      expect(next.frames[0].layers[0].pixels).not.toBe(next.frames[1].layers[0].pixels);
      expect(next.frames[0].layers[0].pixels).toEqual(next.frames[1].layers[0].pixels);
    });
  });

  describe('layers', () => {
    it('addLayer prepends a new named layer and selects it', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.ADD_LAYER });
      expect(next.frames[0].layers).toHaveLength(2);
      expect(next.frames[0].layers[0].name).toBe('图层 2');
      expect(next.activeLayerId).toBe(next.frames[0].layers[0].id);
    });

    it('toggleLayerVisible flips visibility without mutating source', () => {
      const { reducer, state } = setup();
      const layerId = state.frames[0].layers[0].id;
      const next = reducer(state, { type: ActionTypes.TOGGLE_LAYER_VISIBLE, layerId });
      expect(next.frames[0].layers[0].visible).toBe(false);
      expect(state.frames[0].layers[0].visible).toBe(true);
    });

    it('renameLayer updates only the target layer name', () => {
      const { reducer, state } = setup();
      const layerId = state.frames[0].layers[0].id;
      const next = reducer(state, { type: ActionTypes.RENAME_LAYER, layerId, name: '线稿' });
      expect(next.frames[0].layers[0].name).toBe('线稿');
    });

    it('mergeDown combines upper pixels into the layer below and removes upper', () => {
      const { reducer, state } = setup();
      let next = reducer(state, { type: ActionTypes.ADD_LAYER });
      const upperId = next.frames[0].layers[0].id;
      next = reducer(next, { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 });
      next = reducer(next, { type: ActionTypes.SELECT_LAYER, layerId: upperId });
      next = reducer(next, { type: ActionTypes.MERGE_LAYER_DOWN, layerId: upperId });
      expect(next.frames[0].layers).toHaveLength(1);
      expect(next.frames[0].layers[0].pixels[0]).toBe(state.currentColor);
    });

    it('mergeDown is a no-op for the bottom layer', () => {
      const { reducer, state } = setup();
      const bottomId = state.frames[0].layers[0].id;
      const next = reducer(state, { type: ActionTypes.MERGE_LAYER_DOWN, layerId: bottomId });
      expect(next.frames[0].layers).toHaveLength(1);
      expect(next).toBe(state);
    });

    it('mergeDown selects the layer below when the active (upper) layer is merged', () => {
      const { reducer, state } = setup();
      let next = reduce(reducer, state, [
        { type: ActionTypes.ADD_LAYER },
        { type: ActionTypes.ADD_LAYER }
      ]);
      const layers = next.frames[0].layers;
      const topId = layers[0].id;
      const middleId = layers[1].id;
      next = reducer(next, { type: ActionTypes.SELECT_LAYER, layerId: topId });
      next = reducer(next, { type: ActionTypes.MERGE_LAYER_DOWN, layerId: topId });
      expect(next.frames[0].layers).toHaveLength(2);
      expect(next.activeLayerId).toBe(middleId);
    });
  });

  describe('drawing', () => {
    it('applyPixel paints the active pixel with current color', () => {
      const { reducer, state } = setup(4, 4);
      const next = reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 2, y: 3 });
      const idx = 3 * 4 + 2;
      expect(next.frames[0].layers[0].pixels[idx]).toBe(state.currentColor);
    });

    it('applyPixel ignores out-of-bounds coordinates', () => {
      const { reducer, state } = setup(4, 4);
      const next = reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 10, y: 10 });
      expect(next).toBe(state);
    });

    it('eraser sets a pixel to null', () => {
      const { reducer, state } = setup(4, 4);
      const painted = reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 });
      const erased = reduce(reducer, painted, [
        { type: ActionTypes.SET_TOOL, tool: TOOL_ERASER },
        { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 }
      ]);
      expect(erased.frames[0].layers[0].pixels[0]).toBeNull();
    });

    it('fill floods a connected region', () => {
      const { reducer, state } = setup(3, 3);
      const next = reduce(reducer, state, [
        { type: ActionTypes.SET_TOOL, tool: TOOL_FILL },
        { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 }
      ]);
      expect(next.frames[0].layers[0].pixels.every((p) => p === state.currentColor)).toBe(true);
    });

    it('paintLine applies every bresenham point in a single state update', () => {
      const { reducer, state } = setup(5, 5);
      const next = reducer(state, {
        type: ActionTypes.PAINT_LINE,
        x0: 0, y0: 0, x1: 4, y1: 0
      });
      const pixels = next.frames[0].layers[0].pixels;
      for (let x = 0; x < 5; x++) {
        expect(pixels[x]).toBe(state.currentColor);
      }
      for (let i = 5; i < pixels.length; i++) {
        expect(pixels[i]).toBeNull();
      }
    });

    it('paintLine filters out-of-bounds points and never throws', () => {
      const { reducer, state } = setup(3, 3);
      const next = reducer(state, {
        type: ActionTypes.PAINT_LINE,
        x0: -5, y0: -5, x1: 10, y1: 10
      });
      const inBoundsCount = next.frames[0].layers[0].pixels.filter(
        (p) => p !== null
      ).length;
      expect(inBoundsCount).toBeGreaterThan(0);
    });

    it('paintLine falls back to a single pixel for fill tool', () => {
      const { reducer, state } = setup(3, 3);
      const next = reduce(reducer, state, [
        { type: ActionTypes.SET_TOOL, tool: TOOL_FILL },
        { type: ActionTypes.PAINT_LINE, x0: 0, y0: 0, x1: 2, y1: 2 }
      ]);
      expect(next.frames[0].layers[0].pixels.every((p) => p === state.currentColor)).toBe(true);
    });

    it('does not mutate the previous state when painting (immutability)', () => {
      const { reducer, state } = setup(4, 4);
      const snapshot = state.frames[0].layers[0].pixels.slice();
      reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 0, y: 0 });
      expect(state.frames[0].layers[0].pixels).toEqual(snapshot);
    });
  });

  describe('canvas resize', () => {
    it('updates width/height and resizes all layer pixel buffers', () => {
      const { reducer, state } = setup(4, 4);
      const next = reducer(state, { type: ActionTypes.RESIZE_CANVAS, width: 6, height: 6 });
      expect(next.width).toBe(6);
      expect(next.height).toBe(6);
      expect(next.frames[0].layers[0].pixels).toHaveLength(36);
    });

    it('preserves top-left pixel data when growing', () => {
      const { reducer, state } = setup(4, 4);
      const painted = reducer(state, { type: ActionTypes.APPLY_PIXEL, x: 1, y: 1 });
      const next = reducer(painted, { type: ActionTypes.RESIZE_CANVAS, width: 8, height: 8 });
      expect(next.frames[0].layers[0].pixels[1 * 8 + 1]).toBe(state.currentColor);
    });

    it('uses current state dimensions (not stale closure) on repeated resize', () => {
      const { reducer, state } = setup(4, 4);
      const next = reduce(reducer, state, [
        { type: ActionTypes.RESIZE_CANVAS, width: 6, height: 6 },
        { type: ActionTypes.RESIZE_CANVAS, width: 8, height: 8 }
      ]);
      expect(next.frames[0].layers[0].pixels).toHaveLength(64);
    });
  });

  describe('fps clamping', () => {
    it('clamps values above MAX_FPS', () => {
      expect(clampFps(MAX_FPS + 100)).toBe(MAX_FPS);
    });

    it('clamps negative values up to MIN_FPS', () => {
      expect(clampFps(-5)).toBe(MIN_FPS);
    });

    it('treats zero as invalid and falls back to default (preserves original behavior)', () => {
      expect(clampFps(0)).toBe(DEFAULT_FPS);
    });

    it('falls back to default for invalid input', () => {
      expect(clampFps('abc')).toBe(DEFAULT_FPS);
      expect(clampFps(NaN)).toBe(DEFAULT_FPS);
    });

    it('SET_FPS action applies clamping', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.SET_FPS, fps: 9999 });
      expect(next.fps).toBe(MAX_FPS);
    });
  });

  describe('selectors', () => {
    it('getActiveFrame returns the currently selected frame', () => {
      const { reducer, state } = setup();
      const next = reducer(state, { type: ActionTypes.ADD_FRAME });
      expect(getActiveFrame(next).id).toBe(next.frames[1].id);
    });

    it('getActiveLayer falls back to the first layer if active id is missing', () => {
      const { state } = setup();
      const broken = { ...state, activeLayerId: 'missing' };
      expect(getActiveLayer(broken).id).toBe(state.frames[0].layers[0].id);
    });
  });

  describe('default id generator', () => {
    it('produces unique prefixed ids', () => {
      const a = defaultIdGenerator('frame');
      const b = defaultIdGenerator('frame');
      expect(a.startsWith('frame_')).toBe(true);
      expect(a).not.toBe(b);
    });
  });
});
