# 小白下厨 Kitchen Helper

小白下厨是一款面向厨房新手的 AI 做饭陪练应用。项目把“选菜、备菜、跟做、求助、记录、推荐”串成一条完整链路，让用户不只是浏览菜谱，而是在厨房里一步一步把一道菜做完。

当前仓库包含 Web 前端、Node.js 后端、SQLite 数据库、链接导入与视频转攻略能力、本地 Whisper 转写服务，以及 Capacitor Android 工程。

## 用户与厨友广场

1. 在「我的」选择「注册新账号」，输入账号和至少 8 位密码。旧账号直接登录，首次登录时自动升级密码存储。编辑资料可设置昵称、头像和简介，修改密码会退出所有设备。
2. 在「我的」或「交流」点「＋ 发菜谱」，填写菜名、人数、食材和步骤。可选一张 JPG、PNG、WebP 图片或一个 MP4、WebM 视频，单个文件最多 80 MB。选择保存私有或发布到广场。已保存的菜谱可在「我的菜谱」更换媒体、公开或设为私有。
3. 在「交流」上下滑动查看最新作品，点作者看个人主页。可关注、点赞、评论、收藏菜谱，点「查看菜谱」继续备菜与跟做。选择「写心得」可发文字帖。手机上传的视频用作作品展示，逐步分段请使用下面的链接导入流程。
4. 两台设备要连接同一个后端。启动时会自动创建数据表，上传文件保存在后端工作目录的 `data/uploads/`。备份时一起保存 SQLite 数据库和这个目录。旧版设备上没有账号归属的本地收藏与交流数据不会自动发布到账号。

## 视频导入与计时的使用方法

