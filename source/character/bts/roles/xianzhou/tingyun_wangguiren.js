// 忘归人（源 animal.lua L7266-7348）—— 照世、摇风与流布。
// 技能：照世（终结技·失怒弃牌附炎）、摇风（他人准备阶段无狐祈时弃杀+狐祈）、流布（他人弃置空城后记牌，受伤时夺牌失体）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '火·虚无·狐人少女'; // 属性·命途
export const intro =
    `${B('忘归人')}　${get.poptip('bts_sk_zhaoshi')}能拆手牌、减${get.poptip('bts_glossary_nuqi_faq')}、附火。别人因弃牌而空手，你可用${get.poptip('bts_sk_liubu')}让他摸一张。若他本回合受伤时还留着这张牌，你拿走它，他再失去一点体力。` +
    `<br><b>主公</b>　${get.poptip('bts_glossary_xingqi_faq')}时注意没选中的人会多一次出牌，别漏掉反贼。` +
    `<br><b>忠臣</b>　主公快挨打时，别用${get.poptip('bts_sk_liubu')}给他添风险。` +
    `<br><b>反贼</b>　先削主公${get.poptip('bts_glossary_nuqi_faq')}，等他弃光手牌再接${get.poptip('bts_sk_liubu')}和伤害。` +
    `<br><b>内奸</b>　手里有办法接着打伤对方时再送牌。` +
    `<br><b>克制</b>　被${get.poptip('bts_sk_liubu')}点到，能用就先用掉展示的牌。`;

// 清理流布记录（牌 id、发起者与记录标记）；take 与 clear 共用，避免两处各写一遍。
export function clearLiubuRecord(target) {
    delete target.storage.bts_liubu_card;
    delete target.storage.bts_liubu_owner;
    lib.bts.api.removeMark(
        target,
        'bts_mk_liubu-clear',
        target.countMark('bts_mk_liubu-clear'),
    );
}

export const character = {
    bts_ch_tingyun_wangguiren: {
        sex: 'female',
        group: 'xianzhou',
        hp: 4,
        skills: ['bts_sk_zhaoshi', 'bts_sk_yaofeng', 'bts_sk_liubu'],
    },
};

