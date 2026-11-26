# Sakkan（作鑑）

Sakkan 是一個跑在自己電腦上的網頁平台，讓人和 AI agent 在同一塊無限畫布上溝通。agent 把生成的圖放上畫布；人在畫布上排列、編輯，對任何地方按右鍵選取或畫一個區域，就能留言給指定的 agent。留言會連同選區的截圖和圖片位置一起送過去，agent 處理完在同一個氣泡裡回覆。

平台只負責溝通。生圖、修圖、拼圖這些事由 agent 用自己的工具完成。第一版支援 Claude Code 和 pi，可以在 Windows、macOS、Linux 上使用。

## 現在能做什麼

建立和切換作品，拖進或貼上圖片、影片、SVG、動圖和網頁，移動縮放、切換版本、刪除復原、換背景。右鍵選圖或畫區留言給 Claude Code 或 pi，回覆出現在同一個氣泡。agent 用 Sakkan 的 MCP 工具放圖、加版本和圖層、寫備註和標記，改動可以在歷史面板一筆一筆復原；agent 要你允許某個動作時，畫布上會跳出詢問讓你選。對話也可以交給終端接著聊。

## 安裝

需要 Node.js 22 以上和 pnpm。

```bash
cd app
pnpm install
pnpm build
```

## 啟動

在你平常工作的資料夾執行啟動指令。作品會存在這個資料夾底下的 `SakkanWorks/`，平台啟動的 agent 也在這個資料夾工作。

```bash
# Windows
<Sakkan 資料夾>\sakkan.cmd

# macOS、Linux
<Sakkan 資料夾>/sakkan
```

啟動後終端機會印出一次性的登入網址，用瀏覽器打開就能進入。伺服器只監聽本機 `127.0.0.1:8800`。

直接執行後端時可加 `--open`（`node <Sakkan 資料夾>/app/server/dist/index.js --env <工作資料夾> --open`），讓預設瀏覽器自動開啟並登入；同一個環境的 Sakkan 已開著時，只會再開一次瀏覽器。

後端加上 `--debug` 可在終端逐行顯示除錯紀錄，並寫到 `<工作資料夾>/SakkanWorks/.sakkan/logs/debug-<yyyyMMdd-HHmmss>.log`；和 `--open` 一起用時，請先關閉同一個環境原本開著的 Sakkan。

## 操作

| 操作 | Windows、Linux | macOS |
| --- | --- | --- |
| 平移畫布 | 左鍵拖曳空白處 | 同左 |
| 縮放 | 滾輪 | 滾輪或觸控板雙指 |
| 移動、縮放圖片 | 左鍵拖曳圖片、拉四角（Shift 自由縮放） | 同左 |
| 選取 | 右鍵點一下 | 右鍵（雙指點按）點一下 |
| 刪除 | 中鍵點一下，或選中後按 Delete | 選中後按 Delete |
| 復原、重做 | Ctrl+Z、Ctrl+Shift+Z | ⌘Z、⌘⇧Z |

## 作品怎麼存

一張畫布就是一個作品，所有改動自動存檔。每個作品是 `SakkanWorks/` 裡的一個資料夾，用建立的日期時間加一段代號命名，例如 `2026-11-19_1430_k3f9q2/`；作品改名不會改資料夾名稱。裡面有資料庫檔 `work.db`、作品清單用的縮圖 `cover.webp`，原圖放在 `images/`，留言的截圖放在 `selections/`。資料夾和檔名只用英文字母和數字，原檔名裡的中文和符號會換成 `_` 或拿掉（`酒杯.png` 存成 `image_v1.png`），作品名稱和原檔名記在資料庫裡，畫面上照樣顯示。備份或搬家直接複製資料夾。封存的東西不會自動刪除。

從舊版升級時，Sakkan 啟動後會自動改名作品根目錄和設定資料夾。若新舊目錄同時存在，請先手動處理啟動訊息列出的目錄。升級後請用新的一次性網址登入，並在畫布上重新按「交給終端」取得新指令。

## 開發

```bash
cd app
SAKKAN_ENV=<放測試作品的資料夾> pnpm dev   # 前端 5173，後端 8800
pnpm format                                  # 排版
pnpm -r typecheck
pnpm -r test
```

程式分成三個套件：`shared`（前後端共用的資料格式和接口定義）、`server`（後端）、`web`（畫布網頁）。

## 技術

Node.js 22 + TypeScript。後端 fastify、Node 內建的 `node:sqlite`、sharp；前端 React、Vite、react-konva、zustand。

## 授權

預設背景的花草插畫由 [florilegium](https://github.com/kevinraymond/florilegium) 產生（MIT 授權），授權全文在 `app/web/public/backgrounds/LICENSE-florilegium.txt`。
