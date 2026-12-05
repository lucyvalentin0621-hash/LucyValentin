# 使用 GitHub Pages 持续更新

GitHub Pages 适合本项目的静态前端。词库、账户、打卡和学习记录仍由浏览器 IndexedDB 与 Supabase 保存，不依赖 GitHub 服务器。

## 第一次发布

1. 注册 GitHub 并安装 GitHub Desktop。
2. 在 GitHub Desktop 中选择 `File → Add local repository`。
3. 选择：

```text
E:\english-vocab-trainer
```

4. 如果提示不是 Git 仓库，选择 `create a repository`。
5. 提交全部文件。
6. 点击 `Publish repository`。
   - 建议取消 `Keep this code private`，因为免费 GitHub Pages 需要公开仓库。
7. 打开 GitHub 仓库网页的 `Settings → Pages`。
8. 将 Source 设置为 `GitHub Actions`。
9. 打开 `Actions`，等待 `Deploy vocab trainer to GitHub Pages` 完成。

网址通常是：

```text
https://你的用户名.github.io/仓库名/
```

项目已经使用相对资源路径，因此可以部署在仓库子目录。

如果启用了 Supabase AI，请把 Edge Function Secrets 中的来源更新为 GitHub Pages 实际地址：

```text
APP_ORIGIN=https://你的用户名.github.io/仓库名
```

不要添加末尾 `/`。共同词库、登录和抽背不需要 Edge Function，即使暂时不更新 AI 来源也能使用。

## 以后修改

1. 在本机修改 `E:\english-vocab-trainer`。
2. 打开 GitHub Desktop。
3. 填写提交说明，点击 `Commit to main`。
4. 点击 `Push origin`。
5. GitHub Actions 会自动重新部署。

不需要每次手动上传 ZIP，也不会按 Netlify 的 Drop 次数消耗 credits。

## 注意事项

- GitHub Pages 只托管静态文件，正好符合本项目架构。
- Supabase 登录、云同步和 AI 函数不需要迁移。
- 新网址与原 Netlify 网址不是同一个浏览器来源，本机缓存不会自动搬过去；登录同一 Supabase 账号后会从云端恢复。
- 未登录的访客词库需要在旧站点导出 JSON，再到新站点导入。
- GitHub Pages 在中国大陆的可访问性因网络线路而异，发布后需要手机实测。
- 仓库根目录的 `.github/workflows/pages.yml` 不要删除。
