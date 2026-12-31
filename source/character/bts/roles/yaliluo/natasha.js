// 娜塔莎（源 animal.lua L3433-3500）—— 新生终结技群体回复、生机锁定强化回复、救护弃杀给治愈。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'yaliluo';
export const title = '物理·丰饶·地火首领'; // 属性·命途
export const intro =
    `${B('娜塔莎')}　有人受伤后，弃【杀】发动${get.poptip('bts_sk_jiuhu')}就能给治愈。攒到三点${get.poptip('bts_glossary_nuqi_faq')}，用${get.poptip('bts_sk_xinsheng')}给自己和队友回血。体力只剩一点的人还能多回一点。进攻靠锦囊，手里的【杀】常要留给救人。` +
    `<br><b>主公</b>　留一个能一起开${get.poptip('bts_sk_xinsheng')}的伤员。` +
    `<br><b>忠臣</b>　主公挨打就给治愈，轮到自己再补血。` +
    `<br><b>反贼</b>　优先保住能连续打主公的人。` +
    `<br><b>内奸</b>　单挑前先补满自己，免得开${get.poptip('bts_sk_xinsheng')}也给主公回血。` +
    `<br><b>克制</b>　先拆她的【杀】，尽量别让伤员撑到她的出牌阶段。`;

export const character = {
    bts_ch_natasha: {
        sex: 'female',
        group: 'yaliluo',
        hp: 3,
        skills: ['bts_sk_xinsheng', 'bts_sk_shengji', 'bts_sk_jiuhu'],
    },
};