首次运行请先完成[本地开发](#本地开发)中的配置。安卓端还需要[打包并连接后端](#android-真机演示)。升级时先更新后端，再安装新 APK。旧 APK 可以继续使用同步导入接口，断线恢复需要新客户端和新后端配合。

### 3. 视频按步骤播放

1. 登录后，在首页点「导入视频或文档链接生成菜谱」，选择「视频链接」，粘贴可访问的视频页面地址，点「开始识别」。
2. 点「进入详情」→「先备菜再跟做」→「食材已备齐，开始做菜」。切换步骤后，点「播放本步片段」可从该步起点播放，到终点自动暂停。再次点击可以重播。
3. 旧菜谱保留原来的时间轴。要使用新的定位逻辑，请重新导入原链接。

导入页会显示后台当前阶段和已等待的秒数。可以点「返回首页，稍后再看」，再用同一设备、账号和后端地址打开导入页。手机断网时会自动重连，同一任务重试只保存一份菜谱。即使首页筛选条件排除了新菜谱，也能从导入结果或导入历史直接打开详情。

已保存的结果可在后台重启后找回。尚未保存的任务运行在后台进程中，处理期间请保持电脑和服务运行。若后台重启导致任务丢失，检查菜谱库后再重新识别。主动发起一次新识别会创建新任务。

后端优先读取带时间的字幕和章节，缺少有效字幕时尝试用 Whisper 转写。修复了中文讲解被误判为噪声的问题，支持解析 WebVTT、B 站 JSON 字幕和 JSON3 的时间单位。生成菜谱后，按动作和先后顺序匹配时间段，避免把片头菜名当成具体操作，或把同一段分给两步。

- **有模型密钥**时，模型负责整理菜谱。字幕或章节用于核对时间，缺乏依据的步骤保留原视频供对照。
- **无模型密钥**时，至少需要两条带起止时间的做菜动作才能生成视频草稿。请核对转写、食材用量和实际烹饪时间。文章导入仍需配置模型。
- **播放方式**为记录原视频的起止秒数，不会导出独立 MP4。直链播放器支持区间播放。平台嵌入播放器和外链只能按平台能力跳转或显示参考时间，视频直链过期时请重新导入。

### 4. 厨房计时与提醒

在跟做页打开「步骤与设置」，可选建议时长，或展开「自定义计时」，填写分钟和秒数后点「开始计时」。可设 1 秒至 179 分 59 秒，同时保留一个计时器。切换步骤不会重置倒计时，刷新页面或重新打开应用会按保存的截止时间恢复。暂停会撤销已安排的系统提醒，继续后重新安排，取消后清除计时。缺少权限时，底部步骤按钮上方会显示「开启锁屏提醒」。

- 安卓端首次使用请允许通知。若提示精确闹钟未开启，点「开启锁屏提醒」，按系统提示授权后回到应用。未授权时请保持应用在前台。浏览器端请保持页面打开。
- 开启监听后可以说「计时五分钟」「计时三十秒」「暂停计时」「继续计时」「取消计时」。本次修复了识别文字后的指令解析，包含「继续计时」误翻页的问题。手机麦克风识别和朗读音色属于其他任务。

### 测试结果与复测方法

| 范围 | 已验证结果 |
| --- | --- |
| 自动化回归 | Node.js 15 项、Python 4 项通过，覆盖任务重试、账号隔离、保存回滚、时间轴、字幕、计时指令、转写质量和音轨回退等 |
| 导入恢复 | Chrome 模拟提交响应和完成响应丢失，只生成一份菜谱。保留「15 分钟内」筛选可打开 25 分钟的导入结果并跟做。重启测试后端后，可按原任务编号取回已保存的结果 |
| Android 14 模拟器 · 本次联调 | 导入 [B 站西红柿炒鸡蛋](https://www.bilibili.com/video/BV1SW4y1f7Tc/)，中途离开页面并模拟断网，重连后生成 1 份 21 步草稿。逐段实播核对起止时间，末段重播通过。验证未授权提示、授权后自动安排提醒以及 15 秒锁屏通知 |
| 浏览器 | 已验证视频定位、到点暂停和重播，以及跨步骤计时、暂停继续、刷新恢复、到时只提醒一次、取消后无提醒 |
| Android 14 模拟器 · Debug APK | 从首页导入同一份番茄炒蛋样本，有字幕时 3 段，无字幕时 Whisper 转写得到 4 段，全部逐段实播通过 |
| 真实 B 站链接 | [番茄炒鸡蛋样本](https://www.bilibili.com/video/BV13p411d7oQ/) 在无密钥模式下生成 10 段，模拟器逐段核对起止点通过。转写存在同音错字，分段数会随源字幕和转写结果变化 |
| 安卓计时 | 已验证跨步骤保留截止时间、暂停和取消撤销闹钟、继续重新安排、未授权提示、授权后锁屏收到系统通知、解锁后显示结束 |

**验证范围**包括本地真实 Whisper 转写、无密钥草稿和模拟模型响应。尚未验证实体手机的后台省电策略与实际响铃、真实云端模型生成质量、抖音和小红书的完整导入流程。语音计时测试使用已识别的文字。

安装 Node.js 依赖和下文的 Whisper 环境后，在仓库根目录用 PowerShell 复跑 19 项自动化测试。上述浏览器和 APK 联调需另行操作。

```powershell
npm run build
node --import tsx --test tests/*.test.mjs tools/voice-command.test.mjs
.\tools\whisper-service\.venv\Scripts\python.exe -m unittest discover -s tools/whisper-service -p "test_*.py" -v
```

快速验收时可以导入上面的 B 站链接，切到中间一步，确认视频从该步起点播放、到终点暂停并能重播。再设 30 秒计时，切到下一步，暂停 5 秒后继续并锁屏，确认剩余时间没有重置、通知只出现一次。另起一次计时并取消，等待原截止时间，确认没有通知。

## 核心能力

- 菜谱浏览、搜索、难度/时长筛选与热门菜品展示。
- 备菜模式：选择人数后自动换算食材数量，支持标记缺少食材并跳转买菜平台搜索。
- 跟做模式：一步一屏展示做法、计时器、状态判断、常见失误和补救建议。
- AI 厨房教练：围绕当前菜谱和当前步骤回答“做到什么程度算好”“太咸怎么办”等问题。
- 语音交互：支持“下一步”“上一步”“重复朗读”“计时 3 分钟”等免手触操作。
- 视频/文章导入：粘贴 B 站、抖音等链接后，后端提取标题、正文、字幕/ASR，并生成结构化菜谱。
- 可靠视频时间轴：优先使用平台字幕、章节或 Whisper ASR 时间戳，为每个步骤匹配可播放片段。
- 用户体系：支持登录 token、私有菜谱、公开菜谱、官方菜谱隔离。
- Android App：通过 Capacitor 封装，可在同 WiFi 下连接本机后端进行真机演示。

## 技术栈

前端：

- React 19
- TypeScript
- Vite
- Capacitor

后端：

- Node.js
- Express 5
- SQLite
- `yt-dlp`
- 本地 Whisper / faster-whisper 转写服务

AI：

- 蓝心大模型兼容接口
- MiniMax / 其他兼容模型可通过环境变量切换
- 本地规则兜底回复

Android：

- Capacitor Android
- `@capacitor-community/speech-recognition`
- `@capacitor-community/text-to-speech`
- `@capacitor/local-notifications`

## 项目结构

```text
.
├─ src/                         Web 前端源码
│  ├─ features/kitchen/          核心业务页面与状态逻辑
│  └─ lib/                       API、助手函数
├─ server/                      Express 后端、数据库、AI、导入器
├─ tools/whisper-service/        本地 Whisper 转写服务
├─ data/                        SQLite 数据库与工具缓存
├─ public/                      静态资源
├─ android/                     Capacitor Android 工程
├─ docs/                        展示文档、路线图、截图资源
└─ README.md
```

## 核心流程

### 流程 1：从菜谱到做菜

1. 用户在首页搜索或筛选菜谱。
2. 进入菜谱详情，查看食材、步骤、替代方案和风险点。
3. 进入备菜页，选择几人份，系统换算食材数量。
4. 用户确认食材是否齐全，缺少食材时可跳转买菜平台搜索。
5. 进入跟做模式，按步骤推进。
6. 做饭过程中可语音切换步骤、朗读步骤、启动计时或向 AI 提问。
7. 完成后写入历史记录，并推荐下一道菜。

### 流程 2：从视频/文章生成做饭攻略

1. 用户粘贴 B 站、抖音或文章链接。
2. 后端使用页面解析、`yt-dlp`、字幕抓取和 Whisper ASR 获取内容。
3. 配置模型后生成结构化菜谱。无密钥时可用带时间戳的视频生成草稿。
4. 系统尽量为每个步骤匹配真实视频片段时间。
5. 用户保存生成结果，并像普通菜谱一样进入备菜和跟做。

## 本地开发

### 1. 安装依赖

以下命令在仓库根目录执行。建议使用 Node.js 24，项目后端依赖内置的 `node:sqlite`。

```bash
npm ci
```

### 2. 配置环境变量

首次配置时复制模板。已有 `.env` 时直接编辑该文件，保留自己的配置。

```powershell
Copy-Item .env.example .env
```

仅测试视频草稿和计时器时可使用以下配置。请清空模板中的密钥占位值，并把 `YT_DLP_BINARY_PATH` 改成下文安装后得到的绝对路径。

```env
PORT=8787
HOST=0.0.0.0
AI_PROVIDER=deepseek
DEEPSEEK_API_KEY=
VIDEO_TRANSCRIPT_WEBHOOK_URL=http://127.0.0.1:8790/transcribe
YT_DLP_BINARY_PATH=C:/projects/kitchen/tools/whisper-service/.venv/Scripts/yt-dlp.exe
```

需要完整 AI 菜谱时，在本地填写对应供应商的密钥。不要把真实 API Key 提交到仓库。Web 开发模式可使用 Vite 的 `/api` 代理，安卓地址单独配置在 `.env.android.local`。

### 3. 启动 Web + 后端

```bash
npm run dev
```

默认地址：

- 前端：`http://localhost:5173`
- 后端：`http://localhost:8787`
- 健康检查：`http://localhost:8787/api/health`

## Whisper 视频转写服务

无字幕视频需要本地 Whisper 服务。首次转写会下载模型，请预留时间和磁盘空间。

### 安装

Windows 下可使用 Python 3.11 创建环境，并在同一环境安装 `yt-dlp`。最后一条命令输出的路径供主后端的 `.env` 使用。

```powershell
py -3.11 -m venv tools/whisper-service/.venv
npm run whisper:setup
.\tools\whisper-service\.venv\Scripts\python.exe -m pip install yt-dlp
(Resolve-Path .\tools\whisper-service\.venv\Scripts\yt-dlp.exe).Path
```

### 启动

在单独的 PowerShell 窗口中启动，保持该窗口运行。更改 `.env` 后重启主后端。

```powershell
$env:YT_DLP_BINARY_PATH = (Resolve-Path .\tools\whisper-service\.venv\Scripts\yt-dlp.exe).Path
npm run whisper:start
```

默认地址：

- `http://127.0.0.1:8790`
- 健康检查：`http://127.0.0.1:8790/health`

工作方式：

1. 主后端把视频链接发给 Whisper 服务。
2. Whisper 服务使用 `yt-dlp` 抓取音频或媒体流。
3. 使用 faster-whisper 转写并返回带起止时间的 ASR 片段。
4. 主后端把 ASR 时间戳和菜谱步骤对齐，生成视频步骤片段。

## Android 真机演示

Android App 不内置 Node.js 后端，需要连接电脑或服务器上的后端。

### 1. 获取电脑局域网 IP

Windows PowerShell：

```powershell
ipconfig
```

找到正在联网的无线网卡的 IPv4 地址。例如电脑 IP 是 `10.130.125.11`，则在仓库根目录的 `.env.android.local` 中配置：

```env
VITE_API_BASE_URL=http://10.130.125.11:8787
```

局域网演示时，手机和电脑连同一个 Wi-Fi 或热点。已安装 APK 时可以直接进入「我的」→「后端地址设置」，填写 `http://电脑的IPv4地址:8787`，点「保存地址」和「测试连接」。切换网络后可在这里更新地址，无需重新打包。

### 2. 启动后端

若已运行 `npm run dev`，跳过本步，避免占用同一端口。仅启动后端时执行以下命令。

```powershell
$env:HOST="0.0.0.0"
$env:PORT="8787"
npx tsx server/index.ts
```

手机浏览器先测试：

```text
http://10.130.125.11:8787/api/health
```

看到 `status` 为 `ok` 表示连接成功。打不开时先核对 IP、网络隔离和 Windows 防火墙的 `8787` 端口设置。手机只需访问主后端，Whisper 由电脑本地调用。

### 3. 同步并打包 APK

准备好 JDK 21 和 Android SDK 36，设置 `JAVA_HOME`、`ANDROID_HOME`。在 Windows 上建议使用纯英文项目路径。

```bash
npm run android:sync
```

然后在 Android 目录执行：

```powershell
Set-Location android
.\gradlew.bat assembleDebug
Set-Location ..
```

Debug APK 路径：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

## 主要接口

- `GET /api/health`：健康检查，返回数据库、AI、语音配置。
- `POST /api/auth/login`：注册或登录，返回 token。
- `GET /api/auth/me`：获取当前用户。
- `GET /api/recipes`：菜谱列表，支持搜索和筛选。
- `GET /api/recipes/:recipeId`：菜谱详情。
- `POST /api/recipes`：用户创建菜谱。
- `POST /api/recipes/:recipeId/visibility`：公开/私有切换。
- `POST /api/recipes/:recipeId/prep-plan`：按人数生成备菜计划。
- `POST /api/imports/from-link`：从链接导入并生成菜谱。
- `POST /api/imports/jobs` 提交 `{ id, sourceType, url }`。客户端生成 32 位小写十六进制编号，同一账号用原编号和相同参数重试会返回原任务状态。
- `GET /api/imports/jobs/:id` 查询当前账号的任务阶段、失败原因或已保存的菜谱摘要。
- `POST /api/imports/analyze` 保留给旧客户端同步导入。
- `POST /api/assistant/reply`：AI 厨房教练问答。
- `POST /api/voice/interpret`：语音文本解析。
- `GET /api/media/proxy`：代理平台视频流，提升 Android WebView 播放稳定性。
- `GET /api/history` / `POST /api/history`：做菜历史记录。

## 数据说明

SQLite 数据库：

```text
data/kitchen.sqlite
```

当前数据库包含：

- 官方菜谱
- 用户菜谱
- 导入菜谱
- 食材、步骤、视频时间轴、历史记录
- 用户、登录 token、公开/私有权限字段

## 当前已知限制

- Android 语音识别依赖系统语音服务，不同手机厂商表现可能不同。
- B 站和抖音视频直链可能过期，演示时建议保持后端在线并重新导入关键视频。
- 无字幕视频需要 Whisper，生成时间会更长。
- 当前买菜平台只做到跳转搜索，不会自动下单。
- 目前更适合比赛展示和原型验证，正式商用仍需要权限、安全、日志、监控和云端部署。

## 常用命令

```bash
npm run dev
npm run build
npm run build:client:android
npm run build:server
npm run android:sync
npm run android:open
npm run whisper:start
npm run lint
```

## 展示资源

`docs/` 目录中包含：

- 技术路线图
- 现有成果图
- PPT 手机截图资源
- 项目流程与展示文档

## License

当前仓库暂未声明开源许可证。如需公开发布或多人协作，建议补充明确的 License 文件。
