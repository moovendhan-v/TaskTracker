// Post-processing: stitch the per-scene takes into one video and sample frames for a quick QA pass.
// This is the "building, mixing and checking the frames" step — ffmpeg only, so it is platform-neutral.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function hasFfmpeg(cfg) {
  try {
    execFileSync(cfg.ffmpeg, ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

// Concatenate the takes. Playwright clips are VP8 with variable timing, so re-encode to H.264 rather
// than stream-copy — that joins clips of slightly different cadence cleanly and plays everywhere.
export function mix(cfg, takePaths) {
  if (!takePaths.length) throw new Error('no takes to mix');
  mkdirSync(cfg.outDir, { recursive: true });

  const list = resolve(cfg.outDir, 'concat.txt');
  writeFileSync(list, takePaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join('\n') + '\n');

  execFileSync(
    cfg.ffmpeg,
    ['-y', '-f', 'concat', '-safe', '0', '-i', list,
     '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', cfg.finalVideo],
    { stdio: 'inherit' },
  );

  // One frame per second, so you can eyeball the result without scrubbing the video.
  mkdirSync(cfg.framesDir, { recursive: true });
  execFileSync(
    cfg.ffmpeg,
    ['-y', '-i', cfg.finalVideo, '-vf', 'fps=1', resolve(cfg.framesDir, 'f_%03d.png')],
    { stdio: 'inherit' },
  );

  return cfg.finalVideo;
}
