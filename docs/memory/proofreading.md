# 校稿台

## 思路
功能与配置以 [现行产品文档](../../docs/proofdesk.md) 为入口；多模型需求来源链接 [handoff](../../../CodexTasks/orchestrator/handoffs/swd-proof-models.md)，接续见 [当前工单](../../../CodexTasks/tickets/swd-proof-models.md)。

## 现行决定
- 2026-11-27/28 — 用户：引文先机械补全到唯一整句；不能唯一定位时由 Luna 校准到原稿整句，再机械校验；仍对不上则标「未定位」并保留原引文。
- 2026-11-28 — 用户：所有模型的 issue 都必须保留「接受」、改稿存储、显示与复制导出，不能为校验去掉接受能力。
- 2026-11-28 — 用户：校稿台用 sami 账号，是合作者自己用的额度，不受白天 Sami 留量拦截。执行开关以 [delegate](../../../Protocols/orchestrator/delegate.py) 为准。
- 2026-11-28 — 用户：修改稿复校作者经常用，和普通校稿同等对待；审查、修复、测试都要覆盖复校。
