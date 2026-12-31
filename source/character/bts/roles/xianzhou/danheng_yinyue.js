// 丹恒·饮月（源 animal.lua L6883-6984，V2.2 重做亢心）—— 濯世、龙力与亢心。
// 技能：濯世（终结技·摸牌+星启额外回合）、龙力（弃至多3张非装备牌多目标致命决斗）、亢心（获得诅咒摸牌）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '虚数·毁灭·苍龙尊裔'; // 属性·命途
export const intro =
    `${B('丹恒·饮月')}　${get.poptip('bts_sk_longli')}能把一至三张非装备牌换成【决斗】，两张起可打三人。每弃一张非【杀】就给自己一层${get.poptip('bts_curse')}。发动后出牌阶段结束，先做好别的事。` +
    `<br><b>主公</b>　${get.poptip('bts_glossary_xingqi_faq')}开${get.poptip('bts_sk_zhuoshi')}能摸三张再动一回合，先补足手牌。` +
    `<br><b>忠臣</b>　反贼手牌少时，挑手里缺【杀】的几人一起决斗。` +
    `<br><b>反贼</b>　只打主公用一张就够，剩下的【杀】留着应战。` +
    `<br><b>内奸</b>　等对手交过【杀】再发动，尽量少背${get.poptip('bts_curse')}。` +
    `<br><b>克制</b>　他攒了很多牌就留【杀】防决斗，${get.poptip('bts_curse')}还在时抓紧反击。`;

export const character = {
    bts_ch_danheng_yinyue: {
        sex: 'male',
        group: 'xianzhou',
        hp: 4,
        skills: ['bts_sk_zhuoshi', 'bts_sk_longli', 'bts_sk_kangxin'],
    },
};

export const skill = {
    // ── 终结技·濯世（源 st_zhuoshi = SkillCard + ZeroCardViewAsSkill，L6522-6545）──
    // 出牌阶段，失5怒气并摸三张牌；若你为星启，执行一个额外回合。
    bts_sk_zhuoshi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '摸两张，星启摸三张并获额外回合', tags: ['过牌', '自获回合', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L6543）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zhuoshi');
            lib.bts.api.loseAngry(player, 5); // 源 L6526：LoseAngry(player, 5)
            // 源 L6530-6532：摸两张；星启多摸一张（=3）。源 drawCards(3) 恒摸3 的 n=2/3 为死变量
            //（L6531 赋值未用），按源描述「摸两张、星启多摸一张」实现（历史裁定）
            await player.draw(player, lib.bts.api.god(player) ? 3 : 2);
            // 源 L6528-6531：星启时 addPlayerMark "extra_turn" —— 额外回合
            if (lib.bts.api.god(player)) lib.bts.api.extraTurn(player, 'bts_extra_turn');
        },
        ai: {
            // AI 口径：怒气≥5（filter 同门）；星启=摸3+额外回合（质变，对齐源 AI 估值9），
            // 常态=5怒换2摸（源 animal.lua L6522-6545）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zhuoshi')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1;
                return lib.bts.api.god(player) ? 9 : 6;
            },
            result: {
                // 施动方：星启摸3+额外回合≈4；常态摸2
                player: (player) => (lib.bts.api.god(player) ? 4 : 2),
            },
        },
    },

    // ── 主动技·龙力（源 st_longli = ViewAsSkill n=3 + SkillCard，L6547-6612）──
    // 出牌阶段，弃置至多三张非装备牌，视为对至多等量其他角色使用致命【决斗】；
    // 弃牌后结束出牌阶段，每张非【杀】令你附加1层诅咒，然后结算【决斗】。
    bts_sk_longli: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃一至三张非装备杀，两张起可多选', cost: '弃非装备牌并结束阶段',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '结束出牌阶段并视为决斗，不因龙力获得诅咒', tags: ['结束出牌', '弃杀', '出牌弃杀', '视为伤害锦囊'],
            },
            {
                timing: '出牌阶段', condition: '弃一至三张非装备牌且含非杀，两张起可多选', cost: '弃非装备牌并结束阶段',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '结束出牌阶段并视为决斗，每张非杀使自己获一层诅咒', tags: ['结束出牌', '视为伤害锦囊', '自加诅咒'],
            },
        ],
        bts_nature_player: true,
        enable: 'phaseUse',
        usable: 1, // 源 enabled_at_play（L6610）：not hasUsed("#st_longli")
        filterCard(card) {
            // 源 view_filter（L6596）：非装备牌
            return get.type(card) !== 'equip';
        },
        position: 'he',
        selectCard: [1, 3], // 源 n=3（L6594）
        complexCard: true,
        filterTarget(card, player, target) {
            // 源 Card filter（L6563）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget(card, player) {
            // 源 L6562：subcardsLength>=2 → n=3，否则 n=1（目标数随弃牌数；定夺按原版）
            const count = ui?.selected?.cards?.length || 1;
            return [1, count >= 2 ? 3 : 1];
        },
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_longli');
            const cards = event.cards || [],
                targets = (event.targets || []).slice(0, cards.length >= 2 ? 3 : 1);
            if (!cards.length || !targets.length) return;
            lib.bts.api.endPlayPhase(player); // 源 L6566：Global_PlayPhaseTerminated
            // 源 L6575-6577 + L6586-6588：非【杀】牌数量 → AddCurse(player, n)
            const nonSlash = cards.filter((card) => get.name(card) !== 'sha').length;
            if (nonSlash) lib.bts.api.addCurse(player, nonSlash);
            // 源 L6570-6571 + L6585：决斗 reason 含 "_fatal"（≥2张牌追加 "_light"）
            for (const target of targets) {
                const use = player.useCard(
                    {
                        name: 'juedou',
                        isCard: true,
                        storage: { bts_sk_longli: true },
                    },
                    target,
                );
                use.reason =
                    'bts_sk_longli_fatal' + (cards.length >= 2 ? '_light' : '');
                await use;
            }
        },
        ai: {
            // AI 口径：有敌方目标且手牌有牌可弃才出手；弃牌即结束出牌阶段——按「收官攻击」估值，
            // 手牌【杀】多（决斗弹药足）与敌方软目标（手牌少易输决斗）上调（源 animal.lua L6547-6612）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_longli')) return -1;
                if (
                    !player
                        .getCards('he')
                        .some((card) => get.type(card) !== 'equip')
                )
                    return -1; // 无牌可弃：不可用
                if (
                    !lib.bts.aiHelpers.hasEnemy(player)
                )
                    return -1; // 无敌对目标：不拿友军决斗
                const ammo = player.countCards('h', 'sha');
                const soft = game.countPlayer(
                    (target) =>
                        target.isAlive() &&
                        target !== player &&
                        get.attitude(player, target) < 0 &&
                        target.countCards('h') <= 1,
                );
                let value = 5 + Math.min(2, ammo); // 基础1牌换1名敌方的致命【决斗】；弹药足则稳
                if (soft) value += 1; // 软目标：决斗大概率打赢
                return Math.min(8, value);
            },
            result: {
                // 受动方（敌方）：致命【决斗】约1~2点伤害；手牌≤1几乎必输决斗
                target: (player, target) =>
                    target.countCards('h') <= 1 ? -2 : -1,
            },
        },
    },

    // ── 锁定技·亢心（源 st_kangxin = TriggerSkill Compulsory MarkChanged，L6972-6984）──
    // V2.2 由旧的「方片当红桃【杀】」整体重做为：当你移除诅咒后，摸等同于移除层数的牌。
    //（历史裁定：按源翻译「移除诅咒」实现，而非代码的 mark.gain>0 附加语义。）
    bts_sk_kangxin: {
        bts_profile: [
            {
                timing: '诅咒移除后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '按移除层数摸牌', tags: ['过牌', '需要解咒'],
            },
        ],
        trigger: { player: 'removeMark' },
        forced: true,
        filter(event) {
            // 源 L6978：mark 名含 @curse，移除时（removeMark num=移除量）触发
            return event.markName === 'bts_curse' && event.num > 0;
        },
        async content(event, trigger, player) {
            // 源 L6979-6980：drawCards(mark.gain)（摸等同于本次移除的诅咒层数）。
            // trigger=派发的 removeMark 事件（含 num/markName）；技能事件 event 无 num
            await player.draw(player, trigger.num);
        },
    },
};

