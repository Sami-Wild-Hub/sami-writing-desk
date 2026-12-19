# 校稿台

书页的第三个视图（`?book=<slug>&view=proof`）。交一份新稿，可勾选多个模型分别做 Manuscript Check（MC），结果逐条显示在同一页的原文旁边，可直接改稿、接受建议并复制正文。

- **Opus 5.5 high / Astra 6.3 high / Neon high**：由本机 CLI 读取 Novel Archivist 的只读 KB 副本（GPT chat 与 Terra 6.1 max 已在 `models.ts` 注释停用，旧记录照常显示）。

所有模型都按 `leahthemule/novel-knowledge-base@main` 的 `contracts/shared/kb-use/manuscript-check.md` 入口和 `contracts/manuscript-check/semantic.md` 核心合同执行，不在任务里另写检查规则。网页用同一种 JSON 承载合同报告项，覆盖合同的 `report.md` 输出格式。

## 用法

1. 「＋ 新校稿」：选择稿子来源：
   - 「贴入或上传」：写标题（如「C23 初稿」），贴入新稿，或上传 `.txt` / `.md`；
   - 「从 Drive 取」：先填标题上面的「章节」。`22`、`c22`、`第22章`、`22章`、`第二十二章` 统一存为现有字段 `driveName: C22`；其他名字照填照存。标题自动建议如 `C22 第2稿`：本书历史里同章标题的最大稿次加一，`初稿` 算 1，没有历史从 1 开始，取稿失败的记录不算。历史稍后到达也更新建议；手改标题后保留手改，清空标题恢复自动填。后台让本机 Luna 用 Google Drive plugin 只读扫描并取回正文。
2. 勾选本次要运行的模型，至少勾选一个；第一次默认只勾 Opus 5.5 high。模型选择按「只查文字」分别记在本浏览器，切换该选项会切换对应记忆。检查范围有两档，没有不查语病的一档：默认「查所有」，执行完整 MC；勾「只查文字」只查 Tag `文字`，即机械错误、语病和错别字，跳过连续性、人物、世界设定、推演、资料补充、已排除。发稿前页面顶部显示 KB 最新章号、最近一次同步时间及成功/失败状态（失败显示原因），点「拉取最新」触发后台同步。点「发送校稿」后，记录马上存进历史，页面跟着显示进度：排队 → 发送中 → 已发送（附对话链接或 CLI 任务号）→ 完成 / 失败（写明原因）。
3. 新记录的 `checks` 为每个勾选模型各一个 step；Drive 不再隐含增加检查。已有旧记录（包括 `manuscript`/①）照旧显示，不迁移。左边是分段编号的原文、完整原句标黄，右边每条反馈对齐段落，标模型名，可按模型及 MC Tag 组合筛选；手机上反馈列在上面，点一条跳到原文。`已排除` 的卡片和原句灰显，单独计数；同一句还有其他反馈时保留标黄。每张卡片底部的「上一条 / 下一条」在当前筛选后的反馈之间跳：桌面上跳到那张卡片并闪一下它的原句，手机上跳到那张卡片本身；第一张没有「上一条」，最后一张没有「下一条」。
4. 每段正文可直接编辑，段号不变。有 `fix` 的反馈显示逐字增删高亮的「建议」句，可「接受」或「撤销」；原句手改、找不到或重复出现无法确定位置时按钮不可用并写明原因。
5. 随滚动可见的「复制正文」复制当前全文，每段一行、不带段号。「还原原稿」确认后清除本条记录的本机修改。改动按账号、书和记录 id 存本浏览器 localStorage，刷新保留，不回写数据库或 data repo 的 `draft.md`。

一项失败可以单独「重新发送」，也可以「全部重新发送」；沿用本条记录创建时的检查范围，每次发送的报告都留着，按模型用「第 1 次 / 第 2 次」切换，新的不覆盖旧的。历史在左栏（手机点「历史」），最新的在上；历史和记录标题旁显示「只查文字」；复校另显示「查所有」；旧记录的「不验语病」照旧显示。排队中或已结束的记录可以删除（删除前确认；data 仓库里的文件不删）。

## 修改稿复校

在已有报告且已结束的记录页点「修改稿复校」，载入本浏览器当前修改后的正文，可直接替换为外部编辑后的最新稿。确认发送时可重新勾选模型，默认勾上原记录使用过的当前模型；创建独立 paste 记录，原始报告及正文保持不变。复校同样有两档。

