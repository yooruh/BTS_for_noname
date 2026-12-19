// 崩铁杀规则核心注册。
//  ── 命名导出：gamerule 技能、来源追踪、BGM 跟随、AI 守卫、buff/标记生命周期与规则数据，
//     由 precontent.js / content.js import 调用（幂等）；非游戏规则注册在 content.js 内联。
import { lib, game } from '../../../../noname.js';
import { extensionPath } from '../tool/utils/paths.js';
import { KINGDOMS, KINGDOM_COLORS } from '../character/bts/factions.js';
import { kingdomIconPath } from '../tool/ui/kingdomIcon.js';
import { NATURES, NATURE_CONFIG } from './natures.js';
import { SOURCE_TRACK } from './markRegistry.js';
import { bts } from './utils.js';
import { MARKS_REGISTRY, BLESSES, ABNORMALS, PERMANENT_BLESSES } from '../generated/buffRegistry.js';
import {
    bts_gamerule_damage,
    bts_gamerule_recover,
    bts_gamerule_phase,
    bts_gamerule_decay,
    bts_gamerule_funny,
    bts_gamerule_target,
    bts_sk_funny_lock,
    glossary as RULE_GLOSSARY,
} from './globalrules.js';
import { aiGuard, aiGuardReset } from '../tool/ai/aiGuard.js';

// BGM 跟随/切换/场景曲已拆至 rules/bgm.js；保留同名 re-export，content.js 调用点不变。
export { installBgmFollow, installBgmControl, installSceneBgm } from './bgm.js';

// 全局规则技能（globalrules.js，bts_gamerule_ 前缀 → 挂全局）＋共享特殊技能（bts_sk_funny_lock
// 为角色随身技能，仅注册 lib.skill，由欢愉角色显式持带）。
const RULE_SKILLS = {
    bts_gamerule_damage,
    bts_gamerule_recover,
    bts_gamerule_phase,
    bts_gamerule_decay,
    bts_gamerule_funny,
    bts_gamerule_target,
    bts_sk_funny_lock,
};

// ── 规则数据注册（precontent 阶段调用，幂等）──────────────────────────────
/** 资源样式注册（lib.init.css；原先内联于 precontent.js）。 */
export function registerAssets() {
    lib.init.css(`${extensionPath}/style/css`, 'extension');
    lib.bts.runtime.assetsRegistered = true;
}

/** 势力注册（game.addGroup；数据源 character/bts/factions.js）。 */
export function registerKingdoms() {
    for (const [id, short, name] of KINGDOMS) {
        if (!lib.group.includes(id)) {
            // type 用 'default'（只入 lib.group）；传 'all' 会进 lib.selectGroup（自选势力）并把身份
            // 选将池按「神」处理、排除崩铁杀角色（identity.js L1025）。config.image → 势力牌图标，
            // 路径与资料卡点击解释同源（tool/ui/kingdomIcon.js）。
            game.addGroup(
                id,
                short,
                name,
                {
                    color: KINGDOM_COLORS[id],
                    image: kingdomIconPath(id),
                },
                'default',
            );
        }
        // 选将武将卡右上角势力标签的背景色（引擎读 get.translation(`<势力key>Color`)）。
        lib.translate[`${id}Color`] ??= KINGDOM_COLORS[id];
    }
}

/**
 * 属性伤害注册（game.addNature；数据源 rules/natures.js）。属性 7 键（earth/flame/frost/elec/
 * wind/dark/light）全部注册进 lib.nature（否则翻译/判断/排序不可用）；角色属性用 bts_n_<key>
 * 标记跟踪，伤害属性经 damage._btsNature 传递（颜色/排序见 NATURE_CONFIG）。
 */
export function registerNatures() {
    for (const nature of NATURES) {
        if (lib.nature.has(nature)) continue;
        const natureConfig = NATURE_CONFIG[nature];
        game.addNature(nature, natureConfig.translation, {
            // 崩铁杀属性不参与本体铁索连环（linked）传导，走自研 bts_damage_link_。
            linked: false,
            order: natureConfig.order,
            color: natureConfig.color,
        });
    }
}

// ── 全局规则技能注册（content 阶段调用，幂等）────────────────────────────
/** 通用机制词条就地注册进 lib.translate（幂等 ??=，不覆盖包 fullTranslate 的相同值）。 */
function registerGlossary(glossary) {
    for (const entry of glossary) {
        lib.translate[entry.id] ??= entry.name;
        lib.translate[`${entry.id}_info`] ??= entry.info;
    }
}

