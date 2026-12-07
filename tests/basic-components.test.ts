import { describe, expect, it } from 'vitest';
import { BASIC_COMPONENTS } from '../src/editor/fragments/basicComponents';
import { allFragments, fragmentIds, getFragment } from '../src/editor/fragments/registry';
import { ruleForClass } from '../src/editor/tailwind/runtime';

function classesInTemplate(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out: string[] = [];
  for (const element of doc.querySelectorAll('[class]')) {
    out.push(...(element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean));
  }
  return out;
}

describe('基础组件', () => {
  it('id 不与内置 / 自建撞车', () => {
    const ids = allFragments().map((fragment) => fragment.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('每个组件都能被 getFragment 解析，且进入导出白名单', () => {
    const allowed = fragmentIds();
    for (const component of BASIC_COMPONENTS) {
      expect(getFragment(component.id)?.name).toBe(component.name);
      expect(allowed.has(component.id)).toBe(true);
    }
  });

  it('模板里的 {{param.x}} 都有声明', () => {
    for (const component of BASIC_COMPONENTS) {
      const keys = new Set(component.params.map((param) => param.key));
      for (const match of component.templateHtml.matchAll(/\{\{\s*param\.([a-zA-Z0-9_]+)\s*\}\}/g)) {
        expect(keys.has(match[1]), `${component.id} 缺少参数 ${match[1]}`).toBe(true);
      }
    }
  });

  it('<slot> 都有声明，且声明数与模板一致', () => {
    for (const component of BASIC_COMPONENTS) {
      const used = [...component.templateHtml.matchAll(/<slot\s+name="([^"]+)"/g)].map((match) => match[1]);
      expect(component.slots.map((slot) => slot.name)).toEqual(used);
    }
  });

  it('模板类名都能被运行时生成（不产生 W-TW-UNDEFINED）', () => {
    for (const component of BASIC_COMPONENTS) {
      for (const raw of classesInTemplate(component.templateHtml)) {
        // `wp-*` 是编辑器与主题自己的命名空间（如 .wp-t-btn），由 base.css 提供，不是工具类
        if (raw.startsWith('wp-')) continue;
        expect(ruleForClass(raw), `${component.id} 的类 ${raw} 无对应 CSS`).not.toBeNull();
      }
    }
  });
});
