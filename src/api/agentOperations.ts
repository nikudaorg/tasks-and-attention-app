import { z } from 'zod';
import {
  inView,
  listIdSchema,
  scheduleState,
  taskViewNameSchema,
  toTimestamp,
  type ChangeSource,
  type Task,
  type ViewClock,
} from '../domain/index.ts';
import {
  addNextStepInput,
  createListInput,
  createTaskInput,
  setMaybeInput,
  setWaitingInput,
  taskIdInput,
  updateTaskInput,
  type Service,
  type TaskView,
} from '../service/index.ts';
import { toOutcome, type Outcome } from './results.ts';

/** Agents have no local day, so Focus looks 24 hours ahead for them. */
const agentClock = (service: Service): ViewClock => {
  const now = new Date();
  return { now: toTimestamp(now), horizon: toTimestamp(new Date(now.getTime() + 24 * 60 * 60 * 1000)), zone: service.timeZone() };
};

/** The task as agents see it: one flat object with its derived status. */
const agentTask = (service: Service, view: TaskView) => ({
  ...view.task,
  status: view.status,
  blocks: view.blocks,
  scheduleState: view.task.schedule === null ? null : scheduleState(view.task.schedule, toTimestamp(new Date()), service.timeZone()),
});

type AgentOperation<S extends z.ZodObject> = {
  readonly description: string;
  readonly input: S;
  readonly readOnly: boolean;
  readonly run: (service: Service, source: ChangeSource, input: z.infer<S>) => Outcome<unknown>;
};

const operation = <S extends z.ZodObject>(op: AgentOperation<S>) => op;

const ok = <V>(value: V) => ({ kind: 'ok', value }) as const;

/** Answers a task mutation with the task's fresh view, so agents see the derived status right away. */
const taskOutcome = (service: Service, outcome: Outcome<Task>): Outcome<unknown> => {
  if (outcome.kind === 'error') return outcome;
  const found = service.task(outcome.value.id);
  return found.kind === 'found' ? ok(agentTask(service, found.view)) : ok(outcome.value);
};

/**
 * Everything agents may do. MCP tools and REST endpoints are both generated from this table.
 * History and restore are intentionally absent, and so is deletion: agents can be undone from the UI.
 */
export const agentOperations = {
  list_tasks: operation({
    description:
      'List tasks. `view` narrows to one built-in view: focus (starred, plus waiting tasks whose reminder is due), ' +
      'next (open, not blocked and not scheduled more than 24 hours ahead, plus maybe tasks whose reminder is due), later (to be done, but not now), waiting, blocked (open with unfinished blockers), ' +
      'scheduled (open, not blocked, and its slot starts more than 24 hours from now), ' +
      'maybe (undecided, kept in sight), done, archive (decided against for good). Omit `view` for all tasks. ' +
      'Focus also includes unfinished tasks scheduled to start within the next 24 hours, or earlier and not done yet. ' +
      'Each task has `scheduleState`: upcoming, now (its slot is running), today (planned for the whole day) or over, or null when unscheduled.',
    input: z.object({ view: taskViewNameSchema.optional(), listId: listIdSchema.optional() }),
    readOnly: true,
    run: (service, _source, input) =>
      ok(
        service
          .tasks()
          .filter((v) => input.view === undefined || inView(input.view, v.task, v.status, agentClock(service)))
          .filter((v) => input.listId === undefined || v.task.listId === input.listId)
          .map((v) => agentTask(service, v)),
      ),
  }),
  get_task: operation({
    description: 'Get one task by id, including what blocks it and what it blocks.',
    input: taskIdInput,
    readOnly: true,
    run: (service, _source, input) => {
      const found = service.task(input.id);
      return found.kind === 'found'
        ? ok(agentTask(service, found.view))
        : { kind: 'error', notFound: true, message: `Task ${input.id} does not exist.` };
    },
  }),
  create_task: operation({
    description: 'Create a task. It can start in a list, blocked by other tasks, already waiting on something outside, in Later, or in Maybe.',
    input: createTaskInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.createTask(source, input))),
  }),
  update_task: operation({
    description: 'Edit a task. Only the fields you pass change. `blockedBy` replaces the whole set of blockers. ' +
      'Starring or scheduling a later, maybe or archived task makes it open.',
    input: updateTaskInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.updateTask(source, input))),
  }),
  complete_task: operation({
    description: 'Mark a task as completed. Tasks it was blocking become available once all their blockers are done.',
    input: taskIdInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.completeTask(source, input.id))),
  }),
  reopen_task: operation({
    description: 'Make a done, later, waiting, maybe or archived task open again.',
    input: taskIdInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.reopenTask(source, input.id))),
  }),
  set_waiting: operation({
    description:
      'Mark a task as waiting on someone or something outside your control. At `remindAt` it asks whether it is still waiting, ' +
      'and then `again` after each time it is. Also changes the reminders of a task already waiting.',
    input: setWaitingInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.setWaiting(source, input))),
  }),
  set_later: operation({
    description: 'Put a task in Later: to be done, but not now. Removes its star and time. reopen_task moves it to Next.',
    input: taskIdInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.setLater(source, input.id))),
  }),
  set_maybe: operation({
    description:
      'Put a task in Maybe: undecided whether it will ever be done, but kept in sight. With `remindAt`, it is offered in Next ' +
      'at that time. Also changes the reminder of a task already in Maybe. Removes its star and time.',
    input: setMaybeInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.setMaybe(source, input))),
  }),
  archive_task: operation({
    description: 'Archive a task the user has decided never to do. It stops blocking other tasks. reopen_task brings it back.',
    input: taskIdInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.archiveTask(source, input.id))),
  }),
  mark_reviewed: operation({
    description: 'Record that a waiting task was checked on and is still waiting. Its next reminder moves one `again` interval from now.',
    input: taskIdInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.markReviewed(source, input.id))),
  }),
  add_next_step: operation({
    description: 'Create a follow-up task that is blocked by an existing task, in the same list. Use it to build sequences.',
    input: addNextStepInput,
    readOnly: false,
    run: (service, source, input) => taskOutcome(service, toOutcome(service.addNextStep(source, input))),
  }),
  list_lists: operation({
    description: 'List the functional lists (e.g. "Buy", "Calls"). A list groups tasks by context; it does not imply order.',
    input: z.object({}),
    readOnly: true,
    run: (service) => ok(service.lists()),
  }),
  create_list: operation({
    description: 'Create a functional list.',
    input: createListInput,
    readOnly: false,
    run: (service, source, input) => toOutcome(service.createList(source, input)),
  }),
} as const;

export type AgentOperationName = keyof typeof agentOperations;

/** Parses raw input for an operation and runs it. Shared by every agent transport. */
export const runAgentOperation = (
  service: Service,
  source: ChangeSource,
  name: AgentOperationName,
  rawInput: unknown,
): Outcome<unknown> => {
  const op = agentOperations[name] as AgentOperation<z.ZodObject>;
  const parsed = op.input.safeParse(rawInput);
  if (!parsed.success) return { kind: 'error', notFound: false, message: z.prettifyError(parsed.error) };
  return op.run(service, source, parsed.data);
};
