import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { PARALLEL_AUTHOR, type Agent, type Message, type ThreadSummary } from '@parallel/shared';
import { MessageText } from '../src/comments/MessageText';
import { Handoff } from '../src/comments/Handoff';
import { Bubble } from '../src/comments/Bubble';
import type { Scene } from '../src/canvas/geometry';
vi.mock('../src/comments/Thread', () => ({ ThreadCard: () => null }));
const agent = { kind: 'pi', name: '畫師' } as Agent;
it('marks only Parallel messages with a faint style and 14px Info icon', () => {
  const text = (author: string | null) =>
    renderToStaticMarkup(<MessageText agent={agent} message={{ role: 'agent', author, text: '說明' } as Message} />);
  expect(text(PARALLEL_AUTHOR)).toMatch(/parallel-message.*width="14".*height="14".*Parallel.*說明/);
  expect(text(null)).not.toContain('parallel-message');
  expect(text('ink')).not.toContain('<svg');
});
it('handoff has a 14px terminal button and disables it while a managed turn is running', () => {
  const button = (busy: boolean) => renderToStaticMarkup(<Handoff work="work" session="session" busy={busy} />);
  expect(button(false)).toContain('title="交給終端"');
  expect(button(false)).toContain('width="14"');
  expect(button(false)).not.toContain('disabled');
  expect(button(true)).toContain('disabled');
  expect(button(true)).toContain('title="做完這一則再交"');
});
it('skipped bubble renders only the user avatar without a clock or spinner', () => {
  const html = renderToStaticMarkup(
    <Bubble
      thread={{ id: 'test', state: 'skipped', anchor_x: 1, anchor_y: 1 } as ThreadSummary}
      agent={agent}
      scene={{ sessions: [] } as unknown as Scene}
      view={{ x: 0, y: 0, scale: 1 }}
      size={{ width: 1, height: 1 }}
    />,
  );
  expect(html).toContain('av-user');
  expect(html).not.toMatch(/class="(?:clock|spinner|reply-dot)|av-pi/);
  expect(html).toContain('未送出');
});
