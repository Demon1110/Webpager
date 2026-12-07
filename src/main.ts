import './editor/styles/editor.css';
import { mountEditor } from './editor/app';

const host = document.getElementById('wp-app');
if (!host) throw new Error('#wp-app 不存在');

const editor = mountEditor(host);
// 便于浏览器控制台调试
Object.assign(globalThis, { __wpEditor: editor });
