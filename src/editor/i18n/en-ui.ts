/**
 * 英文界面包：**键是中文原文**（gettext msgid 方式）。
 *
 * 好处：中文天然是键，源码里 `this.t('删除节点')` 一眼能读；新文案不用先想键名。
 * 缺英文条目时回退中文原文，界面不会出空串。
 *
 * 只覆盖编辑器外壳；工程内容（用户搭的文字）不翻译。
 *
 * 词条按主题分在 `./en/` 下，这里只负责**按原顺序**合并：
 * 顺序有意义——后合并的覆盖同名键，早期版本靠追加 `Object.assign` 打补丁，
 * 现在改成显式的合并列表，谁覆盖谁一眼可见。
 */
import { CSS_FIELDS_EN } from './en/css';
import { ELEMENTS_EN } from './en/elements';
import { INSPECTOR_EN } from './en/inspector';
import { MESSAGES_EN } from './en/messages';
import { MISC_EN } from './en/misc';
import { PALETTE_EN } from './en/palette';
import { SHELL, SHELL_MORE } from './en/shell';

export const EN_UI: Record<string, string> = SHELL;

export const EN_UI_MORE: Record<string, string> = {};

Object.assign(
  EN_UI_MORE,
  SHELL_MORE,
  CSS_FIELDS_EN,
  MESSAGES_EN,
  PALETTE_EN,
  ELEMENTS_EN,
  INSPECTOR_EN,
  MISC_EN
);
