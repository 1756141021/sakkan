import { useLayoutEffect, useRef, useState } from 'react';
import { Keyboard, Plus, RotateCcw, X } from 'lucide-react';
import type { InputBinding, InputOverrides } from '@sakkan/shared';
import { saveInputOverrides } from '../api/client';
import { actionIds, actions, type ActionId, type Group } from '../input/actions';
import { label } from '../input/match';
import { useInputs, type Bindings } from '../input/store';
import { Panel } from './components';
import { knownOverrides, planInputEdit, type Transfer } from './inputEdits';
import { useInputRecorder } from './useInputRecorder';
import { useMenu } from './useMenu';
import './input-menu.css';

const title = '快捷鍵和滑鼠';
const instructions = '按下按鍵，或在框裡用滑鼠點、拖、滾';
const groups = new Map<Group, ActionId[]>();
for (const id of actionIds) {
  const group = actions[id].group;
  const ids = groups.get(group);
  if (ids) ids.push(id);
  else groups.set(group, [id]);
}
type Recording = {
  id: ActionId;
  focus: HTMLButtonElement;
  hint?: string;
  conflict?: { transfers: Transfer[]; binding?: InputBinding; base: Bindings };
};

type RowProps = {
  id: ActionId;
  changed: boolean;
  bindings: readonly InputBinding[];
  busy: boolean;
  record: (focus: HTMLButtonElement) => void;
  remove: (index: number) => void;
  reset: (focus: HTMLButtonElement) => void;
};
function InputRow({ id, changed, bindings, busy, record, remove, reset }: RowProps) {
  const { name, fixed } = actions[id];
  return (
    <div className="input-row" data-action={id}>
      <div className="input-name">
        {name}
        {!fixed && changed && (
          <button
            type="button"
            className="icon input-reset"
            title="恢復預設"
            aria-label="恢復預設"
            disabled={busy}
            onClick={(e) => reset(e.currentTarget)}
          >
            <RotateCcw size={12} />
          </button>
        )}
      </div>
      <div className="input-bindings">
        {bindings.length ? (
          bindings.map((binding, index) => {
            const text = label(binding);
            return (
              <span className="input-chip" key={`${text}:${index}`}>
                {text}
                {!fixed && (
                  <button
                    type="button"
                    className="input-remove"
                    aria-label={`拿掉 ${text}`}
                    disabled={busy}
                    onClick={() => remove(index)}
                  >
                    <X size={10} />
                  </button>
                )}
              </span>
            );
          })
        ) : (
          <span className="input-unset">沒有設定</span>
        )}
      </div>
      {!fixed && (
        <button
          type="button"
          className="icon input-add"
          title="加一個按法"
          aria-label={`加一個按法：${name}`}
          disabled={busy}
          onClick={(e) => record(e.currentTarget)}
        >
          <Plus size={12} />
        </button>
      )}
    </div>
  );
}

function ConflictLine({
  transfers,
  accept,
  cancel,
}: {
  transfers: Transfer[];
  accept: () => void;
  cancel: () => void;
}) {
  const message = transfers
    .map(({ binding, conflicts }) => {
      const names = conflicts.map((id) => `「${actions[id].name}」`).join('、');
      return `「${label(binding)}」已經用在${names}`;
    })
    .join('；');
  return (
    <div className="input-conflict">
      <span role="status">{message}</span>
      <button type="button" className="link" onClick={accept} autoFocus>
        改用在這裡
      </button>
      <button type="button" className="input-text-button" onClick={cancel}>
        取消
      </button>
    </div>
  );
}

