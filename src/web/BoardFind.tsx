import { useMemo, useRef, useState } from 'react';
import { cardIdOf, homeView, isSettled, type TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { useClickOutside } from './clickOutside.ts';
import type { Model } from './model.ts';
import { viewMeta } from './TaskPage.tsx';

const SHOWN = 40;

/** A few words of the notes around where `word` was found in them. */
const snippet = (notes: string, word: string): string => {
  const at = notes.toLowerCase().indexOf(word);
  const from = Math.max(0, at - 30);
  const text = notes.slice(from, at + word.length + 60).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${text}${at + word.length + 60 < notes.length ? '…' : ''}`;
};

type Found = { readonly view: TaskView; readonly onBoard: boolean; readonly inNotes: string | null };

/**
 * Every task whose title or notes hold all the typed words. Unfinished tasks that are not on the board yet come
 * first, then ones already on it, then finished ones.
 */
const search = (model: Model, query: string): Found[] => {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== '');
  const rank = (f: Found): number => (isSettled(f.view.status.kind) ? 2 : f.onBoard ? 1 : 0);
  return model.views
    .flatMap((view): Found[] => {
      const title = view.task.title.toLowerCase();
      const notes = view.task.notes.toLowerCase();
      if (!words.every((w) => title.includes(w) || notes.includes(w))) return [];
      const fromNotes = words.find((w) => !title.includes(w));
      return [{ view, onBoard: model.board.some((i) => i.id === cardIdOf(view.task.id)), inNotes: fromNotes === undefined ? null : snippet(view.task.notes, fromNotes) }];
    })
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, SHOWN);
};

/** Finds a task by its title or notes, to put it on the board. */
export const BoardFind = ({ model, onPick, onClose }: { model: Model; onPick: (id: TaskId) => void; onClose: () => void }) => {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useClickOutside(true, (target) => box.current?.contains(target) === true || target.closest('.board-find-button') !== null, onClose);
  const found = useMemo(() => search(model, query), [model, query]);

  const moveTo = (i: number) => {
    setActive(i);
    list.current?.querySelector(`[data-index="${i}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  return (
    <div className="board-find" ref={box} role="dialog" aria-label="Put a task on the board" onPointerDown={(e) => e.stopPropagation()}>
      <input
        autoFocus
        className="text-input"
        placeholder="Find a task by its title or notes…"
        aria-label="Find a task"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') moveTo(Math.min(active + 1, found.length - 1));
          else if (e.key === 'ArrowUp') moveTo(Math.max(active - 1, 0));
          else if (e.key === 'Enter') {
            const chosen = found[active];
            if (chosen !== undefined) onPick(chosen.view.task.id);
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            onClose();
          } else return;
          e.preventDefault();
        }}
      />
      <div className="board-find-results" ref={list} role="listbox" aria-label="Tasks">
        {found.length === 0 ? (
          <div className="picker-empty">No task has that in its title or notes.</div>
        ) : (
          found.map(({ view, onBoard, inNotes }, i) => {
            const taskList = view.task.listId === null ? undefined : model.listsById.get(view.task.listId);
            const home = homeView(view.status);
            return (
              <button
                key={view.task.id}
                type="button"
                role="option"
                aria-selected={i === active}
                data-index={i}
                className={`board-find-option${isSettled(view.status.kind) ? ' is-finished' : ''}`}
                onMouseMove={() => setActive(i)}
                onClick={() => onPick(view.task.id)}
              >
                <span className="board-find-title">{view.task.title}</span>
                {inNotes !== null && <span className="board-find-notes">{inNotes}</span>}
                <span className="board-find-meta">
                  {taskList !== undefined && (
                    <span className={`board-list c-${taskList.color}`}>
                      <span className="list-dot" /> {taskList.name}
                    </span>
                  )}
                  <span className="board-status">
                    {viewMeta[home].icon} {viewMeta[home].title}
                  </span>
                  {onBoard && <span className="board-find-tag">On the board: moves it</span>}
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
