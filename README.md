<h1 align="center">🏀 HoopVerse</h1>

<p align="center">一个为篮球爱好者和身边球友打造的篮球社区。查球星、比打法，也把每次一起打球的瞬间存下来。</p>

<p align="center">
  <a href="https://basketball.curry.xin/"><strong>访问 HoopVerse</strong></a> ·
  <a href="https://basketball.curry.xin/#talent">天赋分析</a> ·
  <a href="https://basketball.curry.xin/#gallery">回忆图库</a> ·
  <a href="https://basketball.curry.xin/contribute.html">贡献球星与图片</a>
</p>

## 在 HoopVerse 能做什么？

- **查球星**：用姓名或昵称搜索，按球队筛选，查看球员资料、荣誉和招牌动作。也可以在[图片搜索](https://basketball.curry.xin/image-search.html)里找素材。
- **找自己的球星模板**：登录后填写身高、体重、弹跳和打法偏好，查看投射、速度、球商、运球、防守五项评分，以及现役球星模板和趣味模板。
- **和球友比一比**：在[排行榜](https://basketball.curry.xin/#rankings)查看评分详情，切换到「最佳阵容」看看每个位置的上榜球员。评分用于娱乐和交流，不代表真实比赛水平。
- **记录一场球**：开打前用[规则介绍](https://basketball.curry.xin/#rules)约定比分、犯规和球权；赛后从手机或电脑上传合照，写下日期、地点和当场的故事。

> **关于 AI**：基础评分和球星匹配按规则计算，不依赖大模型。线上暂未启用学校 AI 服务。接入可用的模型后，可选择生成个性化解读、训练建议和专属球员模板。

## 照片发到哪里？

| 想做的事 | 入口 | 发布方式 |
| --- | --- | --- |
| 分享球友合照、比赛瞬间 | 回忆图库 | 登录上传，管理员审核通过后公开展示，请先征得出镜者同意 |
| 补充球星头像或动作图 | 贡献图片 → 本地上传图片 | 选择球星和图片类型，管理员采纳后同步到资料库 |
| 添加资料库里还没有的球星 | 贡献图片 → 贡献新球星 | 提交已知资料，审核通过后收录，缺少的图片可以后补 |

图片支持 JPG、PNG、GIF 和 WebP，单张不超过 5 MB。请只上传有权分享的内容。管理员可将已采用的球星资料和图片发布到 GitHub，比赛相册保留在云端。

## 本地运行

本地使用 Python 和 Flask，同时提供网页与 API。只体验网站可以直接访问[正式站](https://basketball.curry.xin/)，无需安装任何依赖。

### 1. 获取源码

```bash
git clone https://github.com/CurryHeng/HoopVerse.git
cd HoopVerse
```

### 2. 启动开发服务

推荐 Python 3.11。以下两组选一组即可，不需要额外启动 Live Server。

**Windows · PowerShell**

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m flask --app app run --host 127.0.0.1 --port 5000
```

**macOS / Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m flask --app app run --host 127.0.0.1 --port 5000
```

打开 [http://127.0.0.1:5000](http://127.0.0.1:5000)，注册一个本地账号即可尝试评分和上传。按 `Ctrl+C` 停止服务。

如果端口已被占用，把启动命令中的 `--port 5000` 改为 `--port 5001`，然后访问 [http://127.0.0.1:5001](http://127.0.0.1:5001)。

首次启动会创建 `data/basketball.db`。**本地账号、评分和照片与正式站相互独立**，无需配置云端凭据或 AI 密钥。开发服务仅供本机使用，请勿将项目根目录暴露到公网。

## 项目结构与部署

| 组件 | 本地开发 | 正式站 |
| --- | --- | --- |
| 前端 | Flask 提供 HTML、CSS 和原生 JavaScript | GitHub Pages，发布分支为 `gh-pages` |
| API | [app.py](./app.py) 和 [backend/](./backend/) | 腾讯云 CloudBase HTTP 云函数，[Node.js + Express](./cloud/api/) |
| 数据 | SQLite、[球星初始资料](./data/players.json) | PostgreSQL，见[表结构与审核逻辑](./cloud/schema.sql) |
| 图片 | `images/`、`gifs/` 和本地 `uploads/` | 静态素材随前端发布，用户上传内容存入私有云存储 |

- **修改页面**：从 [index.html](./index.html)、[css/](./css/) 和 [js/](./js/) 入手。[js/cloud.js](./js/cloud.js) 负责选择线上 API 地址。
- **调整匹配规则**：本地使用 [matching_rules.py](./backend/config/matching_rules.py)，云端使用 [rules.json](./cloud/api/rules.json)。修改后请分别验证两端结果。
- **发布更新**：PR 先运行测试和静态站构建演练。合并到 `master` 后，[Deploy HoopVerse](https://github.com/CurryHeng/HoopVerse/actions/workflows/deploy.yml) 会重新测试、更新并验证 CloudBase 云函数，再发布 GitHub Pages。数据库迁移和运行配置仍需单独处理。详见[线上维护指南](./cloud/README.md)。

## 运行测试

在仓库根目录执行。Python 测试请使用上面创建的虚拟环境；Windows 可将 `python` 换成 `.\.venv\Scripts\python.exe`。

```bash
python -m unittest discover -s tests -q
```

云端代码的本地测试使用 Node.js 24 和 npm，不需要连接线上数据库。

```bash
npm ci --prefix cloud
npm ci --prefix cloud/api
npm test --prefix cloud
```

## 参与开发

欢迎通过 [Issues](https://github.com/CurryHeng/HoopVerse/issues) 报告问题或提出建议。请从独立分支向 `master` 提交 [Pull Request](https://github.com/CurryHeng/HoopVerse/pulls)，等待自动检查和人工审核通过后再合并。详见[贡献指南](CONTRIBUTING.md#提交代码并发起审核)。请勿提交 `.env`、服务密钥、本地数据库或球友的私人照片。
