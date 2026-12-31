// 乱破（源 animal.lua L5264-5352）—— 结印额外回合。
// 技能：天流（终结技·结束出牌阶段+结印祝福+额外回合）、堪忍（他人失去最后手牌后摸牌）、贯彻（受伤弃杀弃关联手牌）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xunhaiyouxia';
export const title = '虚数·智识·忍视眈眈'; // 属性·命途
export const intro =
    `${B('乱破')}　别人一空手，你就能摸牌。挨打后弃【杀】发动${get.poptip('bts_sk_guanche')}，能再拆伤害相关角色的手牌。攒到五点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_tianliu')}结束出牌，再动一回合，靠两轮伤害牌打垮对手。` +
    `<br><b>主公</b>　留【杀】防连打，逼反贼先交手牌。` +
    `<br><b>忠臣</b>　主公也卷进伤害时，先看他还剩几张牌。` +
    `<br><b>反贼</b>　把主公的【闪】逼光再开${get.poptip('bts_sk_tianliu')}。` +
    `<br><b>内奸</b>　单挑时先用完本轮能打的牌，再拿额外回合。` +
    `<br><b>克制</b>　手里留张闲牌，别让她一拆就摸。`;

export const character = {
    bts_ch_luanpo: {
        sex: 'female',
        group: 'xunhaiyouxia',
        hp: 4,
        skills: ['bts_sk_tianliu', 'bts_sk_kanren', 'bts_sk_guanche'],
    },
};

