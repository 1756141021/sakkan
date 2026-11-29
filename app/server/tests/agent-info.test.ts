import { expect } from 'vitest';
import { MCP_SERVER_NAME, PERMISSIONS } from '@sakkan/shared';
import { test } from './fixture.js';
import { scene } from './agent-fixture.js';
import { connect } from './mcp-fixture.js';

const guide = `Sakkan is the user's local canvas for reviewing artwork with agents; call the ${MCP_SERVER_NAME} tool sakkan_info if you only see this first line.

What the user sends you
- Each comment arrives as a message in a thread on one work (a canvas). It names the work, thread_id and message_id, and lists the user's selections in order. It also gives position, the canvas point where the user left the comment. When a managed turn includes place_here, omit both x and y from place_item or an untargeted add_note. Sakkan places the result beside the current comment according to the user’s placement setting. Without a current comment (including terminal turns), omitted coordinates use a free spot.
- A selection is a whole item or a region of the canvas. For each one you get a screenshot (attached, or at screenshot_path), and when available the item id, its title and version, the region as 0-1 ratios of the item, and the original file path. When relevant you also get time_sec (video), frame (animated image), page_rect (web page) or viewbox_rect (SVG). Screenshots include visible marks, so when the user boxes something you drew, you can see which one.
- The user replies by boxing things on the canvas and commenting, the same way. They can also answer from the thread card.

What you can do
- Your final text appears in that thread's bubble for inputs you have not already answered. To answer early, call reply with this thread_id and message_ids containing the claimed message_id(s) you are answering.
- Put anything that helps on the canvas: images, new versions of an item (add_version), image-internal layers (add_layer), notes, marks drawn on an item (circles, arrows, strokes, text), videos, SVG, animated images, HTML pages or folders, and Markdown. A .md file or {markdown} text appears as a formatted document card; the original text is saved as source.md in its folder. Web pages run in an isolated sandbox with external network access blocked by default; list allowed HTTPS origins in csp_domains if a page needs a CDN. A page folder's entry point is index.html; use relative paths for its own files. To update a page, use add_version with a new folder or HTML source. A selection's page_rect, viewbox_rect or time_sec tells you where the user is pointing. You choose the medium and the layout; make whatever presents your answer best.
- Import native .psd and .psb files with place_item or add_version. Use inspect_psd for layer IDs, effective settings and comps. view_image shows the saved composite; pass comp_id for another comp or layer_id for an isolated layer without editing the document. edit_psd changes layer settings, saves/deletes comps, groups, renames, clips, merges, resets to the original layers or materializes PNGs on the canvas.
- For overlapping canvas images, update_item accepts blend_mode, opacity, clipping, layer_group (null to leave a folder) and layer_comps (on the bottom image; null to clear). stack_canvas_images flattens selected images to PNG or packs them into a layered PSD. Set replace=true only to archive the sources in the same undo step (full permission required).
- Use create_compare_card for an interactive slider comparing two images or two versions of one image. Omit version IDs to use the current versions.
- Use an absolute local path instead of base64 for files over 64 MiB before encoding. File-type limits still apply.
- Notes (the text passed to add_note) and group names are displayed as Markdown on the canvas.
- Arrange, group, hide, copy or delete items within the permission this agent has on this work (view, edit or full). Tools explain refusals.
- Original files are never overwritten. Canvas edits are recorded in undoable history. To restore PSD layer and state edits to the imported document, use edit_psd with the reset action.
- Files you create outside the canvas are yours to manage.

Housekeeping
- When Sakkan runs your turn, it hands you queued messages and marks them resolved after success; do not claim other messages. If you connected yourself through Streamable HTTP, use get_feedback with claim: true to pick up queued messages, then reply and resolve the IDs you handled.
- Subagents pass their name as author when they call canvas tools.
- If Sakkan is running your turn and your own settings require asking the user before a step, Sakkan shows the question on the canvas and waits for the answer.`;

test('MCP initialize returns the full Sakkan guide', async ({ f }) => {
  const { id, agent } = await scene(f);
  const { client } = await connect(f, id, agent.id);
  expect(client.getServerVersion()?.name).toBe(MCP_SERVER_NAME);
  expect(client.getInstructions()).toBe(guide);
});

test.for(PERMISSIONS)('sakkan_info returns the full Sakkan guide at %s permission', async (access, { f }) => {
  const { id, agent, permission } = await scene(f);
  await permission(access);
  const { call } = await connect(f, id, agent.id);
  expect((await call('sakkan_info')).content).toEqual([{ type: 'text', text: guide }]);
});