export const skill = {
    // ── 终结技·照世（源 st_zhaoshi = SkillCard + ZeroCardViewAsSkill，L7267-7299）──
    // 出牌阶段，失5怒气并选择至少一名其他角色：各失去1点怒气、弃置一张手牌并附加火属性；
    // 若你为星启，未被选择的其他角色各获得一个额外出牌阶段。
    bts_sk_zhaoshi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '目标失怒弃手牌并附火，星启给未选其他人额外出牌阶段', tags: ['破坏手牌', '施加火', '附元素', '赠出牌', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7297）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L7270）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zhaoshi');
            lib.bts.api.loseAngry(player, 5); // 源 L7273：LoseAngry(player, 5)
            const selected = event.targets;
            // 源 L7275-7282：目标各失去1点怒气、弃1手牌、附加火属性
            for (const target of selected) {
                lib.bts.api.loseAngry(target, 1); // 源 L7276：LoseAngry(p, 1, player, false)
                await lib.bts.api.forceDiscardOne(
                    target,
                    '照世：弃置一张手牌',
                ); // 源 L7278（唯一手牌直接弃置，不再弹单选项窗）
                await lib.bts.api.addNature(target, 'flame'); // 源 L7280：AddNature(p, "fire")
            }
            // 源 L7283-7287（God 分支 L7633-7637）：星启时未被选择者各获得额外出牌阶段。源以标记在
            // 回合末统一消费，本库无该消费方，直接 extraPhase（同姬子·启行 L59 范式）。
            if (lib.bts.api.god(player))
                for (const target of lib.bts.api.seatOrder(
                    game.filterPlayer(
                        (target) => target !== player && !selected.includes(target),
                    ),
                ))
                    lib.bts.api.extraPhase(target, 'phaseUse');
        },
        ai: {
            // AI 口径：怒气≥5 且场上有敌方；每名目标弃1手牌+失1怒，星启时未被选者各得额外出牌阶段
            //（源 AI max_zhaoshi：GetAngry(5) 且 #enemies>0，StarRail-ai L3645-3661）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zhaoshi'))
                    return -1;
                const enemies = lib.bts.aiHelpers.enemiesOf(player).length;
                if (!enemies) return -1; // 无敌不白清5怒
                let val = 6; // 单敌：弃1手牌(≈1.2)+失1怒(≈0.5)
                if (enemies >= 2) val += 1;
                if (lib.bts.api.god(player)) val += 1; // 星启：未选友方各得额外出牌阶段
                return Math.min(8, val);
            },
            result: {
                // 目标受损：弃1手牌+失1怒；空手目标少弃一档
                target: (player, target) =>
                    target.countCards('h') ? -2 : -1,
            },
        },
    },

    // ── 触发技·摇风（源 st_yaofeng = TriggerSkill EventPhaseStart Start，L7301-7328）──
    // 其他角色准备阶段开始时，若没有角色拥有狐祈祝福，可弃置一张【杀】，令其附加3层狐祈祝福。
    bts_sk_yaofeng: {
        bts_profile: [
            {
                timing: '其他角色准备阶段', condition: '无人有狐祈，弃杀', cost: '弃杀',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '给该角色狐祈', tags: ['弃杀', '赠祝福'],
            },
        ],
        trigger: { global: 'phaseZhunbeiBegin' },
        logTarget: 'player',
        filter(event, player) {
            // 源 L7305-7312：其他角色准备阶段开始且全场无狐祈祝福（历史锚点 E-07：按描述排除自指，
            // 与禩命统一口径——源代码放开自得，但描述写「其他角色」）。
            return (
                event.player &&
                event.player !== player &&
                !game.hasPlayer((target) => lib.bts.api.getBless(target, 'huqi')) &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player))
            );
        },
        async cost(event, trigger, player) {
            // 源 L7316：askForCard(p, "Slash")——只选弃【杀】，弃置在 content。发动 AI 在本内联选择
            //（cost 型触发技引擎不询顶层 check）：受益者须为属性/元素系（naturePlayer，狐祈只放大
            // 属性伤害）且友方（源 AI st_yaofeng→ThrowSlash_AI typ2 只助友方，StarRail-ai L3663-3665）
            // 才相助；否则最佳估值 ≤0 → 引擎整体取消。
            const target = trigger.player;
            const helpful =
                lib.bts.api.naturePlayer(target) &&
                get.attitude(player, target) > 0;
            event.result = await player
                .chooseCard(
                    'h',
                    (card) => lib.bts.api.canDiscardSha(card, player),
                    `摇风：是否弃置一张【杀】令${get.translation(target)}获得3层狐祈？`,
                    (card) =>
                        helpful && typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                )
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            // 源 L7319：AddBless(player=准备阶段角色, "@bless_huqi", 3, p)
            await lib.bts.api.addBless(trigger.player, 'huqi', 3, player);
        },
        // 供跨技能估值（发动决策在 cost 内联选择）：代价1【杀】；3层狐祈给属性系友方≈2分
        ai: { result: { player: 1, target: 2 } },
    },

    // ── 触发技·流布（源 st_liubu = TriggerSkill CardsMoveOneTime，V2.5 L8118 起译为「可以」）──
    // 其他角色因弃置而失去所有手牌后，你可以令其摸一张牌并展示之；
    // 其于本回合内受到伤害时，若其手牌区内存在此牌，你获得之，其失去1点体力。
    bts_sk_liubu: {
        bts_profile: [
            {
                timing: '其他人因弃置失去所有手牌后', condition: '可选择令其摸牌', cost: '无',
                target: '事件关联角色', choice: '可选', duration: '本回合',
                effect: '摸一张并展示，若本回合受伤时仍持有此牌则被取走并失去一点体力', tags: ['补给他人', '有来源获牌', '流布反噬'],
            },
        ],
        trigger: { global: 'loseAfter' },
        filter(event, player) {
            // 源 L7336：其他角色因弃置失去最后一张手牌；补 hs 校验（历史锚点 E-04）——避免空手
            // 角色仅弃装备时误触发。
            return (
                event.type === 'discard' &&
                event.hs?.length > 0 &&
                event.player &&
                event.player !== player &&
                event.player.countCards('h') === 0
            );
        },
        async cost(event, trigger, player) {
            // cost 型触发技：引擎不询顶层 check，发动与否由此处内联 ai 定
            const target = trigger.player;
            // 源 L7336：askForSkillInvoke —— 是否发动
            event.result = await player
                .chooseBool(
                    `流布：是否令${get.translation(target)}摸一张牌并记录该牌？`,
                )
                // 电光弃掉最后一张杀后不再正常摸牌。下一阶段就是出牌时，
                // 可放弃本次流布保住和弦。流布没有延迟发牌的选项。
                .set('ai', () => {
                    if (!target.isIn() || get.attitude(player, target) <= 0) return false;
                    const turn = trigger.getParent('phase');
                    const next = turn?.phaseList?.[turn.num + 1]?.split(/[|-]/)[0];
                    return !(turn?.player === target && next === 'phaseUse' &&
                        trigger.getParent('bts_sk_dianguang')?.player === target &&
                        !target.skipList.includes('phaseUse') && lib.bts.aiHelpers.emptyHandAnger(target));
                })
                .forResult();
        },
        async content(event, trigger, player) {
            const target = trigger.player;
            // 源 L7689-7692：getNCards(1) + obtainCard + showCard —— 目标摸一张牌并展示之
            if (!target.isIn()) return;
            await target.draw(player);
            const card = target.getCards('h').at(-1);
            if (!card) return;
            target.showCards(card); // 源 L7692：room:showCard —— 明牌
            // 记录该牌与发起者（源 L7693：st_liubu<id><cardid>-Clear 标记，无名杀以 storage 记录）
            target.storage.bts_liubu_card = card.cardid;
            target.storage.bts_liubu_owner = player.playerid;
            lib.bts.api.addMark(target, 'bts_mk_liubu-clear', 1);
        },
        group: ['bts_sk_liubu_take', 'bts_sk_liubu_clear'],
        subSkill: {
            take: {
                // 历史锚点 E-04：按描述「其于本回合内受到伤害时」——不限定来源（源经 damage.from 匹配、
                // 实际仅你）；夺牌后失 1 体力按描述补（源代码未实现）。
                audio: 'bts_sk_liubu',
                trigger: { global: 'damageEnd' },
                forced: true,
                filter(event, player) {
                    return (
                        event.num > 0 &&
                        event.player?.storage?.bts_liubu_owner === player.playerid &&
                        event.player.storage.bts_liubu_card &&
                        // 取牌数组须用 getCards（countCards 返回数字，误用 .some 会崩）。
                        event.player
                            .getCards('h')
                            .some(
                                (card) =>
                                    card.cardid ===
                                    event.player.storage.bts_liubu_card,
                            )
                    );
                },
                async content(event, trigger, player) {
                    const target = trigger.player,
                        card = target
                            .getCards('h')
                            .find(
                                (card) =>
                                    card.cardid === target.storage.bts_liubu_card,
                            );
                    // 源 L1278-1280：obtainCard —— 你获得该牌；然后目标失去1点体力（按描述补）
                    if (card) await player.gain(card, target, 'giveAuto');
                    await target.loseHp();
                    clearLiubuRecord(target);
                },
            },
            clear: {
                // 源 -Clear 标记于回合末自动清除：记录未在当回合内被夺走则移除。
                // 记录可于他人回合产生（他人回合内弃牌至空），故按标记持有者逐个清，非仅回合结束者。
                trigger: { global: 'phaseAfter' },
                forced: true,
                silent: true,
                filter(event, player) {
                    return game.hasPlayer(
                        (p) => p.countMark('bts_mk_liubu-clear') > 0,
                    );
                },
                async content(event, trigger, player) {
                    for (const target of lib.bts.api.seatOrder(
                        game.players.filter(
                            (p) => p.countMark('bts_mk_liubu-clear') > 0,
                        ),
                    )) {
                        clearLiubuRecord(target);
                    }
                },
            },
        },
    },
};

