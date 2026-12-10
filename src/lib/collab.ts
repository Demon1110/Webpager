/**
 * `@demon1110/webpager/collab` —— 协作（CRDT）子入口。
 *
 * 为什么单独一个入口：CRDT 内核（顺序键 + 字段 LWW + 墓碑 + patch 翻译）约 17KB，
 * 不用协作的宿主不该为它付下载成本。主入口 `@demon1110/webpager` 不再导出这些符号，
 * 需要多人同时编辑时再 `import { CrdtSync } from '@demon1110/webpager/collab'`。
 *
 * 这个 chunk 是**自包含**的：它只用到 `model/project` 里的几个纯函数（`resolvePath`），
 * 不需要 external 内核，也就不会出现「两份内核状态机」的问题。
 * 它产出的 `Project` 是普通对象，直接交给 `editor.applyRemoteProject()` 即可。
 */
export {
    CrdtSync,
    createLocalCrdtTransport,
    type CrdtMessage,
    type CrdtSyncOptions,
    type CrdtTransport
} from '../editor/collab/bridge';
export {
    CollabDoc,
    ROOT,
    stampNewer,
    type CrdtOp,
    type DocView,
    type NodeView,
    type Place,
    type Stamp
} from '../editor/collab/doc';
export { compareSiblings, ordAt, ordBetween } from '../editor/collab/order';
export {
    EventStore,
    eventIdOf,
    replay,
    type DomainEvent,
    type EventStoreOptions,
    type Snapshot
} from '../editor/collab/eventStore';
export { opsFromCommand, opsFromPatch, type OpsHooks } from '../editor/collab/patchOps';
export { fieldsOfNode, projectFromDoc, ProjectProjector, seedDocFromProject } from '../editor/collab/projectSync';
export {
    ConflictTracker,
    type CollabConflict,
    type ConflictTrackerOptions,
    type InsertAnchor
} from '../editor/collab/conflicts';
export {
    colorFor,
    PresenceChannel,
    type Peer,
    type PresenceOptions,
    type PresenceState
} from '../editor/collab/presence';
export { createDefaultStore, createMemoryStore, OutboxJournal, type OutboxOptions, type OutboxStore } from '../editor/collab/journal';
export { TextRegister, type TextChar, type TextSnapshot } from '../editor/collab/text';
export {
    bump,
    covers,
    emptyVector,
    mergeVector,
    minVector,
    WatermarkTracker,
    type VersionVector,
    type WatermarkTrackerOptions
} from '../editor/collab/watermark';
