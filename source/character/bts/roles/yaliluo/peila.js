// 佩拉（源 animal.lua L3649-3721）—— 压制终结技诅咒、采集锁定回怒、秘策弃杀移除祝福护盾。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'yaliluo';
export const title = '冰·虚无·完全剖析'; // 属性·命途
export const intro =
    `${B('佩拉')}　对手回合结束时可弃【杀】用${get.poptip('bts_sk_mice')}拆${get.poptip('bts_glossary_bless_faq')}或${get.poptip('bts_glossary_hudun_faq')}。三点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_yazhi')}挂${get.poptip('bts_curse')}，接着出【杀】，点中有异常或${get.poptip('bts_curse')}的人就能回怒，打中还能多扣血。` +
    `<br><b>主公</b>　优先拆掉反贼用来加伤的${get.poptip('bts_glossary_bless_faq')}。` +
    `<br><b>忠臣</b>　主公要动手前，先替他破盾。` +
    `<br><b>反贼</b>　把${get.poptip('bts_curse')}挂给主公，趁他还没补盾就打。` +
    `<br><b>内奸</b>　只剩一张【杀】时，算算拆盾和回怒哪个更急。` +
    `<br><b>克制</b>　在她没来得及拆${get.poptip('bts_glossary_bless_faq')}前就把效果用掉。`;

export const character = {
    bts_ch_peila: {
        sex: 'female',
        group: 'yaliluo',
        hp: 3,
        skills: ['bts_sk_yazhi', 'bts_sk_caiji', 'bts_sk_mice'],
    },
};