export const skill = {
    // ── 终结技·天流（源 st_tianliu = SkillCard + ZeroCardViewAsSkill + TriggerSkill，L5265-5295）──
    // 出牌阶段，失5怒气并结束出牌阶段；回合结束时附加3层结印祝福并执行额外回合。
    // 源版在自身回合结束（NotActive）结算结印/额外回合，此处以 pending 标记同点结算（行为等价）。
    bts_sk_tianliu: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒并结束阶段', cost: '五怒并结束阶段',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '获结印并执行额外回合', tags: ['自获回合', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5281）：怒气≥5 且未拥有结印祝福
            return (
                lib.bts.api.getAngry(player, 5) &&
                !lib.bts.api.getBless(player, 'jieyin')
            );
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_tianliu');
            lib.bts.api.loseAngry(player, 5); // 源 L5269：LoseAngry(player, 5)
            lib.bts.api.endPlayPhase(player); // 源 L5271：Global_PlayPhaseTerminated 结束出牌阶段
            // 源 L5286-5294：结印/额外回合在自身回合结束（NotActive）结算；中途先挂会被回合
            // 结束阶段先衰减1层（resolver phaseJieshuBegin），故记 pending 待 phaseAfter 授予（满3层）。
            lib.bts.api.addMark(player, 'bts_mk_tianliu_pending', 1);
        },
        group: ['bts_sk_tianliu_jieyin'],
        subSkill: {
            // 回合结束收尾（源 st_tianliu TriggerSkill NotActive，L5286-5294）
            jieyin: {
                audio: 'bts_sk_tianliu',
                trigger: { player: ['phaseAfter', 'phaseCancelled', 'phaseSkipped', 'die'] },
                forceDie: true,
                forceOut: true,
                forced: true,
                filter(event, player) {
                    return player.countMark('bts_mk_tianliu_pending') > 0;
                },
                async content(event, trigger, player) {
                    lib.bts.api.removeMark(player,
                        'bts_mk_tianliu_pending',
                        player.countMark('bts_mk_tianliu_pending'),
                    );
                    // 阵亡、取消或跳过只撤销待办，不把奖励带到复活后的回合。
                    if (event.triggername !== 'phaseAfter' || !player.isIn()) return;
                    // 源 L5291-5292：AddBless(@bless_jieyin, 3) + gainAnExtraTurn
                    await lib.bts.api.addBless(player, 'jieyin', 3);
                    if (player.isIn()) lib.bts.api.extraTurn(player, 'bts_extra_turn');
                },
            },
        },
        ai: {
            // AI 口径：收益=回合末3层结印（手牌【杀】当【决斗】、决斗命中改为拆2牌或弃1牌+失1体力）
            // ＋额外回合；代价=失5怒气并结束出牌阶段（手牌超体力会进弃牌阶段白弃）。
            // 手牌不超体力→直接发动；超体力→先记3分（低于【杀】order≈3.2）出牌削手再发动（源 L5265-5295）。
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_tianliu'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1;
                if (lib.bts.api.getBless(player, 'jieyin')) return -1;
                const discardRisk = player.countCards('h') > player.hp;
                return discardRisk ? 3 : 8;
            },
            // 自我收益：额外回合＋3层结印（跨技能估值查询用；失5怒气已由 order 门槛把关）
            result: { player: 2 },
        },
    },

    // ── 锁定技·堪忍（源 st_kanren = TriggerSkill Compulsory CardsMoveOneTime，L5311-5323）──
    // 其他角色失去最后一张手牌后，你摸一张牌。
    bts_sk_kanren: {
        bts_profile: [
            {
                timing: '他人失去最后一张手牌后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '摸一张牌', tags: ['观察空手', '过牌'],
            },
        ],
        trigger: { global: 'loseAfter' },
        forced: true,
        filter(event, player) {
            // 源 L5317：其他角色从手牌失去最后一张手牌（is_last_handcard）
            return event.player !== player && event.hs?.length > 0 && event.player?.countCards('h') === 0;
        },
        async content(event, trigger, player) {
            // 源 L5319：player:drawCards(1)
            await player.draw(player);
        },
    },

    // ── 触发技·贯彻（源 st_guanche = TriggerSkill Damaged，L5325-5350）──
    // 你受到伤害后，可弃置一张【杀】，弃置所有伤害关联角色各一张手牌。
    bts_sk_guanche: {
        bts_profile: [
            {
                timing: '受伤后', condition: '弃杀', cost: '弃杀',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '令伤害关联角色各弃一张手牌', tags: ['自身受伤', '弃杀', '破坏手牌', '回合外清手'],
            },
        ],
        trigger: { player: 'damageEnd' },
        filter(event, player) {
            // 源 L5330-5334：存在伤害关联角色，且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((candidate) =>
                    candidate.countMark(`bts_damage_link_${player.playerid}`),
                )
            );
        },
        async cost(event, trigger, player) {
            // 源 L5335：askForCard(player, "Slash") —— 只用 chooseCard 选择，弃置在 content 结算。
            // cost 型触发技无顶层 check 读取点：发动与否=本 ai（最高分≤0→取消，引擎 ai/basic.js chooseCard）。
            // AI 口径：收益=每个「曾伤害过我」的关联角色（伤害链接标记挂其身上）各拆1张手牌（敌方≈+1.5/人，
            // 友军倒扣）；代价=弃一张【杀】。仅1名关联敌人且杀不富余时按1换1放弃（源 L5325-5350）。
            event.result = await player
                .chooseCard(
                    'h',
                    (card) => lib.bts.api.canDiscardSha(card, player),
                    '贯彻：选择弃置一张【杀】弃置伤害关联角色一张手牌？',
                )
                .set('ai', (card) => {
                    if (!card || typeof card !== 'object')
                        return -1; // 技能按钮候选（非牌）不选
                    if (get.name(card) !== 'sha') return -1;
                    let value = 0;
                    for (const candidate of game.filterPlayer(
                        (candidate) =>
                            candidate !== player && candidate.isAlive(),
                    )) {
                        if (
                            candidate.countMark(
                                `bts_damage_link_${player.playerid}`,
                            ) === 0 ||
                            candidate.countCards('h') === 0
                        )
                            continue;
                        value +=
                            get.attitude(player, candidate) < 0 ? 1.5 : -1.5;
                    }
                    if (value <= 0) return -1;
                    const surplus =
                        player.countCards('h', (c) => get.name(c) === 'sha') >
                        1;
                    if (value < 3 && !surplus) return -1; // 1名敌人且杀不富余：1换1不划算
                    return value;
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // 源 L5335：弃【杀】；cost 所选牌在技能事件 event.cards
            await player.discard(event.cards);
            // 源 L5342-5347：对全部 DamageLink 标记角色各弃一张手牌（目标非选择，强制逐一执行）。
            for (const candidate of lib.bts.api.seatOrder(
                game.filterPlayer(
                    (candidate) =>
                        candidate.countMark(`bts_damage_link_${player.playerid}`) &&
                        candidate.countCards('h'),
                ),
            ))
                await player.discardPlayerCard(candidate, 'h', true);
        },
        ai: {
            // 发动决策在 cost 的 ai（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能估值查询：
            // 受动方（伤害关联角色且手牌不为空）失去1张手牌=受损；施动方消耗一张【杀】为代价（源 L5325-5350）。
            result: {
                target: (player, target) =>
                    target.countMark(`bts_damage_link_${player.playerid}`) >
                        0 && target.countCards('h') > 0
                        ? -1.5
                        : 0,
            },
        },
    },
};

export const marks = {
    bts_mk_tianliu_pending: { markKind: 'record' },
};

