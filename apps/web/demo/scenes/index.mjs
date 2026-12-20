// The scene list. Scenes play in this order, and each becomes one clip in the final video.
//
// To customize a demo you only touch this folder:
//   • Easiest — a declarative scene: a module exporting `id`, `title` and a `steps` array
//     (see 03-custom.mjs and demo/lib/steps.mjs). Edit the list; no Playwright code.
//   • Full control — a code scene: a module exporting `id`, `title` and `run(actor)`
//     (see 01-overview.mjs). Use the actor helpers directly.
// Create your module, then add it to the array below.
//
// Feature scenes (04–09) are added as features ship, so the recorded video stays in step with the
// product (see AGENTS.md, "Shipping a user-facing feature"). Each uses optional steps, so it still
// records cleanly against an instance where that feature's data or permissions aren't present.
import { toRunnable } from '../lib/steps.mjs';
import * as overview from './01-overview.mjs';
import * as createTask from './02-create-task.mjs';
import * as commandPalette from './04-command-palette.mjs';
import * as quickAdd from './05-quick-add.mjs';
import * as dependencies from './09-dependencies.mjs';
import * as officeFloor from './06-office-floor.mjs';
import * as departmentAccess from './07-department-access.mjs';
import * as businessCalendar from './08-business-calendar.mjs';
import * as custom from './03-custom.mjs';

export const scenes = [
  overview,
  createTask,
  commandPalette,
  quickAdd,
  dependencies,
  officeFloor,
  departmentAccess,
  businessCalendar,
  custom,
].map(toRunnable);
