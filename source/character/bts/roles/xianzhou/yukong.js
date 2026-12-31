// 驭空（源 animal.lua L5784-5859）—— 贯云、天阙与七札。
// 技能：贯云（终结技·伤害+星启时分发致命/暴击祝福）、天阙（准备阶段弃杀+星启祝福）、七札（回合结束+赐福祝福）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '虚数·同谐·天舶司司舵'; // 属性·命途
export const intro =
    `${B('驭空')}　准备阶段弃【杀】用${get.poptip('bts_sk_tianque')}取得${get.poptip('bts_glossary_xingqi_faq')}，再花三点${get.poptip('bts_glossary_nuqi_faq')}发动${get.poptip('bts_sk_guanyun')}。除了直接打一点伤害，还能给自己和同伴${get.poptip('bts_glossary_bless_fatal_faq')}、${get.poptip('bts_glossary_bless_critical_faq')}两种${get.poptip('bts_glossary_bless_faq')}。` +
    `<br><b>主公</b>　自己已有${get.poptip('bts_glossary_xingqi_faq')}时可以省下这张【杀】。` +
    `<br><b>忠臣</b>　把${get.poptip('bts_glossary_bless_faq')}给主公和下一位能出手的忠臣。` +
    `<br><b>反贼</b>　先点主公，再让拿到${get.poptip('bts_glossary_bless_faq')}的同伴接着打。` +
    `<br><b>内奸</b>　给自己留一张进攻牌，${get.poptip('bts_sk_guanyun')}之后马上接上。` +
    `<br><b>克制</b>　她还没${get.poptip('bts_glossary_xingqi_faq')}时先拆【杀】，有${get.poptip('bts_glossary_bless_faq')}的同伴也要提防。`;

export const character = {
    bts_ch_yukong: {
        sex: 'female',
        group: 'xianzhou',
        hp: 3,
        skills: ['bts_sk_guanyun', 'bts_sk_tianque', 'bts_sk_qizha'],
    },
};