export const skill = {
    // ── 终结技·新生（源 st_xinsheng = SkillCard + ZeroCardViewAsSkill，L3434-3461）──
    // 出牌阶段，失3怒气并选择至少一名其他角色，你与这些角色各回复1点体力；
    // 若你为星启，这些角色各附加1层治愈祝福。
    bts_sk_xinsheng: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3 怒', cost: '3怒',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '自己和所选其他角色回复体力', tags: ['回复队友', '终结技', '怒气终结技', '自疗'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L3459）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L3437）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_xinsheng');
            lib.bts.api.loseAngry(player, 3); // 源 L3440：LoseAngry(player, 3)
            // 源 L3441：room:recover(player) —— 自己回复1点
            await player.recover(player, 1);
            // 源 L3442-3444：目标各回复1点
            for (const target of event.targets || []) await target.recover(player, 1);
            // 源 L3445-3449：星启时目标各附加1层治愈祝福
            // 平衡改动（D-031）：出牌阶段叠1层会被当回合结束阶段自然衰减抹掉 → 改2层（源为1）。
            if (lib.bts.api.god(player)) {
                for (const target of event.targets || [])
                    await lib.bts.api.addBless(target, 'zhiyu', 2, player);
            }
        },
        ai: {
            // AI 口径：怒气≥3 且有可救治的受伤友方（或星启时给友方预铺治愈）才发动；收益=自身回复1（受伤时）
            // +各目标回复1+星启附加2层治愈（准备阶段各回1）；无友方受益则留怒
            //（源 animal.lua L3434-3461；治愈见 rules/globalBuffs.js bts_bless_zhiyu，层数平衡改动见本技能 content）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_xinsheng')) return -1;
                if (!lib.bts.api.getAngry(player, 3)) return -1;
                const god = lib.bts.api.god(player);
                let friendValue = 0;
                let woundedFriend = false;
                for (const target of game.players) {
                    if (target === player || !target.isAlive()) continue;
                    if (get.attitude(player, target) <= 0) continue; // 只救友方
                    if (target.isDamaged()) {
                        friendValue += 1.5; // 回复1点
                        woundedFriend = true;
                    }
                    if (god) friendValue += 1; // 2层治愈≈后续回2点（折1）
                }
                if (!woundedFriend && !(god && friendValue > 0))
                    return -1; // 无友方受益：3怒气只换自回1点不值
                const selfHeal = player.isDamaged() ? 1.5 : 0; // 自身回复1点（满血无效）
                const value = friendValue + selfHeal;
                if (value >= 6) return 8;
                if (value >= 4) return 6;
                if (value >= 2) return 4;
                return 2;
            },
            result: {
                // 施动方：自身回复1点（仅受伤时有效）
                player: (player) => (player.isDamaged() ? 1.5 : 0),
                // 受动方：回复1点+星启的2层治愈（后续准备阶段回复）；友方为正，敌方由态度加权否决
                target: (player, target) => {
                    let value = target.isDamaged() ? 1.5 : 0;
                    if (lib.bts.api.god(player)) value += target.isDamaged() ? 1 : 0.8;
                    return value;
                },
            },
        },
    },

    // ── 锁定技·生机（源 st_shengji = TriggerSkill Compulsory PreHpRecover，L3463-3479）──
    // 当你令一名体力值不大于1的角色回复体力时，其回复量+1。
    bts_sk_shengji: {
        bts_profile: [
            {
                timing: '令角色回复体力时', condition: '目标体力不大于一', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '回复量加一', tags: ['增疗'],
            },
        ],
        bts_zhiyu_bonus: true,
        trigger: { source: 'recoverBegin' },
        forced: true,
        filter(event, player) {
            // 源 L3469：目标体力≤1
            return event.player.hp <= 1 && event.num > 0;
        },
        async content(event, trigger, player) {
            // 源 L3472：recover.recover + 1
            trigger.num += 1;
        },
    },

    // ── 触发技·救护（源 st_jiuhu = TriggerSkill Damaged，L3481-3499）──
    // 当一名角色受到伤害后，你可以弃置一张【杀】，令其附加1层治愈祝福。
    bts_sk_jiuhu: {
        bts_profile: [
            {
                timing: '角色受伤后', condition: '弃杀', cost: '弃杀',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '给其治愈祝福', tags: ['弃杀', '赠祝福'],
            },
        ],
        trigger: { global: 'damageEnd' },
        logTarget: 'player',
        filter(event, player) {
            // 源 L3629-3648：findPlayersBySkillName 含受伤者本人，无自指排除
            //（源描述 L12931「当一名角色受到伤害后」，无「其他」）
            return (
                event.player &&
                event.num > 0 &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player))
            );
        },
        async cost(event, trigger, player) {
            // 源 L3489：askForCard(p, "Slash")
            const result = await player
                .chooseBool(
                    '救护：是否弃置一张【杀】令' +
                        get.translation(trigger.player) +
                        '附加1层治愈祝福？',
                )
                // AI 口径：仅救治友方（含自己）——治愈祝福准备阶段回1点（源 L3481-3499）
                .set('ai', () => {
                    const target = trigger.player;
                    if (!target || !target.isAlive()) return false;
                    return get.attitude(player, target) > 0;
                })
                .forResult();
            if (!result.bool) {
                event.result = { bool: false };
                return;
            }
            const cards = await player
                .chooseCard(
                    'h',
                    (card) => lib.bts.api.canDiscardSha(card, player),
                    '弃置一张【杀】',
                )
                // AI 口径：候选已过滤为【杀】，弃价值最低者
                .set('ai', (card) => {
                    if (!card || typeof card !== 'object') return -1; // 技能按钮候选（非牌）不选
                    return -get.value(card);
                })
                .forResult();
            if (!cards.bool) {
                event.result = { bool: false };
                return;
            }
            event.result = { bool: true };
            event.result.cards = cards.cards; // 弃牌留待 content 结算
        },
        async content(event, trigger, player) {
            // trigger=触发事件（damageEnd）；trigger.player = 受伤者
            if (event.cards) await player.discard(event.cards); // cost 的弃牌移入结算
            await lib.bts.api.addBless(trigger.player, 'zhiyu', 1, player); // 源 L3492：AddBless(player=受伤者, "@bless_zhiyu", 1, p)
        },
        ai: {
            // 供跨技能估值查询（发动决策在 cost 内联 ai）：目标+1层治愈（准备阶段回1点）
            result: {
                target: (player, target) => (target.isDamaged() ? 1 : 0.5),
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_natasha_skin1': '皮肤1',
    bts_ch_natasha: '娜塔莎',
    bts_sk_xinsheng: '新生之礼',
    bts_sk_xinsheng_ab: '新生',
    bts_sk_xinsheng_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `你与这些角色各回复1点体力，若你为${get.poptip('bts_glossary_xingqi_faq')}，这些角色各附加2层${get.poptip('bts_glossary_bless_zhiyu_faq')}。`,
    bts_sk_shengji: '生机',
    bts_sk_shengji_info: '锁定技，当你令一名体力值不大于1的角色回复体力时，其回复量+1。',
    bts_sk_jiuhu: '救护',
    bts_sk_jiuhu_info: `当一名角色受到伤害后，你可以弃置一张【杀】，令其附加1层${get.poptip('bts_glossary_bless_zhiyu_faq')}。`,

    '$bts_sk_xinsheng1': "看来是赶上了",
    '$bts_sk_xinsheng2': "一点心意而已，不必在意",
    '$bts_sk_shengji1': "发现你了",
    '$bts_sk_shengji2': "你病得很重",
    '$bts_sk_jiuhu1': "吃药咯",
    '$bts_sk_jiuhu2': "不疼了吧",
    '~bts_ch_natasha': "我可是…医生啊……",
};

export const simpleTranslate = {
    bts_sk_xinsheng_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}与至少1名其他角色各+1体力（${get.poptip('bts_glossary_xingqi_faq')}则目标各+2${get.poptip('bts_glossary_bless_zhiyu_faq')}）`,
    bts_sk_shengji_info: '锁；你令体力≤1的角色回复体力时，回复量+1',
    bts_sk_jiuhu_info: `角色受伤后，-1杀令其+1${get.poptip('bts_glossary_bless_zhiyu_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
