// 银枝（源 animal.lua L4514-4587）—— 尽美、公正与崇高。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
// 源 L4748：p:canDiscard(p,"h") —— 目标「he」牌能否被弃置。
// 引擎无 player.canDiscard，用 lib.filter.canBeDiscarded(card, 弃牌者, 持牌者)（library/index.js L11348）。
export const canDiscardCards = (player, target) =>
    target.getCards('he').some((card) =>
        lib.filter.canBeDiscarded(card, player, target),
    );

export const sort = 'yinhe';
export const title = '物理·智识·纯美骑士团的骑士'; // 属性·命途
export const intro =
    `${B('银枝')}　出【杀】指定目标就回怒。${get.poptip('bts_sk_jinmei')}花两点${get.poptip('bts_glossary_nuqi_faq')}拆牌，四点就能改打伤害。每用完一张锦囊，${get.poptip('bts_sk_gongzheng')}都会拆全场手牌，连自己和队友也躲不过。` +
    `<br><b>主公</b>　先看忠臣手里还剩几张救命牌。` +
    `<br><b>忠臣</b>　主公手牌少就用${get.poptip('bts_sk_jinmei')}单拆，别乱放锦囊。` +
    `<br><b>反贼</b>　主公囤牌时连用锦囊，再让同伴出【杀】。` +
    `<br><b>内奸</b>　先把能用的牌用掉，最后放锦囊换掉对方的好牌。` +
    `<br><b>克制</b>　关键牌别久留，尤其别把唯一的【桃】捂到他回合。`;
