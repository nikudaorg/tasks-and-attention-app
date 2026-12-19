import { initTRPC, TRPCError } from '@trpc/server';
import {
  addBoardItemInput,
  boardItemIdsInput,
  createBoardTaskInput,
  editBoardTextInput,
  moveBoardItemsInput,
  pasteBoardItemsInput,
  placeTaskInput,
  resizeBoardItemInput,
  addNextStepInput,
  completeThenAddInput,
  changePageInput,
  createListInput,
  createTaskInput,
  listIdInput,
  restoreInput,
  setMaybeInput,
  setWaitingInput,
  taskIdInput,
  updateListInput,
  updateTaskInput,
  type Service,
} from '../service/index.ts';
import { toOutcome, type Outcome } from './results.ts';

const t = initTRPC.create();
const ui = { kind: 'ui' } as const;

/** tRPC carries failures as errors; the UI shows the message as is. */
const unwrap = <V>(outcome: Outcome<V>): V => {
  if (outcome.kind === 'ok') return outcome.value;
  throw new TRPCError({ code: outcome.notFound ? 'NOT_FOUND' : 'BAD_REQUEST', message: outcome.message });
};

/** The web UI's API. Every change it makes is recorded with source `ui`. */
export const createAppRouter = (service: Service) =>
  t.router({
    state: t.procedure.query(() => ({ tasks: service.tasks(), lists: service.lists(), board: service.board() })),
    history: t.procedure.input(changePageInput).query(({ input }) => service.history(input)),

    createTask: t.procedure.input(createTaskInput).mutation(({ input }) => unwrap(toOutcome(service.createTask(ui, input)))),
    addNextStep: t.procedure.input(addNextStepInput).mutation(({ input }) => unwrap(toOutcome(service.addNextStep(ui, input)))),
    updateTask: t.procedure.input(updateTaskInput).mutation(({ input }) => unwrap(toOutcome(service.updateTask(ui, input)))),
    completeTask: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.completeTask(ui, input.id)))),
    completeThenAdd: t.procedure.input(completeThenAddInput).mutation(({ input }) => unwrap(toOutcome(service.completeThenAdd(ui, input)))),
    reopenTask: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.reopenTask(ui, input.id)))),
    setWaiting: t.procedure.input(setWaitingInput).mutation(({ input }) => unwrap(toOutcome(service.setWaiting(ui, input)))),
    setLater: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.setLater(ui, input.id)))),
    setMaybe: t.procedure.input(setMaybeInput).mutation(({ input }) => unwrap(toOutcome(service.setMaybe(ui, input)))),
    archiveTask: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.archiveTask(ui, input.id)))),
    markReviewed: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.markReviewed(ui, input.id)))),
    deleteTask: t.procedure.input(taskIdInput).mutation(({ input }) => unwrap(toOutcome(service.deleteTask(ui, input.id)))),

    createList: t.procedure.input(createListInput).mutation(({ input }) => unwrap(toOutcome(service.createList(ui, input)))),
    updateList: t.procedure.input(updateListInput).mutation(({ input }) => unwrap(toOutcome(service.updateList(ui, input)))),
    deleteList: t.procedure.input(listIdInput).mutation(({ input }) => unwrap(toOutcome(service.deleteList(ui, input.id)))),

    placeTask: t.procedure.input(placeTaskInput).mutation(({ input }) => unwrap(toOutcome(service.placeTask(ui, input)))),
    createBoardTask: t.procedure.input(createBoardTaskInput).mutation(({ input }) => unwrap(toOutcome(service.createBoardTask(ui, input)))),
    addBoardItem: t.procedure.input(addBoardItemInput).mutation(({ input }) => unwrap(toOutcome(service.addBoardItem(ui, input)))),
    moveBoardItems: t.procedure.input(moveBoardItemsInput).mutation(({ input }) => unwrap(toOutcome(service.moveBoardItems(ui, input)))),
    pasteBoardItems: t.procedure.input(pasteBoardItemsInput).mutation(({ input }) => unwrap(toOutcome(service.pasteBoardItems(ui, input)))),
    resizeBoardItem: t.procedure.input(resizeBoardItemInput).mutation(({ input }) => unwrap(toOutcome(service.resizeBoardItem(ui, input)))),
    editBoardText: t.procedure.input(editBoardTextInput).mutation(({ input }) => unwrap(toOutcome(service.editBoardText(ui, input)))),
    removeBoardItems: t.procedure.input(boardItemIdsInput).mutation(({ input }) => unwrap(toOutcome(service.removeBoardItems(ui, input)))),
    removeFinishedFromBoard: t.procedure.mutation(() => unwrap(toOutcome(service.removeFinishedFromBoard(ui)))),

    restore: t.procedure.input(restoreInput).mutation(({ input }) => unwrap(toOutcome(service.restore(input)))),
    undo: t.procedure.mutation(() => unwrap(toOutcome(service.undo()))),
  });

export type AppRouter = ReturnType<typeof createAppRouter>;