/** 生成表加载期自检：结构损坏或与 BLESSES/ABNORMALS 漂移时立刻抛错，避免静默缺项。 */
export function validateGeneratedRegistry() {
    const table = MARKS_REGISTRY;
    if (!table || typeof table !== 'object') {
        throw new Error('生成表校验失败：MARKS_REGISTRY 缺失或不是对象，请运行 node scripts/generate.mjs --write');
    }
    for (const [kind, list] of Object.entries(table)) {
        if (!Array.isArray(list)) {
            throw new Error(`生成表校验失败：MARKS_REGISTRY.${kind} 不是数组，请重新生成`);
        }
        for (const key of list) {
            if (typeof key !== 'string' || !key.startsWith('bts_')) {
                throw new Error(
                    `生成表校验失败：MARKS_REGISTRY.${kind} 含非法键 ${String(key)}，请重新生成`,
                );
            }
        }
    }
    const listNames = { BLESSES, ABNORMALS, PERMANENT_BLESSES };
    for (const [name, list] of Object.entries(listNames)) {
        if (!Array.isArray(list)) {
            throw new Error(`生成表校验失败：${name} 不是数组，请运行 node scripts/generate.mjs --write`);
        }
        for (const key of list) {
            if (typeof key !== 'string' || !key.startsWith('bts_')) {
                throw new Error(`生成表校验失败：${name} 含非法键 ${String(key)}，请重新生成`);
            }
        }
    }
    const sameSet = (a, b, label) => {
        const left = new Set(a);
        const right = new Set(b);
        const missing = [...left].filter((key) => !right.has(key));
        const extra = [...right].filter((key) => !left.has(key));
        if (missing.length || extra.length) {
            throw new Error(
                `生成表校验失败：${label} 不一致（缺 ${missing.slice(0, 3).join(',') || '无'}；` +
                    `多 ${extra.slice(0, 3).join(',') || '无'}），请运行 node scripts/generate.mjs --write`,
            );
        }
    };
    sameSet(BLESSES, table.bless || [], 'BLESSES 与 MARKS_REGISTRY.bless');
    sameSet(ABNORMALS, table.abnormal || [], 'ABNORMALS 与 MARKS_REGISTRY.abnormal');
    for (const key of PERMANENT_BLESSES) {
        if (!BLESSES.includes(key)) {
            throw new Error(`生成表校验失败：PERMANENT_BLESSES 含不在 BLESSES 的键 ${key}`);
        }
    }
}

/**
 * 全局规则技能注册 + 全局 API 挂载（bts_gamerule_* 与词条）。标记技能已随角色包
 * info.skill 注册，不经本函数（只负责全局规则技能与来源追踪）。
 */
export function registerRules() {
    validateGeneratedRegistry();
    registerGlossary(RULE_GLOSSARY);
    for (const [id, skill] of Object.entries(RULE_SKILLS)) {
        lib.skill[id] ??= skill;
        if (id.startsWith('bts_gamerule_') && !lib.skill.global.includes(id))
            game.addGlobalSkill(id);
    }
    // 【欢愉约束】译名（direct 隐藏技能：仅技能详情/悬浮使用；勿删，见 check.mjs 缺译名审计）。
    lib.translate['bts_sk_funny_lock'] ??= '欢愉约束';
    // 全局 API 挂载（技能代码统一经 lib.bts.* 访问，规避重编译丢包级绑定）。
    lib.bts.api = bts;
}

/**
 * 标记来源维护全局技能（gameStart 初始化来源并挂摘来源驱动标记；单独安装，不并入 RULE_SKILLS）。
 * 运行时来源增量由 buff 生命周期钩子经 godSync → syncMarkSources 同步。
 */
export function installMarkSourceTrack() {
    if (lib.skill[SOURCE_TRACK]) return;
    lib.skill[SOURCE_TRACK] = {
        trigger: { global: 'gameStart' },
        forced: true,
        silent: true,
        async content(event, trigger, player) {
            // 全局技能对每名玩家各触发一次 → 本实例只执行一次（锚点 game.me，无座位回退首个玩家）。
            const anchor = game.me ?? game.players[0];
            if (player !== anchor) return;
            for (const p of game.players) lib.bts.api?.godSync?.(p);
        },
    };
    game.addGlobalSkill(SOURCE_TRACK);
}


// ── 标记生命周期（A18 原生优先）────────────────────────────────────────────
// 标记生命周期（默认日志策略、标记技能挂摘、godSync）统一由 rules/utils.js 的公共接口
// lib.bts.api.addMark/removeMark 承载；事件走引擎原生 addMark/removeMark，不再覆写
// Player 原型，也不再派发镜像事件。

/**
 * 崩铁杀自定义事件注册：bts_pet_add / bts_pet_remove / bts_resource_add /
 * bts_shield_removed / bts_funny_act_after。
 * 派发点见 rules/utils.js emit()；事件名须命中 lib.hookmap 门禁，安装期统一置位（幂等）。
 */
const CUSTOM_EVENTS = [
    'bts_pet_add', // 忆灵登场/重复召唤（utils.addPet）
    'bts_pet_remove', // 忆灵离场（utils.removePet，先于形态还原派发）
    'bts_resource_add', // 怒气/祝福/护盾被附加（utils.addAngry/addBless/addShield）
    'bts_shield_removed', // 护盾因伤害被抵扣（rules/globalBuffs.js bts_shield）
    'bts_funny_act_after', // 欢愉行动后置（utils.afterFunnyAct）
];

export function installCustomEventHooks() {
    for (const name of CUSTOM_EVENTS) lib.hookmap[name] = true;
    // 引擎原生触发点：洗牌（content.js:2684-2685 由 cardsGotoPile 派发，欢愉时刻监听方
    // bts_gamerule_funny）。引擎会为已注册技能自动登记 hookmap，此处幂等置位作时序兜底。
    lib.hookmap['washCard'] = true;
}

// ── AI 防重试守卫挂载（tool/ai/aiGuard.js，注册全局技能 bts_aiGuardReset）──
export function installAiGuard() {
    lib.bts.aiGuard = aiGuard;
    lib.skill.bts_aiGuardReset = aiGuardReset;
    if (!lib.skill.global.includes('bts_aiGuardReset'))
        game.addGlobalSkill('bts_aiGuardReset');
}


