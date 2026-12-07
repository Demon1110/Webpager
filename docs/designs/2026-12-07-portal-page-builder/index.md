# 门户页面拖拽组装工具

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 对象类型 | technical |
| 当前状态 | approved（v5，6 轮评审后按"实质收敛"经人批准，可进实现） |
| 唯一实现依据 | design_draft.md（v5） |

## 产物

| 文件 | 作用 |
| --- | --- |
| concepts_brief.md | 概念简报：问题、目标、约束、否决方案、假设 |
| design_draft.md | 设计草案 v5：唯一实现依据（13 节，841 行） |
| design_draft.v1.md | v1 留档（隐藏 iframe 导出方案，已被 v2 取代） |
| review_packet.md | 金鱼评审包：只读清单与评审规则（每轮重新生成） |
| manifest.json | 评审清单与隔离方式记录 |
| reviews/round-01 … round-05/ | 五轮五步评审报告（各 5 份，均 complete） |
| reviews/voided-round-01-缺白名单/ | 作废轮次留档（白名单缺概念简报，step5/6 incomplete） |
| decision_record.md | 裁决台账与收敛记录 |
| handoff_boundary.md | 交接边界：实现阶段允许写入的范围 |

## 状态说明

- 评审 6 轮（含 1 作废轮），累计裁决 319 条 finding，Blocker 从 6 降到 0。
- round-05 仍有 10 条 Major，全部是 round-04 补丁引入的机械缺陷（表格拆断、多余花括号、枚举拼写、孤立表行、引用白名单外编号），无新的设计分歧；已全部修复。
- 未达"连续两轮 clean"，是否继续加轮由人决定（见 decision_record.md「收敛记录」）。
