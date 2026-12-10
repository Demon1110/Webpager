/**
 * webpager 对外入口（lib）。
 *
 * 只导出「宿主能稳定依赖」的东西，按用途分四组：
 *
 * 1. **入口**：`createEditor`（推荐）、`mountEditor`（等价于内部构造）；
 * 2. **扩展**：`definePlugin` / `registerPlugin` / 各类注册表类型；
 * 3. **建模**：节点 / 工程 / 片段的类型与纯函数（宿主自己造工程数据时用）；
 * 4. **类型**：`EditorApp`、`EditorConfig`、`EditorEventMap` 等。
 *
 * 不导出内部管理器（`ui/*`、`dnd/*`、`app.ts` 内部方法）：它们会随重构变动，
 * 一旦导出就等于承诺 API 稳定，而项目现在还在演进。
 */
// ---------- 1. 入口 ----------
export { EditorApp, mountEditor, type CommitOptions, type EditorEventMap } from '../editor/app';
export { createEditor, type CreateEditorOptions, type EditorInstance } from './createEditor';
export { editorStyleText, injectEditorStyles, removeEditorStyles } from './styles';
export { assertSupported, getSupportReport, isSupported, type SupportReport } from './support';

// ---------- 2. 扩展点 ----------
export { type CommandDefinition } from '../editor/core/commands';
export { type EditorConfig, type EditorFeatures, type ResolvedEditorConfig } from '../editor/core/config';
export { EditorReadonlyError, ModeMachine, type EditorMode } from '../editor/core/mode';
export {
    definePlugin, getRegisteredPlugin,
    listRegisteredPlugins, registerPlugin, type EditorPlugin,
    type PluginEntry, type PluginHooks, type PluginLoader,
    type PluginRecord
} from '../editor/core/plugins';
export { type CodeGenerator } from '../editor/export/generators';
export { type LibraryItemInput } from '../editor/fragments/library';
export { type ComponentTypeDefinition } from '../editor/model/components';
export { type DeviceBreakpoint } from '../editor/model/devices';
export { type RemoteAdapterOptions, type StorageAdapter } from '../editor/storage/adapters';
export {
    httpAssetStorage,
    type HttpAssetStorageOptions,
    type RemoteAssetStorage,
    type RemoteUploadContext
} from '../editor/assets/remoteStorage';
export {
    AssetRepository,
    memoryAssetRepository,
    type AssetRepositoryOptions
} from '../editor/assets/assetRepository';
export { idbBlobStore, memoryBlobStore, type AssetBlobStore, type AssetBlobRecord } from '../editor/assets/blobStore';
export { contentHash } from '../editor/assets/digest';
export type { EditorAssetOptions } from '../editor/core/config';
export { type AttrField } from '../editor/style/attrsSchema';
export { type StyleControl } from '../editor/style/controls';
export { type CssField } from '../editor/style/cssProps';

// ---------- 3. 建模工具 ----------
/**
 * `NodeManager` 是唯一导出的管理器实现：它是脱离编辑器也能用的建模工具
 * （`new NodeManager(host)` 就能建树），不是 `editor.Nodes` 的契约——
 * 契约是 `NodesApi`，见第 3.5 组。
 */
export { NodeManager } from '../editor/api/nodes';
export { NodeFactory, nodeFactory, type ElementSpec, type NodeSpec } from '../editor/model/nodeFactory';
export {
    cloneSubtree, createElementNode, createEmptyProject, createPageNode, createTextNode, findNode, newAssetId, newNodeId,
    newPageId, pathOf,
    resolvePath
} from '../editor/model/project';
export { DEFAULT_THEME, THEME_PRESETS, type SiteTheme } from '../editor/model/theme';
export { ancestorsOf, collectNodes, countNodes, walkElements, walkEntries, walkNodes } from '../editor/model/treeIterator';
export { sanitizeElementInPlace } from '../editor/sanitize/sanitizeHtml';

// ---------- 4. 类型 ----------
export type { Command, Patch } from '../editor/commands/patch';
export { Lifecycle, LIFECYCLE_STAGES } from '../editor/core/lifecycle';
export type { LifecycleStage } from '../editor/core/lifecycle';
export type {
    AnimSpec, AssetMeta,
    Breakpoint, ElementNode, NavItem, Node, NodeId, Page, Project, PropValue, SiteMeta
} from '../editor/model/types';

// ---------- 3.5 API 契约（`editor.Nodes` 等的类型就是这个，而不是实现类） ----------
/**
 * 宿主写「只接收一个 API 子集」的函数时用这些类型：`(nodes: NodesApi) => …`。
 *
 * 它们只包含**长期承诺**的方法。实现类上更多的能力不属于契约、随版本可能变动，
 * 所以宁可让签名窄一点，也不要把 `NodeManager` 这类实现类写进宿主代码。
 */
export type {
    BlocksApi, CanvasApi, CanvasSize, CommandsApi, DevicesApi,
    ModalAction, ModalApi, ModalContext, ModalOptions,
    NodesApi, ProjectApi,
    RuleScope, SelectionApi, SelectionListener, StyleRuleInput, StylesApi,
    ThemeApi, TraitsApi, UndoApi, UndoListener, UndoState
} from '../editor/api/contracts';
export type { ReadonlyApi, ReadonlyNodesApi, ViewMode } from '../editor/api/readonlyApi';
export { WRITE_METHODS as API_WRITE_METHODS } from '../editor/api/readonlyApi';
export { createReadonlyApi } from '../editor/api/readonlyApi';

// ---------- 5. 设计模式工具箱（宿主自建扩展时复用） ----------
export {
    composeDecorators, decorate,
    decorateAll, guarded, once, timed, type MethodDecorator
} from '../editor/core/decorators';
export { guardEditor, readonlyView } from '../editor/core/editorProxy';

// ---------- 6. 框架适配 ----------
/** 框架无关的控制器：React/Vue 之外（Svelte、Solid、原生）用它接线，省得自己管 attach/detach */
export { createEditorController, type EditorController, type EditorControllerOptions } from './adapters/controller';

// ---------- 7. 主题 / 设计令牌 ----------
export {
    applyTheme, listTokens, normalizeOverrides, readTheme, resetTheme, TOKENS, tokensToCss,
    type ThemeOverrides, type TokenMeta
} from './theme';

/** 运行时版本号（构建时由 vite 注入，见 vite.lib.config.ts 的 define） */
export const VERSION = __WP_VERSION__;

// ---------- 8. 协作（CRDT） ----------
/**
 * CRDT 内核**不**从主入口导出：它约 17KB，不用协作的宿主不该付这份下载成本。
 * 需要两端同时编辑时用子入口 `@demon1110/webpager/collab`（见 `src/lib/collab.ts`）；
 * 编辑器侧只需要 `editor.attachCrdt(sync)` 与 `editor.applyRemoteProject(project)` 两个方法。
 */

declare const __WP_VERSION__: string;