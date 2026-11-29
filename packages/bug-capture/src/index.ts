export { CaptureRecorder, type RecorderOptions } from './recorder.js';
export { cssSelector, describeElement } from './element.js';
export { detectEnvironment, parseUserAgent } from './environment.js';
export { pickElement, type PickedElement } from './picker.js';
export { canCaptureScreen, captureScreenshot, startRecording, RECORDING_LIMITS, type Recording } from './screen.js';
export { ANNOTATION_COLORS, canvasToPng, drawAnnotation, renderAnnotated, type Annotation, type AnnotationTool, type Point } from './annotate.js';
export { isReplayFile, REPLAY_FILE_SUFFIX, ReplayRecorder, replayFile, type ReplayEvent, type ReplayOptions } from './replay.js';
