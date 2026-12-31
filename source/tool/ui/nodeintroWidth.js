// 技能详情弹窗（#nodeintro）宽度加倍与简写技能名括号。
// 宽度：该弹窗宽度由布局 CSS 决定（#window > .dialog.popped { width: 220px }），内联样式
// 只写 height/left/top。包装 lib.placePoppedDialog（popped 弹窗摆放唯一入口，调用时
// 弹窗已在 DOM、offsetWidth 可用）：开启时摆放前读 offsetWidth ×2 写入（不写死像素，
// 换布局/换本体都保持「当前宽度×2」；先改宽再摆放，left 已按加倍后宽度居中）。
// 关闭时清除内联宽度与标记、回落布局 CSS 宽度。
//
// 括号：引擎 get.nodeintro 的技能列表在存在 translate[id + '_ab'] 时直接输出 _ab，不读
// nobracket。开启时包装 get.nodeintro，对文本恰为技能 _ab 且无子元素的 .skill 节点：
// 技能未标 nobracket 的显示为「【_ab】」，标了 nobracket 的保持「_ab」；关闭时还原为裸 _ab。
// 宽度与括号同受扩展配置 bts_nodeintro_wide 控制，切换配置时对已显示的 #nodeintro 即时生效/还原。
//
// 适配层登记：
// - 引擎依据：noname/library/index.js `placePoppedDialog` 为弹窗定位唯一入口，宽度只由布局 CSS 决定；
//   noname/get/index.js `nodeintro` 的技能列表 `_ab` 分支不读 `nobracket`；引擎无弹窗宽度配置项与
//   技能名括号格式化钩子。
// - 影响范围：仅 `#nodeintro` 弹窗且扩展配置开启时；仅 `.skill` 内纯文本恰为技能 `_ab` 的节点
//   补括号，其余弹窗、技能与带子元素的卡牌节点原样透传。
// - 移除条件：引擎为 #nodeintro 提供宽度配置/样式变量或可挂载的弹窗钩子，且 `_ab` 分支读取
//   `nobracket` 或提供技能名格式化钩子。
import { lib, game, get } from '../../../../../noname.js';

const CONFIG_KEY = 'bts_nodeintro_wide';
const WIDE_FLAG = 'btsNodeintroWide'; // dataset 键，标记已按本功能加倍，防重复 ×2
const BRACKET_FLAG = 'btsNodeintroBracket'; // dataset 键，保存补括号前的 _ab 原文

function isEnabled() {
    return !!game.getExtensionConfig('崩铁杀', CONFIG_KEY);
}

/** 将单个 #nodeintro 按当前 CSS 宽度加倍（幂等：已标记/无宽度时跳过）。 */
function widen(node) {
    if (!node || node.dataset[WIDE_FLAG]) return;
    const base = node.offsetWidth;
    if (!base) return;
    node.style.width = base * 2 + 'px';
    node.dataset[WIDE_FLAG] = '1';
}

/** 还原单个 #nodeintro：清除内联宽度与加倍标记，回落到布局 CSS 宽度。 */
function restore(node) {
    if (!node) return;
    delete node.dataset[WIDE_FLAG];
    node.style.width = '';
}

/** 收集技能 _ab → 是否应加括号（同名 _ab 中任一技能标了 nobracket 时不加）。 */
function collectAbBracket() {
    const map = new Map();
    for (const id in lib.skill) {
        const info = lib.skill[id];
        const ab = lib.translate[id + '_ab'];
        if (!info || typeof ab !== 'string' || !ab) continue;
        const allow = !info.nobracket;
        map.set(ab, map.has(ab) ? map.get(ab) && allow : allow);
    }
    return map;
}

/** 给 nodeintro 内以 _ab 显示且未标 nobracket 的技能名补【】（幂等）。 */
function bracketSkills(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    const map = collectAbBracket();
    if (!map.size) return;
    for (const el of root.querySelectorAll('.skill')) {
        if (el.childElementCount || el.dataset[BRACKET_FLAG] !== undefined) continue;
        const text = el.textContent;
        if (!map.get(text)) continue;
        el.textContent = `【${text}】`;
        el.dataset[BRACKET_FLAG] = text;
    }
}

/** 还原 nodeintro 内由本功能补上的括号。 */
function unbracketSkills(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    for (const el of root.querySelectorAll('.skill')) {
        const text = el.dataset[BRACKET_FLAG];
        if (text === undefined) continue;
        el.textContent = text;
        delete el.dataset[BRACKET_FLAG];
    }
}

/**
 * 配置切换即时生效/还原已显示的弹窗（开启→立即加倍并补括号；关闭→立即还原）；
 * 此后新弹窗由包装后的 placePoppedDialog 与 get.nodeintro 处理。
 */
export function applyNodeintroWide() {
    const node = document.getElementById('nodeintro');
    if (!node) return;
    if (isEnabled()) {
        widen(node);
        bracketSkills(node);
    } else {
        restore(node);
        unbracketSkills(node);
    }
}

/** 安装：包装 lib.placePoppedDialog 与 get.nodeintro（幂等）。 */
export function installNodeintroWide() {
    const orig = lib.placePoppedDialog;
    if (typeof orig === 'function' && !orig.__btsNodeintroWide) {
        const wrapped = function (dialog, e) {
            if (dialog && dialog.id === 'nodeintro' && isEnabled()) {
                widen(dialog);
                bracketSkills(dialog);
            }
            return orig.apply(this, arguments);
        };
        wrapped.__btsNodeintroWide = true;
        lib.placePoppedDialog = wrapped;
    }
    const origNodeintro = get.nodeintro;
    if (typeof origNodeintro === 'function' && !origNodeintro.__btsNodeintroWide) {
        const wrappedNodeintro = function () {
            const result = origNodeintro.apply(this, arguments);
            if (result && isEnabled()) bracketSkills(result);
            return result;
        };
        wrappedNodeintro.__btsNodeintroWide = true;
        get.nodeintro = wrappedNodeintro;
    }
}

export const nodeintroWide = {
    key: CONFIG_KEY,
    isEnabled,
    apply: applyNodeintroWide,
};
