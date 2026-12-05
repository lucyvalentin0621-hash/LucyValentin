# 词迹 · 英语单词自动释义与随机抽背

一个可直接部署的全栈英语学习网页。默认采用本地中英词对录入：用户输入 `apple 苹果` 或 `take off 起飞；脱下` 后直接保存到 IndexedDB，不连接 AI，不消耗 token。纯英文内容仍可选择调用服务端 AI 生成释义。

项目没有运行时 npm 依赖，使用原生 Node.js、浏览器 IndexedDB 和原生 Web API。服务端部分同时提供普通 Node.js 入口与 Vercel Serverless 入口。

云端账户版本使用 Supabase Auth + Postgres + Row Level Security：

- 只有管理员指定的邮箱账号可以登录，不开放自助注册。
- 每个账号拥有独立云端词库，其他用户无法读取。
- 词库、释义、学习记录、错题和设置可在电脑与手机之间同步。
- IndexedDB 仍作为离线缓存，断网时继续使用，联网后自动合并。
- 永久部署后电脑关机不影响手机访问。

完整的非技术部署步骤见 [云端部署说明.md](云端部署说明.md)。

共同词库的数据来源边界、官方资料引用和开放词典许可证说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 已实现功能

- 单个或批量输入中英词对，支持英文在前、中文在前、连字符、冒号、括号和词性标记。
- 默认“本地录入”不连接 AI、不消耗 token；每行必须有中文释义。
- 本地录入会先用雅思、DSE、四六级共享词书离线校验中英是否匹配；明显错误不会保存，并显示建议释义。
- 自动清空行、去首尾空格并按英文大小写不敏感去重。
- AI 释义在网页运行时联网请求；源码内没有任何预置单词释义。
- AI 识别是可选次要操作，只处理用户主动提交的纯英文内容。
- 服务端批量代理，具备输入长度、批量大小、超时、请求频率与返回 JSON 严格校验。
- AI 格式错误自动重试一次；客户端请求失败自动退避重试，并可将批次拆分以隔离单条失败。
- 识别进度、联网状态、限流/余额/鉴权/超时等明确错误提示。
- IndexedDB 保存词库、中文释义、来源、手动词义、学习记录、设置和未完成的一轮。
- 词库分页、英文/中文搜索、编辑、单条删除、全部删除二次确认、单条重新识别。
- 来源标记：`本地录入`、`AI 识别 · 本地缓存`、`用户修改`、`本地缓存`、`导入数据`。
- 用户手动修改优先于后续自动结果；显式重新识别手动词条前会要求确认。
- 四种抽背模式，每轮 Fisher-Yates 打乱且同一轮不重复单词。
- 英译中采用离线智能判分：支持多义项、中文标点、常见词尾变化和常见同义表达，不消耗 AI token，同时避免把包含关系误判为正确答案。
- 英文拼写判分忽略首尾空格和大小写，但保留连字符、撇号与实际拼写。
- 答对绿色反馈并朗读，答错显示红色反馈、正确答案和完整中文释义；跳过进入错题。
- 浏览器 SpeechSynthesis 英文语音、语音选择、0.85 倍默认语速、停止上一条后播放新词。
- 最近 20 轮成绩、错题列表、高频错词统计、错题复习和重新开始。
- JSON 完整备份与 CSV 词库导出；支持 JSON/CSV 导入合并。
- Supabase 邮箱密码登录、指定用户制、退出清缓存、自动云同步和手动同步。
- 云端删除标记与最后修改时间冲突处理，防止旧设备恢复已删除词条。
- 共同词库内置雅思 7298、DSE 3000、CET-4 3849、CET-6 5407 个词条，另有热门主题精选。
- 词书拆成每片 100 词，按页、搜索和抽背需要加载，分片保存到独立 IndexedDB 缓存。
- 普通 10/20/30 题抽背只加载一个随机分片，不自动下载整本；选择“全部”或“导入整本”才会加载全部分片。
- 抽背页可以直接选择本地、雅思、DSE、四级或六级词书，不必把数千词全部复制到个人词库。
- 每个词条包含词性、中文释义、近义词、衍生词和中英双语例句；开放数据不足时显示“暂无”。
- AI 默认关闭，登录后可按账号启用；真实密钥仅保存在 Supabase Edge Function 服务端。
- AI 调用要求用户 JWT、可选邮箱白名单、来源限制和每日额度，密钥不会进入浏览器。
- 每日轮换 7 张开放授权风景摄影，使用原创 SVG 图层和本地 WebP，不依赖外部图片接口。
- 连续打卡、今日打卡和七日节奏保存在账户设置中，电脑与手机自动同步。
- 可安装为桌面 App（PWA）；首次联网打开后，已加载的应用界面和词书分片可离线使用，联网后恢复云同步。
- 部署新版本后会在页面内提示更新；应用缓存、词库和学习记录分开管理，更新不会清除学习数据。
- 全中文响应式界面，桌面和手机布局均经过真实浏览器验证。

