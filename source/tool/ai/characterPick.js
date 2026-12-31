// 单机标准身份。旧设置 style 继续使用原存档键，含义改为按技能分析。
// score 使用排名抽取，style 在全部候选上加权，random 使用引擎打乱的顺序。
// 本 fork 的 identity.js 会二次挑选忠臣的同势力武将，见 callDraftAI。
// 主公可能从 list2 取位，因此同时更新两个候选列表。
// ── 范围与限制 ──────────────────────────────────────────────────────────────
//   · 仅单机、identity_mode=normal 的标准身份；明忠/谋攻/3v3v2 与联机不拦截（保持引擎行为）；
//   · 适配层登记：
//     - 引擎依据：identity.js `chooseCharacter()` 同步建事件并设 `next.ai`，无 AI 选将 hook；
//       `game.chooseCharacter` 每次 switchMode 被模式原函数覆盖，需在 loadModeAsync 回调后重挂。
//     - 影响范围：包装 `game.chooseCharacter` 与 `game.loadModeAsync`（幂等标记）；`game.createEvent`
//       仅在 chooseCharacter 同步窗口内临时替换并在 finally 恢复，不做持久改写。
//     - 移除条件：引擎提供 AI 选将钩子或 chooseCharacter 事件扩展点。
//   · 主公位候选含本体武将（混开武将池时允许本体当主公），但体力项按引擎 get.condition 口径
//     饱和（hp>4 时 4+√(hp−4)）——线性体力计分正是「无脑选高体力（兀突骨 15 / 董卓 8）」的根因；
//   · 双将第二将仍按引擎逻辑（list[1]）；候选在 lib.characterReplace 中时引擎照旧再随机替换；
//   · 配置每次调用时读取，设置项切换后下一局生效。
import { lib, game, _status } from '../../../../../noname.js';
import { pickMatchup, explainMatchup } from './identityFit.js';
import { sampleTeam } from './teamFit.js';
import { GENERIC, BY_LORD } from './characterPickWeights.js';

const EXTENSION = '崩铁杀';
const CONFIG_KEY = 'bts_ai_character_mode';
// 参与本逻辑的身份（commoner 等扩展身份交还引擎随机）。
const PICK_IDENTITIES = ['zhu', 'zhong', 'fan', 'nei'];

// ── 工具 ────────────────────────────────────────────────────────────────────
function shortName(id) {
    return id.startsWith('bts_ch_') ? id.slice(7) : id;
}

// ── 评分（score）────────────────────────────────────────────────────────────
/** 非主公：GENERIC + BY_LORD 叠加（排序等价于源公式的 1.1^(w1+w2)）。 */
function scoreCandidate(candidateId, identity, zhuShort) {
    const name = shortName(candidateId);
    const generic = GENERIC[identity]?.[name] ?? 0;
    const specific = zhuShort ? BY_LORD[identity]?.[zhuShort]?.[name] ?? 0 : 0;
    return generic + specific;
}

/** 主公位无权重表数据：启发式评分（体力价值、技能数、主公技）。 */
function scoreLordCandidate(candidateId) {
    const character = lib.character[candidateId];
    if (!character) return 0;
    // 兼容两种取法：1.11+ 的 Character 对象（hp/skills 属性）与旧式数组（[2]/[3]）。
    let hp = character.hp ?? character[2];
    if (typeof hp === 'string') hp = parseFloat(hp) || 0;
    const skills = character.skills ?? character[3];
    const skillCount = Array.isArray(skills) ? skills.length : 0;
    const score = lordHpValue(hp) * 0.5 + skillCount * 0.3;
    return score + (character.isZhugong ? 1.5 : 0);
}

/** 体力价值曲线：沿用引擎 get.condition（noname/get/index.js:6216）——体力 >4 时按 4+√(hp−4) 递减增长。
 *  本体极端体力（兀突骨 15 / 董卓 8）若按线性计分会把主公位评分拉满，即「无脑选高体力」的根因。 */
function lordHpValue(hp) {
    return hp > 4 ? 4 + Math.sqrt(hp - 4) : hp;
}

// ── 取位：评分排名 + 排名概率抽取（仿太阳神 GeneralSelector）──────────────────
// D-035 评分模式前六名的累计百分位。
const RANK_PROB = [60, 80, 90, 95, 98, 100];

/** 按评分降序排名（主公位用主公启发式，其余用太阳神权重表）；同分随机定序，
 *  保证并列候选等概率进入任一排名（不依赖引擎调用前的 randomSort）。 */
