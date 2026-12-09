# 协作编辑：现状、接缝与边界

> 版本：P10（2026-12-08）建接缝；**P13（2026-12-09）补上可合并的 CRDT 内核**。代码：`src/editor/core/sync.ts`（命令通道）、`src/editor/collab/*`（CRDT）、`EditorApp.attachSync / attachCrdt / applyRemoteCommand / applyRemoteProject`。

## 结论先说

现在有**两条路**，能力不同，宿主按场景选：

| | 命令通道 `SyncBridge` | CRDT 通道 `CrdtSync` |
| --- | --- | --- |
| 发的内容 | 整条 `Command`（本机路径 + 快照） | `CrdtOp`（稳定 id + 顺序键 + 字段戳） |
| 同时改同一处 | 后到者覆盖 | 按字段 LWW 合并 |
| 并发插入同一位置 | 会错位 | 靠顺序键 + id 决胜，不错位 |
| 乱序 / 重复投递 | 靠 seq 卡住，缺口要整档重同步 | 天然幂等、顺序无关 |
| 离线合并 | 不支持 | 不支持（无三方合并，但可整档对账） |
| 字符级合并 | 不支持 | 不支持（`text` 是整体寄存器） |
| 撤销语义 | 本地命令栈 | 本地命令栈（不进 CRDT） |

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

- **字符级合并**：`text` 是一个寄存器，两人同时改同一段文字是后到者胜；
- **墓碑回收**：删除只写 `alive=false`，节点永久留在表里（体积随编辑量增长，需要时另做 compact）；
- **离线 + 三方合并**：没有 base 版本，只能整档对账；
- **协同光标 / presence**：另一条通道，与文档通道分开；
- **撤销跨端**：撤销仍是本地命令栈，A 撤销不会撤掉 B 的改动。

丢消息仍然致命（没有 base 无法补齐），所以给了对账口：`sync.requestState()` 让对端回一份 `{kind:'state'}` 全量，`importState` 直接并进去（LWW 幂等，重复对账无害）。

## 落地检查表（更新于 P13）

- [x] 节点树换成可并发合并的结构（自研：顺序键 + 字段 LWW + 墓碑）
- [x] 补丁形状改为「身份 + 相对锚点」（`patchOps.ts` 把 path/index 翻成 id + ord）
- [x] 事务边界：一次拖拽 = 一个原子操作（一次 `commit` = 一批 patch，顺序进内核）
- [x] 服务端保序不再是硬要求（操作幂等、顺序无关）；但**丢消息要能发现** → `requestState()`
- [ ] 冲突 UI：同锚点并发插入的视觉提示 / 手动择一
- [ ] 在线状态与协同光标（presence channel）
- [ ] 离线编辑 + 再上线：需要一个「本地操作日志」再重放
- [x] 大文档性能：子节点索引（子表 O(N²) → O(N·k̄)）+ `ProjectProjector` 按子树增量投影（ADR-016）
