# Sakkan（作鑑）

> **IMAGENATION IS ALL YOU NEED**

Sakkan 是一個跑在本機電腦上的無限畫布審稿平台，讓創作者與 AI agent 在同一塊畫布上直接對圖溝通。agent 把產出放上畫布、整理圖層與備註；你在畫布上排列、比對、標註、對任何位置右鍵框選留言，留言會連同選區截圖、圖片路徑與座標送給指定的 agent，處理完直接在同一個氣泡裡回覆。

平台只負責溝通與檢視——生圖、修圖、拼圖、寫網頁都由各個 agent 用自己的工具完成，並統一透過 Sakkan 內建的 23 個 MCP 工具操作畫布。

## 支援的 Agent

- **內建自動偵測**：**Claude Code**、**pi**、**agy**、**Codex**（支援 Windows、macOS、Linux）
- **外部 Agent**：右鍵選單「接上其他 agent」提供一鍵複製提示詞（含 Streamable HTTP MCP 網址與驗證碼），可接入任何支援 MCP 的 AI 工具

## 功能一覽

- **無限畫布與多媒體**
  - 拖放或貼上 **圖片（PNG/JPG/WebP）、PSD/PSB、影片（MP4/WebM）、SVG、動圖、HTML 網頁（單檔或資料夾）、Markdown 文件（`.md`）**
  - 版本切換、刪除復原、逐筆歷史面板、多選（`Ctrl`/`Shift` 點選與 `Shift` 框選）、分組與排整齊、吸附對齊輔助線與點格、自訂背景與底紋
  - 影片原地播放與定格成圖；HTML 網頁與 Markdown 文件卡於本機沙盒原地互動；支援畫布內互動式拉桿**對比卡**
- **PSD／PSB 分層引擎與畫布重疊活圖層**
  - 原生解析 `.psd`/`.psb`（27 種 PS 混合模式、雙遮罩、剪裁遮色片、圖層資料夾、互斥單選差分組、組合膠囊、五種圖層合併與一鍵還原原檔），由 WebGL2 合成器即時呈現
  - 畫布上任意兩張以上圖片只要重疊即可自動浮出同款**重疊圖層面板**，支援混合模式、剪裁遮色片、原地合併、另存組合與無損打包成原生 `.psd`
- **畫師檢視與精修工具**
  - **黑白明度檢查**（`Alt+G`）與 **水平鏡像翻轉**（`Alt+H`），純檢視不改動原圖與座標
  - **軟邊遮罩橡皮擦**（非破壞性遮罩，貫通畫布即時預覽、截圖、PNG 匯出與 `.psd` 原生遮罩）
  - **局部框選裁切**（自由／原比例／1:1／16:9／4:3，直接剪出新圖卡）
  - **吸色滴管放大鏡**（`I`，11×11 像素放大、HEX／RGB／HSL 複製、一鍵貼成迷你色票卡）
  - **畫布快速搜尋定位**（`Ctrl+K` / `⌘K`，搜尋圖卡、備註、群組、對話與 PSD 圖層）
- **多 Agent 協作**
  - 氣泡即時顯示 agent 思考／工具呼叫進度，支援 `/` 指令與技能選單、每段對話獨立選擇模型與思考強度
  - 權限與輸入詢問卡（支援工具批准、單選、自由文字、密碼與數值輸入，敏感內容不落盤）
  - **換 Agent 交接摘要**（0 秒整理進度與相關素材，一鍵轉交其他 agent 接手）；Claude Code 與 pi 另支援「交給終端」續聊
  - 支援自訂使用者名稱與圓形裁切頭像、介面縮放（50%～400%）、氣泡大小、新產出方位與完整自訂快捷鍵／滑鼠操作

## 安裝

需要 **Node.js 22 以上** 與 **pnpm**。

```bash
git clone https://github.com/1756141021/sakkan.git
cd sakkan/app
pnpm install
pnpm build
```

## 啟動與首次設定

伺服器只監聽本機 **`127.0.0.1:8800`**（主服務）與 **`127.0.0.1:8801`**（網頁與 Markdown 文件沙盒）。

### 日常啟動（推薦）

- **Windows**：在檔案總管直接**點兩下 `sakkan.cmd`**（自動開啟瀏覽器並登入），或在終端機執行：
  ```powershell
  .\sakkan.cmd --open
  ```
- **macOS / Linux**：
  ```bash
  ./sakkan --open
  ```

首次啟動（尚無 `config.json`）時，畫面會開啟「**設定資料夾**」精靈，讓你指定：
1. **agent 的環境資料夾**：agent 工作與讀取設定／技能（如 `CLAUDE.md`、`AGENTS.md`）的目錄
2. **作品資料夾**：所有作品的存放位置

設定會儲存在專案根目錄的 `config.json`，日後可在右上角「設定 → 資料夾」隨時調整。

### 進階啟動參數

- 不自動開瀏覽器（只在終端印出一次性登入網址）：省略 `--open` 直接執行 `.\sakkan.cmd` 或 `./sakkan`
- 指定單次環境資料夾（會覆寫 `config.json`）：
  ```bash
  ./sakkan --env /path/to/workspace --open
  ```
- 除錯模式（逐行印出請求、MCP 工具、agent 行為與按鍵判斷，並寫入 `<作品資料夾>/.sakkan/logs/debug-<yyyyMMdd-HHmmss>.log`）：
  ```bash
  ./sakkan --debug --open
  ```

## 常用操作

所有快捷鍵與滑鼠手勢皆可在右上角「**設定 → 快捷鍵和滑鼠**」自由修改。