复校表单的「只查文字」默认勾上：查机械错误（错别字、漏字漏词、剪切残字、复制粘贴重复或缺损、拼接造成的明显语法错误、标点排版）、语病（成分残缺或赘余、搭配不当、语序不当、句式杂糅、主语或指代混乱、关联词误用、前后矛盾、标点用法）和错别字；语病须写明病因，人物对白、口语化叙述、方言和有意的倒装、省略、断句、重复等文学表达不算语病，不做润色或改写；不执行 MC、不读其他章或 KB，不查历史、法律、商业及情节合理性。取消勾选即「查所有」：对修改稿执行完整 MC（读 Seed 和历史 KB），照样用旧报告去重并回报 `dedupCompleted`。从一条复校记录再次复校时沿用它的范围。

复校回复必须包含布尔值 `dedupCompleted`：读全所有来源并完成去重才为 `true`；完成且无新问题时返回 `items: []`。旧稿或旧报告缺失、读不到或无法解析时，返回 `false` 和空 `items`，`summary` 写明具体缺失来源及原因。`false`、缺少该字段或字段类型不对都会将这一项标为失败，页面显示原因并保留原始回复，不显示未经去重的意见，也不当成「没有报告项」。可单项或全部重新发送，历次报告仍保留。

去重确认只由 watcher 收到新回复时判定一次；页面按每份报告保存的 `parsed` 判断是否通过验收。没有 `parsed` 的报告只显示原始回复和失败原因，重发或新一轮完成后切回它仍不能接受意见。已完成的历史复校保留原意见和接受入口，页面读取历史报告时不重新要求 `dedupCompleted`。

当前 RTDB 规则不支持增加字段或检查类型，因此不可变 title 尾部使用内部来源标识 `[复校来源:记录id]`（后续复校最多两个 id）。检查范围也记在 title 里，只标非默认的一档：新校稿勾「只查文字」时 title 尾部加 ` [只查文字]`；复校选「查所有」时在来源标识前加 ` [查所有]`，来源标识仍在最末。没有标识的复校（包括所有旧复校）按「只查文字」；上线过一天的 ` [校语病]` 也按「只查文字」。页面隐藏这些标识。watcher 的 CLI 按此标识选择独立复校模板，并按范围标识选择「只查文字」或「查所有」模板（`task.ts` 的 `scopeOf`、`recheckTask`），不需要新增数据库权限。部署后本机 watcher 使用的 site_root 必须更新到包含新模板的版本，再发送复校。

## 分段

每个非空行算一段，空行只是分隔，`#` 开头的 Markdown 标题行不编号。这和 KB 的 `source-views/C#.md`、`manuscript/` 各章的编号一致（每段一行、段间没有空行），所以新稿的 `P#` 和旧章的 `C#P#` 是同一种数法。

## 回复的读法

- 回复里带代码块、前后有别的话都可以：取第一个能解析的 `{…}`。
- 读不出来（没有 JSON、JSON 有错、被截断、没有 `items` 列表）时照样存下原文，并写明哪里不对；可以重新发送这一项。
- 某一条缺字段或值不对（如 `level` 不是 冲突/存疑/提示），这一条照样列出并注明格式问题。
- `kind` 只接受 MC 的七个 Tag，不兼容旧分类；`quote` 是完整、逐字的受检原句。`level` 可省略，缺少它不算格式问题，也不显示确定程度标记。
- `fix` 可省略；除 `已排除` 外，有确定改法就给。`已排除` 带了 `fix`，或 `fix` 是相同句、空值、非文字，或逐字 LCS 保留不到较长句一半的改写，照样列出并注明格式问题，不显示接受按钮。
- 引文按下面的整句定位流程处理；意见始终保留，段号不在这份稿里的放在最后。

网页和后台用的是同一套规则：后台通过 `src/lib/views/proof/cli.ts` 调用这里的 `report.ts`。

## 引文整句定位

普通校稿和修改稿复校使用同一流程。先在报告指定段落中机械查找引文（匹配时忽略空白差异）；只有唯一匹配且落在一个完整句子内，才补全为原稿中的逐字整句，`fix` 同步保留原句前后文字、只应用原建议的改动。标黄、建议 diff、接受和撤销都使用这个整句。

机械查找无法唯一确定位置时，watcher 把原稿和未定位的意见交给现有 Luna，只返回段号和整句引文。脚本从原始 quote/fix 提取实际改动，按相邻不变文字唯一映射到原稿整句，再校验；不采用 Luna 或缓存另写的 fix，不改动 issue、依据或其他意见。原句必须逐字存在且位置唯一，不能用片段或编造句通过校验；原改动映射不唯一或无法验证时仍标「未定位」。

