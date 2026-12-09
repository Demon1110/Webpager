# 协作编辑：现状、接缝与边界

> 版本：P10（2026-12-08）建接缝；**P13（2026-12-09）补上可合并的 CRDT 内核**；**P16 补上字符级文本合并与协作撤销**。代码：`src/editor/core/sync.ts`（命令通道）、`src/editor/collab/*`（CRDT）、`EditorApp.attachSync / attachCrdt / applyRemoteCommand / applyRemoteProject`。

## 结论先说

现在有**两条路**，能力不同，宿主按场景选：

| | 命令通道 `SyncBridge` | CRDT 通道 `CrdtSync` |
| --- | --- | --- |
| 发的内容 | 整条 `Command`（本机路径 + 快照） | `CrdtOp`（稳定 id + 顺序键 + 字段戳） |
| 同时改同一处 | 后到者覆盖 | 按字段 LWW 合并 |
| 并发插入同一位置 | 会错位 | 靠顺序键 + id 决胜，不错位 |
| 乱序 / 重复投递 | 靠 seq 卡住，缺口要整档重同步 | 天然幂等、顺序无关 |
| 离线合并 | 不支持 | 不支持（无三方合并，但可整档对账） |
| 字符级合并 | 不支持 | 支持（RGA，`text.ts`） |
| 撤销语义 | 本地命令栈 | 本地命令栈 + 广播，且跳过别人后改的节点 |

**默认仍是命令通道**：CRDT 变重了每一条写入（字段戳、顺序键、墓碑），只在确实要「两端同时编辑」时才接。
接法见本文末尾「CRDT 通道」一节，或 `src/editor/collab/bridge.ts` 的文件头。

## 命令通道（P10，一人写、其他人看）

**它不是 CRDT，也不是 OT。** 支持的是**同一时刻只有一个写入方**的协作场景：

- ✅ 一人编辑、其他人只读看（配合 `mode: 'readonly'`）
- ✅ 轮流编辑：A 改完，B 收到后再改（序号保证不重不漏）
- ✅ 「共享同一个文档」的多端：patch 按顺序应用，结果一致
- ❌ 两人同时改同一棵子树：后到的补丁会覆盖先到的，不会自动合并
- ❌ 离线编辑后合并：没有三方合并，只能整档重同步
- ❌ 协同光标、在线状态、增量冲突提示：都没有

## 为什么不能「顺手加上」

`Patch` 的形状决定了这个结论：每条补丁带的是**机器本地语义**的东西——

```ts
interface Patch {
  op: 'replace' | 'insert' | 'remove' | 'move' | 'styles';
  path: NodePath;        // 页内路径（按 children 下标 + 插槽名）
  index?: number;        // 同级插入位置
  before?: PatchSnapshot; // 改前快照（撤销用）
  after?: PatchSnapshot;  // 改后快照
}
```

`path` 是**位置**而不是**身份**。A 在叶子 0 前插入一个节点，B 同时改叶子 0 的文本，
两条补丁的 `path` 都指向「第 0 个孩子」，顺序应用就会错位。
要修这个，必须把「位置」换成稳定标识（操作指向 node id + 相对锚点），并且解决
并发插入同一锚点时的定序——这已经是 OT 的变换表或 CRDT 的序列结构问题。

**所以真正的协作需要另立设计**（大概率是引入 Yjs，把节点树做成 Y.Map/Y.Array），
本轮的接缝只是把「出口/入口/版本」这层管道先铺好，让上层的 UI 与传输协议不用改两次。

## 接缝长什么样

```
EditorApp.commit()
   │  (本地提交，非 remote)
   ▼
SyncBridge.push(command, pageId)
   │  transport.send({ from, seq, vector, pageId, command })
   ▼
   … WebSocket / BroadcastChannel / 轮询 …
   ▼
对端 SyncBridge.receive(message)
   │  ① 自己发的回显 → 丢弃
   │  ② seq < expected → 重复投递，丢弃
   │  ③ seq > expected → 缺口，onGap（宿主整档重同步）
   │  ④ seq === expected → applyingDepth++ → apply()
   ▼
EditorApp.applyRemoteCommand(command, pageId)
   │  commit({ remote: true })：不进撤销栈、不再往外发
   ▼
渲染 / 落盘 / 事件（editor:change 照常发，供宿主自己的 UI 用）
```

