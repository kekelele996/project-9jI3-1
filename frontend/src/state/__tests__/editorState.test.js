import { describe, it, expect } from 'vitest';
import {
  createInitialState,
  createFrame,
  getCurrentFrame,
  getActiveLayer,
  normalize,
  applyTool,
  paintLine,
  resize,
  setActiveFrame,
  addFrame,
  duplicateFrame,
  removeFrame,
  setActiveLayer,
  addLayer,
  removeLayer,
  toggleLayerVisible,
  renameLayer,
  mergeDown,
  setTool,
  setColor,
  setFps,
  clampFps
} from '../editorState.js';
import { TOOL_PENCIL, TOOL_ERASER, TOOL_FILL, MIN_FPS, MAX_FPS } from '../../constants/index.js';
import { getPixelIndex } from '../../utils/pixel.js';

// Deterministic, collision-free id generator for assertions.
function makeIdGen() {
  let n = 0;
  return (prefix = 'id') => `${prefix}_${n++}`;
}

function initial(w = 4, h = 4, overrides = {}) {
  return createInitialState(w, h, { idGen: makeIdGen(), ...overrides });
}

// Collects the ids of every layer across every frame to assert uniqueness.
function allLayerIds(state) {
  return state.frames.flatMap(f => f.layers.map(l => l.id));
}

