// 姬子（源 animal.lua L2223-2327）—— 天坠终结技火属性群体通常伤害、乘胜攒标记炎杀、熔核点杀烧伤目标。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'xingqionglieche';
export const title = '火·智识·群星的探险家'; // 属性·命途
export const intro =
    `${B('姬子')}　${get.poptip('bts_sk_tianzhui')}花四点${get.poptip('bts_glossary_nuqi_faq')}，能一次打伤多人。其他人每失去一次属性，你就攒一枚${get.poptip('bts_sk_chengsheng')}，满三枚时会向自己伤过的人补炎【杀】。还有【杀】就用${get.poptip('bts_sk_ronghe')}追打${get.poptip('bts_glossary_abnormal_burn_faq')}的人。` +
    `<br><b>主公</b>　别误伤忠臣，${get.poptip('bts_sk_chengsheng')}还会追打。` +
    `<br><b>忠臣</b>　先让几个反贼都挨过${get.poptip('bts_sk_tianzhui')}。` +
    `<br><b>反贼</b>　确保主公进了追杀名单，再设法消掉场上的属性。` +
    `<br><b>内奸</b>　留${get.poptip('bts_glossary_nuqi_faq')}，等${get.poptip('bts_sk_tianzhui')}能收人头时拿回一点。` +
    `<br><b>克制</b>　她快攒满时留【闪】，别主动消属性。`;

export const character = {
    bts_ch_jizi: {
        sex: 'female',
        group: 'xingqionglieche',
        hp: 4,
        skills: ['bts_sk_tianzhui', 'bts_sk_chengsheng', 'bts_sk_ronghe'],
    },
};

