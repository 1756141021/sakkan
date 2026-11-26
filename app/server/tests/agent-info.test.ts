import { expect } from 'vitest';
import { MCP_SERVER_NAME, PERMISSIONS } from '@sakkan/shared';
import { test } from './fixture.js';
import { scene } from './agent-fixture.js';
import { connect } from './mcp-fixture.js';

const guide = `Sakkan is the user's local canvas for reviewing artwork with agents; call the ${MCP_SERVER_NAME} tool sakkan_info if you only see this first line.

What the user sends you
- Each comment arrives as a message in a thread on one work (a canvas). It names the work, thread_id and message_id, and lists the user's selections in order. It also gives position, the canvas point where the user left the comment, in the same coordinates as place_item and add_note (x, y is an item's top-left corner). The thread's bubble is pinned at position and, like a selection's bubble, sits at the top-right corner of what it refers to, so an item whose top-right corner is at position (x = position.x - width) lines up with the bubble instead of being covered by it.
- A selection is a whole item or a region of the canvas. For each one you get a screenshot (attached, or at screenshot_path), and when available the item id, its title and version, the region as 0-1 ratios of the item, and the original file path. When relevant you also get time_sec (video), frame (animated image), page_rect (web page) or viewbox_rect (SVG). Screenshots include visible marks, so when the user boxes something you drew, you can see which one.
- The user replies by boxing things on the canvas and commenting, the same way. They can also answer from the thread card.

What you can do
- Your final text appears in that thread's bubble if you haven't already replied there during this turn. Use reply with this thread_id to answer early.
- Put anything that helps on the canvas: images, new versions of an item (add_version), image-internal layers (add_layer), notes, and marks drawn on an item (circles, arrows, strokes, text), videos, SVG, animated images, and HTML pages or folders (a folder's entry point is index.html; reference its own files with relative paths). HTML runs in an isolated sandbox, can be interactive, and is opened by the user with a double click; list allowed HTTPS origins in csp_domains if it needs a CDN. You choose the medium and the layout; make whatever presents your answer best.
- Arrange, group, hide, copy or delete items within the permission this agent has on this work (view, edit or full). Tools explain refusals.
- Original files are never overwritten; every change is recorded in the work's history, which the user can step back through.
- Files you create outside the canvas are yours to manage.

Housekeeping
- Sakkan queues the user's messages, hands them to you and marks them resolved after a successful turn; do not claim other messages.
- Subagents pass their name as author when they call canvas tools.
- If Sakkan is running your turn and your own settings require asking the user before a step, Sakkan shows the question on the canvas and waits for the answer.`;

test('MCP initialize returns the full Sakkan guide', async ({ f }) => {
  const { id, agent } = await scene(f);
  const { client } = await connect(f, id, agent.id);
  expect(client.getInstructions()).toBe(guide);
});

test.for(PERMISSIONS)('sakkan_info returns the full Sakkan guide at %s permission', async (access, { f }) => {
  const { id, agent, permission } = await scene(f);
  await permission(access);
  const { call } = await connect(f, id, agent.id);
  expect((await call('sakkan_info')).content).toEqual([{ type: 'text', text: guide }]);
});
