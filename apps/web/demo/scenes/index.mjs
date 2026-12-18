// The scene list. Scenes run in this order, and each becomes one clip in the final video.
// To add a scene: create a `NN-name.mjs` module exporting { id, title, run(actor) } and list it here.
import * as overview from './01-overview.mjs';
import * as createTask from './02-create-task.mjs';

export const scenes = [overview, createTask];
