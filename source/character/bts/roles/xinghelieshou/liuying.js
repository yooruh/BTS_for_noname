// 流萤（源 animal.lua L2642-2728）—— 火萤终结技结束出牌阶段+满燃+额外回合、中枢伤害减免、天火炎伤或自损回怒。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'xinghelieshou';
export const title = '火·毁灭·格拉默铁骑'; // 属性·命途
export const intro =
    `${B('流萤')}　${get.poptip('bts_sk_tianhuo')}有两种用法。出牌开始弃【杀】，平时用两点体力换三点${get.poptip('bts_glossary_nuqi_faq')}。发动${get.poptip('bts_sk_huoying')}后结束出牌，结束阶段开始时进入${get.poptip('bts_glossary_bless_fullburn_faq')}并再动。这时${get.poptip('bts_sk_tianhuo')}会回血、拆牌，波及带火或${get.poptip('bts_glossary_abnormal_burn_faq')}的人。` +
    `<br><b>主公</b>　先看忠臣身上有没有火，再决定要不要波及全场。` +
    `<br><b>忠臣</b>　主公带火时慎用${get.poptip('bts_sk_tianhuo')}，别把他一起烧到。` +
    `<br><b>反贼</b>　给下一回合留一张【杀】，变身后直接点主公。` +
    `<br><b>内奸</b>　低血量时别硬换${get.poptip('bts_glossary_nuqi_faq')}，留意对手的${get.poptip('bts_glossary_ultimate_faq')}。` +
    `<br><b>克制</b>　趁她变身前拆掉【杀】，血线压低后用${get.poptip('bts_glossary_ultimate_faq')}避开${get.poptip('bts_sk_zhongshu')}。`;

export const character = {
    bts_ch_liuying: {
        sex: 'female',
        group: 'xinghelieshou',
        hp: 4,
        skills: ['bts_sk_huoying', 'bts_sk_tianhuo', 'bts_sk_zhongshu'],
    },
};

// ── 天火扣血分支的 AI 共用口径（顶层 check 与 cost 内联 ai 共用，防口径漂移）──
// 代价为失去2点体力：支付后≤0 会直接进入濒死，AI 不押注；支付后仍有≥2点视为体力充足；
// 只剩1点时须有回血资源兜底——手牌【桃】（出牌阶段受伤即可用）或生息祝福
//（受伤后回复1点，见 xianzhou/bailu.js）。
// 保留模块级函数（棘轮允许项）：依赖失去体力代价与生息祝福/桃补血口径，属角色专属判断。
export function tianhuoLoseHpWorth(player) {
    const after = player.hp - 2;
    if (after <= 0) return false;
    if (after >= 2) return true;
    const heal =
        player.countCards('h', 'tao') +
        (Number(lib.bts.api.getBless(player, 'shengxi', -1)) || 0);
    return heal > 0;
}