describe('editorState', () => {
  describe('createInitialState', () => {
    it('starts with one frame, one layer and a valid selection', () => {
      const state = initial();
      expect(state.frames).toHaveLength(1);
      expect(state.frames[0].layers).toHaveLength(1);
      expect(state.activeFrameIdx).toBe(0);
      expect(state.activeLayerId).toBe(state.frames[0].layers[0].id);
      expect(state.currentTool).toBe(TOOL_PENCIL);
      expect(getActiveLayer(state)).toBe(state.frames[0].layers[0]);
    });

    it('clamps the initial fps into range', () => {
      expect(initial(4, 4, { fps: 9999 }).fps).toBe(MAX_FPS);
      expect(initial(4, 4, { fps: 0.5 }).fps).toBe(MIN_FPS);
    });
  });

  describe('immutability', () => {
    it('applyTool returns a new state and never mutates the input', () => {
      const state = initial();
      const beforeLayer = state.frames[0].layers[0];
      const next = applyTool(state, 1, 1);

      expect(next).not.toBe(state);
      expect(next.frames).not.toBe(state.frames);
      // original untouched
      expect(beforeLayer.pixels.every(v => v === null)).toBe(true);
      expect(next.frames[0].layers[0]).not.toBe(beforeLayer);
      expect(next.frames[0].layers[0].pixels[getPixelIndex(1, 1, 4)]).toBe(state.currentColor);
    });

    it('returns the same reference when a paint is out of bounds', () => {
      const state = initial();
      const next = applyTool(state, 99, 99);
      expect(next).toBe(state);
    });

    it('returns the same reference when a setter is a no-op', () => {
      const state = initial();
      expect(setTool(state, state.currentTool)).toBe(state);
      expect(setColor(state, state.currentColor)).toBe(state);
      expect(setActiveFrame(state, 0)).toBe(state);
      expect(setActiveLayer(state, state.activeLayerId)).toBe(state);
    });
  });

  describe('drawing tools', () => {
    it('pencil paints the current color at a single cell', () => {
      const state = setColor(initial(), '#ff0000');
      const next = applyTool(state, 2, 3);
      expect(next.frames[0].layers[0].pixels[getPixelIndex(2, 3, 4)]).toBe('#ff0000');
    });

    it('eraser clears a cell to null', () => {
      let state = setColor(initial(), '#123456');
      state = applyTool(state, 1, 1);
      state = setTool(state, TOOL_ERASER);
      const next = applyTool(state, 1, 1);
      expect(next.frames[0].layers[0].pixels[getPixelIndex(1, 1, 4)]).toBe(null);
    });

    it('fill floods contiguous region from the point', () => {
      const state = setColor(initial(), '#00ff00');
      const filled = applyTool(setTool(state, TOOL_FILL), 0, 0);
      expect(filled.frames[0].layers[0].pixels.every(v => v === '#00ff00')).toBe(true);
    });
  });

  describe('paintLine — single update covering all segment cells', () => {
    it('rasterizes a full pencil segment in one immutable update', () => {
      const state = setColor(initial(8, 1), '#abcdef');
      const next = paintLine(state, 0, 0, 7, 0);
      // one new frames array (single commit)
      expect(next.frames).not.toBe(state.frames);
      const pixels = next.frames[0].layers[0].pixels;
      for (let x = 0; x <= 7; x++) {
        expect(pixels[getPixelIndex(x, 0, 8)]).toBe('#abcdef');
      }
    });

    it('only affects the endpoint for non-drawing tools', () => {
      const state = setTool(setColor(initial(8, 1), '#111111'), TOOL_FILL);
      const next = paintLine(state, 0, 0, 3, 0);
      // fill from endpoint (3,0) floods the whole empty row
      expect(next.frames[0].layers[0].pixels.every(v => v === '#111111')).toBe(true);
    });

    it('paints only the active layer', () => {
      let state = initial();
      state = addLayer(state); // active layer is the new top layer
      const activeId = state.activeLayerId;
      const next = applyTool(setColor(state, '#ff0000'), 0, 0);
      const activeLayer = next.frames[0].layers.find(l => l.id === activeId);
      const otherLayer = next.frames[0].layers.find(l => l.id !== activeId);
      expect(activeLayer.pixels[0]).toBe('#ff0000');
      expect(otherLayer.pixels[0]).toBe(null);
    });
  });

  describe('resize', () => {
    it('preserves overlapping pixels and grows/shrinks the grid', () => {
      let state = setColor(initial(4, 4), '#ff0000');
      state = applyTool(state, 0, 0);
      state = applyTool(state, 3, 3);
      const grown = resize(state, 6, 6);
      expect(grown.width).toBe(6);
      expect(grown.height).toBe(6);
      expect(grown.frames[0].layers[0].pixels).toHaveLength(36);
      expect(grown.frames[0].layers[0].pixels[getPixelIndex(0, 0, 6)]).toBe('#ff0000');

      const shrunk = resize(state, 2, 2);
      expect(shrunk.frames[0].layers[0].pixels).toHaveLength(4);
      // (3,3) is cropped away
      expect(shrunk.frames[0].layers[0].pixels[getPixelIndex(0, 0, 2)]).toBe('#ff0000');
    });

    it('is a no-op when dimensions are unchanged', () => {
      const state = initial(4, 4);
      expect(resize(state, 4, 4)).toBe(state);
    });
  });

  describe('frame operations', () => {
    it('addFrame inserts a copy after the active frame and selects it', () => {
      const state = initial();
      const next = addFrame(state, makeIdGen());
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
      // deep copy: distinct frame and layer objects
      expect(next.frames[1]).not.toBe(next.frames[0]);
      expect(next.frames[1].layers[0]).not.toBe(next.frames[0].layers[0]);
    });

    it('duplicated/added frames get unique layer ids', () => {
      const gen = makeIdGen();
      let state = createInitialState(4, 4, { idGen: gen });
      state = addFrame(state, gen);
      state = duplicateFrame(state, 0, gen);
      const ids = allLayerIds(state);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('removeFrame keeps at least one frame', () => {
      const state = initial();
      expect(removeFrame(state, 0)).toBe(state); // cannot drop the last frame
    });

    it('removeFrame adjusts the active index toward a valid neighbour', () => {
      const gen = makeIdGen();
      let state = createInitialState(4, 4, { idGen: gen });
      state = addFrame(state, gen); // 2 frames, active = 1
      state = addFrame(state, gen); // 3 frames, active = 2
      const next = removeFrame(state, 2, gen);
      expect(next.frames).toHaveLength(2);
      expect(next.activeFrameIdx).toBe(1);
      expect(getCurrentFrame(next)).toBe(next.frames[1]);
    });

    it('setActiveFrame clamps out-of-range indices and revalidates selection', () => {
      const gen = makeIdGen();
      let state = createInitialState(4, 4, { idGen: gen });
      state = addFrame(state, gen);
      const next = setActiveFrame(state, 99);
      expect(next.activeFrameIdx).toBe(1);
      expect(getActiveLayer(next)).toBe(next.frames[1].layers[0]);
    });
  });

  describe('layer operations', () => {
    it('addLayer prepends a layer and selects it', () => {
      const state = initial();
      const next = addLayer(state, makeIdGen());
      expect(next.frames[0].layers).toHaveLength(2);
      expect(next.activeLayerId).toBe(next.frames[0].layers[0].id);
    });

    it('removeLayer refuses to remove the last layer', () => {
      const state = initial();
      expect(removeLayer(state, state.activeLayerId)).toBe(state);
    });

    it('removeLayer reselects a valid layer when the active one is removed', () => {
      const gen = makeIdGen();
      let state = createInitialState(4, 4, { idGen: gen });
      state = addLayer(state, gen); // active = new top layer
      const removedId = state.activeLayerId;
      const next = removeLayer(state, removedId, gen);
      expect(next.frames[0].layers).toHaveLength(1);
      expect(next.frames[0].layers.some(l => l.id === removedId)).toBe(false);
      expect(getActiveLayer(next)).toBe(next.frames[0].layers[0]);
    });

    it('toggleLayerVisible flips visibility immutably', () => {
      const state = initial();
      const id = state.activeLayerId;
      const next = toggleLayerVisible(state, id);
      expect(next.frames[0].layers[0].visible).toBe(false);
      expect(state.frames[0].layers[0].visible).toBe(true);
    });

    it('renameLayer updates the name', () => {
      const state = initial();
      const next = renameLayer(state, state.activeLayerId, '背景');
      expect(next.frames[0].layers[0].name).toBe('背景');
    });

    it('mergeDown combines a layer into the one below and reselects', () => {
      const gen = makeIdGen();
      let state = createInitialState(2, 1, { idGen: gen });
      // bottom layer: paint (0,0)
      state = setColor(state, '#ff0000');
      state = applyTool(state, 0, 0);
      const bottomId = state.activeLayerId;
      // new top layer: paint (1,0)
      state = addLayer(state, gen);
      const topId = state.activeLayerId;
      state = setColor(state, '#00ff00');
      state = applyTool(state, 1, 0);

      const merged = mergeDown(state, topId, gen);
      expect(merged.frames[0].layers).toHaveLength(1);
      const pixels = merged.frames[0].layers[0].pixels;
      expect(pixels[getPixelIndex(0, 0, 2)]).toBe('#ff0000');
      expect(pixels[getPixelIndex(1, 0, 2)]).toBe('#00ff00');
      // surviving layer is the (former) bottom layer, still a valid selection
      expect(merged.frames[0].layers[0].id).toBe(bottomId);
      expect(getActiveLayer(merged)).toBe(merged.frames[0].layers[0]);
    });

    it('mergeDown is a no-op for the bottom layer', () => {
      const state = initial();
      expect(mergeDown(state, state.activeLayerId)).toBe(state);
    });

    it('keeps a non-top active layer pointed at the merge result (3+ layers)', () => {
      const gen = makeIdGen();
      // Build a 3-layer stack. addLayer prepends, so order top->bottom is L3, L2, L1.
      let state = createInitialState(1, 1, { idGen: gen }); // L1 (bottom)
      const bottomId = state.activeLayerId;
      state = addLayer(state, gen); // L2 (middle)
      const middleId = state.activeLayerId;
      state = addLayer(state, gen); // L3 (top)
      const topId = state.activeLayerId;
      expect(state.frames[0].layers.map(l => l.id)).toEqual([topId, middleId, bottomId]);

      // Select the middle layer (non-top, mergeable) and merge it down into bottom.
      state = setActiveLayer(state, middleId);
      const merged = mergeDown(state, middleId, gen);

      expect(merged.frames[0].layers).toHaveLength(2);
      // The active layer must remain valid and point at the merge result (the
      // former bottom layer), NOT jump to the top layer.
      expect(merged.activeLayerId).toBe(bottomId);
      expect(merged.activeLayerId).not.toBe(topId);
      const active = getActiveLayer(merged);
      expect(active.id).toBe(bottomId);
      expect(merged.frames[0].layers.some(l => l.id === merged.activeLayerId)).toBe(true);
    });

    it('leaves the active layer untouched when a different layer is merged', () => {
      const gen = makeIdGen();
      let state = createInitialState(1, 1, { idGen: gen }); // bottom
      const bottomId = state.activeLayerId;
      state = addLayer(state, gen); // middle
      const middleId = state.activeLayerId;
      state = addLayer(state, gen); // top

      // Keep the top layer active but merge the middle layer down.
      const topId = state.activeLayerId;
      const merged = mergeDown(state, middleId, gen);

      expect(merged.frames[0].layers).toHaveLength(2);
      // Active selection unaffected because it wasn't the merged layer.
      expect(merged.activeLayerId).toBe(topId);
      expect(getActiveLayer(merged).id).toBe(topId);
      // The merged result (bottom) survives and remains selectable.
      expect(merged.frames[0].layers.some(l => l.id === bottomId)).toBe(true);
    });
  });

  describe('normalize invariants', () => {
    it('repairs an empty frames array', () => {
      const broken = { ...initial(), frames: [] };
      const fixed = normalize(broken, makeIdGen());
      expect(fixed.frames.length).toBeGreaterThanOrEqual(1);
      expect(fixed.frames[0].layers.length).toBeGreaterThanOrEqual(1);
    });

    it('repairs a frame with no layers', () => {
      const state = initial();
      const broken = { ...state, frames: [{ ...state.frames[0], layers: [] }] };
      const fixed = normalize(broken, makeIdGen());
      expect(fixed.frames[0].layers.length).toBeGreaterThanOrEqual(1);
    });

    it('repairs a dangling active layer id', () => {
      const state = initial();
      const broken = { ...state, activeLayerId: 'does-not-exist' };
      const fixed = normalize(broken);
      expect(fixed.activeLayerId).toBe(fixed.frames[0].layers[0].id);
    });

    it('clamps an out-of-range active frame index', () => {
      const state = initial();
      const broken = { ...state, activeFrameIdx: 5 };
      const fixed = normalize(broken);
      expect(fixed.activeFrameIdx).toBe(0);
    });

    it('returns the same reference when already valid', () => {
      const state = initial();
      expect(normalize(state)).toBe(state);
    });
  });

  describe('fps', () => {
    it('clampFps constrains values into range', () => {
      expect(clampFps(-5)).toBe(MIN_FPS);
      expect(clampFps(1000)).toBe(MAX_FPS);
      expect(clampFps(12)).toBe(12);
    });

    it('setFps clamps and is a no-op when unchanged', () => {
      const state = initial(4, 4, { fps: 10 });
      expect(setFps(state, 999).fps).toBe(MAX_FPS);
      expect(setFps(state, 10)).toBe(state);
    });
  });

  describe('id injection', () => {
    it('uses the injected generator so ids are deterministic', () => {
      const state = createInitialState(2, 2, { idGen: makeIdGen() });
      expect(state.frames[0].id).toBe('frame_0');
      expect(state.frames[0].layers[0].id).toBe('layer_1');
    });

    it('createFrame honours the injected generator', () => {
      const frame = createFrame(2, 2, makeIdGen());
      expect(frame.id).toBe('frame_0');
      expect(frame.layers[0].id).toBe('layer_1');
    });
  });
});