校准和取稿、CLI 模型、旧①共用本机并发位，经 Dispatch（`collab: true`）入队并由 Dispatch 选号。等待并发位或排队等额度不计入运行超时；先持久化同一校准 job 并占用并发位，再按 Dispatch 队列与运行记录幂等入队，真正开跑后才计时。重启时继续已保存的 job，不另起取稿或 CLI。

校准仍对不上、输出无效、失败或超时时，保留原引文和全部意见，标「未定位」；有 `fix` 的卡片仍保留「接受」按钮，但在未安全定位时禁用。所有模型使用同一套接受、撤销、本机保存和复制正文功能。原始回复保持原样，校准位置写入已有 `parsed` JSON 字符串；页面每次从原始回复重读意见，并对缓存的定位再次校验。手改后无法匹配时同样禁用替换。

## 存储

**网站读写的** Firebase Realtime Database（与小说镜像同一个家庭）：

```
households/<householdId>/proofdesk/<slug>/<id>
  { id, title, createdAt, updatedAt, source: "paste" | "drive", draft?, driveName?, skipProse?: boolean,
    status: queued | sending | sent | done | failed, error?,
    fetch?: Step,                                   // 只有 Drive 来源
    checks: { "<model>": Step },
    reports?: { "<check>-<n>": { id, check, attempt, createdAt, report, parsed?, path } } }
Step = { status, attempt?, chat?, job?, waiting?, error?, at? }
```

- `id` 形如 `20261121-153012-1a2b`（UTC 时间 + 4 位随机），既是键也按时间排。
- `waiting`（可选字符串）：仅由后台在 step 上写入。本机步骤（`fetch`、引文定位、①、CLI 校稿模型）已入 Dispatch 队列但尚未开跑时写入，开跑后（或步骤结束时）删除；没有等待时不含此字段。内容为一句中文大白话：没额度时点名模型和可用账号并附 Dispatch 原始原因（如「没有额度：Neon high 能用的账号（main）额度都用完了，额度恢复后自动开跑（Dispatch 原因：…）」），其他原因（免打扰时段、前置任务、队首预留、前序队列等）也按实际写明，不笼统写「排队中」。
- 新请求一律存 `skipProse: false`，检查范围改由 title 标识表示（见「修改稿复校」）。旧记录的 `skipProse: true` 保留：页面显示「不验语病」，重发时任务照旧追加跳过 Tag `文字` 的那句。成员只可在新建记录时写此字段，之后不可更改。
- 网页只向数据库写新请求（`checks` 是所选模型的 queued steps），和重新发送（只把记录里已有的检查改回 `queued`）。其余字段由后台用服务账号写；FamilyHub 规则允许小写字母、数字和连字符组成且不超过 20 字符的模型 key，并限制成员写入的 step 状态为 `queued`。网页改稿和模型选择只写 localStorage。
- `report` 是收到的回复原文，`parsed` 是读出的结果和通过校验的整句定位（JSON 字符串；验收失败时没有）。`parsed` 标记这份报告已通过验收，页面以原文为准重新读意见，只从 `parsed` 取可再次校验的定位。
- KB 同步状态由后台写入 `households/<householdId>/proofdesk/_kb`（`{ status: 'syncing' | 'ok' | 'failed', chapter?, updatedAt?, error? }`），每次校稿前自动同步和手动拉取都更新同一份状态；网页点「拉取最新」时写入 `households/<householdId>/proofdesk/kb-sync/<id>` 的 `queued` 请求，后台同步完成后删除该请求节点。

**后台留档的** 私有仓库 `Sami-Wild-Hub/sami-writing-desk-data` 分支 `main` 的 `proofdesk/<slug>/<id>/`：

| 文件 | 内容 |
| --- | --- |
| `draft.md` | 新稿（贴入的，或 Luna 从 Drive 取回本机、由 watcher 发布的） |
| `task-<model>.md` | 记录里已有模型检查的任务全文 |
| `report-<model>-<n>.json` | 该模型第 n 次发送收到的回复原文 |

## 后台

`samidore/Protocols` 的 `proofdesk/watch.py`（像 Runner 一样由计划任务启动，用法见那里的 `proofdesk/README.md`）。跟着数据库的实时推送，每 10 秒推进一次 `status` 为 `queued`/`sending`/`sent` 的记录：