### 宿主接线示例

```ts
import { createEditor } from '@demon1110/webpager';
import { SyncBridge } from '@demon1110/webpager';   // 见 index.ts 的导出

const instance = createEditor('#app', { project, mode: 'edit' });

const bridge = new SyncBridge({
  selfId: myUserId,
  transport: {
    send: (message) => socket.send(JSON.stringify(message)),
    subscribe: (handler) => {
      socket.onmessage = (event) => handler(JSON.parse(event.data));
      return () => { socket.onmessage = null; };
    }
  },
  apply: (command, pageId) => instance.app.applyRemoteCommand(command, pageId),
  onGap: ({ from, expected }) => requestFullSnapshot(),   // 必须实现：缺口不会自愈
  onBehind: ({ peer, remote }) => console.warn(`与 ${peer} 的版本漂移`, remote)
});

instance.app.attachSync(bridge);
bridge.start();
// 卸载
instance.dispose();  // bridge.stop() 由宿主自己调用
```

### 三条硬约束

1. **两端必须是同一份文档**：`pageId`、`node id` 在对端必须存在。协作起点是同一份快照
   （或对端整档导入同一个 `.wp.json`），否则补丁落到不存在的路径上会静默失败。
2. **缺口不自愈**：`onGap` 必须由宿主实现（拉全量），`SyncBridge` 不会跳号应用。
3. **远端命令不进撤销栈**：撤销的语义是「撤销我自己刚做的那一步」，把别人的改动塞进
   本地撤销栈只会制造混乱。这条已在 `commit({ remote: true })` 里固定。

## 落地检查表（要做真协作时）

- [ ] 节点树换成可并发合并的结构（Yjs / Automerge），或实现以 node id 为锚点的 OT 变换
- [ ] 补丁形状改为「身份 + 相对锚点」，`path`/`index` 只作为派生缓存
- [ ] 事务边界：一次拖拽 = 一个原子操作（现在是一次 `commit`，天然满足）
- [ ] 冲突 UI：同锚点并发插入的视觉提示 / 手动择一
- [ ] 在线状态与协同光标（presence channel，与文档通道分开）
- [ ] 服务端要有权威定序与持久化（当前接缝假设传输层保序，UDP/多播不满足）
- [ ] 离线编辑 + 再上线：需要「操作日志 + 重放」，或直接放弃离线编辑

以上每一条都是独立工作量，**不要**在现有 patch 模型上局部打补丁假装支持并发。
## CRDT 通道（P13，两端同时编辑）

内核在 `src/editor/collab/`，四层，各自只管一件事：

| 文件 | 职责 | 关键点 |
| --- | --- | --- |
| `order.ts` | 兄弟顺序 | 顺序键 `ord`（fractional index），插入=在相邻两键之间取键；`(ord, id)` 排序 |
| `doc.ts` | 可合并的节点表 | 每个字段一个 LWW 寄存器（`(clock, replica)` 全序），删除是墓碑 |
| `projectSync.ts` | `Project` ↔ 内核 | `attrs` / `props` / `inlineStyle` 拍平成独立字段；`children` / `slots` 靠子节点 `place` 表达 |
| `patchOps.ts` + `bridge.ts` | 接线 | 本地命令 → ops 广播；远端 ops → 合并 → `applyRemoteProject` |
| `text.ts` | 字符级文本 | RGA：每个字符一个 id + 左邻居引用，同一锚点的并发插入都保留 |

宿主接线（两条命令，编辑器侧不用改）：

```ts
import { createEditor } from '@demon1110/webpager';
import { CrdtSync } from '@demon1110/webpager/collab';   // CRDT 在子入口，主包不含

const editor = createEditor('#app', { project });
const sync = new CrdtSync({
  selfId: 'alice',
  project: editor.currentProject(),      // 两端必须同源
  transport: socketTransport,            // send(m) + subscribe(handler)
  apply: (project) => editor.applyRemoteProject(project)
});
editor.attachCrdt(sync);
sync.start();
```

**收敛性怎么保证**（也是 `tests/collab-crdt.test.ts` 验的东西）：

- 合并只做「取 `(clock, replica)` 更大的那个」——全序，与到达顺序无关；
- 顺序键的生成是纯函数，同缝隙插入得到同一个键，再由 id 决胜；
- 于是「同一组操作 × 任意投递顺序 × 任意重复次数 = 同一个视图」，测试里跑的是 3 副本 × 60 次随机写的矩阵。

