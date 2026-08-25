import {
  DEFAULT_FPS,
  MIN_FPS,
  MAX_FPS,
  DEFAULT_PALETTE,
  TOOL_PENCIL
} from '../constants/index.js';
import {
  createPixelData,
  getPixelIndex,
  inBounds,
  resizePixels
} from '../utils/pixel.js';
import { floodFill } from '../utils/floodFill.js';
import { bresenhamPoints } from '../utils/drawLine.js';
import { mergeLayerPixels } from '../utils/compose.js';

export const ActionTypes = {
  RESIZE_CANVAS: 'RESIZE_CANVAS',
  SET_TOOL: 'SET_TOOL',
  SET_COLOR: 'SET_COLOR',
  SET_PALETTE: 'SET_PALETTE',
  SET_FPS: 'SET_FPS',
  APPLY_PIXEL: 'APPLY_PIXEL',
  PAINT_LINE: 'PAINT_LINE',
  ADD_FRAME: 'ADD_FRAME',
  REMOVE_FRAME: 'REMOVE_FRAME',
  DUPLICATE_FRAME: 'DUPLICATE_FRAME',
  SELECT_FRAME: 'SELECT_FRAME',
  ADD_LAYER: 'ADD_LAYER',
  REMOVE_LAYER: 'REMOVE_LAYER',
  TOGGLE_LAYER_VISIBLE: 'TOGGLE_LAYER_VISIBLE',
  RENAME_LAYER: 'RENAME_LAYER',
  MERGE_LAYER_DOWN: 'MERGE_LAYER_DOWN',
  SELECT_LAYER: 'SELECT_LAYER'
};

export const defaultIdGenerator = (prefix = 'id') =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function createLayer(idGen, width, height, name = '图层') {
  return {
    id: idGen('layer'),
    name,
    visible: true,
    pixels: createPixelData(width, height, null)
  };
}

export function createFrame(idGen, width, height) {
  return {
    id: idGen('frame'),
    layers: [createLayer(idGen, width, height)]
  };
}

export function createInitialState(width, height, idGen = defaultIdGenerator) {
  const frame = createFrame(idGen, width, height);
  return {
    width,
    height,
    frames: [frame],
    activeFrameIdx: 0,
    activeLayerId: frame.layers[0].id,
    currentTool: TOOL_PENCIL,
    currentColor: DEFAULT_PALETTE[0],
    palette: DEFAULT_PALETTE.slice(),
    fps: DEFAULT_FPS
  };
}

export function clampFps(value) {
  return Math.max(MIN_FPS, Math.min(MAX_FPS, Number(value) || DEFAULT_FPS));
}

export function getActiveFrame(state) {
  return state.frames[state.activeFrameIdx] || null;
}

export function getActiveLayer(state) {
  const frame = getActiveFrame(state);
  if (!frame) return null;
  return frame.layers.find((l) => l.id === state.activeLayerId) || frame.layers[0];
}

function normalizeSelection(state) {
  let { activeFrameIdx, activeLayerId } = state;
  const { frames } = state;

  if (frames.length === 0) {
    return state;
  }
  if (activeFrameIdx < 0) activeFrameIdx = 0;
  if (activeFrameIdx >= frames.length) activeFrameIdx = frames.length - 1;

  const frame = frames[activeFrameIdx];
  if (frame.layers.length === 0) {
    return { ...state, activeFrameIdx };
  }
  if (!frame.layers.some((l) => l.id === activeLayerId)) {
    activeLayerId = frame.layers[0].id;
  }
  return { ...state, activeFrameIdx, activeLayerId };
}

function updateActiveLayer(state, updater) {
  const frames = state.frames.map((frame, fi) => {
    if (fi !== state.activeFrameIdx) return frame;
    const layers = frame.layers.map((layer) => {
      if (layer.id !== state.activeLayerId) return layer;
      return updater(layer);
    });
    return { ...frame, layers };
  });
  return { ...state, frames };
}

function cloneFrameLayers(frame, idGen) {
  return frame.layers.map((l) => ({
    ...l,
    id: idGen('layer'),
    pixels: l.pixels.slice()
  }));
}