export const skill = {
    // ── 终结技·天坠（源 st_tianzhui = ZeroCardViewAsSkill + Death 触发，L2224-2264）──
    bts_sk_tianzhui: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '4怒', cost: '4怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给多个目标火伤，星启给其中体力最多者附火', tags: ['施加火', '直接伤害', '附元素', '终结技', '怒气终结技'],
            },
        ],
        bts_nature_player: true,
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // enabled_at_play：怒气≥4
            return lib.bts.api.getAngry(player, 4);
        },
        filterTarget(event, player, target) {
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_tianzhui');
            lib.bts.api.loseAngry(player, 4); // 源 L2230
            let killed = 0;
            for (const t of event.targets || []) {
                // 炎属性通常伤害：reason 带 _common（通常，不可被强化）+ 元素炎
                const damage = t.damage(player, 1, 'nocard');
                damage.reason = 'bts_sk_tianzhui_bts_reason_common';
                lib.bts.api.setDamageNature(damage, 'flame');
                await damage;
                if (t.isDead()) killed++;
            }
            // 星启：令其中体力值最多的角色各附加火属性（源 AddNature(p,"fire")）
            if (lib.bts.api.god(player)) {
                let maxHp = -1;
                for (const t of event.targets || [])
                    maxHp = Math.max(maxHp, t.hp);
                for (const t of event.targets || []) {
                    if (t.hp === maxHp) await lib.bts.api.addNature(t, 'flame');
                }
            }
            // 源 Death 触发（L2332-2337：events={sgs.Death} 逐名死亡角色各自触发）→ 杀 N 人回 N 怒
            if (killed) lib.bts.api.addAngry(player, killed);
        },
        ai: {
            // AI 口径：4 怒多目标炎伤（每敌≈1 点，星启必杀+1/相克+1 可至 2~3）；击杀各回 1 怒（源 L2332-2337）。
            // 目标越多/可击杀越多越积极；仅 1 名敌人且无击杀窗口时低于出杀，保守。（源 animal.lua L2224-2264）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_tianzhui'))
                    return -1;
                let val = 0; // 敌方侧预期总伤害
                let kills = 0; // 可击杀数（每杀回 1 怒）
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    const nature = lib.bts.api.getNature(null, t);
                    const dmg =
                        1 +
                        (lib.bts.api.god(player) ? 1 : 0) + // 星启必杀+1（源 L1100）
                        (nature && nature !== 'flame' ? 1 : 0); // 元素相克+1（源 L1103）
                    val += dmg;
                    if (t.hp <= dmg) kills += 1;
                }
                const score = val + kills;
                if (score >= 4) return 7;
                if (score >= 2) return 5;
                return val >= 1 ? 2 : -1; // 单敌 1 点伤害低于出杀（杀≈3.2）
            },
            threaten: 2.5,
            result: {
                player: 1,
                // 目标受损：炎伤（星启必杀+1、相克+1）；可击杀者更低（回怒）
                target: (player, target) => {
                    const nature = lib.bts.api.getNature(null, target);
                    const dmg =
                        1 +
                        (lib.bts.api.god(player) ? 1 : 0) +
                        (nature && nature !== 'flame' ? 1 : 0);
                    let v = -1.5 * dmg;
                    if (target.hp <= dmg) v -= 1; // 击杀回 1 怒（源 L2332-2337）
                    return v;
                },
            },
        },
    },

    // ── 锁定技·乘胜（源 st_chengsheng = TriggerSkill Compulsory MarkChanged，V2.5 L3047）──
    bts_sk_chengsheng: {
        bts_profile: [
            {
                timing: '他人失去属性后', condition: '锁定，积累三枚', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '视为对曾伤害的目标用火杀', tags: ['视为杀', '观察失元素'],
            },
        ],
        // 源 V2.5 把 `mark.gain > 0`（获得属性）改为 `< 0`（**失去**属性）→ 监听标记移除事件
        trigger: { global: 'removeMark' },
        forced: true,
        // 计数展示（源用可见标记 @st_chengsheng + 图标）：mark+intro 使攒标进度在头像可见（参照 kuangxiang_buff 范式）
        mark: true,
        marktext: '乘',
        intro: {
            name: '乘胜',
            content: (storage) =>
                `当前有${storage}点乘胜；达到3点时移除全部，视为对所有受到过你伤害的角色使用炎【杀】。`,
        },
        filter(event, player) {
            // 源 V2.5：其他角色失去属性（`mark.gain < 0`，@n_ 前缀）时计数
            return (
                event.player !== player &&
                event.num > 0 &&
                typeof event.markName === 'string' &&
                event.markName.startsWith('bts_n_')
            );
        },
        async content(event, trigger, player) {
            lib.bts.api.addMark(player, 'bts_sk_chengsheng', 1); // 发动由引擎自动记录
            if (player.countMark('bts_sk_chengsheng') < 3) return;
            lib.bts.api.removeMark(player, 
                'bts_sk_chengsheng',
                player.countMark('bts_sk_chengsheng'),
            );
            // 视为对所有受到过由你造成伤害的角色使用炎【杀】
            const card = {
                name: 'sha',
                isCard: true,
                storage: { _btsNature: 'flame' },
            };
            const targets = game.players.filter(
                (p) =>
                    p.isAlive() &&
                    player.countMark('bts_damage_link_' + p.playerid) > 0 &&
                    // 源 ViewAsCard L163 `not from:isProhibited(p, slash)`：剔除被禁目标（含自指）；
                    // canUse 第三参 false 跳过距离检查、仍保留 targetEnabled（禁目标等）——飞霄·钺贯范式。
                    player.canUse(card, p, false),
            );
            if (!targets.length) return;
            const use = player.useCard(card, targets);
            await use;
        },
    },

    // ── 熔核（源 st_ronghe = OneCardViewAsSkill + filter_pattern Slash，L2312-2327）──
    bts_sk_ronghe: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃杀，目标有烧伤', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '造成火伤', tags: ['弃杀', '出牌弃杀', '直接伤害', '需要烧伤'],
            },
        ],
        enable: 'phaseUse',
        filterCard(card, player) {
            return get.name(card) === 'sha';
        },
        selectCard: 1,
        position: 'h',
        prompt: '弃置一张【杀】，对一名处于烧伤的角色造成1点炎属性伤害',
        filterTarget(event, player, target) {
            return lib.bts.api.getAbnor(target, 'burn'); // 源 filter: GetAbnor(@abnormal_burn)（无 ~=Self，允许自指）
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_ronghe');
            const target = event.targets[0];
            if (!target) return;
            const damage = target.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_ronghe'; // 源 "st_ronghe_fire"
            lib.bts.api.setDamageNature(damage, 'flame');
            await damage;
        },
        ai: {
            // AI 口径：弃 1 张【杀】点杀烧伤目标；目标带异属性时相克+1（源 L1103）、炎属性时叠烧伤层；
            // 可击杀加权。无烧伤目标时 filter 不放行（order 兜底 -1）。（源 animal.lua L2312-2327）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_ronghe'))
                    return -1;
                let best = 0; // 单目标收益上限（selectTarget=1）
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    if (!lib.bts.api.getAbnor(t, 'burn')) continue;
                    const nature = lib.bts.api.getNature(null, t);
                    const dmg =
                        1 + (nature && nature !== 'flame' ? 1 : 0); // 相克+1（非终结技，无星启+1）
                    best = Math.max(best, dmg + (t.hp <= dmg ? 1 : 0));
                }
                if (!best) return -1;
                return best >= 2 ? 5 : 3; // 相克/击杀窗口高优先；否则≈出杀
            },
            useful: 2,
            value: 5,
            result: {
                player: 1,
                // 目标受损：1 点炎伤（异属性相克+1）；可击杀加权
                target: (player, target) => {
                    const nature = lib.bts.api.getNature(null, target);
                    const dmg = 1 + (nature && nature !== 'flame' ? 1 : 0);
                    let v = -1.5 * dmg;
                    if (target.hp <= dmg) v -= 1;
                    return v;
                },
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_jizi_skin1': '皮肤1',
    'bts_ch_jizi_skin10': '皮肤10',
    'bts_ch_jizi_skin2': '皮肤2',
    'bts_ch_jizi_skin3': '皮肤3',
    'bts_ch_jizi_skin4': '皮肤4',
    'bts_ch_jizi_skin5': '皮肤5',
    'bts_ch_jizi_skin6': '皮肤6',
    'bts_ch_jizi_skin7': '皮肤7',
    'bts_ch_jizi_skin8': '皮肤8',
    'bts_ch_jizi_skin9': '皮肤9',
    bts_ch_jizi: '姬子',
    bts_sk_tianzhui: '天坠之火',
    bts_sk_tianzhui_ab: '天坠',
    bts_sk_tianzhui_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去4点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `对这些角色各造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}，然后若你为${get.poptip('bts_glossary_xingqi_faq')}，`
        + `你令其中体力值最多的角色各附加${get.poptip('bts_glossary_nature_flame_faq')}。当你以此法杀死一名角色后，你回复1点${get.poptip('bts_glossary_nuqi_faq')}。`,
    bts_sk_chengsheng: '乘胜',
    bts_sk_chengsheng_info: `锁定技，当其他角色失去属性后，你获得1枚${get.poptip('bts_sk_chengsheng')}标记，若标记数不小于3，移除这些标记，视为对所有受到过由你造成伤害的角色使用炎【杀】。`,
    bts_sk_ronghe: '熔核',
    bts_sk_ronghe_info: `出牌阶段，你可以弃置一张【杀】并选择一名处于${get.poptip('bts_glossary_abnormal_burn_faq')}的角色，对其造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}伤害。`,

    '$bts_sk_tianzhui1': "我想，你可能还不明白……",
    '$bts_sk_tianzhui2': "人类从不掩饰掌控星空的欲望…当然，也包括我在内",
    '$bts_sk_chengsheng1': "哼，逃不掉的！",
    '$bts_sk_chengsheng2': "一个一个来！",
    '$bts_sk_ronghe1': "我当然是来者不拒",
    '$bts_sk_ronghe2': "燃尽吧",
    '~bts_ch_jizi': "明明…才刚开始……",
};

export const simpleTranslate = {
    bts_sk_tianzhui_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-4${get.poptip('bts_glossary_nuqi_faq')}对至少1名其他角色各造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}；`
        + `${get.poptip('bts_glossary_xingqi_faq')}则令其中体力值最多的角色各附加炎属性；当你以此法杀死一名角色后，+1${get.poptip('bts_glossary_nuqi_faq')}`,
    bts_sk_chengsheng_info: `锁；其他角色失去属性后，你+1枚${get.poptip('bts_sk_chengsheng')}；达到3枚时移除全部，视为对所有受到过你伤害的角色使用炎杀`,
    bts_sk_ronghe_info: `出牌阶段，-1杀对1名${get.poptip('bts_glossary_abnormal_burn_faq')}角色造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
