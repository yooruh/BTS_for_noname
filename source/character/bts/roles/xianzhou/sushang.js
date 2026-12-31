// 素裳（源 animal.lua L5530-5641）—— 烛夜额外回合、若水与山倾。
// 技能：烛夜（终结技·伤害+额外回合）、若水（他人空城/杀指定空城目标后摸牌）、山倾（出牌结束弃杀判定目标弃异类牌或受伤）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '物理·巡猎·云骑骁卫'; // 属性·命途
export const intro =
    `${B('素裳')}　专盯手牌少的人。范围内有人失去最后一张手牌，你就能摸一张。花三点${get.poptip('bts_glossary_nuqi_faq')}开${get.poptip('bts_sk_zhuye')}，打一点再动一回合。出牌结束弃【杀】用${get.poptip('bts_sk_shanqing')}，让对方判定，弃不出异类牌就受伤。这回合开过${get.poptip('bts_glossary_ultimate_faq')}就判三次。` +
    `<br><b>主公</b>　先用${get.poptip('bts_sk_zhuye')}打近身的反贼。` +
    `<br><b>忠臣</b>　把快空手的反贼打掉，替主公减压。` +
    `<br><b>反贼</b>　等主公交完牌再发动${get.poptip('bts_sk_shanqing')}。` +
    `<br><b>内奸</b>　留好武器和一张【杀】，把两回合的攻势连起来。` +
    `<br><b>克制</b>　保留不同类别的牌应付判定，别在她攻击范围内轻易空手。`;

export const character = {
    bts_ch_sushang: {
        sex: 'female',
        group: 'xianzhou',
        hp: 3,
        skills: ['bts_sk_zhuye', 'bts_sk_ruoshui', 'bts_sk_shanqing'],
    },
};

export const skill = {
    // ── 终结技·烛夜（源 st_zhuye = SkillCard + ZeroCardViewAsSkill，L5531-5556）──
    // 出牌阶段，失3怒气，对攻击范围内一名其他角色造成1点伤害，然后执行一个额外回合。
    bts_sk_zhuye: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒且目标在范围内', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '造成伤害并执行额外回合', tags: ['直接伤害', '自获回合', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5554）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L5539）：目标 ≠ 自己在攻击范围内
            return target !== player && player.inRange(target);
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zhuye');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 3); // 源 L5542：LoseAngry(player, 3)
            const damage = target.damage(player, 1, 'nocard'); // 源 L5543：room:damage（DamageStruct(max_zhuye)）
            damage.reason = 'bts_sk_zhuye'; // 供星启必杀+1（isUltimateReason）识别
            await damage;
            // 源 L5544：addPlayerMark("extra_turn") —— 额外回合
            lib.bts.api.extraTurn(player, 'bts_extra_turn');
            // 源 L1032：使用终结技 → max_skill-clear 标记 → 山倾改三次判定。
            // -clear 后缀标记于回合结束（phaseAfter）清理（globalrules.js L136-153）→ 实为本回合级
            lib.bts.api.addMark(player, 'bts_mk_skill-clear', 1);
        },
        ai: {
            // AI 口径：怒气≥3（filter 同门）且有攻击范围内敌方才发；收益=1点伤害+整个额外回合
            //（≈整回合资源；源 AI max_zhuye=CanMaxSkillDamage(3,true) 估值9，StarRail-ai.lua L2297-2313）；
            // 本回合发过必杀后山倾判定×3（bts_mk_skill-clear）——手牌有【杀】可弃时更积极
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zhuye')) return -1;
                if (!lib.bts.api.getAngry(player, 3)) return -1; // filter 同门
                if (
                    !game.hasPlayer(
                        (t) =>
                            t.isAlive() &&
                            t !== player &&
                            get.attitude(player, t) < 0 &&
                            player.inRange(t),
                    )
                )
                    return -1; // 无攻击范围内敌方不发动
                return player.getCards('h').some((c) => get.name(c) === 'sha') ? 8 : 7;
            },
            threaten: 2,
            result: {
                player: 2, // 额外回合折算（跨技能估值）
                // 目标：1点伤害，可击杀加权
                target: (player, target) => (target.hp <= 1 ? -4 : -1.5),
            },
        },
    },

    // ── 锁定技·若水（源 st_ruoshui = TriggerSkill Compulsory CardsMoveOneTime/TargetSpecified，L5862-5895）──
    // 定夺（E-06）：按描述实现——攻击范围内的角色失去最后一张手牌后，
    // 或你使用【杀】指定无手牌的目标后，你摸一张牌。
    bts_sk_ruoshui: {
        bts_profile: [
            {
                timing: '范围内角色失去最后手牌或自己用杀指定空手目标时', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '摸一张牌', tags: ['观察空手', '过牌'],
            },
        ],
        trigger: { global: ['loseAfter', 'useCardToPlayered'] },
        forced: true,
        filter(event, player, triggername) {
            if (triggername === 'loseAfter')
                // 源 L5867-5873：角色从手牌失去最后一张手牌（from_places 含手牌 + is_last_handcard）
                // 转交手牌时 lose 可能带 getlx:false，直接读本次失去的手牌。
                return (
                    event.player &&
                    event.player !== player &&
                    event.hs?.length > 0 &&
                    event.player.countCards('h') === 0 &&
                    player.inRange(event.player)
                );
            // 源 L5875-5882：你使用【杀】指定空城角色（useCardToPlayered 逐目标触发，空城目标各摸一张）
            return (
                event.player === player &&
                event.card?.name === 'sha' &&
                event.target?.countCards('h') === 0
            );
        },
        async content(event, trigger, player) {
            // 源 L5873/L5881：p:drawCards(1)
            await player.draw(player);
        },
    },

    // ── 触发技·山倾（源 st_shanqing = TriggerSkill EventPhaseEnd Play + OneCardViewAsSkill，L5588-5640）──
    // 出牌阶段结束时，可弃置一张【杀】并选择攻击范围内一名其他角色，
    // 判定后其弃置一张类别不同的牌，否则受到1点伤害。
    bts_sk_shanqing: {
        bts_profile: [
            {
                timing: '出牌阶段结束', condition: '弃杀，选择范围内其他角色', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '判定后目标弃异类牌或受伤，发动过终结技则三次', tags: ['弃杀', '判定', '破坏手牌'],
            },
        ],
        trigger: { player: 'phaseUseEnd' },
        filter(event, player) {
            // 源 L5636：出牌阶段结束且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((target) => target !== player && player.inRange(target))
            );
        },
        async cost(event, trigger, player) {
            // 源 L5637：askForUseCard("@@st_shanqing") —— 弃【杀】选目标
            // AI 口径：只挑敌方（源 AI @@st_shanqing=Enemies_ThrowSlash_AI 弃杀打1名可及之敌，
            // StarRail-ai.lua L2315-2317）；判定后目标弃不出异类牌则受1伤——空手/少牌者更易吃伤；
            // 本回合发过必杀（bts_mk_skill-clear）时判定×3，收益随×3
            const rounds = player.countMark('bts_mk_skill-clear') > 0 ? 3 : 1;
            event.result = await player
                .chooseCardTarget({
                    prompt: '山倾：弃置一张【杀】并选择攻击范围内一名其他角色',
                    position: 'h',
                    filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) =>
                        target !== source && source.inRange(target),
                    ai1: (card) => 6 - get.value(card), // 弃估值最低的【杀】
                    ai2: (target) => {
                        if (get.attitude(player, target) >= 0) return -1; // 只打敌方（全负=整体取消）
                        const hand = target.countCards('h');
                        let v = rounds; // 每轮≈1点伤害或1张牌损失
                        if (!hand) v += 1.5 * rounds; // 空手：弃不出牌必吃伤害
                        else if (hand <= 2) v += 0.8;
                        if (target.hp <= rounds) v += 1.5; // 击杀窗口
                        return v;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            // event=技能事件；cost 所选目标在技能事件 event.targets（标准约定）
            const target = event.targets[0];
            // 源 L5903-5905：本回合发动过必杀 → 循环 3 次（每次独立判定/弃牌/受伤）
            const n = player.countMark('bts_mk_skill-clear') > 0 ? 3 : 1;
            for (let i = 0; i < n; i++) {
                // 上一轮伤害可能已击倒目标：跨玩家操作前门控（死者不再弃牌/受伤）。
                if (!target.isAlive()) break;
                const judge = await player.judge().forResult(); // 源 L5602-5607：判定
                // 判定「无结果」契约：施法者死亡/离场除名/被移除时事件被引擎拦截（ContentCompilerBase.isPrevented）
                // → undefined = 判定未发生，终止后续轮次。
                if (!judge) return;
                const type = get.type(judge.card);
                // 源 L5916：askForCard(target, "Basic|Trick|.|.|hand") —— 目标仅能从手牌弃置
                const result = await target
                    .chooseToDiscard(
                        '山倾：弃置一张非' + get.translation(type) + '手牌，否则受到1点伤害',
                        'h',
                        (card) => get.type(card) !== type,
                    )
                    .forResult();
                if (!result.bool) await target.damage(player, 1, 'nocard');
            }
        },
        // AI 口径：result 供跨技能估值——判定失败每轮1点伤害、可击杀加权；发动决策在 cost 内联 AI
        ai: {
            result: {
                target: (player, target) => (target.hp <= 1 ? -2.5 : -1),
            },
        },
    },
};