export const marks = {
    'bts_mk_liubu-clear': { markKind: 'record' },
};

export const translate = {
    'bts_mk_liubu-clear': '流布标记',
    bts_ch_tingyun_wangguiren: '忘归人',
    bts_sk_zhaoshi: '阳极照世,离火满缀',
    bts_sk_zhaoshi_ab: '照世',
    bts_sk_zhaoshi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `各失去1点${get.poptip('bts_glossary_nuqi_faq')}、弃置一张手牌并附加${get.poptip('bts_glossary_nature_flame_faq')}；`
        + `若你为${get.poptip('bts_glossary_xingqi_faq')}，未被选择的其他角色各获得一个额外出牌阶段。`,
    bts_sk_yaofeng: '摇风',
    bts_sk_yaofeng_info: `其他角色准备阶段开始时，若没有角色拥有${get.poptip('bts_glossary_bless_huqi_faq')}，你可以弃置一张【杀】，令其附加3层${get.poptip('bts_glossary_bless_huqi_faq')}。`,
    bts_sk_liubu: '流布',
    bts_sk_liubu_info: '当一名其他角色因弃置而失去所有手牌后，你可以令其摸一张牌并展示之。当其于此回合内受到伤害时，若其手牌区内存在此牌，你获得之，其失去1点体力。',
    bts_bless_huqi: '狐祈祝福',
    bts_bless_huqi_info: `来源：${get.poptip('bts_sk_yaofeng')}赋予；属性伤害前受伤者自弃一张手牌；回合结束自然减少1层`,

    '$bts_sk_zhaoshi1': "前尘旧梦，俱已往矣",
    '$bts_sk_zhaoshi2': "生命纵如微尘，亦能翩然起舞",
    '$bts_sk_yaofeng1': "有福不妨同享",
    '$bts_sk_yaofeng2': "同心一意可好？",
    '$bts_sk_liubu1': "流云易散",
    '$bts_sk_liubu2': "长梦已醒",

    '~bts_ch_tingyun_wangguiren': "命定如此么……",
};

