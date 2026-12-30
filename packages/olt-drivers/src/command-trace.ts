import { AsyncLocalStorage } from 'node:async_hooks';

const active = new AsyncLocalStorage<string[]>();

/**
 * Collects every command sent to an OLT while `fn` runs into `commands`, also when `fn` fails.
 * Wrap the function given to the OLT queue, not the enqueue call: queued work starts from another
 * task's context, so a trace around enqueue would be lost or attributed to the wrong activity.
 */
export function traceCommands<T>(commands: string[], fn: () => Promise<T>): Promise<T> {
  return active.run(commands, fn);
}

/** Never pass credentials here; the trace is stored and shown to operators. */
export function recordCommand(line: string): void {
  active.getStore()?.push(line);
}