## 项目结构

```text
english-vocab-trainer/
├─ api/
│  ├─ health.js              # Vercel 健康检查函数
│  └─ recognize.js           # Vercel AI 识别函数
├─ lib/
│  ├─ ai-service.js          # OpenAI-compatible 请求、严格 JSON 解析与重试
│  ├─ api.js                 # 两个 HTTP 接口的共享处理逻辑
│  ├─ config.js              # 环境变量解析和边界
│  ├─ request.js             # 请求体读取与 JSON 响应
│  └─ validation.js          # 英文输入与 AI 返回结构校验
├─ public/
│  ├─ app.js                 # 页面交互、批量识别、抽背、备份
│  ├─ index.html             # 页面结构
│  ├─ styles.css             # 响应式样式
│  ├─ manifest.webmanifest   # PWA 安装信息
│  ├─ sw.js                  # 离线缓存与版本更新
│  ├─ offline.html           # 首次缓存失败时的离线提示
│  └─ js/
│     ├─ core.js             # 输入、判分、乱序等纯函数
│     ├─ db.js               # IndexedDB
│     └─ speech.js           # Web Speech API
├─ tests/                    # 单元、集成和 Edge 端到端测试
├─ server.js                 # 普通 Node.js 服务
├─ vercel.json               # Vercel 配置
├─ .env.example              # 不含真实密钥的环境变量示例
└─ package.json
```

## 本地运行

要求 Node.js 20 或更高版本，无需安装生产依赖。

Windows 用户可以直接双击：

- `启动网站.cmd`：自动寻找 Node.js、启动服务并打开浏览器。

如果普通 PowerShell 提示“无法将 node 项识别为 cmdlet”，使用 `启动网站.cmd` 即可；脚本会查找项目环境附带的 Node.js 运行时。

只使用中英词对录入时，不需要创建 `.env`，也不需要 AI 密钥。

要启用账户和跨设备同步：

1. 按 [云端部署说明.md](云端部署说明.md) 创建 Supabase 项目。
2. 运行 `supabase/schema.sql`。
3. 关闭 Supabase 自助注册并在后台创建指定用户。
4. 双击 `配置云同步.cmd` 填写公开的 Supabase URL 和 anon/publishable key。
5. 将 `public/` 部署到 GitHub Pages、Cloudflare Pages 或 Vercel。

可选 AI 的完整安全部署步骤见 [AI安全配置说明.md](AI安全配置说明.md)。

需要让手机在另一处使用不同网络访问时，推荐使用已部署的 GitHub Pages 永久地址，电脑关机后仍可访问。`手机公网访问.cmd` 仅用于临时预览；它依赖电脑和隧道窗口持续开启，且免费地址会变化。

```powershell
cd E:\english-vocab-trainer
Copy-Item .env.example .env
# 编辑 .env，填写 AI_BASE_URL、AI_API_KEY、AI_MODEL
node server.js
```

打开 `http://localhost:3000`，输入 `apple 苹果` 并点击“本地录入（0 token）”即可。

如果需要 AI 自动释义，再双击 `编辑AI配置.cmd` 填写密钥。