**明确不做的**（别指望）：

- **墓碑回收**：删除只写 `alive=false`（字符删除同理，只加墓碑），节点/字符永久留在表里
  （体积随编辑量增长，需要时另做 compact）；
- **离线 + 三方合并**：没有 base 版本，只能整档对账；
- **协同光标 / presence**：另一条通道，与文档通道分开；
- **富文本标记合并**：加粗 / 链接这类是元素语义（外层包元素），不是字符属性。

丢消息仍然致命（没有 base 无法补齐），所以给了对账口：`sync.requestState()` 让对端回一份 `{kind:'state'}` 全量，`importState` 直接并进去（LWW 幂等，重复对账无害；文本节点的字符状态随视图一起带过去，新端不会按旧文字重种一遍）。

## 字符级文本合并（P16）

原来的 `text` 是整体 LWW 寄存器：两人在同一段落各敲一个字，后到者的整段覆盖前者，表现是「对方刚打的字突然消失」。现在文本节点单独一套结构：

- **数据结构**：`TextRegister`（`text.ts`）里每个字符是一个带 id 的节点，记录「左邻居 id」。分段、加粗这类仍是元素语义，不进这里。
- **物化**：从段首做深度优先遍历，同级**倒序**（新的在前）——「插在 X 后面」必须排到 X 原有后续内容之前，否则插到段首的字会跑到段尾（这是第一版实现的实测 bug：`abXYef` 变成 `abefXY`）。
- **本地只给字符串**：编辑器仍然只说「这段文字最终是什么」，`diff(target)` 按公共前缀/后缀算出最小 delta（删几个字符 + 插几个字符），不做整段重写——整段重写会让并发编辑全部撞在同一位置。
- **种子**：`${nodeId}#${i}` + `seq = -i`。两端对同一段旧文字种出的是同一批 id，所以「旧字」永远认得出，合并不会把正文重复一遍；`seq` 取负数让它排在所有真实输入之后。
- **公开模型不变**：`{ kind: 'text', id, text }` 照旧，`schemaVersion` 仍是 1。字符序列只在 doc 层存在，投影时 materialize 成 `text`；`fields.text` 退化成「新建 / 导入时写一次」的兜底。
- **只在自己身上改**：祖先 patch（例如改父节点类名）走结构对齐时**不会**把子树里文本节点的旧快照写回正文（`reconcileSubtree(..., content)`），只有这条 patch 的目标节点、或内核里还没有的新节点才写正文。

## 协作撤销（P16）

本地撤销原来只改自己的工程：协作者看不到撤销，且 doc 与 project 会分叉。现在的语义是两条：

1. **只撤我的**：命令栈本来只记本地命令，别人的历史撤不到——这条是天然的，不需要额外机制。
2. **不覆盖别人后做的改动**：`pushCommand` 时记下「提交那一刻的内核时钟」当基线；撤销 / 重做时逐条 patch 检查目标节点的字段戳（`fieldStampsOf`）和字符时钟（`foreignTextClock`），只要有**别人**在基线之后写过，这条 patch 就跳过。跳过的条数通过 `broadcastHistoryEntry` 返回，`app.ts` 用 toast 提示「已撤销，N 处因他人已修改而跳过」。

跳过是**逐 patch** 的：一条命令里「删节点」被跳过，不代表同一命令里的「改标题」也要跳过。代价是极少数情况下本地工程与内核会有短暂分歧（本地已撤、内核没撤），下一次远端合并以内核为准自动抹平。

## 落地检查表（更新于 P16 · 第二版）

