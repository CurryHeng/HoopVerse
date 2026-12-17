# 篮球站：线上环境维护

正式地址：https://basketball.curry.xin/ 。GitHub Pages 使用 `gh-pages` 分支根目录，强制 HTTPS。前端访问 `js/cloud.js` 中的 CloudBase HTTPS 地址。电脑关机不影响云端数据。原来的 Flask 和 SQLite 只用于本地开发，不再与云端双向同步。

## 服务和数据

- 上海体验环境 `basketball-d2gqfnno6445cd25f`，HTTP 网关透传 `/api` 到 `basketball-api`。Node.js 24.11，端口 9000，超时 60 秒。不要把 Hello World 模板当业务函数。
- PostgreSQL 的 `ball_*` 表保留原账号和评分。回忆图库、球星投稿和球星图片都需要管理员审核。存储桶 `basketball-media` 私有，浏览器收到的是短期签名地址。不要把签名地址写回数据库。
- 体验环境和本次配置的服务凭据到期日为 **2027-06-17**。到期前检查余额、备份数据库和存储对象，再决定是否续期及轮换凭据。备份不能提交到 Git。旧仓库曾跟踪 `data/basketball.db`，不要推送更新过的数据库。
- `CLOUDBASE_APIKEY` 只放在函数配置。此电脑当前 Windows 用户本地凭据为 `%LOCALAPPDATA%\basketball-cloudbase-v2.credential`。不要复制到前端、聊天、命令参数或版本库。
- 学校 AI 未启用：在云端可访问可信 HTTPS 接口之后，再由服务端配置 `AI_BASE_URL`、`AI_MODEL`、`AI_API_KEY`。地址为基址或以 /v1 结尾，不含 /chat/completions。管理员可访问 `GET /api/admin/ai-status` 检查学校 HTTPS 连通性，该检查不发送密钥。AI 不可用时保留规则评分，缺图使用占位图。

## 首次启用相册审核和静态发布

1. 暂停相册投稿，备份数据库后，在 CloudBase PostgreSQL 的 SQL 编辑器执行 [review.sql](./review.sql)。已有照片保持公开，新照片默认为待审。重复执行不会放行待审照片。新环境先安装 `schema.sql` 再执行此增量脚本。已有环境仅执行增量脚本。
2. 为 `CurryHeng/HoopVerse` 创建限定该仓库的细粒度 GitHub 令牌，授予 [Contents 读写权限](https://docs.github.com/en/rest/git/refs#update-a-reference)，使用有权更新 `gh-pages` 的账号。仅通过服务端部署进程变量 `BALL_GITHUB_TOKEN` 提供，后续部署也要保留。不要复制电脑上的 Git 登录凭据到云端。缺少该变量时 GitHub 功能停用，审核仍可用。
3. 按下方步骤部署新版云函数，再构建并发布前端。首次构建从源码的 `data/players.json` 初始化静态资料，发布前核对仅包含公开球星资料。检查站点的 `/data/players.json` 能访问，恢复相册投稿。确认普通用户提交后在公开列表查不到照片，管理员在「相册审核」通过后才可见。不要回退到无审核过滤的旧图库接口。

## 管理员操作

- 在「球员申请」或「上传管理」审核，生效后到「静态资源管理」选择单个球星或全部待发布项。每批最多 5 位，按钮自动分批。每批将选中球星的当前资料、头像、动作图一起提交至 `gh-pages`，保留其他记录。相册、用户信息和待审文件不会进入提交。
- 「已发布」表示 GitHub 分支已收录。若图片显示「已提交，待验证」，等待 Pages 更新后点击「验证并清理」。服务端比对线上 JSON 和图片字节，确认仍是同一审核结果后才切换至静态路径，删除不再引用的云端图片。静态站尚未更新时可稍后重试。若提示删除失败，检查私有桶中残留的对象。
- 遇到分支冲突或请求超时，请刷新列表再发布剩余项。不要强制覆盖分支。发布后网页仍优先读取云端以展示新审核内容，云端不可用时读取同站的静态 JSON。本地 Flask 支持相册审核，GitHub 发布只在云端管理员页面启用。

## 本地检查（在项目根目录执行）

使用 Node.js 24，首次运行先执行 `npm ci --prefix cloud` 和 `npm ci --prefix cloud/api`。

```powershell
npm.cmd test --prefix cloud
.venv/Scripts/python.exe -m unittest discover -s tests -q
node cloud/pages.mjs --preview
```

预览时把输出目录作为静态根目录：`python -m http.server 8787 --bind 127.0.0.1 --directory <输出目录>`。预览连接真实后端，提交会写入线上库。不要将项目根目录作为静态根目录。

## 发布与回退

1. 前端先运行 `git fetch origin gh-pages` 更新远端跟踪分支，再运行 `node cloud/pages.mjs`。构建会复用 `origin/gh-pages` 中的静态 JSON 及对应图片。检查新输出目录，仅将其内容提交至同一版本的 `gh-pages`，保留 CNAME 和 .nojekyll。分支若有更新，重新拉取并构建。不要从项目根目录全量发布。检查 Pages 构建成功、HTTP 跳转和 HTTPS 页面。
2. 后端需先登录 CloudBase CLI。确认 `cloud/config.cjs` 目标和环境变量，设置进程变量 `TCB_CLI_BIN`（CLI 的 JS 入口路径）、`BALL_SERVICE_KEY`（服务密钥）以及需要保留的可选 AI 配置，再运行 `node cloud/deploy.mjs --force`。仅部署 `cloud/api`。检查网关的 `/api/health` 和 `/api/players`，再实际验证登录与审核。
3. `node cloud/migrate.mjs` 只在内存库试导入。**当前库已经迁移**，不要重跑建表 SQL 或加 `--apply`。后续数据更新走网站或经备份的增量迁移。
4. 前端需要撤回时在独立的发布分支回退对应提交，后端用已验证的旧代码重新部署。不要回滚或清空线上数据库来撤回网页代码。