也可以不创建 `.env`，直接通过操作系统或部署平台注入环境变量：

```powershell
$env:AI_BASE_URL = "https://api.openai.com/v1"
$env:AI_API_KEY = "你的服务端密钥"
$env:AI_MODEL = "gpt-4.1-mini"
node server.js
```

`node server.js` 会读取同目录下可选的 `.env`，但已存在的系统环境变量优先。

## 可选 AI 服务配置

以下配置只影响“AI 识别纯英文（可能消耗 token）”。中英词对本地录入始终不调用 AI。

必填变量：

| 变量 | 说明 | 示例 |
| --- | --- | --- |
| `AI_BASE_URL` | OpenAI-compatible API 基础地址 | `https://api.openai.com/v1` |
| `AI_API_KEY` | 仅保存在服务端的 API 密钥 | `sk-...` |
| `AI_MODEL` | 支持 Chat Completions 的模型名 | `gpt-4.1-mini` |

服务端默认向 `AI_BASE_URL/chat/completions` 发送请求。如果 `AI_BASE_URL` 已经以 `/chat/completions` 结尾，则直接使用该完整地址。

可选变量：

| 变量 | 默认值 | 范围 | 说明 |
| --- | --- | --- | --- |
| `AI_BATCH_SIZE` | `8` | 1–20 | 单次发送给 AI 的最大词条数 |
| `AI_TIMEOUT_MS` | `20000` | 5000–60000 | 单次 AI 请求超时 |
| `AI_MAX_INPUT_CHARS` | `80` | 20–160 | 单个词条最大字符数 |
| `AI_REQUESTS_PER_MINUTE` | `20` | 1–120 | 单实例内存请求限流，每 IP 每分钟 |
| `PORT` | `3000` | 环境相关 | 普通 Node.js 服务端口 |

服务端要求模型返回严格 JSON：

```json
{
  "items": [
    {
      "word": "apple",
      "meanings": ["苹果", "苹果公司"],
      "partOfSpeech": "n.",
      "recognized": true
    }
  ]
}
```

若模型返回 Markdown、代码块、字段类型错误、数量不匹配或请求数量不一致，服务端会自动重试一次。仍失败时不会向页面保存伪造释义。

## 部署

### 普通 Node.js 服务器

1. 将整个项目目录上传到服务器。
2. 如果不需要 AI，只运行网页即可；AI 变量是可选项。
3. 运行 `node server.js`。
4. 使用 Nginx、Caddy 或云平台反向代理到 `PORT`，并启用 HTTPS。

普通 Node.js 模式仍可使用本机 IndexedDB。需要跨设备同步和电脑关机访问时，按 [云端部署说明.md](云端部署说明.md) 配置 Supabase 并部署静态站点。

### Vercel

1. 将项目推送到 Git 仓库并在 Vercel 导入。
2. Framework Preset 选择 `Other`，根目录保持项目根目录。
3. 在 Project Settings → Environment Variables 中添加 `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`。
4. 分别应用到 Production、Preview 和 Development 环境。
5. 执行部署。`public/` 作为静态站点，`api/health.js` 和 `api/recognize.js` 作为 Serverless Functions。

Vercel 下的函数最长执行时间在 `vercel.json` 中配置为 60 秒；若所用服务商或账户计划限制更低，请相应调整 `AI_TIMEOUT_MS`。

### GitHub Pages

项目已包含 `.github/workflows/pages.yml`，推送到 `main` 后会自动发布 `public/`。相对资源路径已适配 GitHub Pages 子目录。

完整操作步骤见 [GITHUB_PAGES.md](GITHUB_PAGES.md)。这条路径适合需要持续修改而不希望每次消耗 Netlify Drop credits 的场景。

### 安装到手机与离线使用（PWA）

站点通过 HTTPS 提供，手机无需应用商店即可安装。首次安装需要联网，安装后主界面、当前已加载的词书分片和最近数据可离线打开；AI 识别和云端同步仍需网络。

