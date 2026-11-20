import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans-tc/400.css';
import './ui/tokens.css';
import './home.css';
import './ui/background.css';
import './ui/agent.css';
import { AGENT_COLORS } from '@parallel/shared';
import { useOutsideComments } from './comments/useOutsideComments';
import { BackgroundMenu } from './ui/BackgroundMenu';
import { Backdrop } from './canvas/Backdrop';
import { flushBackground, useBackgroundDraft } from './api/background';
import { cover, flushView, history, remove, run, select, start, useSpace } from './api/workspace';
import { canvasShortcuts } from './canvas/shortcuts';
import { escapeComments } from './comments/state';
import { Canvas } from './canvas/Canvas';
import { Works } from './ui/Works';
import { Toast } from './ui/components';
function App() {
  useOutsideComments();
  const scene = useSpace((s) => s.scene);
  const draft = useBackgroundDraft((s) => s.draft);
  const setting = draft && draft.id === scene?.work.id ? draft.setting : scene?.work.background_json;
  useEffect(() => {
    run(start);
    const prevent = (e: Event) => e.preventDefault();
    const keys = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === 'Escape' && !document.querySelector('.work-list,.rename,.background-menu')) {
        const closed = escapeComments();
        if (closed) {
          if (closed === 'draft') select(null);
          e.preventDefault();
          return;
        }
      }
      if (
        e.target instanceof Element &&
        (e.target.closest('input,textarea,select') || (e.target instanceof HTMLElement && e.target.isContentEditable))
      )
        return;
      const action = canvasShortcuts().action(e);
      if (action === 'undo' || action === 'redo') {
        e.preventDefault();
        run(() => history(action));
      } else if (action === 'delete') {
        const { scene, selected } = useSpace.getState();
        if (!scene || !selected) return;
        e.preventDefault();
        if (!e.repeat) run(() => remove(scene.work.id, selected));
      } else if (e.key === 'Escape' && !document.querySelector('.work-list,.rename')) select(null);
    };
    const save = () => {
        run(() => cover(true));
        run(() => flushView());
        run(flushBackground);
      },
      visibility = () => {
        if (document.hidden) save();
      };
    let captured = '';
    const clock = setInterval(() => {
      const { scene, dirty } = useSpace.getState();
      if (scene && dirty) {
        const next = `${scene.work.id}:${dirty}`;
        if (captured !== next)
          run(async () => {
            await cover();
            captured = next;
          });
      }
    }, 60000);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', visibility);
    document.addEventListener('contextmenu', prevent);
    document.addEventListener('keydown', keys);
    return () => {
      clearInterval(clock);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('contextmenu', prevent);
      document.removeEventListener('keydown', keys);
    };
  }, []);
  useEffect(() => {
    document.title = scene ? `${scene.work.title} – Parallel` : 'Parallel';
  }, [scene?.work.title]);
  return (
    <main>
      {scene && setting && <Backdrop id={scene.work.id} setting={setting} />}
      {scene && <Canvas key={scene.work.id} scene={scene} />}
      {scene && setting && <BackgroundMenu key={`background:${scene.work.id}`} id={scene.work.id} setting={setting} />}
      <Works />
      <Toast />
    </main>
  );
}
document.documentElement.style.setProperty('--claude-name', AGENT_COLORS['claude-code']);
document.documentElement.style.setProperty('--pi-name', AGENT_COLORS.pi);
createRoot(document.getElementById('root')!).render(<App />);