export const skill = {
    // ── 终结技·压制（源 st_yazhi = SkillCard + ZeroCardViewAsSkill，L3502-3523）──
    // 出牌阶段，失3怒气并选择至少一名其他角色，这些角色各附加1层诅咒。
    bts_sk_yazhi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3 怒', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给至少一名其他角色附加诅咒', tags: ['施加诅咒', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L3521）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L3505）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_yazhi');
            lib.bts.api.loseAngry(player, 3); // 源 L3508：LoseAngry(player, 3)
            // 源 L3509-3511：AddACurse(p, player)
            for (const target of event.targets || [])
                lib.bts.api.addCurse(target, 1, player);
        },
        ai: {
            // AI 口径：怒气≥3 且有敌方（诅咒挂敌方）时发动；每个目标+1层诅咒（下次受伤+1≈1.2）；
            // 无敌人不空放。自身无直接收益，仅计采集联动（对诅咒目标用杀回怒，见本文件 bts_sk_caiji）
            //（源 animal.lua L3502-3523；诅咒见 rules/globalBuffs.js bts_curse）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_yazhi')) return -1;
                if (!lib.bts.api.getAngry(player, 3)) return -1;
                let best = 0;
                for (const target of game.players) {
                    if (!target.isAlive() || target === player) continue;
                    if (get.attitude(player, target) >= 0) continue;
                    let v = 1.2; // 诅咒+1：下次受伤伤害+1（层数全部消耗）
                    if (target.hp <= 2) v += 0.4; // 残血：加伤更易兑现为濒死
                    if (lib.bts.api.getCurse(target) > 0) v -= 0.2; // 已有诅咒：叠加收益递减
                    best = Math.max(best, v);
                }
                if (!best) return -1;
                return best >= 1.6 ? 6 : best >= 1.2 ? 5 : 3;
            },
            result: {
                // 施动方：无直接收益；对诅咒目标用杀回怒（采集）略计
                player: 0.5,
                // 受动方：+1层诅咒（下次受伤+1）；残血目标加伤威胁更大
                target: (player, target) => (target.hp <= 2 ? -1.6 : -1.2),
            },
        },
    },

    // ── 锁定技·采集（源 st_caiji = TriggerSkill Compulsory TargetSpecified，L3680-3695）──
    // 当你使用【杀】指定处于异常或拥有诅咒的目标后，你回复1点怒气。
    bts_sk_caiji: {
        bts_profile: [
            {
                timing: '杀指定目标后', condition: '对方有异常或诅咒', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '回复一点怒气', tags: ['需要异常', '需要诅咒', '用杀受益'],
            },
        ],
        trigger: { player: 'useCard' },
        forced: true,
        filter(event, player) {
            // 源 L3686：使用【杀】指定目标含异常或诅咒者
            return (
                event.card?.name === 'sha' &&
                event.targets?.length &&
                event.targets.some(
                    (target) =>
                        lib.bts.api.getAbnor(target) || lib.bts.api.getCurse(target),
                )
            );
        },
        async content(event, trigger, player) {
            // 源 L3687-3691：逐目标判定，每个异常/诅咒目标各 AddAngry(player)
            const n = (trigger.targets || []).filter(
                (t) => lib.bts.api.getAbnor(t) || lib.bts.api.getCurse(t),
            ).length;
            if (n) lib.bts.api.addAngry(player, n);
        },
    },

    // ── 触发技·秘策（源 st_mice = TriggerSkill EventPhaseStart NotActive，L3697-3720）──
    // 当一名其他角色的回合结束后，若其拥有祝福或护盾，你可以弃置一张【杀】，移除其1层祝福或护盾。
    bts_sk_mice: {
        bts_profile: [
            {
                timing: '他人回合结束后', condition: '其有祝福或护盾，弃杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '移除一层祝福或护盾', tags: ['弃杀', '移除护盾'],
            },
        ],
        trigger: { global: 'phaseAfter' },
        logTarget: 'player',
        filter(event, player) {
            // 源 L3704-3709：其他角色回合结束且拥有祝福/护盾，且手牌有【杀】可弃
            return (
                event.player !== player &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                Object.keys(event.player.storage || {}).some(
                    (key) =>
                        (key.startsWith('bts_bless_') || key === 'bts_shield') &&
                        event.player.countMark(key) > 0,
                )
            );
        },
        async cost(event, trigger, player) {
            // 源 L3555：askForCard(p, "Slash")
            const result = await player
                .chooseBool(
                    '秘策：是否弃置一张【杀】移除' +
                    get.translation(trigger.player) +
                    '的1层祝福/护盾？',
                )
                // AI 口径：仅移除敌方祝福/护盾（敌方持有的任何层均于我有利，源 L3697-3720）
                .set('ai', () => {
                    const target = trigger.player;
                    if (!target || !target.isAlive()) return false;
                    return get.attitude(player, target) < 0;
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
            // trigger=触发事件（phaseAfter）；trigger.player = 回合结束的角色
            if (event.cards) await player.discard(event.cards); // cost 的弃牌移入结算
            const target = trigger.player;
            // 源 L607-628 RemoveBlessOrShield：收集祝福/护盾，由本角色 askForChoice 选移除哪种
            const buffs = Object.keys(target.storage || {}).filter(
                (key) =>
                    (key.startsWith('bts_bless_') || key === 'bts_shield') &&
                    target.countMark(key) > 0,
            );
            if (!buffs.length) return;
            // 控件须为纯字符串（[键,文案] 数组会原样成为 result.control 致下游崩溃）；文案走 set('prompt')。
            const pick =
                buffs.length === 1
                    ? { control: buffs[0] }
                    : await player
                        .chooseControl(buffs)
                        .set('prompt', '秘策：选择移除1层祝福/护盾')
                        // AI 口径：优先移除威胁最大的层——护盾（直接抵伤）>残血不死>进攻类（增幅/暴击/贯通/
                        // 致命）>体力上限/雨过天晴>其余（源 L607-628：由本角色任选移除对象）
                        .set('ai', () => {
                            const rank = (key) => {
                                if (key === 'bts_shield') return 5;
                                if (key === 'bts_bless_busi') return target.hp <= 1 ? 6 : 3;
                                if (key === 'bts_bless_zengfu') return 3;
                                if (
                                    ['bts_bless_critical', 'bts_bless_through', 'bts_bless_fatal'].includes(key)
                                )
                                    return 2.5;
                                if (
                                    ['bts_bless_maxhp', 'bts_bless_yuguotianqing'].includes(key)
                                )
                                    return 2;
                                return 1;
                            };
                            return buffs.reduce((a, b) => (rank(b) > rank(a) ? b : a));
                        })
                        .forResult();
            if (pick.control === 'bts_shield')
                lib.bts.api.removeShield(target, 1);
            else if (pick.control)
                lib.bts.api.removeBless(
                    target,
                    pick.control.slice('bts_bless_'.length),
                    1,
                    player,
                );
        },
        ai: {
            // 供跨技能估值查询（发动决策在 cost 内联 ai）：移除敌方1层祝福/护盾≈-1（护盾/保命类更高）
            result: {
                target: (player, target) => (target.isAlive() ? -1 : 0),
            },
        },
    },
};

export const translate = {
    bts_ch_peila: '佩拉',
    bts_sk_yazhi: '领域压制',
    bts_sk_yazhi_ab: '压制',
    bts_sk_yazhi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，这些角色各附加1层诅咒。`,
    bts_sk_caiji: '采集',
    bts_sk_caiji_info: `锁定技，当你使用【杀】指定处于异常或拥有诅咒的目标后，每有一名符合条件的目标，你回复1点${get.poptip('bts_glossary_nuqi_faq')}（多目标可叠加，同一目标同时符合只计1次）。`,
    bts_sk_mice: '秘策',
    bts_sk_mice_info: `当一名其他角色的回合结束后，若其拥有${get.poptip('bts_glossary_bless_faq')}或${get.poptip('bts_glossary_hudun_faq')}，你可以弃置一张【杀】，`
        + `移除其1层${get.poptip('bts_glossary_bless_faq')}或${get.poptip('bts_glossary_hudun_faq')}。`,

    '$bts_sk_yazhi1': "敌方数据收集完毕",
    '$bts_sk_yazhi2': "收网标记激活，接下来就是愉快的反击时间了",
    '$bts_sk_caiji1': "闭上嘴吧",
    '$bts_sk_caiji2': "还要再来一下？",
    '$bts_sk_mice1': "这样…然后这样……",
    '$bts_sk_mice2': "输入指令……",
    '~bts_ch_peila': "失算了……",
};

export const simpleTranslate = {
    bts_sk_yazhi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}令至少1名其他角色各+1诅咒`,
    bts_sk_caiji_info: `锁；用杀指定异常/诅咒目标后，每有一名符合条件的目标+1${get.poptip('bts_glossary_nuqi_faq')}（多目标可叠加，同一目标只计1次）`,
    bts_sk_mice_info: `其他角色回合结束后若其有${get.poptip('bts_glossary_bless_faq')}/${get.poptip('bts_glossary_hudun_faq')}，可-1杀移除1层`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