export const simpleTranslate = {
    bts_sk_zhaoshi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}，选择至少1名其他角色，各-1${get.poptip('bts_glossary_nuqi_faq')}、-1手牌并附加${get.poptip('bts_glossary_nature_flame_faq')}；若你为${get.poptip('bts_glossary_xingqi_faq')}，未被选择的其他角色各执行一个额外出牌阶段`,
    bts_sk_yaofeng_info: `其他角色准备阶段开始时，若没有角色拥有${get.poptip('bts_glossary_bless_huqi_faq')}，你可-1杀令其+3层${get.poptip('bts_glossary_bless_huqi_faq')}`,
    bts_sk_liubu_info: '其他角色因弃置失去所有手牌后，可令其+1牌并展示；其于此回合内受到伤害后，若此牌仍在其手牌区，你获得之，其-1体力',
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_huqi: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_huqi_faq',
        // 描述「造成属性伤害前」弃牌 → 挂 damageBefore（最早钩子；不设 firstDo，
        // 须在赐福/暗之等属性转换（firstDo）之后再读 getNature，见《技能开发规范》A13）。
        trigger: { source: 'damageBefore' },
        forced: true,
        silent: true,
        filter(event, player) {
            return (
                event.source === player &&
                // 按描述「对其他角色」门控（源描述 L13581）——存在自伤带来源路径（xiadie.js:179），
                // 不门控会弃自己手牌。
                event.player !== player &&
                event.num > 0 &&
                // 源 L1162-1165：狐祈无 _common 排除，_common 属性伤害照样触发弃牌（历史裁定：回退源版）。
                lib.bts.api.getNature(event) &&
                event.player.countCards('h') > 0
            );
        },
        async content(event, trigger, player) {
            game.log(player, '触发了狐祈祝福');
            // V2.5 描述改为「其弃置一张手牌」：由受伤角色**自行**选择弃置（源 V2.5 代码仍是来源
            // 指定 `askForCardChosen(player, damage.to, "h", …)`，属描述先行的未同步实现；
            // 按裁定「先跟描述」执行，同时把选择权交还受伤者）。
            await lib.bts.api.forceDiscardOne(
                trigger.player,
                '狐祈祝福：弃置一张手牌',
            );
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_huqi_faq',
        name: '狐祈祝福',
        info: `当你对其他角色造成属性伤害前，其弃置一张手牌。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