export const translate = {
    bts_ch_sushang: '素裳',
    bts_sk_zhuye: '太虚形蕴 • 烛夜',
    bts_sk_zhuye_ab: '烛夜',
    bts_sk_zhuye_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}，对攻击范围内一名其他角色造成1点伤害，然后执行一个额外回合。`,
    bts_sk_ruoshui: '若水',
    bts_sk_ruoshui_info: '锁定技，当攻击范围内的角色失去最后一张手牌后，或当你使用【杀】指定一个无手牌的目标后，你摸一张牌。',
    bts_sk_shanqing: '山倾',
    bts_sk_shanqing_info: `出牌阶段结束时，你可以弃置一张【杀】并选择攻击范围内一名其他角色，判定后其弃置一张类别不同的牌，否则受到1点伤害（若你本回合发动过${get.poptip('bts_glossary_ultimate_faq')}，则改为判定三次）。`,

    '$bts_sk_zhuye1': "吃我一招，太虚形蕴！",
    '$bts_sk_zhuye2': "凤凰，显形！",
    '$bts_sk_ruoshui1': "再不让开，就要挨揍啦",
    '$bts_sk_ruoshui2': "嗯哼，马上就让你知道我的厉害",
    '$bts_sk_shanqing1': "这你躲不了啦",
    '$bts_sk_shanqing2': "小贼，哪里跑！",
    '~bts_ch_sushang': "这下…玩脱了……",
};

export const simpleTranslate = {
    bts_sk_zhuye_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}，对攻击范围内1名其他角色造成1点伤害，然后执行一个额外回合`,
    bts_sk_ruoshui_info: '锁；攻击范围内的其他角色失去最后一张手牌后，或你使用杀指定无手牌的目标后，你+1牌',
    bts_sk_shanqing_info: `出牌阶段结束时，可-1杀并选择攻击范围内1名其他角色，判定后其弃1张类别不同的手牌，否则受到1点伤害（本回合你发动过${get.poptip('bts_glossary_ultimate_faq')}则改为判定3次）`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
