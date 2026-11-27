import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/noto-sans-tc/400.css';
import './ui/tokens.css';
import './home.css';
import './ui/background.css';
import './ui/agent.css';
import { AGENT_COLORS } from '@sakkan/shared';
import { useOutsideComments } from './comments/useOutsideComments';
import { BackgroundMenu } from './ui/BackgroundMenu';
import { Backdrop } from './canvas/Backdrop';
import { flushBackground, useBackgroundDraft } from './api/background';
import { cover, flushView, run, start, useSpace } from './api/workspace';
import { bindCanvasKeys } from './canvas/shortcuts';
import { canvasEscape, canvasKeyAction } from './canvas/keyboardActions';
import { Canvas } from './canvas/Canvas';
import { Works } from './ui/Works';
import { Toast } from './ui/components';
import { bindDebugReports } from './debugReport';
function App() {
  useOutsideComments();
  const scene = useSpace((s) => s.scene);
  const draft = useBackgroundDraft((s) => s.draft);
  const setting = draft && draft.id === scene?.work.id ? draft.setting : scene?.work.background_json;
  useEffect(() => {
    const unbindDebug = bindDebugReports(window);
    run(start);
    const prevent = (e: Event) => e.preventDefault();
    const unbindKeys = bindCanvasKeys({ escape: canvasEscape, action: canvasKeyAction });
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
    return () => {
      clearInterval(clock);
      window.removeEventListener('pagehide', save);
      document.removeEventListener('visibilitychange', visibility);
      document.removeEventListener('contextmenu', prevent);
      unbindKeys();
      unbindDebug();
    };
  }, []);
  useEffect(() => {
    document.title = scene ? `${scene.work.title} – Sakkan` : 'Sakkan';
  }, [scene?.work.title]);
  return (
    <main>
      {scene && setting && <Backdrop id={scene.work.id} setting={setting} />}
      {scene && <Canvas key={scene.work.id} scene={scene} />}
      {scene && setting && <BackgroundMenu id={scene.work.id} setting={setting} />}
      <Works />
      <Toast />
    </main>
  );
}
document.documentElement.style.setProperty('--claude-name', AGENT_COLORS['claude-code']);
document.documentElement.style.setProperty('--pi-name', AGENT_COLORS.pi);
createRoot(document.getElementById('root')!).render(<App />);