export function createEditorReducer(idGen = defaultIdGenerator) {
  return function editorReducer(state, action) {
    switch (action.type) {
      case ActionTypes.RESIZE_CANVAS: {
        const { width: newW, height: newH } = action;
        const frames = state.frames.map((f) => ({
          ...f,
          layers: f.layers.map((l) => ({
            ...l,
            pixels: resizePixels(l.pixels, state.width, state.height, newW, newH)
          }))
        }));
        return { ...state, width: newW, height: newH, frames };
      }

      case ActionTypes.SET_TOOL:
        return { ...state, currentTool: action.tool };

      case ActionTypes.SET_COLOR:
        return { ...state, currentColor: action.color };

      case ActionTypes.SET_PALETTE:
        return { ...state, palette: action.palette.slice() };

      case ActionTypes.SET_FPS:
        return { ...state, fps: clampFps(action.fps) };

      case ActionTypes.APPLY_PIXEL: {
        const { x, y } = action;
        if (!inBounds(x, y, state.width, state.height)) return state;
        const idx = getPixelIndex(x, y, state.width);
        return updateActiveLayer(state, (layer) => {
          let pixels;
          if (state.currentTool === 'eraser') {
            pixels = layer.pixels.slice();
            pixels[idx] = null;
          } else if (state.currentTool === 'fill') {
            pixels = floodFill(
              layer.pixels,
              state.width,
              state.height,
              x,
              y,
              state.currentColor
            );
          } else {
            pixels = layer.pixels.slice();
            pixels[idx] = state.currentColor;
          }
          return { ...layer, pixels };
        });
      }

      case ActionTypes.PAINT_LINE: {
        const { x0, y0, x1, y1 } = action;
        if (state.currentTool !== 'pencil' && state.currentTool !== 'eraser') {
          return editorReducer(state, {
            type: ActionTypes.APPLY_PIXEL,
            x: x1,
            y: y1
          });
        }
        const points = bresenhamPoints(x0, y0, x1, y1).filter(([x, y]) =>
          inBounds(x, y, state.width, state.height)
        );
        if (points.length === 0) return state;
        const indices = points.map(([x, y]) => getPixelIndex(x, y, state.width));
        const color = state.currentTool === 'eraser' ? null : state.currentColor;
        return updateActiveLayer(state, (layer) => {
          const pixels = layer.pixels.slice();
          for (const idx of indices) {
            pixels[idx] = color;
          }
          return { ...layer, pixels };
        });
      }

      case ActionTypes.ADD_FRAME: {
        const source = state.frames[state.activeFrameIdx];
        const copy = {
          id: idGen('frame'),
          layers: cloneFrameLayers(source, idGen)
        };
        const frames = state.frames.slice();
        frames.splice(state.activeFrameIdx + 1, 0, copy);
        return normalizeSelection({
          ...state,
          frames,
          activeFrameIdx: state.activeFrameIdx + 1,
          activeLayerId: copy.layers[0].id
        });
      }

      case ActionTypes.REMOVE_FRAME: {
        if (state.frames.length <= 1) return state;
        const frames = state.frames.filter((_, i) => i !== action.idx);
        const activeFrameIdx = Math.max(
          0,
          state.activeFrameIdx - (action.idx <= state.activeFrameIdx ? 1 : 0)
        );
        return normalizeSelection({ ...state, frames, activeFrameIdx });
      }

      case ActionTypes.DUPLICATE_FRAME: {
        const source = state.frames[action.idx];
        if (!source) return state;
        const copy = {
          id: idGen('frame'),
          layers: cloneFrameLayers(source, idGen)
        };
        const frames = state.frames.slice();
        frames.splice(action.idx + 1, 0, copy);
        return { ...state, frames };
      }

      case ActionTypes.SELECT_FRAME:
        return normalizeSelection({
          ...state,
          activeFrameIdx: action.idx
        });

      case ActionTypes.ADD_LAYER: {
        let newLayerId = null;
        const frames = state.frames.map((frame, fi) => {
          if (fi !== state.activeFrameIdx) return frame;
          const newLayer = createLayer(
            idGen,
            state.width,
            state.height,
            `图层 ${frame.layers.length + 1}`
          );
          newLayerId = newLayer.id;
          return { ...frame, layers: [newLayer, ...frame.layers] };
        });
        return { ...state, frames, activeLayerId: newLayerId };
      }

      case ActionTypes.REMOVE_LAYER: {
        const frames = state.frames.map((frame, fi) => {
          if (fi !== state.activeFrameIdx) return frame;
          if (frame.layers.length <= 1) return frame;
          return {
            ...frame,
            layers: frame.layers.filter((l) => l.id !== action.layerId)
          };
        });
        return normalizeSelection({ ...state, frames });
      }

      case ActionTypes.TOGGLE_LAYER_VISIBLE: {
        return updateActiveFrameLayer(state, action.layerId, (layer) => ({
          ...layer,
          visible: !layer.visible
        }));
      }

      case ActionTypes.RENAME_LAYER: {
        return updateActiveFrameLayer(state, action.layerId, (layer) => ({
          ...layer,
          name: action.name
        }));
      }

      case ActionTypes.MERGE_LAYER_DOWN: {
        let nextActiveLayerId = state.activeLayerId;
        let changed = false;
        const frames = state.frames.map((frame, fi) => {
          if (fi !== state.activeFrameIdx) return frame;
          const idx = frame.layers.findIndex((l) => l.id === action.layerId);
          if (idx < 0 || idx >= frame.layers.length - 1) return frame;
          changed = true;
          if (state.activeLayerId === action.layerId) {
            nextActiveLayerId = frame.layers[idx + 1].id;
          }
          const current = frame.layers[idx];
          const below = frame.layers[idx + 1];
          const mergedPixels = mergeLayerPixels(current.pixels, below.pixels);
          const layers = frame.layers.slice();
          layers[idx + 1] = { ...below, pixels: mergedPixels };
          layers.splice(idx, 1);
          return { ...frame, layers };
        });
        if (!changed) return state;
        return normalizeSelection({
          ...state,
          frames,
          activeLayerId: nextActiveLayerId
        });
      }

      case ActionTypes.SELECT_LAYER:
        return normalizeSelection({ ...state, activeLayerId: action.layerId });

      default:
        return state;
    }
  };
}

function updateActiveFrameLayer(state, layerId, updater) {
  const frames = state.frames.map((frame, fi) => {
    if (fi !== state.activeFrameIdx) return frame;
    const layers = frame.layers.map((layer) =>
      layer.id === layerId ? updater(layer) : layer
    );
    return { ...frame, layers };
  });
  return { ...state, frames };
}