- Android Chrome / Edge：打开站点，点击页面底部“安装到桌面”，或使用浏览器菜单中的“安装应用”。
- iPhone / iPad Safari：点击“分享”，选择“添加到主屏幕”。iOS 需要 Safari，微信或其他 App 的内置浏览器通常不显示此选项。
- 电脑 Chrome / Edge：使用地址栏右侧的安装图标。手机上也可以直接从浏览器的“添加到主屏幕”进入。

更新发布后，页面会显示“词迹有新版本”。点击“立即更新”会刷新应用文件，不会删除 IndexedDB 中的词库、错题、设置或学习记录。

离线缓存按 HTTPS 域名和浏览器隔离。清除浏览器网站数据、使用无痕模式或更换浏览器后，本地离线缓存会重新建立；登录同一账户仍可从云端恢复数据。

### 接口

- `GET /api/health`：返回 AI 是否已配置、批量大小和输入长度限制，不返回模型密钥或模型名。
- `POST /api/recognize`：请求体 `{ "items": ["apple", "take off"] }`，返回严格 JSON。

常见错误状态：

- `400`：输入格式、JSON 请求体或 AI 返回结构校验失败。
- `401/403`：服务端 AI 鉴权失败；页面显示配置提示。
- `402`：AI 账户余额不足。
- `429`：本站限流或 AI 服务商限流。
- `502`：无法连接 AI 服务或 AI 返回持续无效。
- `504`：AI 请求超时。

## API 密钥保护

1. 真实密钥只放在服务端环境变量或本机 `.env` 中。
2. `.env`、`.env.local` 已加入 `.gitignore`，不要提交。
3. 前端只请求同源的 `/api/recognize`，浏览器代码、日志和导出文件均不读取密钥。
4. `/api/health` 不返回密钥和模型名。
5. 不要把密钥命名为 `VITE_*`、`NEXT_PUBLIC_*` 等会进入前端构建的变量。
6. 生产环境使用部署平台的 Secret/Environment Variables，限制只有部署与服务端运行时可见。
7. 如果密钥曾出现在聊天、截图、前端日志或提交历史中，立即在服务商后台撤销并重新生成。

## 数据与判分规则

- 词库保存在当前设备的 IndexedDB 中作为离线缓存；登录后同步到当前账户的 Supabase 空间。
- 正常批量录入时，同一英文键已存在即使用本地缓存，不重复请求 AI。
- 手动点击“重新识别”属于显式操作；若该词已被用户修改，会先弹出覆盖确认。
- 中文释义可用 `；` 或 `;` 分隔。用户答出其中任意一个保存义项即正确。
- 英文答案只去除首尾空格并忽略大小写。`well-known` 不能答成 `well known`，`don't` 不能答成 `dont`。
- 删除全部词库和数据需要一次确认加一次文字二次确认。
- 未登录时页面数据只在本机。登录后只同步当前账号的数据，不同账号之间由 RLS 隔离。
- 离线修改会保留在本机，联网后自动同步。退出登录会先确认同步，再清除本机账户缓存。

## 测试

运行零依赖服务端与逻辑测试：

```powershell
node --test
```

本次交付执行结果：

```text
24 tests passed, 0 failed
```

覆盖中英词对解析、本地录入、输入清洗、大小写去重、英文严格拼写、中文多义项、乱序不重复、AI 严格 JSON 校验、格式错误自动重试、超时错误，以及真实启动 Node 服务并通过本地 OpenAI-compatible mock 服务完成 HTTP 代理测试。

真实 Edge 端到端测试可由 `tests/browser.e2e.mjs` 运行。它使用 Playwright、本机 Edge，并启动临时 OpenAI-compatible mock 服务。开发机没有用户提供的真实 API 密钥，因此没有消耗或调用外部 AI 账户；但请求确实经过完整的浏览器 → Node 服务 → 网络 → mock AI 服务链路。

```powershell
node tests/browser.e2e.mjs
```

本次浏览器测试结果：

