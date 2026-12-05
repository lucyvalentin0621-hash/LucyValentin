# AI 安全接入配置

网页中的 AI 是可选项。默认关闭；用户登录后可以自行开启或关闭。AI 密钥不会进入 HTML、浏览器 JavaScript、cloud-config.js 或导出备份，而是保存在 Supabase Edge Function 的服务端密钥中。

安全边界：

- 只允许已登录的指定 Supabase 账号调用。
- Edge Function 默认验证用户 JWT。
- `AI_ALLOWED_EMAILS` 可进一步把 AI 权限限制到明确邮箱。
- 每个用户按天记录使用额度，默认每天最多 30 次函数请求。
- 服务端密钥不会返回给浏览器，页面日志也不记录密钥。
- `APP_ORIGIN` 限制允许调用函数的网站来源。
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
8. 保持 JWT 验证开启，不要关闭 `Verify JWT`。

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
APP_ORIGIN=https://autumn-sun-bde0.lucyvalentin0621.workers.dev
```

如果以后绑定自己的域名，需要把这里改为新的 HTTPS 域名。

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

1. 登录指定账号。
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

### 提示 AI 未配置

检查 `AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL` 是否都已保存到 Edge Function Secrets。

### 提示当前账号未获得 AI 权限

检查 `AI_ALLOWED_EMAILS` 是否包含登录邮箱。

### 提示额度检查失败

确认已经运行 `supabase/ai_schema.sql`。

### 提示网站来源不允许

检查 `APP_ORIGIN` 是否与浏览器地址栏中的 HTTPS 域名完全一致，不要包含末尾斜杠或路径。

### 额度用完

等待次日自动重置，或由管理员在数据库中谨慎调整当天使用记录。不要通过放宽无限额度来解决滥用问题。

## 六、密钥安全

- 只在 Supabase Edge Function Secrets 中填写真实 AI 密钥。
- 不要填写到 `public/cloud-config.js`。
- 不要发到聊天、截图、普通 `.env`、Git 仓库或浏览器控制台。
- 如果密钥泄露，立即到 AI 服务商后台撤销并重新生成，然后更新 Supabase Secret。
