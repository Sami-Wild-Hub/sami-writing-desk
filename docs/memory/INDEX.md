# 项目记忆

面向 FamilyHub 家庭成员的私人写作台。目的、权限与数据流见 [README](../../README.md) 和 [novel-archive](../../docs/novel-archive.md)。
公开代码仓库不放私有正文；产品规范只链接 canonical，状态留工单。

- [proofreading](proofreading.md) — 校稿台的长期产品约束与待测边界
- [images](images.md) — 地点图片的规范入口与待决定事项

## 长期决定
- 公开网站代码与私有写作数据仓分开，运行中的校稿台/大纲同步 checkout 不作开发工作区；更新与切换按 [校稿台](../../docs/proofdesk.md) 和 [大纲同步](../../sync/outline/README.md) 的现行步骤。
- 一致性 tracker 是 KB 的视图及入口；能定位到人物、Event 点、K/AN、Topic、正文段落的内容应可点击。称呼外貌的取舍以 novel-knowledge-base 的 writer-reference 合同为准。
- 作者手录伏笔表与 KB 的读者伏笔是两份不同资料；作者原表导入后以网站及私有 data 仓为唯一维护入口，旧 xlsx 退役。保留作者原文和备注，格式与链接按 [伏笔表同步规范](../../sync/outline/README.md#foreshadow-table)。
- KB visual 只做作者一眼从图上得到、问下游 AI 难以替代的价值；已选择时间线，不恢复旧双序、节奏条带、知情 visual。其他需要按创作问题定向问下游 AI。
