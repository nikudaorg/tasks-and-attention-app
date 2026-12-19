import type { Service } from '../service/index.ts';
import type { TransactResult } from '../store/index.ts';

/** Every error any service operation can return, derived from the service itself. */
type ServiceError = {
  [K in keyof Service]: Extract<ReturnType<Service[K]>, { readonly kind: 'failed' }>['error'];
}[keyof Service];

export const describeError = (error: ServiceError): string => {
  switch (error.kind) {
    case 'taskNotFound':
      return `Task ${error.id} does not exist.`;
    case 'listNotFound':
      return `List ${error.id} does not exist.`;
    case 'changeNotFound':
      return `Change #${error.id} does not exist.`;
    case 'cannotBlockItself':
      return 'A task cannot be blocked by itself.';
    case 'dependencyCycle':
      return `“${error.blockerTitle}” already waits on this task, so it cannot also block it.`;
    case 'alreadySettled':
      return `“${error.title}” is already done or archived.`;
    case 'nothingToUndo':
      return 'Nothing left to undo.';
    case 'boardItemNotFound':
      return 'That is no longer on the board.';
    case 'boardItemExists':
      return `Board item ${error.id} already exists.`;
    case 'notResizable':
      return 'Only task cards and shapes can be resized.';
    case 'sizeOutOfRange':
      return 'That size is too small or too large.';
    case 'notText':
      return 'Only text on the board can be edited as text.';
    case 'notWaiting':
      return `Task ${error.id} is not waiting, so it has nothing to review.`;
  }
};

export type Outcome<V> =
  | { readonly kind: 'ok'; readonly value: V }
  | { readonly kind: 'error'; readonly notFound: boolean; readonly message: string };

/** Collapses a service result into what every transport needs: the value, or a message for the caller. */
export const toOutcome = <V, E extends ServiceError>(result: TransactResult<V, E>): Outcome<V> =>
  result.kind === 'failed'
    ? {
        kind: 'error',
        notFound: result.error.kind.endsWith('NotFound'),
        message: describeError(result.error),
      }
    : { kind: 'ok', value: result.value };
