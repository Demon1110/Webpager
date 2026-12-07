# 门户页面拖拽组装工具

| 项 | 内容 |
| --- | --- |
| 设计标识 | 2026-12-07-portal-page-builder |
| 对象类型 | technical |
| 当前状态 | reviewed（v5，5 轮评审额度用尽，待人工批准后进实现） |
| 唯一实现依据 | design_draft.md（v5） |

## 产物

| 文件 | 作用 |
| --- | --- |
| concepts_brief.md | 概念简报：问题、目标、约束、否决方案、假设 |
| design_draft.md | 设计草案 v5：唯一实现依据（13 节，841 行） |
| design_draft.v1.md | v1 留档（隐藏 iframe 导出方案，已被 v2 取代） |
| review_packet.md | 金鱼评审包：只读清单与评审规则（每轮重新生成） |
| manifest.json | 评审清单与隔离方式记录 |
| reviews/round-01 … round-04/ | 四轮五步评审报告（各 5 份，均 complete） |
| reviews/voided-round-01-缺白名单/ | 作废轮次留档（白名单缺概念简报，step5/6 incomplete） |
| decision_record.md | 裁决台账与收敛记录 |
| handoff_boundary.md | 交接边界：实现阶段允许写入的范围 |

## 状态说明

- 评审 4 轮（+1 作废轮），累计裁决 279 条 finding，Blocker 从 6 降到 0。
- 未达"连续两轮 clean"，但已用满 5 轮额度，按规则停自动化，转人工裁决（见 decision_record.md「收敛记录」）。
