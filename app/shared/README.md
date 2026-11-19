# @parallel/shared

前後端皆從 `@parallel/shared` 匯入。`index.ts` 是公開入口；不需從 `dist/` 或各個 schema 檔案直接匯入。

| 功能 | 定義位置 | 使用方式 |
| --- | --- | --- |
| 埠號、縮圖尺寸、角色及種類 | `constants.ts` | 前後端及 Vite 設定共用 |
| 作品、清單、原檔、agent、session | `schemas/work.ts` | `workSchema`（`Work`）、`workSummarySchema`（`WorkSummary`）、`fileSchema`（`FileRecord`）、`agentSchema`（`Agent`）、`sessionSchema`（`Session`） |
| 物件、版本、來源關係、圖層 | `schemas/item.ts` | `itemSchema`、`versionSchema`、`lineageSchema`、`imageLayerSchema` |
| 對話、訊息、選區、歷史 | `schemas/discussion.ts`、`schemas/history.ts` | `threadSchema`、`messageSchema`、`selectionSchema`、`historyEntrySchema` |
| SSE 與資料表 events | `events.ts` | `eventSchema` 驗證 `{seq,type,payload}`；`eventRowSchema` 驗證解碼後的儲存資料 |
| REST | `rest/index.ts`；依功能拆至 `works.ts`、`canvas.ts`、`media.ts`、`discussion.ts` | `rest.<名稱>` 提供 `method`、含 `/api` 的 `path`、`request`、`response`；型別使用 `RequestOf<'patchItem'>` 等 |

REST 請求 schema 驗證 `{params, query, headers, body}` 中該路由使用的部分。路由從框架請求中只取契約宣告的欄位；例如只從 HTTP 標頭取 `last-event-id`。錯誤的 `rev` 回 `rest.patchItem.errors[409]`（`{latest: Item}`）。路徑和查詢中的整數可傳字串；解析後為數字。

`listWorks` 預設列出未封存作品，傳 `{query: {archived: '1'}}` 只列封存作品；每列比 `Work` 多 `unread_count`、`busy` 和 `has_cover`。`createWork` 的 `body` 可傳 `{}`、指定 `title` 或用 `copy_settings_from` 複製另一作品的 agent 設定和背景（含獨立圖檔，不含 session）。`patchWork` 至少要給 `title`、`background_json` 或 `viewport_json`（`null` 或 `{x, y, scale}`，`scale` 範圍 0.1～4）。忙碌時改名回 `409 {reason}`；改名、`archiveWork`、`restoreWork` 會送 `work.updated`，payload 是 `Work`。變更背景也送 `work.updated`，不寫 history；儲存視窗位置不送事件。`background_json` 是 `{kind:'garden'}`（預設）、`{kind:'none'}` 或 `{kind:'image',sha,brightness,blur}`。`putBackground` 以 PUT `/api/works/:id/background` 送圖片二進位，回傳 `Work`，亮度預設 0.45（0.2～1），模糊預設 0（0～24px）。`revealWork` 開啟作品資料夾，回 `{ok: true}`。

物件路徑 `/api/works/:id/items/:item_id` 中，`id` 是作品，`item_id` 是物件。`patchItem`（PATCH）可傳 `{rev, current_version_id}` 切換版本；`archiveItem`（DELETE）封存，`restoreItem`（POST 到 `/restore`）還原。同一物件的 `/versions` 用 GET（`listVersions`）取得按 `num` 遞增的 `Version[]`，用 POST（`createVersion`）新增版本。`getThread` 和 `patchThread` 則在 `/api/works/:id/threads/:thread_id` 讀取、修改指定作品的對話。

`putCover` 送原始 PNG 位元組（`body: Uint8Array`），回 `{ok: true}`；`getCover` 取回 WebP 位元組。`getBlob`、`getThumb` 的 `params` 都要帶作品 `id` 及原檔 `sha`，縮圖另帶 `size`；`fileSchema.rel_path` 的值相對於作品資料夾，新原檔以 `/` 分隔，讀取時也支援舊作品的 `\`。

表欄位使用 snake_case；`*_json` 在共用介面中是解碼後的 JSON，布林欄位使用 `boolean`。`getWork` 回傳活躍物件的畫布欄位與 `current_version` 摘要，不包含原圖。上傳的檔案／剪貼簿圖片在 multipart 解碼後以 `Uint8Array` 驗證；URL 只接受 HTTP(S)。留言選區的 `screenshot` 是 PNG data URL，保存後回應中的 `screenshot_blob` 是 SHA-256。空白處留言傳空的 `selections`。下載的回應驗證二進位內容，SSE 回應逐個事件驗證。

從 `app/` 執行 `pnpm dev` 或 `pnpm build` 會先編譯 shared；`pnpm -r typecheck` 和 `pnpm -r test` 可直接讀原始碼。
