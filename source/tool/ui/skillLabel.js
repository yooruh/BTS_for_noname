// 终结技技能栏标签回落两字简称。
// 终结技登记全名后，技能栏按钮标签仍取 get.skillTranslation(id, player, true)（ui/create/index.js
// 的技能栏与 skills2/选择列表同口径），全名 4–14 字会挤出按钮。此处只处理「prefix === true +
// 本扩展的 bts_ultimate 标记 + 存在 _ab」三个条件同时成立的调用，其余一律原样交回引擎：
// 详情弹窗标题、日志、询问语、飘字仍走 get.translation(id) 显示全名。
//
// 适配层登记：
// - 引擎依据：ui/create/index.js 技能栏 `get.skillTranslation(link, player, true)` 不读取 `_ab`。
// - 影响范围：仅 `prefix === true` 且 `bts_` 技能带 `bts_ultimate` 且登记 `_ab` 的调用；其它原样返回。
// - 移除条件：引擎技能栏标签直接消费 `_ab` 或提供标签格式化钩子。
import { lib, get } from '../../../../../noname.js';

/** 安装（幂等）：包装 get.skillTranslation，终结技技能栏标签回落 _ab。 */
export function installUltimateSkillLabel() {
    const orig = get.skillTranslation;
    if (typeof orig !== 'function' || orig.__btsUltimateLabel) return;
    const wrapped = function (str, player, prefix) {
        if (prefix === true && typeof str === 'string' && str.startsWith('bts_') && lib.skill?.[str]?.bts_ultimate === true) {
            const ab = lib.translate?.[`${str}_ab`];
            if (ab) return ab;
        }
        return orig.apply(this, arguments);
    };
    wrapped.__btsUltimateLabel = true;
    get.skillTranslation = wrapped;
}