1. 先把记录标成 `sending`，这样同一请求不会被取两次。
2. Drive 来源写 handoff 经 Dispatch（`dispatch: <luna_agent>`、`collab: true`）入队，`fetch.job` 记录任务号。只读扫描本书相关文件夹和最近改动，按内容认章（独立文件、合订文档章节或 tab）；编辑确认 `ChatGPT Manuscript` 的现行稿优先，那里没有才用别处，不能确定时列出候选并失败。Luna 将正文原样写到本机，重新读取 Drive 核对段数、首尾和逐段文字；watcher 等 Dispatch 运行成功结束后发布 `draft.md` 并回写 `draft`。plugin 不可用、找不到、没读全、核对失败或进程结束却没产出时，立即写明 `fetch.error`，不等 60 分钟。
3. 只推进记录里已有的检查；GPT 可并行发送，本机步骤（取稿、引文定位、①、CLI 模型）一次只跑一个，各自记 `checks.<model>`。模型配置由 `cli.ts models` 提供；本机步骤统一写 handoff（`dispatch: <agent>`、`collab: true`、`cd: <kb_root>`）经 Dispatch 入队由 Dispatch 按额度选号，只读本机 KB 副本，成功退出且有本机报告才发布。
4. 等报告出现在 data 仓库（默认最多 60 分钟；本机步骤从 Dispatch 实际开跑起算，排队等待不计入超时），用和网页相同的规则读，把原文和读出的结果写进 `reports`。
5. 记录里已有的步骤都结束：都完成为 `done`；有一项失败为 `failed`，`error` 写明是哪一项、为什么。

后台重启后从数据库的状态接着做，查 Dispatch 队列与运行记录防止重复入队，并通过 Dispatch 运行记录判断异常退出。取稿、CLI 模型和旧记录的①显示任务号，GPT 显示对话链接。仍在运行的任务保留默认 60 分钟超时。

## 任务全文

任务文字在 `src/lib/views/proof/task.ts`，下面是它对 `maritime-story`、标题「C23 初稿」、两段占位新稿生成的全文（`tests/proof.test.mjs` 会检查这里和代码一致；改了模板要同步改这里）。后台把它存成 data 仓库里的 `task-*.md`，ChatGPT 收到的消息只是一句「读这个文件，按它做，把 JSON 推到某路径」。

### 模型任务（GPT chat、Opus 5.5 high、Terra 6.1 max、Astra 6.3 high、Neon high 共用）

```text
请按 leahthemule/novel-knowledge-base（main 分支）的 contracts/shared/kb-use/manuscript-check.md 入口及 contracts/manuscript-check/semantic.md 核心合同执行 Manuscript Check（MC）。

小说目录：leahthemule/novel-knowledge-base（main 分支）的 novels/maritime-story/。
Seed：novels/maritime-story/seeds/。
历史 KB：novels/maritime-story/kb/。
受检范围仅为本份新稿，版本以文末标题和分段编号（P1、P2……）的正文为准。

回复格式覆盖：用以下 JSON 代替 report.md，只回一个 JSON 代码块，代码块外不要写别的。
{"title": "C23 初稿", "items": [{"para": "P12", "quote": "…", "kind": "人物", "issue": "…", "evidence": ["…"], "suggestion": "…", "fix": "…"}], "summary": "…"}
- para：位置，用新稿段号
- quote：MC 要求的完整原句，逐字照抄
- kind：MC 的一个主 Tag，文字 / 连续性 / 人物 / 世界设定 / 推演 / 资料补充 / 已排除
- issue：内容与关键依据
- evidence：证据及出处，写相关原文位置、Event/K/AN、R-ID 或外部资料出处
- suggestion：合同要求的最小修正或简短建议，可不写
- fix：可选，把 quote 改好后的完整句子，只改需要改的字，其余逐字照抄。能直接写出确定改法时才给：字词、语法、标点这类文字问题基本都有，人物、连续性、世界设定里明确写错的名字、数字等也可以给；需要作者决定的（推演、资料补充、设定是否成立）不给，只写 suggestion。除已排除外不按 Tag 限制，有确定改法就给。
- 已排除：issue 写起初的疑点、所属方面和排除依据，evidence 照常列出出处，不给 suggestion 和 fix。
- level：可选，冲突 / 存疑 / 提示；MC 不要求区分确定程度，可省略
- summary：注明受检范围、正文版本、所用历史 KB 及尚未完成的核查
items 按受检原文顺序排列；没有报告项就回 "items": []。

标题：C23 初稿

新稿：
[P1] （新稿第一段）
[P2] （新稿第二段）
```

### ① 对照正文