- [x] 节点树换成可并发合并的结构（自研：顺序键 + 字段 LWW + 墓碑）
- [x] 补丁形状改为「身份 + 相对锚点」（`patchOps.ts` 把 path/index 翻成 id + ord）
- [x] 事务边界：一次拖拽 = 一个原子操作（一次 `commit` = 一批 patch，顺序进内核）
- [x] 服务端保序不再是硬要求（操作幂等、顺序无关）；但**丢消息要能发现** → `requestState()`
- [x] 字符级文本合并（RGA，`text.ts`；公开 JSON 模型不变）
- [x] 协作撤销：撤销广播 + 跳过别人后改的节点（`bridge.broadcastHistoryEntry`）
- [x] 冲突 UI：同锚点并发插入的视觉提示 / 手动择一（`collab/conflicts.ts` 判定 + `ui/collabLayer.ts` 画）
- [x] 在线状态与协同光标（`collab/presence.ts` 独立旁路，不进 CRDT）
- [x] 离线编辑 + 再上线：本地操作日志再重放（`collab/journal.ts` outbox）
- [x] 墓碑 / 字符回收（`CollabDoc.compact` / `TextRegister.compact`）
- [x] 大文档性能：子节点索引（子表 O(N²) → O(N·k̄)）+ `ProjectProjector` 按子树增量投影（ADR-016）

### 四项补完的边界（写清楚比打勾重要）

**冲突判定用「锚点对」，不是最终 ord。** 两端对同一位置算 `ordBetween` 常会得到同一个键，
但更多时候是两个不同的键——用 ord 比会漏掉真并发、又会把顺序插入误判成冲突。
`ConflictTracker` 记的是插入瞬间的 `(parent, slot, lo, hi)` 四元组，配合默认 8 秒窗口。

**冲突只提示，不自动择一。** 自动挑一侧等于替用户决定内容；「都留着」是唯一无损选项，
所以面板三个按钮里它是显式的第三条路，而不是默认行为。

**presence 是旁路，不进 CRDT。** 光标每秒都在动，塞进 lamport 时钟有两个后果：
时钟被无效操作推高（撤销的冲突基线失效）、每个光标移动都要写一条 op。
它走独立的 `PresenceChannel`，心跳 3s / 超时 9s / 节流 120ms，丢了不影响文档一致性。

**compact 的语义是「丢看不见的内存」，不是「丢历史」。** 只有同时满足「已墓碑」
「被水线覆盖」「不被活字的 origin 链引用」的字符才删；节点侧按「墓碑节点的整棵子树」
回收（子树里活着的节点也走不到，因为父不可达）。撤销删除会把子树整棵写回（id 不变），
所以丢掉的只是「看不见的那部分内存」。

**水线必须是版本向量，不能是 lamport 标量。** `doc.lamport` 只能回答「我抬到多高」，
回答不了「我见过谁的第几号」——中间那些 op 可能正躺在网络里。两个端各报一个标量取 min，
会得到「大家都到过这个高度」，然后删掉某个端还没收到、但之后会被引用的字符。
`watermark.ts` 的 `VersionVector` 是 `{replica → 见过的最大 clock}`，逐分量取最小才是
「所有端都确认过的前缀」；判断按 `(replica, clock)` 落在矩阵里比，不比大小。

三个容易踩的默认值：

- **键取并集，缺键按 0。** 某个端缺 `alice` 这个键，说明它没见过 alice 的任何 op，
  水线里 `alice` 分量就是 0（不回收）。默认值取向是「不回收」而不是「删错」。
- **连上但没上报的端要显式登记成空向量。** 否则它等于隐身，我们会按自己的进度往下删。
  `CrdtSync.receive` 收到任何消息都会先 `report(from, {})`。
- **掉线的端要剔除。** 否则水线永远停在它最后上报的位置。`WatermarkTracker` 默认 15s
  超时自动剔除，`forgetPeer()` 可以立刻摘。

三种部署形态用的是同一套算术：

| 形态 | 谁算水线 | 怎么用 |
| --- | --- | --- |
| 单端 | 自己 | `compactSafe()`，水线就是自己的向量 |
| 服务端权威 | 服务端持一个 `WatermarkTracker`，每个连接 `report()` | 广播 `watermark()`，各端 `compact(watermark)` |
| 纯对等 | 每端各持一个，收到 `ack` 就 `report()` | 同上（`CrdtSync` 已经把两者接好） |

`CrdtSync.compact()` 不带参仍是 `Infinity`（单机 / 确定所有人都下线才成立），
多端请用 `compactSafe()`：它先把自己的进度报进表，再按 `watermark()` 回收。

**离线的边界是「至少一次」，不是「一定成功」。** outbox 只存 op（不存工程快照），
重连后按序 `flush()`；因为 op 幂等（同一 `(replica, clock)` 重复应用无副作用）所以重发无害。
配额满（localStorage 5MB 级）后退化成内存队列，关掉标签页即丢。