export const skill = {
    // ── 终结技·火萤（源 st_huoying = ZeroCardViewAsSkill target_fixed + EventPhaseStart，L2643-2676）──
    bts_sk_huoying: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '未完全燃烧，怒气消耗从3点递增至5点', cost: '3加已发动次数（至多加2）点怒气并结束出牌阶段',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '结束出牌阶段，结束阶段开始时获得两层完全燃烧并安排额外回合', tags: ['自获回合', '变身', '终结技', '怒气终结技'],
            },
        ],
        bts_nature_player: { angry: 5 },
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 L2652-2666 的 "-time" 叠怒气成本未封顶；按源描述"至多为2"补 cap
            //（历史锚点：描述即意图，同灼世死代码处理）
            const n = Math.min(2, player.countMark('bts_mk_huoying-time'));
            return (
                !lib.bts.api.getBless(player, 'fullburn') && lib.bts.api.getAngry(player, 3 + n)
            );
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_huoying');
            const n = Math.min(2, player.countMark('bts_mk_huoying-time'));
            lib.bts.api.loseAngry(player, 3 + n); // 源 LoseAngry(3+n)
            lib.bts.api.addMark(player, 'bts_sk_huoying', 1);
            lib.bts.api.addMark(player, 'bts_mk_huoying-time', 1);
            // 结束出牌阶段（源 Global_PlayPhaseTerminated）
            lib.bts.api.endPlayPhase(player);
        },
        group: ['bts_sk_huoying_after'],
        subSkill: {
            after: {
                // 源 max_huoying EventPhaseStart·NotActive 分支：回合结束自动 满燃+额外回合（无询问）。
                trigger: { player: 'phaseJieshuBegin' }, // 源 NotActive 回合结束
                audio: 'bts_sk_huoying',
                forced: true,
                filter(event, player) {
                    return player.countMark('bts_sk_huoying') > 0;
                },
                async content(event, trigger, player) {
                    lib.bts.api.removeMark(player, 
                        'bts_sk_huoying',
                        player.countMark('bts_sk_huoying'),
                    );
                    await lib.bts.api.addBless(player, 'fullburn', 2); // 源 AddBless(@bless_fullburn, 2)
                    lib.bts.api.extraTurn(player, 'bts_extra_turn'); // 额外回合（由 resolver phaseAfter 结算）
                    game.log(player, '因【火萤】将执行一个额外回合');
                },
            },
        },
        ai: {
            // AI 口径：代价=失3+X怒气并结束出牌阶段，收益=结束阶段开始时+2满燃与额外回合；
            // 手握【杀】先出牌（本阶段内排序靠后），无杀则尽快转入额外回合（源 animal.lua L2643-2676）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_huoying'))
                    return -1;
                if (lib.bts.api.getBless(player, 'fullburn')) return -1;
                const n = Math.min(2, player.countMark('bts_mk_huoying-time'));
                if (!lib.bts.api.getAngry(player, 3 + n)) return -1;
                // 还有【杀】可打→2（低于杀 order≈3.2，自然排到出完牌后）；无杀→8 尽快换额外回合
                return player.countCards('h', 'sha') > 0 ? 2 : 8;
            },
            result: { player: 1 },
        },
    },

    // ── 触发技·天火（源 st_tianhuo = TriggerSkill EventPhaseStart + askForCard，L2677-2715）──
    // 出牌阶段开始时，可弃置一张【杀】：若无完全燃烧祝福，失去2点体力回复3点怒气；
    // 否则回复1点体力并选择一名角色，令其附加炎、弃其一张手牌（目标空手则跳过整段弃牌），
    // 然后弃所有烧伤/炎角色各一张手牌，对其造成1点炎属性伤害。
    //（历史裁定：源为出牌阶段开始触发一次，故取 trigger+cost，非 enable 不限次主动技）
    bts_sk_tianhuo: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '未完全燃烧，弃杀', cost: '弃杀并失去体力',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '失去两点体力并回怒', tags: ['弃杀', '主动失血'],
            },
            {
                timing: '出牌阶段开始', condition: '完全燃烧，弃杀', cost: '弃杀',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '回血，目标附火，若其有手牌则弃牌并波及火或烧伤者，随后对目标造成火伤', tags: ['弃杀', '需要烧伤', '需要火', '破坏手牌', '波及火', '自疗'],
            },
        ],
        trigger: { player: 'phaseUseBegin' },
        filter(event, player) {
            // 源 L2687：出牌阶段开始且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L2687：askForCard(player, "Slash") —— 弃置移到 content
            const filterCard = (card) =>
                lib.bts.api.canDiscardSha(card, player);
            // 无完全燃烧时目标不存在（源只失体力回怒），仅选弃牌
            if (!lib.bts.api.getBless(player, 'fullburn')) {
                event.result = await player
                    .chooseCard({
                        position: 'h',
                        filterCard,
                        prompt: '天火：是否弃置一张【杀】发动「天火」？',
                        // AI 口径：失2体力换3怒（火萤燃料）——体力不足且无回血兜底时弃选
                        //（cost 型触发技的发动判断即此处；默认 AI 恒正会无条件扣血）
                        ai: (card) => {
                            if (!card || typeof card !== 'object') return -1; // 技能按钮候选（非牌）不选
                            return tianhuoLoseHpWorth(player)
                                ? 6 - get.value(card)
                                : -1;
                        },
                    })
                    .forResult();
                return;
            }
            // 有完全燃烧：弃【杀】与选目标一体化（chooseCardTarget），取消即不发动
            event.result = await player
                .chooseCardTarget({
                    prompt: '天火：弃置一张【杀】，并选择一名角色',
                    position: 'h',
                    filterCard,
                    // 源描述「选择一名角色」——自指允许（源 filter 无 ~=Self，见 S5/一刀先例）
                    filterTarget: () => true,
                    ai1: (card) =>
                        typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                    // AI 口径：优先敌方（1点炎伤+附加炎）；异属性目标吃元素相克+1，自指/友方不选
                    ai2: (target) => {
                        if (target === player) return -1;
                        if (get.attitude(player, target) >= 0) return -1;
                        let s = 2 - get.attitude(player, target) / 4;
                        const nat = lib.bts.api.getNature(null, target);
                        if (nat && nat !== 'flame') s += 0.5;
                        return s;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            if (lib.bts.api.getBless(player, 'fullburn')) {
                await player.recover(player, 1); // 源 recover 1
                // cost 已选定目标（有完全燃烧时必选），直接复用
                const target = event.targets?.[0];
                if (!target) return;
                await lib.bts.api.addNature(target, 'flame'); // 源 AddNature(target, "fire")
                // 源 L2697-2708：整段弃牌（目标 + 烧伤/炎角色）嵌套在「目标有手牌」内，
                // 目标空手则全部不弃（勿把烧伤/炎角色弃牌移到判断外）
                if (target.countCards('h') > 0) {
                    await lib.bts.api.forceDiscardOne(
                        target,
                        '天火：弃置一张手牌',
                    );
                    for (const p of lib.bts.api.seatOrder(game.players)) {
                        if (
                            p.isAlive() &&
                            (lib.bts.api.getAbnor(p, 'burn') ||
                                lib.bts.api.getNature(null, p) === 'flame') &&
                            p.countCards('h') > 0
                        ) {
                            await lib.bts.api.forceDiscardOne(
                                p,
                                '天火：弃置一张手牌',
                            );
                        }
                    }
                }
                const damage = target.damage(player, 1, 'nocard');
                damage.reason = 'bts_sk_tianhuo'; // 源 "st_tianhuo_fire"
                lib.bts.api.setDamageNature(damage, 'flame');
                await damage;
            } else {
                await player.loseHp(2); // 源 loseHp 2
                lib.bts.api.addAngry(player, 3); // 源 AddAngry 3
            }
        },
        // AI 口径：有满燃→弃1杀换1回复+1炎伤+全场炎/烧伤者弃牌，场上有敌人即发动（不付体力）；
        // 无满燃→失2体力回3怒（火萤燃料），仅 tianhuoLoseHpWorth 成立时发动（源 animal.lua L2677-2715）
        check(trigger, player, triggername) {
            if (lib.bts.api.getBless(player, 'fullburn'))
                return lib.bts.aiHelpers.hasEnemy(player);
            return tianhuoLoseHpWorth(player);
        },
        ai: { result: { player: 1 } },
    },

    // ── 锁定技·中枢（源 st_zhongshu = TriggerSkill Compulsory DamageInflicted，V2.5 L7682-7694）──
    bts_sk_zhongshu: {
        bts_profile: [
            {
                timing: '受伤或计算手牌上限时', condition: '体力值不大于1且场上有其他存活同势力角色时非终结技减伤，锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '满足条件时伤害值-1，手牌上限始终按体力上限计算', tags: ['囤牌', '减自身伤害'],
            },
        ],
        // 受方减免槽（源 DamageInflicted = damageBegin4，见核实 A-13）——damageBegin2 为造成方减免槽，勿互换。
        trigger: { player: 'damageBegin4' },
        forced: true,
        hasGroupMate(player) {
            return game.hasPlayer(p => p !== player && p.isAlive() && p.group === player.group);
        },
        filter(event, player) {
            // 源 V2.5 条件：hp≤1、非终结技伤害，且**场上有其他与你势力相同的角色**（V2.5 新增，明确削弱）
            return (
                player.hp <= 1 &&
                event.num > 0 &&
                !lib.bts.api.isUltimateReason(event.reason) &&
                lib.skill.bts_sk_zhongshu.hasGroupMate(player)
            );
        },
        async content(event, trigger, player) {
            trigger.num -= 1; // 源 damage.damage - 1
        },
        // 手牌上限为体力上限（描述第二效果）
        mod: {
            maxHandcard(player, num) {
                return player.maxHp;
            },
        },
        ai: {
            // AI 口径：满足中枢条件时将普通伤害牌的受损评估×0.5，
            // 供敌方出牌 AI 感知（与藤甲 ai.effect.target 同机制、方向相反；源 animal.lua L2716-2728）
            effect: {
                target(card, player, target, current) {
                    if (current >= 0 || !card) return;
                    if (!get.tag(card, 'damage')) return;
                    if (lib.skill.bts_sk_zhongshu.filter({ num: 1, reason: card.name }, target)) return 0.5;
                },
            },
        },
    },
};

export const marks = {
    'bts_mk_huoying-time': { markKind: 'record' },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_liuying_skin1': '皮肤1',
    'bts_ch_liuying_skin10': '皮肤10',
    'bts_ch_liuying_skin11': '皮肤11',
    'bts_ch_liuying_skin12': '皮肤12',
    'bts_ch_liuying_skin13': '皮肤13',
    'bts_ch_liuying_skin14': '皮肤14',
    'bts_ch_liuying_skin15': '皮肤15',
    'bts_ch_liuying_skin16': '皮肤16',
    'bts_ch_liuying_skin2': '皮肤2',
    'bts_ch_liuying_skin3': '皮肤3',
    'bts_ch_liuying_skin4': '皮肤4',
    'bts_ch_liuying_skin5': '皮肤5',
    'bts_ch_liuying_skin6': '皮肤6',
    'bts_ch_liuying_skin7': '皮肤7',
    'bts_ch_liuying_skin8': '皮肤8',
    'bts_ch_liuying_skin9': '皮肤9',
    'bts_mk_huoying-time': '火萤次数',
    bts_ch_liuying: '流萤',
    bts_sk_huoying: '火萤Ⅳ型-完全燃烧',
    bts_sk_huoying_ab: '火萤',
    bts_sk_huoying_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，若你没有${get.poptip('bts_glossary_bless_fullburn_faq')}，你可以失去3+X点${get.poptip('bts_glossary_nuqi_faq')}（X为你发动此技能结算完毕的次数且至多为2），`
        + `结束此阶段，若如此做，结束阶段开始时，你附加2层${get.poptip('bts_glossary_bless_fullburn_faq')}，执行一个额外的回合。`,
    bts_sk_zhongshu: '中枢',
    bts_sk_zhongshu_info: `锁定技，当你受到非${get.poptip('bts_glossary_ultimate_faq')}伤害时，若你的体力值不大于1且场上有其他存活同势力角色，此伤害值-1；锁定技，你的手牌上限为你的体力上限。`,
    bts_sk_tianhuo: '天火',
    bts_sk_tianhuo_info: `出牌阶段开始时，你可以弃置一张【杀】，然后若你没有${get.poptip('bts_glossary_bless_fullburn_faq')}，失去2点体力，回复3点${get.poptip('bts_glossary_nuqi_faq')}，`
        + `否则，你回复1点体力并选择一名角色，令其附加${get.poptip('bts_glossary_nature_flame_faq')}，若其有手牌，令其弃置一张手牌，再令所有处于${get.poptip('bts_glossary_abnormal_burn_faq')}的角色和${get.poptip('bts_glossary_nature_flame_faq')}角色各弃置一张手牌。`
        + `然后对所选角色造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}伤害。`,

    '$bts_sk_huoying1': "飞萤扑火，向死而生",
    '$bts_sk_huoying2': "我为自我而战，直至一切…燃烧殆尽！",
    '$bts_sk_tianhuo1': "为战而生，为生而战！",
    '$bts_sk_tianhuo2': "我将，点燃星海！",
    '$bts_sk_zhongshu1': "这不止是一场战役",
    '$bts_sk_zhongshu2': "我会为自己夺得胜利",
    '~bts_ch_liuying': "任务……终止……",
    bts_bless_fullburn: '完全燃烧祝福',
    bts_bless_fullburn_info: `来源：${get.poptip('bts_sk_huoying')}赋予；无牌角色火伤后失去体力；你的结束阶段开始时减少1层`,
};

export const simpleTranslate = {
    bts_sk_huoying_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，若你没有${get.poptip('bts_glossary_bless_fullburn_faq')}，可-（3+X）${get.poptip('bts_glossary_nuqi_faq')}（X为本技能结算过的次数，`
        + `至多2）并结束此阶段；结束阶段开始时，你+2层${get.poptip('bts_glossary_bless_fullburn_faq')}并执行一个额外回合`,
    bts_sk_zhongshu_info: `锁；你体力值不大于1且场上有其他存活同势力角色时，受到的非${get.poptip('bts_glossary_ultimate_faq')}伤害值-1；你的手牌上限为你的体力上限`,
    bts_sk_tianhuo_info: `出牌阶段开始时，可-1杀：若你没有${get.poptip('bts_glossary_bless_fullburn_faq')}，你-2体力、+3${get.poptip('bts_glossary_nuqi_faq')}；否则你+1体力，选1名角色附加${get.poptip('bts_glossary_nature_flame_faq')}；若其当前有手牌，先弃其1手牌、再按座次弃处于${get.poptip('bts_glossary_abnormal_burn_faq')}或有${get.poptip('bts_glossary_nature_flame_faq')}的角色各1手牌；随后对所选目标造成1点${get.poptip('bts_glossary_nature_flame_dmg_faq')}伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_fullburn: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_fullburn_faq',
        trigger: { source: 'damageEnd' },
        forced: true,
        silent: true,
        filter(event, player) {
            return (
                event.source === player &&
                event.num > 0 &&
                event.player &&
                event.player.countCards('h') === 0 &&
                lib.bts.api.getNature(event) === 'flame'
            );
        },
        async content(event, trigger, player) {
            game.log(
                trigger.player,
                `因【${get.translation('bts_bless_fullburn')}】，失去1点体力`,
            );
            trigger.player.loseHp();
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_fullburn_faq',
        name: '完全燃烧祝福',
        info: `当你对没有手牌的角色造成炎属性伤害后，其失去1点体力。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