export const translate = {
    bts_ch_danheng_yinyue: '丹恒·饮月',
    bts_sk_zhuoshi: '苍龙傲睨，劫水濯世',
    bts_sk_zhuoshi_ab: '濯世',
    bts_sk_zhuoshi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并摸两张牌；若你为${get.poptip('bts_glossary_xingqi_faq')}，改为摸三张牌并执行一个额外回合。`,
    bts_sk_longli: '龙力',
    bts_sk_longli_info: `出牌阶段限一次，你可以弃置一至三张非装备牌，视为对至多一名其他角色使用${get.poptip('bts_glossary_bless_fatal_faq')}【决斗】；若弃置两张及以上，改为对至多三名其他角色使用${get.poptip('bts_glossary_bless_fatal_faq')}虚数属性【决斗】。`
        + `弃牌后结束出牌阶段，每张非【杀】令你附加1层诅咒，然后结算【决斗】。`,
    bts_sk_kangxin: '亢心',
    bts_sk_kangxin_info: '锁定技，当你移除诅咒后，摸等同于移除层数的牌。',

    '$bts_sk_zhuoshi1': "潜鳞，已现",
    '$bts_sk_zhuoshi2': "洞天隐月，苍龙濯世！",
    '$bts_sk_longli1': "天洪奔涌…",
    '$bts_sk_longli2': "霄龙现影，破！",
    '$bts_sk_longli3': "神蛟腾云，起！",
    '$bts_sk_kangxin1': "云吟御水",
    '$bts_sk_kangxin2': "破绽百出",

    '~bts_ch_danheng_yinyue': "不该是…现在。",
};

export const simpleTranslate = {
    bts_sk_zhuoshi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}并+2牌；若你处于${get.poptip('bts_glossary_xingqi_faq')}，改为+3牌并执行一个额外回合`,
    bts_sk_longli_info: `出牌阶段限一次，弃置1至3张非装备牌，视为对1名其他角色使用${get.poptip('bts_glossary_bless_fatal_faq')}决斗；若弃置2张及以上，改为对1至3名其他角色使用虚数属性${get.poptip('bts_glossary_bless_fatal_faq')}决斗；先弃牌并结束出牌阶段，每弃置1张非杀你+1层诅咒，再依次结算决斗`,
    bts_sk_kangxin_info: `锁；当你移除诅咒后，+X牌（X为本次移除的诅咒层数）`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