- 页面运行时无 JavaScript 异常，控制台无脚本错误。
- AI 默认关闭，登录后才能开启；开启偏好会同步到第二台设备。
- 未登录或关闭 AI 时，AI 按钮不可调用；中英词对录入不产生 AI 请求。
- 共同词库包含 IELTS、DSE、CET-4、CET-6 和热门主题，导入后标记为“共同词库”。
- CET-4 词书 3849 条按 50 条分页，生产端只公开 100 词分片；可以直接选择四级词书进行听音抽背。
- 雅思 7298、DSE 3000、CET-6 5407 条词书均通过数量、唯一性和字段覆盖率校验。
- 输入 `orange 苹果` 时，页面使用内置词书离线识别错误，显示“橙；橙子；橙色的；橙色”作为建议且不保存，AI 请求数保持为 0。
- `Apple 苹果` 可由本地按钮直接保存，AI 请求数保持为 0。
- 10 个词批量识别显示进度并逐条保存。
- 刷新页面后 10 个词和手动词义仍存在。
- `apple` 使用本地录入后，即使出现在纯英文 AI 批量中也直接使用本地缓存，AI 请求次数为 0。
- 使用模拟 Supabase Auth 与 REST 服务验证登录、用户数据上传、第二台设备下载、学习记录和设置同步。
- 第二个指定账号登录后看不到第一个账号的云端数据或本机缓存。
- 离线录入保存在本机，恢复网络后自动上传；删除操作生成云端删除标记。
- 模拟 AI `502` 失败时页面不崩溃，失败词条和错误信息可见，输入内容可重试。
- 中文→英文、英文→中文、听音拼写均完成整轮判分。
- `apple` 的多个义项中输入“苹果公司”判为正确。
- 英译中支持“美丽的 / 漂亮”“购买 / 买”等常见同义表达，并拒绝“苹果公司”误匹配“苹果”等包含关系。
- 三种模式每轮 10 题均断言无重复词条。
- 语音通过浏览器 SpeechSynthesis 调用桩验证；播放、再听一次均触发新朗读，并在播放前取消上一条。
- 错题列表、只练错题、最近成绩正常生成。
- JSON/CSV 导出、二次确认删除、JSON 恢复通过；导出内容不含测试密钥。
- 390px 手机视口无页面级横向溢出，导航、录入、词库卡片和操作按钮可用。
- GitHub Pages `/LucyValentin/` 子路径下可注册 Service Worker，断网刷新仍显示应用主界面。
- PWA Manifest、192/512 图标、主题色和安装入口均能加载，断网测试期间无控制台脚本错误。

端到端测试需要 Playwright。若本机未安装：

```powershell
npm install --no-save playwright
npm install --no-save playwright-core
node tests/browser.e2e.mjs
```

可通过 `PLAYWRIGHT_MODULE` 指定已有 Playwright 包目录，通过 `BROWSER_EXECUTABLE` 指定 Chromium/Edge 可执行文件。

## 浏览器兼容性

面向 Chrome、Edge、Firefox、Safari 现代版本及常见手机浏览器。核心依赖均为标准 Web API：

- IndexedDB
- Fetch
- Web Speech API（不支持时会明确提示，其他功能继续工作）
- `<dialog>`
- Blob 下载

实际浏览器是否提供英文系统语音取决于操作系统和语言包。页面会列出浏览器返回的可用英文语音，并允许使用浏览器默认英文语音。

## 注意事项

- AI 释义用于英语学习辅助，重要考试或专业文本请结合权威词典复核。
- AI 服务可能产生费用；客户端并发限制为 2，单批大小由服务端控制，但大批量导入仍会产生多次 API 调用。
- Vercel 的内存限流是单实例尽力而为；公开高流量部署建议在平台/WAF 层增加全局限流。
- 云同步采用 Supabase Row Level Security；管理员必须关闭自助注册，只创建指定账号。
- Supabase URL 和 anon/publishable key 是公开配置，绝不能把 service_role/secret key 放进浏览器。
- 中国大陆访问 Cloudflare/Supabase 的速度受网络线路影响，绑定自定义域名后仍需实际测试。