| 操作 | Windows / Linux | macOS |
| --- | --- | --- |
| 平移畫布 | 左鍵拖曳空白處，或 `Space` + 左鍵拖曳 | 同左 |
| 縮放畫布 | 滾輪（`Ctrl` + `=` / `-` / `0`） | 滾輪或雙指（`⌘` + `=` / `-` / `0`） |
| 選取／移動／縮放物件 | 左鍵點選、拖曳、拉四角（`Shift` 自由縮放） | 同左 |
| 多選物件 | `Ctrl` / `Shift` + 左鍵點選，或 `Shift` + 左鍵框選 | `⌘` / `Shift` + 左鍵點選，或 `Shift` + 左鍵框選 |
| 選取並跟 agent 說話 | 右鍵點一下，或右鍵拖曳畫選區（`Ctrl` + 右鍵加選） | 右鍵（雙指點按）點選或拖曳（`⌘` + 右鍵加選） |
| 建組／解散 | `Ctrl+G` / `Ctrl+Shift+G` | `⌘G` / `⌘⇧G` |
| 復原／重做 | `Ctrl+Z` / `Ctrl+Shift+Z`（或 `Ctrl+Y`） | `⌘Z` / `⌘⇧Z` |
| 刪除 | 中鍵點一下，或選中後按 `Delete` | 選中後按 `Delete` |
| 畫布快速搜尋 | `Ctrl+K` | `⌘K` |
| 黑白明度／水平翻轉 | `Alt+G` / `Alt+H` | `⌥G` / `⌥H` |
| 吸色滴管 | `I` | `I` |
| 操作網頁或 Markdown 卡 | 雙擊物件原地互動，`Esc` 退出 | 同左 |

## 給 AI Agent 的 MCP 接口

內建 agent 會自動接上目前作品的 MCP；外部 agent 可從畫布右鍵選單點「**接上其他 agent**」複製連線提示詞（含 Streamable HTTP 網址與 `Authorization: Bearer <token>`）。連上後呼叫 `sakkan_info` 即可取得精簡版完整操作指南。

畫布本身是開放的——agent 可用自己的工具生圖、修圖或寫網頁，再依情境自由選擇最適合的呈現方式：

| 想做什麼 | 可用工具 |
| --- | --- |
| 了解畫布與看圖 | `sakkan_info`、`list_canvas`、`get_item`、`view_image`（裁切、含標註、PSD 圖層／組合，並回傳原檔路徑） |
| 放素材、出新版與對比 | `place_item`（圖／PSD／影片／SVG／動圖／HTML 網頁或資料夾／Markdown）、`add_version`（保留歷史出新版）、`add_layer`（對齊疊圖／局部測試）、`create_compare_card`（互動 A/B 拉桿對比卡） |
| 寫備註與畫標記 | `add_note`（Markdown 備註，可附於物件旁並加上筆畫、橢圓、箭頭或文字標記，任何權限皆可用） |
| 操作 PSD 與重疊圖層 | `inspect_psd` → `edit_psd`（原生 PSD 圖層／組合／合併／重置）；`update_item`（設定畫布重疊混合模式／不透明度／剪裁／資料夾／組合）＋ `stack_canvas_images`（展平 PNG 或打包 `.psd`） |
| 整理畫布物件 | `arrange`、`update_item`、`group_items`、`ungroup`、`set_layer`（調整畫布物件前後層與顯示／隱藏）、`duplicate_item`、`archive_item` |
| 收發留言與狀態 | `get_feedback`（外部接線用 `claim: true`）、`reply`、`resolve`、`set_status`（內建託管回合結束時會自動回覆並結案） |

## 作品怎麼存

一張畫布就是一個作品，所有改動自動存檔。每個作品在作品資料夾內各自獨立（如 `2026-12-01_1430_k3f9q2/`），內含 SQLite 資料庫 `work.db`、縮圖 `cover.webp`、原檔 `images/` 與留言截圖 `selections/`。資料夾與內部檔名僅使用英數字，作品名稱與中文原檔名記於資料庫中；備份或搬家直接複製作品資料夾即可，手動複製出的副本會自動從複製時刻分岔 agent 記憶。封存的項目不會自動刪除。

## 開發

程式採 pnpm workspace，分為 `shared`（共用 schema 與契約）、`server`（後端與 MCP）、`web`（畫布前端）三個套件：

```powershell
# Windows (PowerShell)
cd app
$env:SAKKAN_ENV = "C:\path\to\test-env"
pnpm dev   # 前端 5173，後端 8800
```

```bash
# macOS / Linux
cd app
SAKKAN_ENV=/path/to/test-env pnpm dev
```

常用檢查指令（在 `app/` 目錄執行）：

```bash
pnpm format           # Prettier 排版
pnpm format:check     # 檢查排版
pnpm -r typecheck     # 三套件型別檢查
pnpm -r build         # 三套件建置
pnpm -r test          # 執行測試
```

## 技術與授權

- **技術棧**：Node.js 22 + TypeScript；後端 Fastify、`node:sqlite`、sharp、ag-psd；前端 React、Vite、react-konva、WebGL2、Zustand。
- **專案授權**：本專案採用 **GNU AGPL-3.0** 開源授權，詳見 [LICENSE](LICENSE)。
- **素材授權**：預設背景的花草插畫由 [florilegium](https://github.com/kevinraymond/florilegium) 產生（MIT 授權），授權全文見 `app/web/public/backgrounds/LICENSE-florilegium.txt`。