export const character = {
    bts_ch_yinzhi: {
        sex: 'male',
        group: 'yinhe',
        hp: 4,
        skills: ['bts_sk_jinmei', 'bts_sk_gongzheng', 'bts_sk_chonggao'],
    },
};
export const skill = {
    bts_sk_jinmei: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '2怒，所有目标均有可弃置的手牌或装备牌', cost: '2怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '各弃一张牌', tags: ['破坏装备', '破坏手牌', '终结技', '怒气终结技'],
            },
            {
                timing: '出牌阶段', condition: '4怒，任一目标没有可弃的手牌或装备牌时只能选伤害', cost: '4怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '造成群体伤害', tags: ['直接伤害', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return lib.bts.api.getAngry(player, 2);
        },
        filterTarget(event, player, target) {
            // 源 L4748：怒气≥4 或 目标「he」牌可弃（非 countCards）
            return (
                target !== player &&
                (lib.bts.api.getAngry(player, 4) ||
                    canDiscardCards(player, target))
            );
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_jinmei');
            // 源 on_use L4751-4756：任一目标无可弃牌（且怒气≥4）→ 整批强制转4怒气伤害
            let n = 2;
            for (const target of event.targets) {
                if (
                    lib.bts.api.getAngry(player, 4) &&
                    !canDiscardCards(player, target)
                )
                    n = 4;
            }
            // 源 L4755：n=2 且怒气≥4 时询问 2/4 选一
            if (n === 2 && lib.bts.api.getAngry(player, 4)) {
                const choice = (
                    await player
                        .chooseControl('缴械（失2怒气）', '伤害（失4怒气）')
                        // AI 口径（源 AI StarRail-ai max_jinmei 的 choice）：怒气≥4 一律取伤害模式
                        //（多目标各1点直伤 > 各弃1张牌，代价多2怒气；进入此分支怒气必然≥4）
                        .set('ai', () => '伤害（失4怒气）')
                        .forResult()
                ).control;
                if (choice.includes('伤害')) n = 4;
            }
            lib.bts.api.loseAngry(player, n);
            for (const target of event.targets) {
                if (n === 4) {
                    const hurt = target.damage(player, 1, 'nocard');
                    hurt.reason = 'bts_sk_jinmei_bts_reason_common';
                    await hurt;
                } else if (canDiscardCards(player, target))
                    await player.discardPlayerCard(target, 'he', true);
            }
        },
        ai: {
            // AI 口径（源 AI StarRail-ai max_jinmei）：存在敌人，且怒气≥4（可转伤害）或怒气≥2 且不可
            // 弃牌敌人<2（缴械目标足够）时接；4怒伤害/2怒缴械的选面见 content 内联 ai。
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_jinmei')) return -1;
                const enemies = lib.bts.aiHelpers.enemiesOf(player);
                if (!enemies.length) return -1;
                if (lib.bts.api.getAngry(player, 4)) return 6; // 4怒伤害模式
                const blocked = enemies.filter(
                    (t) => !canDiscardCards(player, t),
                ).length;
                if (blocked >= 2) return -1; // 缴械目标不足（源 AI：n<2 才出手）
                if (!enemies.some((t) => canDiscardCards(player, t))) return -1;
                return 5; // 2怒缴械模式
            },
            result: {
                // 敌方受损：缴械弃1张「he」牌（牌多更值）；可转伤害时残血目标优先
                target: (player, target) => {
                    let v = -1;
                    if (canDiscardCards(player, target))
                        v -= Math.min(2, target.countCards('he')) * 0.25;
                    else if (lib.bts.api.getAngry(player, 4)) v -= 0.5;
                    if (target.hp <= 1) v -= 1;
                    return v;
                },
            },
        },
    },
    bts_sk_gongzheng: {
        bts_profile: [
            {
                timing: '锦囊结算后', condition: '锁定', cost: '无',
                target: '全场', choice: '自动', duration: '按效果结算',
                effect: '弃置全场角色各一张手牌，可能波及队友', tags: ['全场弃手牌'],
            },
        ],
        trigger: { player: 'useCardAfter' },
        forced: true,
        filter(event) {
            return get.type(event.card) === 'trick';
        },
        async content(event, trigger, player) {
            // V2.5：删去「若你拥有崇高，获得等同于存活角色数的升格祝福」整段（升格祝福退出银枝）
            for (const target of lib.bts.api.seatOrder(game.filterPlayer()))
                if (target.countCards('h'))
                    await player.discardPlayerCard(target, 'h', true);
        },
    },
    bts_sk_chonggao: {
        bts_profile: [
            {
                timing: '用杀指定目标后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '回怒', tags: ['用杀受益', '用杀回怒'],
            },
        ],
        trigger: { player: 'useCardToPlayered' },
        forced: true,
        filter(event) {
            // 源 V2.5 描述：「锁定技，当你使用【杀】指定目标后，回复1点怒气。」
            // 无名杀 useCardToPlayered 逐目标派发 → 用 isFirstTarget 收敛为每次使用只回 1 点。
            return event.isFirstTarget && event.card?.name === 'sha';
        },
        async content(event, trigger, player) {
            // V2.5：升格祝福改为怒气（升格祝福的来源从银枝整体移除，公正同步）
            lib.bts.api.addAngry(player, 1);
        },
    },
};
export const translate = {
    bts_ch_yinzhi: '银枝',
    bts_sk_jinmei: '驻于花庭，赐与尽美',
    bts_sk_jinmei_ab: '尽美',
    bts_sk_jinmei_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以选择至少一名其他角色，失去4点${get.poptip('bts_glossary_nuqi_faq')}，对每名目标造成1点${get.poptip('bts_glossary_dmg_normal_faq')}。若所有目标均有可弃置的手牌或装备牌，你也可以改为失去2点${get.poptip('bts_glossary_nuqi_faq')}，弃置每名目标的一张手牌或装备牌。`,
    bts_sk_gongzheng: '公正',
    bts_sk_gongzheng_info: `锁定技，当你使用锦囊牌结算后，你弃置每名角色一张手牌。`,
    bts_sk_chonggao: '崇高',
    bts_sk_chonggao_info: `锁定技，当你使用【杀】指定目标后，回复1点${get.poptip('bts_glossary_nuqi_faq')}。`,

    '$bts_sk_jinmei1': "再次见到那道光芒之前……",
    '$bts_sk_jinmei2': "银河中的一切美丽，我将捍卫至最后一刻",
    '$bts_sk_jinmei3': "……献给伊德莉拉",
    '$bts_sk_gongzheng1': "纯美，永驻",
    '$bts_sk_gongzheng2': "卑劣，消亡",
    '$bts_sk_chonggao1': "荣光在上",
    '$bts_sk_chonggao2': "就此向善吧",
    '~bts_ch_yinzhi': "没找到…「祂」……",
    bts_bless_shengge: '升格祝福',
    bts_bless_shengge_info: `获得后若达到至少10层，移除10层并回复1点${get.poptip('bts_glossary_nuqi_faq')}。你的结束阶段开始时减少1层。`,
};
export const simpleTranslate = {
    bts_sk_jinmei_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，选至少1名其他角色。若均有可弃的手牌或装备牌，可-2${get.poptip('bts_glossary_nuqi_faq')}弃每人1张；也可直接-4${get.poptip('bts_glossary_nuqi_faq')}对每人造成1点${get.poptip('bts_glossary_dmg_normal_faq')}`,
    bts_sk_gongzheng_info: `锁；当你使用锦囊牌结算后，你-每名角色1手牌`,
    bts_sk_chonggao_info: `锁；当你使用杀指定目标后，+1${get.poptip('bts_glossary_nuqi_faq')}`,
};
export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_shengge: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_shengge_faq',
        // 达到至少10层时（源描述；源代码作被移除时——同族 7 处系统性笔误，按描述方向实现（D-007）：
        // 监听 addMark，计数含本次增量；减少不再触发）。
        trigger: { global: 'addMark' },
        forced: true,
        silent: true,
        filter(event, player) {
            return (
                event.player === player &&
                event.markName === 'bts_bless_shengge' &&
                lib.bts.api.getBless(player, 'shengge', 10)
            );
        },
        async content(event, trigger, player) {
            await lib.bts.api.removeBless(player, 'shengge', 10);
            lib.bts.api.addAngry(player);
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_shengge_faq',
        name: '升格祝福',
        info: `达到至少10层时，移除10层此${get.poptip('bts_glossary_bless_faq')}并回复1点${get.poptip('bts_glossary_nuqi_faq')}。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}自然减少1层（减少不再触发）。`,
    },
];