function useInputSave() {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  async function save(next: InputOverrides) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      // The client replaces the live bindings only after a successful PATCH.
      await saveInputOverrides(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return { saving, error, save };
}

function useInputRecording(
  area: ReturnType<typeof useMenu>['area'],
  open: boolean,
  close: () => void,
  save: (next: InputOverrides) => Promise<void>,
) {
  const [recording, setRecording] = useState<Recording>();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (recording && !recording.conflict) box.current?.focus();
  }, [recording?.id]);

  function stop(restoreFocus = false) {
    resetRecorder();
    if (restoreFocus) recording?.focus.focus({ preventScroll: true });
    setRecording(undefined);
  }
  const resetRecorder = useInputRecorder({
    area,
    box,
    close,
    cancel: open && recording ? () => stop(true) : undefined,
    emit(binding) {
      if (!recording || recording.conflict) return;
      review(recording.id, recording.focus, binding);
    },
  });

  useLayoutEffect(() => {
    if (!open) {
      resetRecorder();
      setRecording(undefined);
    }
  }, [open, resetRecorder]);

  function review(id: ActionId, focus: HTMLButtonElement, binding?: InputBinding, confirmed?: Bindings) {
    resetRecorder();
    const edit = planInputEdit(id, binding, confirmed);
    if ('hint' in edit) setRecording({ id, focus, hint: edit.hint });
    else if ('transfers' in edit) setRecording({ id, focus, conflict: { binding, ...edit } });
    else {
      setRecording(undefined);
      focus.focus({ preventScroll: true });
      if (edit.next) void save(edit.next);
    }
  }
  function start(id: ActionId, focus: HTMLButtonElement) {
    resetRecorder();
    if (useInputs.getState().held.length) useInputs.setState({ held: [] });
    setRecording({ id, focus });
  }
  return { box, recording, start, stop, review };
}

function InputPanel({
  area,
  open,
  close,
}: {
  area: ReturnType<typeof useMenu>['area'];
  open: boolean;
  close: () => void;
}) {
  const inputs = useInputs((s) => s.inputs),
    bindings = useInputs((s) => s.bindings);
  const { saving, error, save } = useInputSave();
  const { box, recording, start, stop, review } = useInputRecording(area, open, close, save);

  function remove(id: ActionId, index: number) {
    stop();
    const { inputs, bindings } = useInputs.getState();
    const next = knownOverrides(inputs);
    next[id] = bindings[id].filter((_, i) => i !== index);
    void save(next);
  }
  function group(group: Group, ids: ActionId[]) {
    return (
      <section key={group} className="input-group" aria-label={group}>
        <h2>{group}</h2>
        {ids.map((id) => {
          const rowRecording = recording?.id === id ? recording : undefined;
          const conflict = rowRecording?.conflict;
          return (
            <div key={id}>
              <InputRow
                id={id}
                changed={!!inputs && Object.hasOwn(inputs, id)}
                bindings={bindings[id]}
                busy={saving}
                record={(focus) => start(id, focus)}
                remove={(index) => remove(id, index)}
                reset={(focus) => review(id, focus)}
              />
              {conflict ? (
                <ConflictLine
                  transfers={conflict.transfers}
                  accept={() => review(id, rowRecording.focus, conflict.binding, conflict.base)}
                  cancel={() => stop(true)}
                />
              ) : rowRecording ? (
                <div className="input-record" ref={box} tabIndex={-1}>
                  <span role="status">{rowRecording.hint ?? instructions}</span>
                </div>
              ) : null}
            </div>
          );
        })}
      </section>
    );
  }
  return open ? (
    <Panel className="background-menu input-menu" role="dialog" aria-label={title}>
      <header>{title}</header>
      <div className="input-groups">{Array.from(groups, ([name, ids]) => group(name, ids))}</div>
      <footer>
        {error && (
          <div className="input-error" role="alert" title={error}>
            {error}
          </div>
        )}
        <button
          type="button"
          className="input-text-button"
          disabled={saving}
          onClick={() => {
            stop();
            void save({});
          }}
        >
          全部恢復預設
        </button>
      </footer>
    </Panel>
  ) : null;
}

export function InputMenu() {
  const { open, setOpen, area, button } = useMenu(true);
  return (
    <div className="background-control" ref={area}>
      <button
        type="button"
        ref={button}
        className="glass background-button"
        title={title}
        aria-label={title}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Keyboard size={14} />
      </button>
      <InputPanel area={area} open={open} close={() => setOpen(false)} />
    </div>
  );
}
