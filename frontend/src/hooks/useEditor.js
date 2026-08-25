import { useReducer, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { MIN_FPS, MAX_FPS } from '../constants/index.js';
import { createPixelData } from '../utils/pixel.js';
import { composeFramePixels } from '../utils/compose.js';
import { logger } from '../utils/logger.js';
import {
  ActionTypes,
  createEditorReducer,
  createInitialState,
  getActiveFrame,
  getActiveLayer,
  defaultIdGenerator
} from '../state/editorState.js';

export function useEditor(initialWidth, initialHeight, idGen = defaultIdGenerator) {
  const reducer = useMemo(() => createEditorReducer(idGen), [idGen]);
  const [state, dispatch] = useReducer(
    reducer,
    { initialWidth, initialHeight, idGen },
    ({ initialWidth: w, initialHeight: h, idGen: gen }) =>
      createInitialState(w, h, gen)
  );

  const [playing, setPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const timerRef = useRef(null);

  const {
    width,
    height,
    frames,
    activeFrameIdx,
    activeLayerId,
    currentTool,
    currentColor,
    palette,
    fps
  } = state;

  const currentFrame = getActiveFrame(state);
  const activeLayer = getActiveLayer(state);

  const resizeAll = useCallback(
    (newW, newH) => {
      dispatch({ type: ActionTypes.RESIZE_CANVAS, width: newW, height: newH });
    },
    []
  );

  const setActiveFrameIdx = useCallback((idx) => {
    dispatch({ type: ActionTypes.SELECT_FRAME, idx });
  }, []);

  const setActiveLayerId = useCallback((layerId) => {
    dispatch({ type: ActionTypes.SELECT_LAYER, layerId });
  }, []);

  const setCurrentTool = useCallback((tool) => {
    dispatch({ type: ActionTypes.SET_TOOL, tool });
  }, []);

  const setCurrentColor = useCallback((color) => {
    dispatch({ type: ActionTypes.SET_COLOR, color });
  }, []);

  const setPalette = useCallback((nextPalette) => {
    dispatch({ type: ActionTypes.SET_PALETTE, palette: nextPalette });
  }, []);

  const setFpsSafe = useCallback((v) => {
    dispatch({ type: ActionTypes.SET_FPS, fps: v });
  }, []);

  const applyPixelTool = useCallback((x, y) => {
    dispatch({ type: ActionTypes.APPLY_PIXEL, x, y });
  }, []);

  const paintLine = useCallback((x0, y0, x1, y1) => {
    dispatch({ type: ActionTypes.PAINT_LINE, x0, y0, x1, y1 });
  }, []);

  const addFrame = useCallback(() => {
    dispatch({ type: ActionTypes.ADD_FRAME });
    logger.info('frame added');
  }, []);

  const removeFrame = useCallback((idx) => {
    dispatch({ type: ActionTypes.REMOVE_FRAME, idx });
    logger.info('frame removed');
  }, []);

  const duplicateFrame = useCallback((idx) => {
    dispatch({ type: ActionTypes.DUPLICATE_FRAME, idx });
    logger.info('frame duplicated');
  }, []);

  const addLayer = useCallback(() => {
    dispatch({ type: ActionTypes.ADD_LAYER });
    logger.info('layer added');
  }, []);

  const removeLayer = useCallback((layerId) => {
    dispatch({ type: ActionTypes.REMOVE_LAYER, layerId });
  }, []);

  const toggleLayerVisible = useCallback((layerId) => {
    dispatch({ type: ActionTypes.TOGGLE_LAYER_VISIBLE, layerId });
  }, []);

  const renameLayer = useCallback((layerId, name) => {
    dispatch({ type: ActionTypes.RENAME_LAYER, layerId, name });
  }, []);

  const mergeDown = useCallback((layerId) => {
    dispatch({ type: ActionTypes.MERGE_LAYER_DOWN, layerId });
    logger.info('layer merged');
  }, []);

  const togglePlay = useCallback(() => {
    setPlaying((p) => !p);
  }, []);

  useEffect(() => {
    if (!playing || frames.length <= 1) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setInterval(() => {
      setPreviewIdx((i) => (i + 1) % frames.length);
    }, 1000 / fps);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, frames.length, fps]);

  useEffect(() => {
    setPreviewIdx(activeFrameIdx);
  }, [activeFrameIdx]);

  const getComposedPixels = useCallback(
    (frameIdx) => {
      const frame = frames[frameIdx];
      if (!frame) return createPixelData(width, height, null);
      return composeFramePixels(frame, width, height);
    },
    [frames, width, height]
  );

  const composedActive = useMemo(() => {
    return composeFramePixels(currentFrame, width, height);
  }, [currentFrame, width, height]);

  const composedPreview = useMemo(() => {
    return composeFramePixels(frames[previewIdx] || currentFrame, width, height);
  }, [frames, previewIdx, currentFrame, width, height]);

  return {
    width,
    height,
    resizeAll,
    frames,
    activeFrameIdx,
    setActiveFrameIdx,
    currentFrame,
    activeLayer,
    activeLayerId,
    setActiveLayerId,
    currentTool,
    setCurrentTool,
    currentColor,
    setCurrentColor,
    palette,
    setPalette,
    fps,
    setFps: setFpsSafe,
    MIN_FPS,
    MAX_FPS,
    playing,
    previewIdx,
    togglePlay,
    applyPixelTool,
    paintLine,
    addFrame,
    removeFrame,
    duplicateFrame,
    addLayer,
    removeLayer,
    toggleLayerVisible,
    renameLayer,
    mergeDown,
    getComposedPixels,
    composedActive,
    composedPreview
  };
}
