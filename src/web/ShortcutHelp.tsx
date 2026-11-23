import { X } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import { keyLabels, shortcuts } from './shortcuts.ts';

const groups = [...new Set(shortcuts.map((s) => s.group))];

const Keys = ({ spec }: { spec: string }) => (
  <span className="keys">
    {keyLabels(spec).map((step, i) => (
      <Fragment key={i}>
        {i > 0 && <span className="then">then</span>}
        {step.map((k) => (
          <kbd key={k}>{k}</kbd>
        ))}
      </Fragment>
    ))}
  </span>
);

export const ShortcutHelp = ({ onClose }: { onClose: () => void }) => {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    dialog.current?.focus();
  }, []);
  return (
    <div className="overlay" onClick={onClose}>
      <div
        ref={dialog}
        className="help"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="help-head">
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="help-columns">
          {groups.map((group) => (
            <section key={group}>
              <h3>{group}</h3>
              <dl>
                {shortcuts
                  .filter((s) => s.group === group)
                  .map((s) => (
                    <div className="help-row" key={s.id}>
                      <dt>{s.label}</dt>
                      <dd>
                        {s.keys.map((k, i) => (
                          <Fragment key={k}>
                            {i > 0 && <span className="or">or</span>}
                            <Keys spec={k} />
                          </Fragment>
                        ))}
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="help-foot">Shortcuts act on the selected task, or on the first one if nothing is selected. They pause while you type in a field.</p>
      </div>
    </div>
  );
};
