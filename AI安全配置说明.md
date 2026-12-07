# AI 安全接入配置

网页中的 AI 是可选项且默认关闭。只有登录指定 Supabase 账号后才能开启；本地词库、共同词书、记背和抽背不要求登录。AI 密钥不会进入 HTML、浏览器 JavaScript、cloud-config.js 或导出备份，而是保存在 Supabase Edge Function 的服务端密钥中。

安全边界：

- 登录用户的令牌无效时会返回明确的登录失效状态，前端会先自动刷新令牌。
- 未登录设备不能调用 AI；函数对 POST 请求强制要求有效 JWT。
- Edge Function 在平台层使用 `verify_jwt = false`，只为开放无需登录的 GET 健康检查和 CORS 预检；AI POST 仍会在函数内部严格验证 JWT。
- `AI_ALLOWED_EMAILS` 可进一步把 AI 权限限制到明确邮箱。
- 每个用户按天记录使用额度，默认每天最多 30 次函数请求。
- 服务端密钥不会返回给浏览器，页面日志也不记录密钥。
- `APP_ORIGIN` / `APP_ALLOWED_ORIGINS` 限制允许调用函数的网站来源。
- 关闭网页 AI 开关后，页面不会发送 AI 请求。

## 一、运行 AI 额度 SQL

在 Supabase `SQL Editor` 中运行：

```text
supabase/ai_schema.sql
```

这个脚本会创建 `ai_usage` 表、每日原子计数函数和行级安全策略。

如果出现“潜在问题”提示，是因为脚本包含幂等的 `drop policy if exists`，可以确认运行。

## 二、创建 Edge Function

1. 打开 Supabase 左侧 `Edge Functions`。
2. 点击 `Deploy a new function`。
3. 选择 `Via Editor`。
4. 函数名称必须填写：

```text
recognize
```

5. 使用任意模板创建。
6. 删除模板代码，把 `supabase/functions/recognize/index.ts` 的全部内容粘贴进去。
7. 点击 `Deploy function`。
8. 关闭平台级 `Verify JWT`。这样公开健康检查和 CORS 预检才能工作；AI POST 仍在函数内部验证登录用户携带的 JWT。

部署后的地址应为：

```text
https://你的项目编号.supabase.co/functions/v1/recognize
```

## 三、设置服务端密钥

打开 Supabase `Edge Functions` → `Secrets`。

添加以下密钥：

### AI 服务商配置

```text
AI_BASE_URL=https://你的AI服务商/v1
AI_API_KEY=你的真实AI密钥
AI_MODEL=你的模型名称
```

### 允许调用 AI 的邮箱

```text
AI_ALLOWED_EMAILS=your@email.com,another@email.com
```

多个邮箱用英文逗号分隔。只填写你允许使用 AI 的账号。

### 网站来源

```text
APP_ALLOWED_ORIGINS=https://lucyvalentin0621-hash.github.io
```

GitHub Pages 和旧的 Netlify 地址已经内置。如果以后绑定自己的域名，再把这个变量改为新的 HTTPS 域名；不要使用 `*`。

### 每日额度

```text
AI_DAILY_LIMIT=30
```

推荐先设置为 20–50。额度按函数请求计算，一次批量最多 8 个英文词条。

可选：

```text
AI_TIMEOUT_MS=25000
```

## 四、网页使用

1. 可以直接使用，也可以登录指定账号。
2. 在“中英文批量录入”区域打开 `AI 辅助释义` 开关。
3. 在输入框中只填写纯英文：

```text
environment
sustainable
take off
```

4. 点击“AI 识别纯英文（可能消耗 token）”。

中英词对录入和共同词库始终不调用 AI。

## 五、检查和排错

### 点击 AI 后提示 404

Edge Function 名称不是 `recognize`，或者还没有部署。

### 健康检查返回 405

线上仍是只允许 POST 的旧函数版本。重新部署 `supabase/functions/recognize/index.ts`；健康检查地址是同一个 `/functions/v1/recognize` 的 GET 请求。

### 提示 AI 未配置

检查 `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` 是否都已保存到 Edge Function Secrets。

### 提示当前账号未获得 AI 权限

检查 `AI_ALLOWED_EMAILS` 是否包含登录邮箱。

### 提示额度检查失败

确认已经运行 `supabase/ai_schema.sql`。

### 提示网站来源不允许

检查 `APP_ALLOWED_ORIGINS` 是否包含浏览器地址栏中的 HTTPS 域名。GitHub Pages 应包含 `https://lucyvalentin0621-hash.github.io`，不要包含路径或使用通配符。

### 额度用完

等待次日自动重置，或由管理员在数据库中谨慎调整当天使用记录。不要通过放宽无限额度来解决滥用问题。

## 六、密钥安全

- 只在 Supabase Edge Function Secrets 中填写真实 AI 密钥。
- 不要填写到 `public/cloud-config.js`。
- 不要发到聊天、截图、普通 `.env`、Git 仓库或浏览器控制台。
- 如果密钥泄露，立即到 AI 服务商后台撤销并重新生成，然后更新 Supabase Secret。
