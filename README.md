# Sami Writing Desk

私人写作台，现有「小离总周报」：每本小说一个书页（阅读器、时间线、检索），只对 FamilyHub 家庭成员开放。线上地址：<https://sami-wild-hub.github.io/sami-writing-desk/>。

- **数据**：小说内容来自私有 novel-knowledge-base 仓库的同步 Action，写入 Firebase Realtime Database（与 FamilyHub 同一项目、同一 household）。本仓库不含任何小说内容。
- **阿毛书屋（`/library/` 英文、`/library/zh/` 中文）推书**：书目源文件在私有仓库 `story-brook/library/books/*.json`，经 `scripts/publish-library.py` 校验后以 JSON 字符串写入 `households/<householdId>/library`（附 `updatedAt`），页面在家庭成员登录后按语言分页读取；`python scripts/publish-library.py --dry-run` 只校验不写入。`story-brook` 的 `main` 上书卡有变化时，由下面的计划任务自动发布；校验不过就不发，网站保留原内容。
- **阿毛书屋封面**：没有封面图（书卡 `cover` 为空字符串，或已读记录没有 `cover`）或图片打不开时，网站自动用书名和作者排一张纯文字封面。
- **阿毛书屋相似的书**：展开推书卡片后最多列五本没读过的，不够像的时候放宽到两本并注明，按题材、地区、年代、GPT 分项评分、评语用词、同一次聊天和评语里互相提到算出来，每位作者最多一本；算法和权重在 `src/lib/library/similar.ts`，新书发布后自动算进去。
- **阿毛书屋已读**：每本一条记录，存在 `households/<householdId>/libraryRead/<id>`，在网站上标「读完了」、打分、写评价、换封面链接；读没读过只看这里，重新发布推书不影响它。分项评分每本已读都有，点「改分」自己改：网站先用书卡里的分，没有就用别的书卡拿它对照时给的分，再没有用 `story-brook` 的 `library/read-ratings.json`（跟书卡一起发布）；她改的分存在 `scores--<id>` 这条记录的 `review` 里，一行一项（如 `Prose 8.5`），因为数据库规则不收别的字段，同步到 `read.json` 时并回那本书的 `scores`。编号以 `discarded--` 开头的不是读过的书，是她在展开的推书里点「不看了，删掉」删掉的：不再出现在推书和相似的书里，书卡文件不动，在推书页最下面「删掉的书」里可以放回；它们也跟着写进 `read.json`。`scripts/import-library-read.py` 导入 Goodreads 已读，已有的记录跳过；`scripts/sync-library-read.py` 先把 `story-brook` 的 `library/reads/*.json`（GPT 替她记的已读，一本一个文件）存进来并删掉文件，已有的记录只补空字段；再把记录单向写成 `library/read.json`，并发布有变化的书卡，都是有变化才做，由 `scripts/install-library-read-sync.ps1` 安装的计划任务每 10 分钟跑一次，提交、发布和失败记在 `scripts/sync-library-read.log`。
- **权限**：登录用 FamilyHub 的同一套 Google 登录与家庭成员校验。数据库规则在 FamilyHub 仓库的 `database.rules.json`，由 FamilyHub 部署；本仓库不部署规则。
- **说明**：[`docs/novel-archive.md`](docs/novel-archive.md)。

## 本地开发

需要 Node.js 24 与 pnpm。

```bash
pnpm install
pnpm exec playwright install chromium   # 新机器上一次
pnpm run dev
pnpm run verify
```

## 部署

推送 `main`：GitHub Actions 跑 `pnpm run verify`，用仓库 Actions variables（`PUBLIC_FIREBASE_*`、`PUBLIC_FAMILY_HOUSEHOLD_ID`）构建生产版本并部署到 GitHub Pages。