export const skill = {
    // ── 终结技·贯云（源 st_guanyun = SkillCard + ZeroCardViewAsSkill + buff 子技，L5785-5835）──
    // 出牌阶段，失3怒气，对一名其他角色造成1点伤害；若你为星启，你与任意名其他角色各附加1层致命和暴击祝福。
    bts_sk_guanyun: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒', cost: '3怒',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '造成伤害，星启给自己和他人致命与暴击', tags: ['直接伤害', '赠祝福', '赠致命', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        // audit-choosetarget: skip  —— 星启分支的致命/暴击祝福分配是次级 0..many（依赖本分支是否星启），无法上提；0下限为合法「不分发」
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5832）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L5815）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_guanyun');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 3); // 源 L5818：LoseAngry(player, 3)
            const damage = target.damage(player, 1, 'nocard'); // 源 L5819：room:damage（DamageStruct(max_guanyun)）
            damage.reason = 'bts_sk_guanyun'; // 供星启必杀+1（isUltimateReason）识别
            await damage;
            // 源 L5820-5821：星启时 askForUseCard("@@st_guanyun_buff!") 选任意名角色
            if (!lib.bts.api.god(player)) return;
            const result = await player
                .chooseTarget(
                    '贯云：你自身+2致命+2暴击祝福，并选择任意名其他角色各获得2层致命与暴击祝福',
                    [0, Infinity],
                    (card, source, target) => target !== source,
                )
                // AI 口径：祝福只给友方（源 AI @@max_guanyun_buff 全选 friends_noself，
                // StarRail-ai L2442-2448）；非友方不给分=不选
                .set('ai', (target) => {
                    const att = get.attitude(player, target);
                    return att > 0 ? att + 1 : 0;
                })
                .forResult();
            // 源 L5794-5799：自己与所选角色各+1暴击、+1致命祝福
            // 平衡改动（D-031）：出牌阶段叠1层会被当回合结束阶段自然衰减抹掉 → 改2层（源为1）。
            await lib.bts.api.addBless(player, 'critical', 2, player);
            await lib.bts.api.addBless(player, 'fatal', 2, player);
            for (const target of result.targets || []) {
                await lib.bts.api.addBless(target, 'critical', 2, player);
                await lib.bts.api.addBless(target, 'fatal', 2, player);
            }
        },
        ai: {
            // AI 口径：非星启仅1点伤害降档；星启时伤害+1（必杀增幅）且自身+2暴击+2致命、
            // 友方各+2（源 AI max_guanyun：星启且友方>0 时接，StarRail-ai L2428-2448）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_guanyun'))
                    return -1;
                if (
                    !lib.bts.aiHelpers.hasEnemy(player)
                )
                    return -1; // 无敌不发动
                if (!lib.bts.api.god(player)) return 4; // 非星启：1伤对3怒，低优先
                let val = 7; // 星启：自身+2暴击+2致命（暴击回怒）
                const friends = game.countPlayer(
                    (t) =>
                        t.isAlive() &&
                        t !== player &&
                        get.attitude(player, t) > 0,
                );
                if (friends >= 2) val += 2;
                else if (friends >= 1) val += 1;
                return Math.min(9, val);
            },
            result: {
                // 星启时自身+2暴击+2致命（≈2.5）；伤害目标1.5（星启必杀+1则更重）
                player: (player) => (lib.bts.api.god(player) ? 2.5 : 0),
                target: (player) => (lib.bts.api.god(player) ? -3 : -1.5),
            },
        },
    },

    // ── 触发技·天阙（源 st_tianque = TriggerSkill EventPhaseStart Start，L5837-5846）──
    // 准备阶段开始时，可弃置一张【杀】，获得1层星启祝福。
    bts_sk_tianque: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '弃杀', cost: '弃杀',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '获得一层星启', tags: ['弃杀'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            // 源 L5841：准备阶段且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L5841：askForCard(player, "Slash") —— 仅选择要弃置的【杀】（弃置移到 content）。
            // 发动 AI 在本内联选择（cost 型触发技引擎不询顶层 check）：未星启且怒气≥3 才换星启
            //（源 AI @st_tianque：GetAngry 3 且 not God，星启用于贯云循环，StarRail-ai L2450-2455）。
            event.result = await player
                .chooseCard(
                    'h',
                    (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    '天阙：是否弃置一张【杀】获得星启祝福？',
                    (card) => {
                        if (!card || typeof card !== 'object') return -1; // 技能按钮候选（非牌）不选
                        if (lib.bts.api.god(player)) return -1; // 已星启不再叠加
                        if (!lib.bts.api.getAngry(player, 3)) return -1; // 攒不满大招不急于转星启
                        return 6 - get.value(card);
                    },
                )
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            // 源 L5843：AddBless(player, "@bless_god")
            await lib.bts.api.addBless(player, 'god', 1, player);
        },
        ai: { result: { player: 1 } },
    },

    // ── 锁定技·七札（源 st_qizha = TriggerSkill Compulsory EventPhaseStart NotActive，L5848-5858）──
    // 回合结束时，你附加1层赐福祝福。
    bts_sk_qizha: {
        bts_profile: [
            {
                timing: '回合结束时', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '获赐福', tags: ['自身祝福', '回合末自获祝福'],
            },
        ],
        trigger: { player: 'phaseAfter' },
        forced: true,
        async content(event, trigger, player) {
            // 源 L5855：AddBless(player, "@bless_cifu")
            await lib.bts.api.addBless(player, 'cifu', 1, player);
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_yukong_skin1': '皮肤1',
    'bts_ch_yukong_skin2': '皮肤2',
    bts_ch_yukong: '驭空',
    bts_sk_guanyun: '贯云饮羽',
    bts_sk_guanyun_ab: '贯云',
    bts_sk_guanyun_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}，对一名其他角色造成1点伤害；`
        + `若你为${get.poptip('bts_glossary_xingqi_faq')}，你与任意名其他角色各附加2层${get.poptip('bts_glossary_bless_fatal_faq')}和${get.poptip('bts_glossary_bless_critical_faq')}。`,
    bts_sk_tianque: '天阙',
    bts_sk_tianque_info: `准备阶段开始时，你可以弃置一张【杀】，获得1层${get.poptip('bts_glossary_bless_god_faq')}。`,
    bts_sk_qizha: '七札',
    bts_sk_qizha_info: `锁定技，回合结束时，你附加1层${get.poptip('bts_glossary_bless_cifu_faq')}。`,

    '$bts_sk_guanyun1': "风起，云鸢就位",
    '$bts_sk_guanyun2': "只此，一箭！",
    '$bts_sk_tianque1': "势如疾风！",
    '$bts_sk_tianque2': "气冲云霄！",
    '$bts_sk_qizha1': "疾走先得",
    '$bts_sk_qizha2': "看好了",
    '~bts_ch_yukong': "我无颜面对……",
};

export const simpleTranslate = {
    bts_sk_guanyun_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-3${get.poptip('bts_glossary_nuqi_faq')}，对1名其他角色造成1点伤害；若你为${get.poptip('bts_glossary_xingqi_faq')}，你可再选任意名其他角色（可不选），你与所选角色各+2层${get.poptip('bts_glossary_bless_fatal_faq')}和${get.poptip('bts_glossary_bless_critical_faq')}`,
    bts_sk_tianque_info: `准备阶段开始时，可-1杀，+1层${get.poptip('bts_glossary_bless_god_faq')}`,
    bts_sk_qizha_info: `锁；回合结束时+1${get.poptip('bts_glossary_bless_cifu_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