function rankByScore(candidates, identity, zhuShort) {
    return candidates
        .map((candidate) => ({
            candidate,
            score:
                identity === 'zhu'
                    ? scoreLordCandidate(candidate)
                    : scoreCandidate(candidate, identity, zhuShort),
            tie: Math.random(),
        }))
        .sort((a, b) => b.score - a.score || a.tie - b.tie)
        .map((item) => item.candidate);
}

/** 排名概率抽取：第 1~6 名依次 60%/20%/10%/5%/3%/2%（候选不足 6 名时末位吸收剩余概率）。
 *  权重/启发式只决定排名，抽选保留随机性，避免「每局固定同一名」。 */
function sampleByRank(ranked) {
    if (!ranked.length) return null;
    const pool = ranked.slice(0, RANK_PROB.length);
    if (pool.length === 1) return pool[0];
    const rnd = Math.random() * 100;
    for (let index = 0; index < RANK_PROB.length; index++) {
        if (rnd < RANK_PROB[index]) return pool[Math.min(index, pool.length - 1)];
    }
    return pool[pool.length - 1];
}

/** 评分模式取位（全身份一致）：评分排名 + 排名概率抽取。 */
function pickByScore(candidates, identity, zhuShort) {
    return sampleByRank(rankByScore(candidates, identity, zhuShort));
}

// D-039：不按势力或命途筛人。无主公资料时仍能评估候选自身。
function pickBySkills(candidates, identity, lordId = null) {
    if (!candidates.length) return null;
    if (identity === 'zhong') return sampleTeam(candidates, lordId, Math.random());
    return pickMatchup(candidates, lordId, identity, Math.random);
}

function standardAI(player) {
    return player && player !== game.me && _status.mode === 'normal' && !_status.brawl &&
        !_status.connectMode && !game.online && !game.onlineroom;
}

function computePick(player, list) {
    if (!standardAI(player) || !Array.isArray(list) || !list.length) return null;
    const identity = player.identity;
    if (!PICK_IDENTITIES.includes(identity)) return null;
    const mode = game.getExtensionConfig(EXTENSION, CONFIG_KEY);
    if (mode === 'score') {
        return pickByScore(list, identity, identity === 'zhu' ? null : shortName(publicLord()?.id || ''));
    }
    if (mode === 'style') return pickBySkills(list, identity, identity === 'zhu' ? null : publicLord()?.id);
    return null;
}

function moveToFront(array, item) {
    const index = array.indexOf(item);
    if (index > 0) {
        array.splice(index, 1);
        array.unshift(item);
    }
}

/** 把选中的角色挪到引擎必然读取的位置（见文件头拦截策略）。 */
function reposition(list, list2, pick, identity) {
    moveToFront(list, pick);
    if (identity === 'zhu' && Array.isArray(list2)) {
        // list2 是 getZhuList() 的临时副本，整体替换即可（引擎可能先 randomSort 再读 [0]）。
        list2.splice(0, list2.length, pick);
    }
}

// ── 引擎拦截 ────────────────────────────────────────────────────────────────
// 调试探针只记录选将当时公开的主公。后续席位即使已经初始化，也不采集身份或武将。
function publicLord() {
    const lord = game.zhu;
    if (!lord?.identityShown || !lord.isZhu || !lord.name) return null;
    return { id: lord.name };
}

// identity.js 在忠臣分支重新扫描势力。只约束本次同步选将的第一次 init，
// 保持引擎原有的替换武将、双将与 back 回填。引擎提供选将接口后可移除此适配。
function callDraftAI(original, context, args) {
    const [player, list] = args;
    if (!standardAI(player) || player.identity !== 'zhong' || !list?.length || typeof player.init !== 'function')
        return original.apply(context, args);
    const descriptor = Object.getOwnPropertyDescriptor(player, 'init');
    const init = player.init;
    const restore = () => {
        if (descriptor) Object.defineProperty(player, 'init', descriptor);
        else delete player.init;
    };
    // 引擎先在 list.slice(0) 的副本中抽替换武将，再扫描势力。
    // 只观察这次调用的副本。直接用抽好的前两位，避免因势力不同而多抽一次。
    let resolved;
    const input = new Proxy(list, {
        get(target, key, receiver) {
            if (key !== 'slice') return Reflect.get(target, key, receiver);
            return (...range) => {
                const copy = target.slice(...range);
                if (range[0] === 0 && !resolved) resolved = copy;
                return copy;
            };
        },
    });
    const wrapped = function (...names) {
        restore();
        if (resolved) {
            for (let i = 0; i < Math.min(names.length, 2, resolved.length); i++) names[i] = resolved[i];
        }
        return init.apply(this, names);
    };
    player.init = wrapped;
    try {
        return original.call(context, player, input, ...Array.from(args).slice(2));
    } finally {
        if (player.init === wrapped) restore();
    }
}

