import { useEffect, useRef } from 'react';

/**
 * Every keyboard shortcut in the app. The key handler and the help overlay both read
 * this table. A key is a single `KeyboardEvent.key`, `mod+<key>` (Ctrl, or ⌘ on macOS),
 * or a two-key sequence such as `g f`.
 */
export const shortcuts = [
  { id: 'help', group: 'General', keys: ['?'], label: 'Show keyboard shortcuts' },
  { id: 'newTask', group: 'General', keys: ['n'], label: 'New task' },
  { id: 'undo', group: 'General', keys: ['mod+z'], label: 'Undo the last change (repeat to go further back)' },

  { id: 'goFocus', group: 'Go to', keys: ['g f', '1'], label: 'Focus' },
  { id: 'goNext', group: 'Go to', keys: ['g n', '2'], label: 'Next' },
  { id: 'goLater', group: 'Go to', keys: ['g l', '3'], label: 'Later' },
  { id: 'goWaiting', group: 'Go to', keys: ['g w', '4'], label: 'Waiting' },
  { id: 'goBlocked', group: 'Go to', keys: ['g b', '5'], label: 'Blocked' },
  { id: 'goScheduled', group: 'Go to', keys: ['g s', '6'], label: 'Scheduled' },
  { id: 'goMaybe', group: 'Go to', keys: ['g m', '7'], label: 'Maybe' },
  { id: 'goDone', group: 'Go to', keys: ['g d', '8'], label: 'Done' },
  { id: 'goArchive', group: 'Go to', keys: ['g a', '9'], label: 'Archive' },
  { id: 'goBoard', group: 'Go to', keys: ['g o', '0'], label: 'Board' },
  { id: 'goHistory', group: 'Go to', keys: ['g h'], label: 'History' },

  { id: 'down', group: 'Selected task', keys: ['j', 'ArrowDown'], label: 'Select next task' },
  { id: 'up', group: 'Selected task', keys: ['k', 'ArrowUp'], label: 'Select previous task' },
  { id: 'open', group: 'Selected task', keys: ['Enter', 'o'], label: 'Open or close the task' },
  { id: 'close', group: 'Selected task', keys: ['Escape'], label: 'Close the task / clear selection' },
  { id: 'complete', group: 'Selected task', keys: ['x'], label: 'Mark done (or reopen)' },
  { id: 'doneThen', group: 'Selected task', keys: ['c'], label: 'Done, and add the task that comes next' },
  { id: 'star', group: 'Selected task', keys: ['s'], label: 'Star / unstar (Focus)' },
  { id: 'schedule', group: 'Selected task', keys: ['d'], label: 'Schedule (type “fri”, “15:00”, “tomorrow 9:30 1h”, “in 2h”…)' },
  { id: 'later', group: 'Selected task', keys: ['z'], label: 'Move to Later: to be done, but not now' },
  { id: 'waiting', group: 'Selected task', keys: ['w'], label: 'Mark as waiting (type when to be reminded)' },
  { id: 'reviewed', group: 'Selected task', keys: ['r'], label: 'Still waiting: ask again later' },
  { id: 'maybe', group: 'Selected task', keys: ['m'], label: 'Move to Maybe (type when to be reminded, or leave it empty)' },
  { id: 'archive', group: 'Selected task', keys: ['a'], label: 'Archive (or bring back)' },
  { id: 'putInNext', group: 'Selected task', keys: ['p'], label: 'Put in Next' },
  { id: 'blocker', group: 'Selected task', keys: ['b'], label: 'Add a blocker' },
  { id: 'then', group: 'Selected task', keys: ['t'], label: 'Add a next step after this task' },
  { id: 'list', group: 'Selected task', keys: ['l'], label: 'Move to a list' },
  { id: 'edit', group: 'Selected task', keys: ['e'], label: 'Edit title' },
  { id: 'delete', group: 'Selected task', keys: ['#', 'Delete'], label: 'Delete' },

  { id: 'saveClose', group: 'Inside a task', keys: ['mod+Enter'], label: 'Save and close' },

  { id: 'boardSelect', group: 'Board', keys: ['v'], label: 'Select and move things' },
  { id: 'boardHand', group: 'Board', keys: ['h'], label: 'Move around (or hold Space, or scroll)' },
  { id: 'boardTask', group: 'Board', keys: ['n'], label: 'New task where the pointer is (or double-click)' },
  { id: 'boardFind', group: 'Board', keys: ['f', '/'], label: 'Put an existing task on the board: find it by title or notes, then click where it goes' },
  { id: 'boardText', group: 'Board', keys: ['t'], label: 'Write text' },
  { id: 'boardRectangle', group: 'Board', keys: ['r'], label: 'Rectangle' },
  { id: 'boardDiamond', group: 'Board', keys: ['d'], label: 'Diamond' },
  { id: 'boardEllipse', group: 'Board', keys: ['o'], label: 'Ellipse' },
  { id: 'boardArrow', group: 'Board', keys: ['a'], label: 'Arrow (Shift keeps it at 45° steps)' },
  { id: 'boardLine', group: 'Board', keys: ['l'], label: 'Line' },
  { id: 'boardPen', group: 'Board', keys: ['p'], label: 'Draw' },
  { id: 'boardEraser', group: 'Board', keys: ['e'], label: 'Erase drawings and text' },
  { id: 'boardOpen', group: 'Board', keys: ['Enter'], label: 'Open the selected task' },
  { id: 'boardComplete', group: 'Board', keys: ['x'], label: 'Mark the selected tasks done (or reopen)' },
  { id: 'boardRemove', group: 'Board', keys: ['Delete', 'Backspace'], label: 'Take the selection off the board' },
  { id: 'boardCopy', group: 'Board', keys: ['mod+c'], label: 'Copy the selection (pasting a task that is still on the board makes a copy of it)', browser: true },
  { id: 'boardCut', group: 'Board', keys: ['mod+x'], label: 'Cut the selection (pasting brings the same tasks back)', browser: true },
  { id: 'boardPaste', group: 'Board', keys: ['mod+v'], label: 'Paste where the pointer is; text from elsewhere becomes text', browser: true },
  { id: 'boardSelectAll', group: 'Board', keys: ['mod+a'], label: 'Select everything' },
  { id: 'boardFit', group: 'Board', keys: ['!'], label: 'Show everything (Shift+1)' },
  { id: 'boardEscape', group: 'Board', keys: ['Escape'], label: 'Clear the selection' },
] as const;

