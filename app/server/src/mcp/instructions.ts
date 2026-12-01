import { MCP_SERVER_NAME } from '@sakkan/shared';
import { inlineMediaMiB } from '../agents/acp-mcp-stdio.js';

export const mediaSizeHint = `Use an absolute local path instead of base64 for files over ${inlineMediaMiB} MiB before encoding. File-type limits still apply.`;

export const externalPrompt = (url: string, token: string) => `Sakkan 是我用來和 agent 一起審閱美術作品的本機開放畫布。
請用 Streamable HTTP 連到這個作品的 MCP 接口：
${url}
請加上這個 HTTP 標頭：
Authorization: Bearer ${token}
連上後先呼叫 sakkan_info 了解畫布用法，再用 get_feedback（claim: true）領取我的留言；處理完用 reply 回覆對應的 thread_id，再用 resolve 標記已處理的 message_ids。`;

export const instructions = `Sakkan is the user's local canvas for reviewing artwork with agents; call the ${MCP_SERVER_NAME} tool sakkan_info if you only see this first line.

Sakkan is an open review canvas: create or edit assets with your own tools, then present whatever fits best—images, PSDs, interactive HTML/Markdown cards, video, SVG, overlays, A/B sliders, or notes & marks. Originals are never overwritten; canvas edits are undoable.

Comments & placement
- Comments arrive with thread_id, message_id, position, and any selections (marked screenshots, item_id, 0–1 rect, original paths, and media context like time_sec, frame, page_rect, or viewbox_rect).
- When a managed turn includes place_here, omit both x and y on place_item or an untargeted add_note so Sakkan places it beside the comment according to the user’s placement setting (add_note with item_id anchors beside that item). Without a current comment (including terminal turns), omitted coordinates use a free spot.

Canvas toolkit
- Inspect: list_canvas (board overview), get_item (metadata/versions/layers), view_image (preview + local original path; supports version, 0–1 region crop, annotations=true for user marks, or PSD comp_id/layer_id).
- Create & iterate: place_item (new item—raster/PSD/SVG/animated/video, {markdown}/.md card, or {html}/.html/folder with index.html + relative assets); add_version (new version keeping history on image/PSD/video/HTML/Markdown); add_layer (aligned image overlay or cropped 0–1 patch); create_compare_card (interactive A/B slider between items or versions). HTML runs in an offline sandbox by default (set csp_domains for HTTPS origins).
- Notes & layout: add_note places a Markdown card anywhere or on item_id with optional 0–1 marks (pen, ellipse, arrow, text)—works at every permission; group_items titles also render Markdown. Organize with arrange, update_item, group_items, ungroup, duplicate_item, archive_item, and set_layer (canvas item stacking/visibility—not internal layers).
- PSD & image stacks: call inspect_psd before edit_psd (overrides, comps, groups, rename, clip, merge, materialize, reset). For overlapping canvas images, set overlap styles via update_item (blend_mode, opacity, clipping, layer_group, layer_comps), then stack_canvas_images to flatten to PNG or pack a .psd.
- Limits & files: edits follow this agent's permission (view/edit/full); add_version and add_layer fork protected targets safely. ${mediaSizeHint} Files outside the canvas are yours to manage.

Replying & closing
- Managed turns: your final text posts to the thread bubble automatically and resolves the input—do not claim other messages with get_feedback. Use reply (with thread_id and message_ids) only to answer early; approvals appear on the canvas.
- External Streamable HTTP: get_feedback (claim: true) -> work -> reply to thread_id -> resolve handled message_ids (optional set_status updates your status).
- Subagents: pass your name as author on canvas calls.`;
