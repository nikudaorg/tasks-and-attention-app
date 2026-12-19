import { Maximize2, Star, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { homeView, isSettled, type BoardItem, type BoardItemId, type Card } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { strokePath, TEXT_PX, type Camera, type Point, type Size } from './boardView.ts';
import type { Model } from './model.ts';
import { CheckButton, SchedulePill } from './TaskRow.tsx';
import { viewMeta } from './TaskPage.tsx';

/** What the board page adds on top of the drawing: what is selected, and what is being moved right now. */
export type BoardInteraction = {
  readonly selected: ReadonlySet<BoardItemId>;
  /** Items being dragged, and how far so far. Saved only when the drag ends. */
  readonly moving: { readonly ids: ReadonlySet<BoardItemId>; readonly by: Point } | null;
  /** A card being resized, at its new size so far. */
  readonly resizing: { readonly id: BoardItemId; readonly w: number; readonly h: number } | null;
  /** Text being edited in place is drawn by the page, not here. */
  readonly editingText: BoardItemId | null;
  /** The card that asks whether to take its unfinished task off the board. */
  readonly confirmingRemove: BoardItemId | null;
  readonly onOpen: (taskId: TaskView['task']['id']) => void;
  readonly onRemove: (card: Card, view: TaskView) => void;
  readonly onConfirmRemove: (card: Card) => void;
  readonly onCancelRemove: () => void;
};

/** A task's card: its title, where it stands, and the start of its notes. Finished tasks are crossed out. */
const TaskCard = ({
  card,
  view,
  model,
  size,
  interaction,
}: {
  card: Card;
  view: TaskView;
  model: Model;
  size: { readonly w: number; readonly h: number };
  interaction: BoardInteraction | null;
}) => {
  const { task, status } = view;
  const list = task.listId === null ? undefined : model.listsById.get(task.listId);
  const home = homeView(status);
  const finished = isSettled(status.kind);
  const confirming = interaction?.confirmingRemove === card.id;
  return (
    <div
      className={`board-card${finished ? ' is-finished' : ''}${list === undefined ? '' : ` c-${list.color} in-list`}`}
      style={{ width: size.w, minHeight: size.h }}
    >
      <div className="board-card-head">
        {interaction === null ? <span className={`check${status.kind === 'done' ? ' checked' : ''}`} /> : <CheckButton view={view} />}
        <span className="board-card-title">{task.title}</span>
      </div>
      <div className="board-card-meta">
        {task.focused && <Star size={12} className="board-star" fill="currentColor" aria-label="Starred" />}
        {list !== undefined && (
          <span className="board-list">
            <span className="list-dot" /> {list.name}
          </span>
        )}
        {home !== 'next' && home !== 'done' && (
          <span className="board-status">
            {viewMeta[home].icon} {viewMeta[home].title}
          </span>
        )}
        <SchedulePill view={view} />
      </div>
      {task.notes.trim() !== '' && <p className="board-card-notes">{task.notes}</p>}
      {interaction !== null &&
        (confirming ? (
          <div className="board-card-confirm" onPointerDown={(e) => e.stopPropagation()}>
            <span>Take it off the board? The task stays.</span>
            <button type="button" className="danger-button" autoFocus onClick={() => interaction.onConfirmRemove(card)}>
              Remove
            </button>
            <button type="button" className="link-button" onClick={interaction.onCancelRemove}>
              Keep
            </button>
          </div>
        ) : (
          <span className="board-card-actions">
            <button type="button" className="icon-button" aria-label={`Open “${task.title}”`} title="Open (double-click, or Enter)" onClick={() => interaction.onOpen(task.id)}>
              <Maximize2 size={13} />
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label={`Take “${task.title}” off the board`}
              title={finished ? 'Take off the board' : 'Take off the board (asks first)'}
              onClick={() => interaction.onRemove(card, view)}
            >
              <X size={14} />
            </button>
          </span>
        ))}
    </div>
  );
};

const ItemContent = ({ item, model, interaction }: { item: BoardItem; model: Model; interaction: BoardInteraction | null }) => {
  switch (item.kind) {
    case 'card': {
      const view = model.byId.get(item.taskId);
      if (view === undefined) return null;
      const resized = interaction?.resizing?.id === item.id ? interaction.resizing : item;
      return <TaskCard card={item} view={view} model={model} size={resized} interaction={interaction} />;
    }
    case 'text':
      return (
        <div className={`board-text c-${item.color}`} style={{ fontSize: TEXT_PX[item.size] }}>
          {item.text}
        </div>
      );
    case 'stroke': {
      const d = strokePath(item.points);
      return (
        <svg className={`board-stroke c-${item.color}`} width="1" height="1" aria-hidden="true">
          <path className="stroke-hit" d={d} strokeWidth={item.width + 14} data-hit={item.id} />
          <path className="stroke-line" d={d} strokeWidth={item.width} />
        </svg>
      );
    }
  }
};

/**
 * The board's items, drawn as `camera` sees them on a viewport of `size`. Without `interaction` it is a still
 * picture, as in the board that shows up in the corner while a task is dragged.
 */
export const BoardWorld = ({
  model,
  camera,
  size,
  interaction,
  children,
}: {
  model: Model;
  camera: Camera;
  size: Size;
  interaction: BoardInteraction | null;
  /** More to draw in board coordinates, above the items. */
  children?: ReactNode;
}) => (
  <div
    className="board-world"
    style={{
      transform: `translate(${size.width / 2 - camera.cx * camera.zoom}px, ${size.height / 2 - camera.cy * camera.zoom}px) scale(${camera.zoom})`,
    }}
  >
    {model.board.map((item) => {
      if (interaction?.editingText === item.id) return null;
      const by = interaction?.moving?.ids.has(item.id) === true ? interaction.moving.by : { x: 0, y: 0 };
      const selected = interaction?.selected.has(item.id) === true;
      return (
        <div
          key={item.id}
          className={`board-item is-${item.kind}${selected ? ' is-selected' : ''}`}
          data-item-id={item.id}
          data-hit={item.kind === 'stroke' ? undefined : item.id}
          style={{ left: item.x + by.x, top: item.y + by.y, zIndex: item.z }}
        >
          <ItemContent item={item} model={model} interaction={interaction} />
          {selected && item.kind === 'card' && interaction?.selected.size === 1 && <span className="resize-handle" data-resize={item.id} />}
        </div>
      );
    })}
    {children}
  </div>
);

/** The dotted paper under the board, moving and scaling with it. */
export const paperStyle = (camera: Camera, size: Size): React.CSSProperties => {
  const step = 24 * camera.zoom;
  return {
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${size.width / 2 - camera.cx * camera.zoom}px ${size.height / 2 - camera.cy * camera.zoom}px`,
  };
};