export type ShortcutId = (typeof shortcuts)[number]['id'];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

const keyName: Record<string, string> = { ArrowDown: '↓', ArrowUp: '↑', Enter: '↵', Escape: 'Esc', Delete: 'Del', Backspace: '⌫' };

/** Renders one key spec as the labels of the keys to press, e.g. `mod+z` → ["⌘", "Z"]. */
export const keyLabels = (spec: string): string[][] =>
  spec.split(' ').map((step) =>
    step.split('+').map((part) => (part === 'mod' ? (isMac ? '⌘' : 'Ctrl') : (keyName[part] ?? part.toUpperCase()))),
  );

/** The first key of a shortcut, for tooltips: "Add to Focus (S)". */
export const hint = (id: ShortcutId): string => {
  const spec = shortcuts.find((s) => s.id === id)?.keys[0] ?? '';
  return keyLabels(spec).map((step) => step.join('+')).join(' then ');
};

const eventKey = (e: KeyboardEvent): string => {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  return (e.metaKey || e.ctrlKey) && !e.altKey ? `mod+${key}` : key;
};

const SEQUENCE_TIMEOUT_MS = 1200;

/** Enter on a button or link reached by keyboard presses it, as anywhere else. */
const isPressing = (e: KeyboardEvent): boolean =>
  e.key === 'Enter' && e.target instanceof HTMLElement && e.target.closest('button, a, summary') !== null;

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null;

/**
 * Routes key presses to handlers. Ignores keys typed into fields, except `mod+Enter`.
 * A handler that is absent leaves the key to the browser. A key can mean different things on
 * different pages (N adds a task to a list, or to the board): the shortcut that has a handler wins.
 */
export const useShortcuts = (handlers: Partial<Record<ShortcutId, () => void>>) => {
  const latest = useRef(handlers);
  latest.current = handlers;
  const pending = useRef<{ key: string; at: number } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const key = eventKey(e);
      if ((isTyping(e.target) || isPressing(e)) && key !== 'mod+Enter') return;
      if (e.altKey || ((e.metaKey || e.ctrlKey) && !key.startsWith('mod+'))) return;

      const prefix = pending.current !== null && Date.now() - pending.current.at < SEQUENCE_TIMEOUT_MS ? pending.current.key : null;
      pending.current = null;
      const pressed = prefix === null ? key : `${prefix} ${key}`;
      const match = shortcuts.find((s) => (s.keys as readonly string[]).includes(pressed) && latest.current[s.id] !== undefined);
      const handler = match === undefined ? undefined : latest.current[match.id];
      if (handler !== undefined) {
        e.preventDefault();
        handler();
        return;
      }
      if (prefix === null && shortcuts.some((s) => s.keys.some((k) => k.startsWith(`${key} `)))) {
        pending.current = { key, at: Date.now() };
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
};