```text
请按 leahthemule/novel-knowledge-base（main 分支）的 contracts/shared/kb-use/manuscript-check.md 入口及 contracts/manuscript-check/semantic.md 核心合同执行 Manuscript Check（MC）。

小说目录：leahthemule/novel-knowledge-base（main 分支）的 novels/maritime-story/。
Seed：novels/maritime-story/seeds/。
历史 KB：不使用，以已写正文为历史；不读 novels/maritime-story/kb/。
已写正文：novels/maritime-story/manuscript/，每章一个文件，首行是章名，之后每个非空正文行从 P1 数起，标题行不编号。
先按新稿的章名找这一章的旧版本；有的话逐段对照，看改动有没有和别处正文冲突。
受检范围仅为本份新稿，版本以文末标题和分段编号（P1、P2……）的正文为准。

回复格式覆盖：用以下 JSON 代替 report.md，只回一个 JSON 代码块，代码块外不要写别的。
{"title": "C23 初稿", "items": [{"para": "P12", "quote": "…", "kind": "人物", "issue": "…", "evidence": ["…"], "suggestion": "…", "fix": "…"}], "summary": "…"}
- para：位置，用新稿段号
- quote：MC 要求的完整原句，逐字照抄
- kind：MC 的一个主 Tag，文字 / 连续性 / 人物 / 世界设定 / 推演 / 资料补充 / 已排除
- issue：内容与关键依据
- evidence：证据及出处，写相关原文位置、Event/K/AN、R-ID 或外部资料出处
- suggestion：合同要求的最小修正或简短建议，可不写
- fix：可选，把 quote 改好后的完整句子，只改需要改的字，其余逐字照抄。能直接写出确定改法时才给：字词、语法、标点这类文字问题基本都有，人物、连续性、世界设定里明确写错的名字、数字等也可以给；需要作者决定的（推演、资料补充、设定是否成立）不给，只写 suggestion。除已排除外不按 Tag 限制，有确定改法就给。
- 已排除：issue 写起初的疑点、所属方面和排除依据，evidence 照常列出出处，不给 suggestion 和 fix。
- level：可选，冲突 / 存疑 / 提示；MC 不要求区分确定程度，可省略
- summary：注明受检范围、正文版本、所用历史 KB 及尚未完成的核查
items 按受检原文顺序排列；没有报告项就回 "items": []。

标题：C23 初稿

新稿：
[P1] （新稿第一段）
[P2] （新稿第二段）
```

以上是默认「查所有」的完整 MC；勾「只查文字」时，每个模型任务都在新稿后追加一句：本次只查 Tag `文字`：错别字、漏字漏词、剪切残字、复制粘贴重复、拼接造成的错误、语病及标点排版；跳过连续性、人物、世界设定、推演、资料补充、已排除。

## 代码

- `src/lib/views/proof/`：`proofView.ts`（视图与模型选择）、`models.ts`（模型注册表）、`compose.ts`（章节归一化、标题稿次）、`task.ts`（模型任务模板）、`paragraphs.ts`（分段、整句边界）、`quotes.ts`（引文和 fix 补全、校准验证）、`report.ts`（读回复、对齐段落）、`render.ts`（HTML）、`store.ts`（RTDB）、`cli.ts`（后台入口）、`diff.ts`（逐字 LCS）、`edit.ts`（替换规则）、`editor.ts`（本机改稿）。
- `src/styles/proof.css`。
- 测试：`tests/proof.test.mjs`（分段、任务、模型列表、回复、新请求形状及模板与本文一致），`tests/proof.spec.ts`（多模型选择与记忆、旧记录保留、进度、筛选、重发、Drive 取稿、手机跳转及删除；后台写入在测试里模拟）。
- `tests/proof-edit.test.mjs`、`tests/proof-edit.spec.ts`：逐字 diff、可选和无效 fix、接受/撤销、手改后禁用、本机保存、复制与确认还原；桌面和手机均覆盖。`tests/proof-edit-screens.spec.ts` 在设 `PROOF_EDIT_SHOTS_DIR` 时只读真实报告、在内存加 fix，输出 1440 / 390 截图。
- `tests/proof-compose.test.mjs`、`tests/proof-compose.spec.ts`：章节别名、同章最大稿次、失败取稿排除、先章节后标题、晚到历史、手改保护、清空恢复和发送后稿次递增。
- `tests/proof-reproof.test.mjs`、`tests/proof-reproof.spec.ts`：RTDB 原历史删除后再次复校、去重失败后单项/全部重发及新一轮完成后切回失败报告、机械整句补全与 Luna 定位验证、三模型接受/撤销及未定位保护。