function wrapAiDecision(originalAi) {
    return function (player, list, list2, back) {
        try {
            if (globalThis.__BTS_PLAYTEST?.test && lib.bts?.aiPick && _status.mode === 'normal' &&
                !_status.brawl && !_status.connectMode && !game.online) {
                lib.bts.aiPick.testDraft = wrapAiDecision(originalAi);
                lib.bts.aiPick.publicDraft.push({ lordSeat: player === game.zhu, lord: publicLord() });
            }
            const pick = computePick(player, list);
            if (pick) reposition(list, list2, pick, player?.identity);
        } catch (error) {
            // 选将失败会拖死整局开局，这里兜底回退引擎随机；报错保持可见。
            console.error('[崩铁杀] AI 选将（bts_ai_character_mode）异常，回退引擎随机', error);
        }
        return callDraftAI(originalAi, this, arguments);
    };
}

/** 把事件上的 ai 赋值换成包装（内容里调用 event.ai(...) 时经 getter 取到包装）。 */
function trapEventAi(event) {
    let storedAi = null;
    Object.defineProperty(event, 'ai', {
        configurable: true,
        enumerable: true,
        get() {
            return storedAi;
        },
        set(value) {
            storedAi = typeof value === 'function' ? wrapAiDecision(value) : value;
        },
    });
}

/** 包装 game.chooseCharacter（身份模式装载后各局挂一次；标记幂等）。
 *  仅在本次同步调用窗口内替换 game.createEvent 捕获 chooseCharacter 事件，
 *  窗口结束（含异常）恢复原方法，不做全局持久包装。 */
function wrapChooseCharacter() {
    const original = game.chooseCharacter;
    if (typeof original !== 'function' || original.__btsAiPickWrapped) return;
    const wrapped = function () {
        const previousCreateEvent = game.createEvent;
        const scopedCreateEvent = function (name, trigger, triggerEvent) {
            const event = previousCreateEvent.call(this, name, trigger, triggerEvent);
            if (name === 'chooseCharacter' && event) trapEventAi(event);
            return event;
        };
        game.createEvent = scopedCreateEvent;
        try {
            return original.apply(this, arguments);
        } finally {
            game.createEvent = previousCreateEvent;
        }
    };
    wrapped.__btsAiPickWrapped = true;
    game.chooseCharacter = wrapped;
}

/** 装载 identity 模式后补包装（game.chooseCharacter 在 switchMode 回调里才挂到 game 上）。 */
function patchIdentityMode() {
    try {
        wrapChooseCharacter();
    } catch (error) {
        console.error('[崩铁杀] AI 选将包装失败', error);
    }
}

function installModeLoadHook() {
    if (typeof game.loadModeAsync !== 'function' || game.loadModeAsync.__btsAiPickHooked) {
        return;
    }
    const original = game.loadModeAsync;
    const wrapped = function (name, callback, onerror) {
        const wrappedCallback = callback
            ? function (content) {
                  const result = callback.apply(this, arguments);
                  if (name === 'identity') patchIdentityMode();
                  return result;
              }
            : callback;
        return original.call(this, name, wrappedCallback, onerror);
    };
    wrapped.__btsAiPickHooked = true;
    game.loadModeAsync = wrapped;
}

/** content 阶段调用：安装 AI 选将（评分/技能分析）拦截；random 保留原始顺序。 */
export function installCharacterPickAI() {
    installModeLoadHook();
    patchIdentityMode(); // 热重载/调试场景：identity 已装载时立即补包装
    // 调试探针（用法见《调试与自动化测试手册》§7.6：lib.bts.aiPick.*）。
    if (lib.bts) {
        lib.bts.aiPick = {
            publicDraft: [],
            publicLord,
            computePick,
            pickByScore,
            pickBySkills,
            explainMatchup,
            rankByScore,
            sampleByRank,
            scoreCandidate,
            scoreLordCandidate,
            lordHpValue,
        };
    }
}
