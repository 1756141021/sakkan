import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { defaultModelChoice, type ModelCatalog, type ModelChoice } from '@sakkan/shared';
import { api } from '../api/client';
import type { Scene } from '../canvas/geometry';
import type { Target } from './model';
import { modelChoice, saveModelChoice } from './modelChoice';
import { useComments } from './state';
import { useModelMenuPosition } from './useModelMenuPosition';

type Data = { catalog?: ModelCatalog; error?: string; loading?: boolean };
// Shown until the next answer arrives; every request still goes to the server, which owns the cache lifetime.
const knownCatalogs = new Map<string, ModelCatalog>();
function selection(choice: ModelChoice, catalog?: ModelCatalog) {
  const id = choice.model ?? catalog?.current?.model;
  const model = catalog?.models.find((m) => m.id === id);
  const effort = choice.effort ?? (id === catalog?.current?.model ? catalog?.current?.effort : undefined);
  return { model, effort };
}
export function ModelTag({
  choice,
  catalog,
  open,
  onToggle,
  disabled,
}: {
  choice: ModelChoice;
  catalog?: ModelCatalog;
  open: boolean;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const { model, effort } = selection(choice, catalog);
  const name = model?.name ?? (choice.model ? '模型名稱未取得' : '預設');
  const displayedEffort = model ? effort : choice.effort;
  const label = name + (displayedEffort ? ` · ${displayedEffort}` : '');
  return (
    <button
      type="button"
      className="agent-trigger model-trigger"
      aria-label={`模型：${label}`}
      aria-expanded={open}
      disabled={disabled}
      onClick={onToggle}
      title={label}
    >
      <span>{name}</span>
      {displayedEffort && <span className="model-effort-label">· {displayedEffort}</span>}
      <ChevronDown size={12} />
    </button>
  );
}
export function ModelOptions({
  data,
  choice,
  onChoose,
  disabled,
}: {
  data: Data;
  choice: ModelChoice;
  onChoose: (choice: ModelChoice) => void;
  disabled?: boolean;
}) {
  const { catalog, loading, error } = data;
  const { model, effort } = selection(choice, catalog);
  const usesDefaultModel = choice.model === null;
  return (
    <>
      <div className="model-rows">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={usesDefaultModel}
          onClick={() => onChoose(defaultModelChoice)}
        >
          <span>agent 預設</span>
          {usesDefaultModel && <Check size={13} />}
        </button>
        {loading ? (
          <p role="status">讀取中…</p>
        ) : error ? (
          <p role="alert">{error}</p>
        ) : catalog?.models.length ? (
          catalog.models.map((option) => (
            <button
              type="button"
              key={option.id}
              disabled={disabled}
              aria-pressed={choice.model === option.id}
              onClick={() =>
                onChoose({
                  model: option.id,
                  effort: !choice.effort || option.efforts.includes(choice.effort) ? choice.effort : null,
                })
              }
            >
              <span title={option.name}>{option.name}</span>
              {option.detail && <small title={option.detail}>{option.detail}</small>}
              {choice.model === option.id && <Check size={13} />}
            </button>
          ))
        ) : (
          <p>agent 沒有回傳可用的模型</p>
        )}
      </div>
      <div className="model-efforts" role="group" aria-label="思考強度">
        <small>思考強度</small>
        {!loading &&
          !error &&
          (model?.efforts.length ? (
            <div>
              {model.efforts.map((level) => (
                <button
                  type="button"
                  key={level}
                  disabled={disabled}
                  aria-pressed={effort === level}
                  onClick={() => onChoose({ model: choice.model, effort: level })}
                >
                  {level}
                  {effort === level && <Check size={13} />}
                </button>
              ))}
            </div>
          ) : (
            <p>這個模型不能調</p>
          ))}
      </div>
    </>
  );
}
export function ModelPicker(props: { scene: Scene; target: Target & { agentId: string } }) {
  if (props.scene.agents.find((a) => a.id === props.target.agentId)?.kind === 'external')
    return (
      <div className="agent-picker model-picker">
        <button type="button" className="agent-trigger model-trigger" disabled>
          agent 自己決定
        </button>
      </div>
    );
  return <ManagedModelPicker {...props} />;
}
function ManagedModelPicker({ scene, target }: { scene: Scene; target: Target & { agentId: string } }) {
  const open = useComments((s) => s.modelMenu);
  const sending = useComments((s) => s.sending);
  const draftChoice = useComments((s) => s.draft?.modelChoice);
  const { id } = scene.work;
  const choice = modelChoice(scene, target, draftChoice);
  const data = useModelCatalog(id, target.agentId, open);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  useModelMenuPosition(ref, popup);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !popup.current?.contains(target))
        useComments.setState({ modelMenu: false });
    };
    window.addEventListener('pointerdown', close, true);
    return () => window.removeEventListener('pointerdown', close, true);
  }, [open]);
  const choose = async (next: ModelChoice) => {
    if (saving || sending) return;
    setSaving(true);
    setSaveError('');
    try {
      await saveModelChoice(id, target, next);
    } catch (error) {
      setSaveError(reason(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="agent-picker model-picker" ref={ref}>
      <ModelTag
        choice={choice}
        catalog={data.catalog}
        open={open}
        disabled={sending}
        onToggle={() => {
          setSaveError('');
          useComments.setState({ modelMenu: !open, menu: false });
        }}
      />
      {open &&
        createPortal(
          <div
            className="glass agent-menu model-menu"
            aria-label="模型和思考強度"
            ref={popup}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <ModelOptions data={data} choice={choice} onChoose={choose} disabled={saving || sending} />
            {saveError && <p role="alert">{saveError}</p>}
          </div>,
          document.body,
        )}
    </div>
  );
}
function useModelCatalog(id: string, agent_id: string, open: boolean) {
  const key = `${id}:${agent_id}`;
  const [state, setState] = useState<Data & { key: string }>(() => ({ key, catalog: knownCatalogs.get(key) }));
  // Data from another agent or work is never shown; start from what this agent's last answer was.
  const data: Data = state.key === key ? state : { catalog: knownCatalogs.get(key) };
  const setData = (update: (previous: Data) => Data) =>
    setState((previous) => ({
      ...update(previous.key === key ? previous : { catalog: knownCatalogs.get(key) }),
      key,
    }));
  // Ask as soon as the pill appears so it can show the default model name; the server caches the answer.
  useEffect(() => {
    return load(id, agent_id, setData);
  }, [id, agent_id]);
  useEffect(() => {
    if (open) return load(id, agent_id, setData);
  }, [open, id, agent_id]);
  return data;
}
function load(id: string, agent_id: string, setData: (update: (previous: Data) => Data) => void) {
  const key = `${id}:${agent_id}`;
  let active = true;
  setData((previous) => ({ catalog: previous.catalog, loading: true }));
  void api('getAgentModels', { params: { id, agent_id } }).then(
    (catalog) => {
      if (!active) return;
      knownCatalogs.set(key, catalog);
      setData(() => ({ catalog }));
    },
    (error: unknown) => {
      if (active) setData((previous) => ({ catalog: previous.catalog, error: reason(error) }));
    },
  );
  return () => {
    active = false;
  };
}
function reason(error: unknown) {
  return error instanceof Error ? error.message : '無法讀取或儲存模型設定';
}
