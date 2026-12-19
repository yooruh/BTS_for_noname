// 武将卡势力标签排版（仅本扩展势力）：引擎把完整势力名直写 `.identity > div`（无折行信息），
// 精确折行（4~5 字首行 2 字、≥6 字每行 3 字）无法仅用 CSS 表达，保留唯一的 buttonPresets.character
// 薄包装；竖排名条（.name_seat）已改纯 CSS 选择器，不再包装 Player.prototype.$init。
//
// 适配层登记：
// - 引擎依据：noname/ui/create/index.js character 预设写 `.identity > div`，refresh 重写 innerHTML；
//   note：引擎无角色卡文案/排版 hook（library/hooks 仅 addGroup/addNature）。
// - 影响范围：仅包装 `ui.create.buttonPresets.character` 返回值并按本扩展角色（KINGDOMS）格式化；
//   非本扩展势力不加类、不折行。
// - 移除条件：引擎提供势力标签排版/注记 hook，或角色卡样式支持按势力属性选择器折行。
import { ui, get } from '../../../../../noname.js';
import { KINGDOMS } from '../../character/bts/factions.js';

const KINGDOM_IDS = new Set(KINGDOMS.map(([id]) => id));

function isOwnKingdom(character) {
    if (typeof character !== 'string') return false;
    const info = get.character(character);
    return !!(info && KINGDOM_IDS.has(info[1]));
}

function btsFormatKingdomName(text) {
    const chars = Array.from(text);
    const n = chars.length;
    if (n <= 3) return text;
    if (n <= 5)
        return `${chars.slice(0, 2).join('')}<br>${chars.slice(2).join('')}`;
    const lines = [];
    for (let i = 0; i < n; i += 3) lines.push(chars.slice(i, i + 3).join(''));
    return lines.join('<br>');
}

function btsFormatIdentity(node) {
    const group = node && node.node && node.node.group;
    if (!group) return;
    const owned = isOwnKingdom(node.link);
    group.classList.toggle('bts-kingdom-label', owned);
    if (!owned) return;
    for (const div of group.querySelectorAll(':scope > div')) {
        if (div.childElementCount !== 0) continue;
        const text = div.textContent;
        if (text) div.innerHTML = btsFormatKingdomName(text);
    }
}

export function installKingdomLayoutHook() {
    const createCharacter = ui.create.buttonPresets.character;
    if (
        typeof createCharacter !== 'function' ||
        createCharacter.__btsKingdomLayout
    )
        return;
    const wrapped = function (item, type, position, noclick, node) {
        const ret = createCharacter.apply(this, arguments);
        if (ret && ret.node) {
            btsFormatIdentity(ret);
            // refresh（如「切换」按钮换角色）会重写 group.innerHTML，需再次格式化。
            if (typeof ret.refresh === 'function') {
                const origRefresh = ret.refresh;
                ret.refresh = function (...args) {
                    const r = origRefresh.apply(this, args);
                    btsFormatIdentity(ret);
                    return r;
                };
            }
        }
        return ret;
    };
    wrapped.__btsKingdomLayout = true;
    ui.create.buttonPresets.character = wrapped;
}