export const translate = {
    bts_mk_tianliu_pending: '天流待结算',
    bts_ch_luanpo: '乱破',
    bts_sk_tianliu: '忍道·极·爱死天流',
    bts_sk_tianliu_ab: '天流',
    bts_sk_tianliu_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并结束出牌阶段，附加3层${get.poptip('bts_glossary_bless_jieyin_faq')}，执行一个额外回合。`,
    bts_sk_kanren: '堪忍',
    bts_sk_kanren_info: '锁定技，其他角色失去最后一张手牌后，你摸一张牌。',
    bts_sk_guanche: '贯彻',
    bts_sk_guanche_info: '受到伤害后，你可以弃置一张【杀】，弃置所有伤害关联角色各一张手牌。',
    bts_bless_jieyin_info: `${get.poptip('bts_glossary_bless_jieyin_faq')}：你的手牌【杀】视为【决斗】；当你使用【决斗】对其他角色造成伤害时，若其手牌数大于1，防止此伤害并弃置其两张手牌，否则其弃置一张牌并失去1点体力。`,

    '$bts_sk_tianliu1': "银河忍法，千变万化",
    '$bts_sk_tianliu2': "此乃——「忍法•奥义•缭乱灭破杀阵」！",
    '$bts_sk_kanren1': "斩！断！破！",
    '$bts_sk_kanren2': "忍步爆走！",
    '$bts_sk_guanche1': "缭乱•忍法•锦墨绘！",
    '$bts_sk_guanche2': "缭乱•忍法•万彩绽！",
    '~bts_ch_luanpo': "就此，告辞……",
    bts_bless_jieyin: '结印祝福',
};

export const simpleTranslate = {
    bts_sk_tianliu_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，未拥有${get.poptip('bts_glossary_bless_jieyin_faq')}时可-5${get.poptip('bts_glossary_nuqi_faq')}结束出牌阶段；此回合结束时，若回合未被跳过或取消且你仍在场，你+3层${get.poptip('bts_glossary_bless_jieyin_faq')}并执行一个额外回合`,
    bts_sk_kanren_info: '锁；其他角色失去最后一张手牌后，你+1牌',
    bts_sk_guanche_info: '受到伤害后，可-1杀，你弃置所有曾对你造成过伤害且手牌数大于0的角色各1张手牌',
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_jieyin: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_jieyin_faq',
        enable: 'phaseUse',
        viewAs: { name: 'juedou', isCard: true },
        filterCard: (card) => get.name(card) === 'sha',
        selectCard: 1,
        position: 'h',
        prompt: '结印祝福：将一张手牌【杀】当【决斗】使用',
        mod: {
            cardEnabled(card, player) {
                if (
                    player.countMark('bts_bless_jieyin') > 0 &&
                    get.name(card) === 'sha' &&
                    get.position(card) === 'h'
                )
                    return false;
            },
        },
        ai: {
            // AI 口径：viewAs 型（无独立 content，不空转）：手牌【杀】当【决斗】；结印生效时【杀】的原
            // 用法已被 mod 禁用，转化即其唯一出手形态 → order 6（高于【杀】≈3.2）；只打敌方（源 #bless_jieyin）。
            order: 6,
            result: {
                target: (player, target) => {
                    if (get.attitude(player, target) >= 0) return -2; // 只决斗敌方
                    let value = 1.2;
                    if (target.countCards('h') > 1) value += 0.3; // 命中改为弃2牌更赚
                    else value += 0.4; // 否则弃1牌+失1体力
                    return -value;
                },
            },
        },
        trigger: { source: 'damageBegin1' },
        forced: true,
        silent: true,
        filter(event, player) {
            return (
                event.source === player &&
                event.num > 0 &&
                event.card?.name === 'juedou' &&
                event.player?.isAlive()
            );
        },
        async content(event, trigger, player) {
            const target = trigger.player;
            // 【决斗】伤害被整段替换为弃牌/失体力，不写日志只剩「伤害没结算」的空白。
            game.log(
                player,
                `因【${get.translation('bts_bless_jieyin')}】，防止此伤害并结算弃牌`,
            );
            trigger.cancel();
            if (target.countCards('h') > 1) {
                if (target.countCards('h'))
                    await target.chooseToDiscard(
                        '结印祝福：弃置两张手牌',
                        'h',
                        [2, 2],
                        true,
                    );
            } else {
                if (target.countCards('he'))
                    await target.chooseToDiscard(
                        '结印祝福：弃置一张牌',
                        'he',
                        [1, 1],
                        true,
                    );
                await target.loseHp(1);
            }
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_jieyin_faq',
        name: '结印祝福',
        info: `你的手牌【杀】视为【决斗】；当你使用【决斗】对其他角色造成伤害时，若其拥有超过1张手牌，防止此伤害并弃置其两张手牌，否则其弃置一张牌并失去1点体力。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
