// Declarative scenes: describe a demo as a plain list of steps instead of writing Playwright code.
// This is the easy way to customize — edit data, not functions. A scene module can export either a
// run(actor) function (full control) OR a `steps` array (this format); both play the same way.
//
// A "target" is a string (CSS or text) or one of these objects:
//   { role: 'button', name: 'Add task', exact: true }   // getByRole
//   { label: 'New task name' }                          // getByLabel
//   { text: 'Launch plan' }                             // getByText
//   { placeholder: 'you@company.com' }                  // getByPlaceholder
//   { testId: 'task-row' }                              // getByTestId
//   { css: 'nav a.active' }                             // locator
//
// A "step" is one key describing the action (plus options). Add `optional: true` to any step to skip
// it (instead of failing the render) when it doesn't apply to the current instance:
//   { goto: '/' }
//   { caption: 'Welcome', hold: 1800 }      // hold = ms to keep the caption up ('' clears it)
//   { click: <target> }
//   { hover: <target> }
//   { type: <target>, text: 'hello', delay: 55 }
//   { press: 'Enter' }
//   { wait: 800 }

export function resolveTarget(page, target) {
  if (target == null) throw new Error('step needs a target');
  if (typeof target === 'string') return page.locator(target);
  if (target.role) return page.getByRole(target.role, { name: target.name, exact: target.exact });
  if (target.label != null) return page.getByLabel(target.label, { exact: target.exact });
  if (target.text != null) return page.getByText(target.text, { exact: target.exact });
  if (target.placeholder != null) return page.getByPlaceholder(target.placeholder, { exact: target.exact });
  if (target.testId != null) return page.getByTestId(target.testId);
  if (target.css != null) return page.locator(target.css);
  throw new Error('unrecognized target: ' + JSON.stringify(target));
}

async function runOne(actor, step) {
  const page = actor.page;
  if ('goto' in step) return actor.goto(step.goto);
  if ('caption' in step) return actor.caption(step.caption, step.hold ?? 0);
  if ('wait' in step) return actor.wait(step.wait);
  if ('press' in step) { await page.keyboard.press(step.press); return actor.settle(); }
  if ('hover' in step) return actor.moveTo(resolveTarget(page, step.hover));
  if ('click' in step) return actor.click(resolveTarget(page, step.click));
  if ('type' in step) return actor.type(resolveTarget(page, step.type), step.text ?? '', { delay: step.delay });
  throw new Error('unknown step: ' + JSON.stringify(step));
}

export async function runSteps(actor, steps) {
  for (const step of steps) {
    if (step.optional) await actor.optional(describe(step), () => runOne(actor, step));
    else await runOne(actor, step);
  }
}

function describe(step) {
  const key = Object.keys(step).find((k) => k !== 'optional');
  const value = step[key];
  return `${key} ${typeof value === 'object' ? JSON.stringify(value) : value ?? ''}`.trim();
}

// Normalize a scene: a data scene ({ steps }) gets a run() that plays its steps; a code scene
// ({ run }) is returned unchanged. Lets the two styles live side by side in the scene list.
export function toRunnable(scene) {
  if (typeof scene.run === 'function') return scene;
  if (Array.isArray(scene.steps)) return { id: scene.id, title: scene.title, run: (actor) => runSteps(actor, scene.steps) };
  throw new Error(`scene "${scene.id ?? '?'}" has neither run() nor steps[]`);
}
