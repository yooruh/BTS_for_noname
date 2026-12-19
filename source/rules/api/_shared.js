// 崩铁杀规则 API 共享私有助手：标记命名与生命周期、技能快照、全局封锁标记缓存。
import { lib, game } from '../../../../../noname.js';
import { MARKS, syncMarkSources, shouldLogMark } from '../markRegistry.js';

export function markName(name, prefix) {
    const normalized = name?.startsWith('bts_') ? name.slice(4) : name;
    const prefixed = normalized?.startsWith(`${prefix}_`)
        ? normalized
        : `${prefix}_${normalized}`;
    return prefixed?.startsWith('bts_')
        ? prefixed
        : `bts_${prefixed}`;
}

export function allMarks(player, prefix) {
    const prefixToFind = prefix?.startsWith('bts_') ? prefix : `bts_${prefix}`;
    return Object.keys(player.storage || {}).filter(
        (key) => key.startsWith(prefixToFind) && player.hasMark(key),
    );
}

// 标记生命周期（A18 原生优先）：引擎负责存储/日志/原生 addMark/removeMark 事件；
// 公共接口统一处理默认日志策略、标记技能挂摘与 godSync，不覆写 Player 原型。
let suppressMarkKeys = null;

export function addMarkWithLifecycle(player, name, amount = 1, log = undefined) {
    const before = player.countMark(name);
    const effectiveLog = log === undefined ? shouldLogMark(name) : log;
    player.addMark(name, amount, effectiveLog);
    const added = player.countMark(name) - before;
    if (Array.isArray(lib.skill[name]?.bts_global_suppress))
        suppressMarkKeys = null;
    if (name === MARKS.bless('god')) syncMarkSources(player);
    // 标记技能随层数挂载（同步生效，保证自身触发器在后续事件中可用）。
    // 内部子技能，不触发 changeSkills 事件
    if (lib.skill[name]?.mark && !player.hasSkill(name)) player.addSkill(name);
    return added;
}

export function removeMarkWithLifecycle(player, name, amount = 1, log = undefined) {
    const before = player.countMark(name);
    const actual = Math.min(amount, before);
    if (!(actual > 0)) {
        // 无可移除层数时不调用引擎（避免产生零值原生事件）。
        if (lib.skill[name]?.mark && before <= 0 && player.hasSkill(name))
            // 内部子技能，不触发 changeSkills 事件
            player.removeSkill(name);
        return 0;
    }
    const effectiveLog = log === undefined ? shouldLogMark(name) : log;
    player.removeMark(name, actual, effectiveLog);
    const removed = before - player.countMark(name);
    if (name === MARKS.bless('god')) syncMarkSources(player);
    if (
        lib.skill[name]?.mark &&
        player.countMark(name) <= 0 &&
        player.hasSkill(name)
    )
        // 内部子技能，不触发 changeSkills 事件
        player.removeSkill(name);
    return removed;
}

// 玩家技能快照：按技能列表签名缓存，把分散在 lib.skill 顶层的声明式标签
// （bts_ultimate / bts_funny_skill / bts_funny_point_mult / bts_funny_value_bonus /
// bts_zhiyu_bonus / bts_untargetable / bts_bless_view / bts_nature_player）一次汇总，
// 避免各热点函数每次调用全量遍历技能。
const skillSnapshotCache = new WeakMap();

export function readSkillSnapshot(player) {
    const emptyFlags = {
        angryUltimate: false,
        funnySkill: false,
        funnyPointMult: 1,
        funnyValueBonus: 0,
        zhiyuBonus: false,
        untargetable: false,
        blessViews: [],
        natureRules: [],
    };
    if (!player || typeof player.getSkills !== 'function') {
        return { key: '', skills: [], flags: emptyFlags };
    }
    const skills = player.getSkills(null, false).slice();
    if (typeof game.expandSkills === 'function') game.expandSkills(skills);
    const key = skills.join('\u0001');
    const cached = skillSnapshotCache.get(player);
    if (cached && cached.key === key) return cached;
    const flags = {
        angryUltimate: false,
        funnySkill: false,
        funnyPointMult: 1,
        funnyValueBonus: 0,
        zhiyuBonus: false,
        untargetable: false,
        blessViews: [],
        natureRules: [],
    };
    for (const skill of skills) {
        const info = lib.skill[skill];
        if (!info) continue;
        if (info.bts_ultimate === true && info.bts_ultimate_angry !== false)
            flags.angryUltimate = true;
        if (info.bts_funny_skill) flags.funnySkill = true;
        if (typeof info.bts_funny_point_mult === 'number')
            flags.funnyPointMult *= info.bts_funny_point_mult;
        if (typeof info.bts_funny_value_bonus === 'number')
            flags.funnyValueBonus += info.bts_funny_value_bonus;
        if (info.bts_zhiyu_bonus === true) flags.zhiyuBonus = true;
        if (info.bts_untargetable === true) flags.untargetable = true;
        if (info.bts_bless_view && typeof info.bts_bless_view === 'object')
            flags.blessViews.push(info.bts_bless_view);
        if (info.bts_nature_player)
            flags.natureRules.push(info.bts_nature_player);
    }
    const snapshot = { key, skills, flags };
    skillSnapshotCache.set(player, snapshot);
    return snapshot;
}

export function getSuppressMarkKeys() {
    if (!suppressMarkKeys) {
        suppressMarkKeys = Object.keys(lib.skill || {}).filter((key) =>
            Array.isArray(lib.skill[key]?.bts_global_suppress),
        );
    }
    return suppressMarkKeys;
}
