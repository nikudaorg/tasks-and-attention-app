import { Plus } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { isSettled, type TaskId } from '../domain/index.ts';
import type { TaskView } from '../service/index.ts';
import { groupByList, type Model } from './model.ts';

/** A search-as-you-type popover for choosing an unfinished task. */
export const TaskPicker = ({
  model,
  exclude,
  label,
  openNonce,
  onPick,
}: {
  model: Model;
  exclude: ReadonlySet<TaskId>;
  label: string;
  /** Opens the picker whenever this changes to a positive value. */
  openNonce: number;
  onPick: (id: TaskId) => void;
}) => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openNonce > 0) setOpen(true);
  }, [openNonce]);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);

  const options = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = model.views
      .filter((v: TaskView) => !isSettled(v.status.kind) && !exclude.has(v.task.id))
      .filter((v) => q === '' || v.task.title.toLowerCase().includes(q))
      .slice(0, 30);
    const { loose, groups } = groupByList(matching, model);
    return [...loose, ...groups.flatMap((g) => g.tasks)];
  }, [model, exclude, query]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current !== null && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const pick = (id: TaskId) => {
    onPick(id);
    setOpen(false);
    setQuery('');
  };

  return (
    <div className="picker" ref={root}>
      <button type="button" className="mini-button" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Plus size={13} /> {label}
      </button>
      {open && (
        <div className="picker-pop" role="dialog" aria-label={label}>
          <input
            autoFocus
            className="text-input"
            placeholder="Search tasks…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, options.length - 1));
              else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
              else if (e.key === 'Enter') {
                const chosen = options[active];
                if (chosen !== undefined) pick(chosen.task.id);
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setOpen(false);
              } else return;
              e.preventDefault();
            }}
          />
          {options.length === 0 ? (
            <div className="picker-empty">No matching unfinished tasks.</div>
          ) : (
            options.map((v, i) => {
              const list = v.task.listId === null ? undefined : model.listsById.get(v.task.listId);
              const startsList = list !== undefined && options[i - 1]?.task.listId !== list.id;
              return (
                <Fragment key={v.task.id}>
                  {startsList && (
                    <div className={`picker-list c-${list.color}`}>
                      <span className="list-dot" /> {list.name}
                    </div>
                  )}
                  <button
                    type="button"
                    className={`picker-option${list === undefined ? '' : ' in-list'}`}
                    data-active={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(v.task.id)}
                  >
                    <span className="label">{v.task.title}</span>
                  </button>
                </Fragment>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
