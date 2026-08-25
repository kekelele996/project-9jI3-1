import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { MIN_FPS, MAX_FPS } from '../constants/index.js';
import { createPixelData } from '../utils/pixel.js';
import { composeFramePixels } from '../utils/compose.js';
import { logger } from '../utils/logger.js';
import * as editorState from '../state/editorState.js';

// React binding for the pure editor state module. This hook owns React
// concerns only: it holds the pure state in `useState`, wires callbacks to the
// pure transitions, memoizes composed pixels and drives playback timing. All
// domain rules (invariants, immutable updates, drawing, scaling) live in
// ../state/editorState.js so they can be tested without React.
export function useEditor(initialWidth, initialHeight, options = {}) {
  const idGen = options.idGen || editorState.defaultIdGen;
  const idGenRef = useRef(idGen);
  idGenRef.current = idGen;

  const [state, setState] = useState(() =>
    editorState.createInitialState(initialWidth, initialHeight, { idGen })
  );

  const [playing, setPlaying] = useState(false);
  const [previewIdx, setPreviewIdx] = useState(0);
  const timerRef = useRef(null);

  const { width, height, frames, activeFrameIdx, activeLayerId, currentTool, currentColor, palette, fps } = state;

  const currentFrame = editorState.getCurrentFrame(state);
  const activeLayer = useMemo(() => editorState.getActiveLayer(state), [state]);

  const resizeAll = useCallback((newW, newH) => {
    setState(prev => editorState.resize(prev, newW, newH));
  }, []);

  const applyPixelTool = useCallback((x, y) => {
    setState(prev => editorState.applyTool(prev, x, y));
  }, []);

  const paintLine = useCallback((x0, y0, x1, y1) => {
    setState(prev => editorState.paintLine(prev, x0, y0, x1, y1));
  }, []);

  const setActiveFrameIdx = useCallback((idx) => {
    setState(prev => editorState.setActiveFrame(prev, typeof idx === 'function' ? idx(prev.activeFrameIdx) : idx));
  }, []);

  const addFrame = useCallback(() => {
    setState(prev => editorState.addFrame(prev, idGenRef.current));
    logger.info('frame added');
  }, []);

  const removeFrame = useCallback((idx) => {
    setState(prev => editorState.removeFrame(prev, idx, idGenRef.current));
    logger.info('frame removed');
  }, []);

  const duplicateFrame = useCallback((idx) => {
    setState(prev => editorState.duplicateFrame(prev, idx, idGenRef.current));
    logger.info('frame duplicated');
  }, []);

  const setActiveLayerId = useCallback((layerId) => {
    setState(prev => editorState.setActiveLayer(prev, layerId));
  }, []);

  const addLayer = useCallback(() => {
    setState(prev => editorState.addLayer(prev, idGenRef.current));
    logger.info('layer added');
  }, []);

  const removeLayer = useCallback((layerId) => {
    setState(prev => editorState.removeLayer(prev, layerId, idGenRef.current));
  }, []);

  const toggleLayerVisible = useCallback((layerId) => {
    setState(prev => editorState.toggleLayerVisible(prev, layerId));
  }, []);

  const renameLayer = useCallback((layerId, name) => {
    setState(prev => editorState.renameLayer(prev, layerId, name));
  }, []);

  const mergeDown = useCallback((layerId) => {
    setState(prev => editorState.mergeDown(prev, layerId, idGenRef.current));
    logger.info('layer merged');
  }, []);

  const setCurrentTool = useCallback((tool) => {
    setState(prev => editorState.setTool(prev, tool));
  }, []);

  const setCurrentColor = useCallback((color) => {
    setState(prev => editorState.setColor(prev, color));
  }, []);

  const setPalette = useCallback((next) => {
    setState(prev => editorState.setPalette(prev, typeof next === 'function' ? next(prev.palette) : next));
  }, []);

  const setFps = useCallback((v) => {
    setState(prev => editorState.setFps(prev, v));
  }, []);

  const togglePlay = useCallback(() => {
    setPlaying(p => !p);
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
      setPreviewIdx(i => (i + 1) % frames.length);
    }, 1000 / fps);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [playing, frames.length, fps]);

  useEffect(() => {
    setPreviewIdx(activeFrameIdx);
  }, [activeFrameIdx]);

  const getComposedPixels = useCallback((frameIdx) => {
    const frame = frames[frameIdx];
    if (!frame) return createPixelData(width, height, null);
    return composeFramePixels(frame, width, height);
  }, [frames, width, height]);

  const composedActive = useMemo(() => {
    return composeFramePixels(currentFrame, width, height);
  }, [currentFrame, width, height]);

  const composedPreview = useMemo(() => {
    return composeFramePixels(frames[previewIdx] || currentFrame, width, height);
  }, [frames, previewIdx, currentFrame, width, height]);

  return {
    width, height, resizeAll,
    frames, activeFrameIdx, setActiveFrameIdx,
    currentFrame, activeLayer, activeLayerId, setActiveLayerId,
    currentTool, setCurrentTool,
    currentColor, setCurrentColor,
    palette, setPalette,
    fps, setFps, MIN_FPS, MAX_FPS,
    playing, previewIdx, togglePlay,
    applyPixelTool, paintLine,
    addFrame, removeFrame, duplicateFrame,
    addLayer, removeLayer, toggleLayerVisible, renameLayer, mergeDown,
    getComposedPixels,
    composedActive, composedPreview
  };
}
