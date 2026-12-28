import { toolOutcome, type ToolOutcome } from './ai-tool-outcome.ts';
import { validateToolArguments } from './ai-tool-arguments.ts';
import type { ToolContext, ToolHandler, ToolOutputWithImages } from './ai-tools-core';

// These tools own the deadline or wait for a human. In particular, cancelling
// run_command must allow its terminal interrupt/cleanup to finish.
const selfManaged = new Set([
  'wait_for_user_input', 'search_history', 'watch_terminal', 'run_command',
  'upload_file', 'download_file',
]);

export type Outcome = ToolOutcome & { result: string | ToolOutputWithImages; isError: boolean; uncertain?: boolean };

/** Each invocation gets an independent signal. A deadline cannot prove that
 * native IPC stopped, so a serial tool timing out must stop the entire turn. */
export async function executeTool(
  handler: ToolHandler,
  args: Record<string, unknown>,
  context: ToolContext,
  timeoutMs = 60_000,
): Promise<Outcome> {
  const invalid = validateToolArguments(handler.definition, args);
  if (invalid) return { status: 'failed', isError: true, result: invalid };
  const finish = (result: Outcome['result']): Outcome => {
    const outcome = toolOutcome(handler.definition.name, result, args.command);
    return { ...outcome, result, isError: ['failed', 'timeout', 'cancelled'].includes(outcome.status) };
  };
  const parent = context.abortSignal;
  const cancelled: Outcome = { status: 'cancelled', result: 'Execution cancelled before dispatch', isError: true };
  if (parent?.aborted) return cancelled;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (selfManaged.has(handler.definition.name)) {
      return finish(await handler.execute(args, context));
    }
    parent?.addEventListener('abort', cancel, { once: true });
    const uncertain = !handler.isConcurrencySafe;
    const interrupted = new Promise<Outcome>(resolve => {
      let timedOut = false;
      controller.signal.addEventListener('abort', () => {
        const reason = timedOut ? 'Tool execution timed out' : 'Execution cancelled';
        resolve({
          status: timedOut ? 'timeout' : 'cancelled',
          result: uncertain ? reason + '. Outcome unknown. Verify the actual state before retrying.' : reason,
          isError: true, uncertain,
        });
      }, { once: true });
      timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    });
    const work = handler.execute(args, { ...context, abortSignal: controller.signal });
    return await Promise.race([interrupted, work.then(finish)]);
  } catch (error) {
    return { status: 'failed', result: error instanceof Error ? error.message : String(error), isError: true };
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', cancel);
  }
}
