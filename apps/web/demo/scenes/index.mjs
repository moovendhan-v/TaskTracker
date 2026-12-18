// The scene list. Scenes play in this order, and each becomes one clip in the final video.
//
// To customize a demo you only touch this folder:
//   • Easiest — a declarative scene: a module exporting `id`, `title` and a `steps` array
//     (see 03-custom.mjs and demo/lib/steps.mjs). Edit the list; no Playwright code.
//   • Full control — a code scene: a module exporting `id`, `title` and `run(actor)`
//     (see 01-overview.mjs). Use the actor helpers directly.
// Create your module, then add it to the array below.
import { toRunnable } from '../lib/steps.mjs';
import * as overview from './01-overview.mjs';
import * as createTask from './02-create-task.mjs';
import * as custom from './03-custom.mjs';

export const scenes = [overview, createTask, custom].map(toRunnable);
