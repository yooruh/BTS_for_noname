// 玲可（源 animal.lua L3815-3907）—— 方案终结技群体回复、经验锁定治愈、罐头弃杀摸牌回复。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'yaliluo';
export const title = '量子·丰饶·雪原探险家'; // 属性·命途
export const intro =
    `${B('玲可')}　三点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_fangan')}，能给一两人回血、解异常。还没濒死的队友会改拿治愈。自己挨打时可弃【杀】用${get.poptip('bts_sk_guantou')}找伤员或带盾同伴帮忙，伤害靠普通牌。` +
    `<br><b>主公</b>　挑能替你扛下一击的人送${get.poptip('bts_sk_guantou')}。` +
    `<br><b>忠臣</b>　别等主公濒死才想用${get.poptip('bts_sk_fangan')}，出牌时先解异常。` +
    `<br><b>反贼</b>　把治愈给下一轮还能打主公的人。` +
    `<br><b>内奸</b>　单挑时${get.poptip('bts_sk_fangan')}只选自己，慢慢磨对方的手牌。` +
    `<br><b>克制</b>　抓住治愈还没兑现的空当，集中打一个人。`;

export const character = {
    bts_ch_lingke: {
        sex: 'female',
        group: 'yaliluo',
        hp: 3,
        skills: ['bts_sk_fangan', 'bts_sk_jingyan', 'bts_sk_guantou'],
    },
};

export const skill = {
    // ── 终结技·方案（源 max_fangan = SkillCard + ZeroCardViewAsSkill，L3992-4021）──
    bts_sk_fangan: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒，选一至两人', cost: '3怒',
                target: '可选自身', choice: '可选', duration: '按效果结算',
                effect: '移除一层异常并尝试回复，非濒死他人受经验替代', tags: ['移除异常', '治疗替代', '终结技', '怒气终结技', '自疗'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return lib.bts.api.getAngry(player, 3);
        },
        // 源 Card filter（L3993）：仅 #targets < 2（一至两名），无 ~=Self → 自指允许（S5）
        selectTarget: [1, 2],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        // 显式全通过（一至两名、自指允许，同上源语义）：缺省会让引擎技能态目标选择
        // 短路为「无目标放行」——白耗3怒且 AI 无法正常选取目标
        filterTarget: true,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_fangan');
            lib.bts.api.loseAngry(player, 3);
            for (const t of event.targets || []) {
                await t.recover(player, 1);
                // 定夺（F-05）：源 L4002-4004 RemoveAbnormal(p,"choice",1,player)
                // 由玲可选择移除哪种异常（技能选择界面，见 api.removeAbnormalChoice/chooseAbnormal），
                // 不再自动取首键。
                await lib.bts.api.removeAbnormalChoice(t, player);
            }
        },
        ai: {
            // AI 口径：3怒=至多2名角色各回复1点并移除1层异常（由玲可选层）；仅受伤/带异常者入选
            //（源 max_fangan L3992-4021；源 AI StarRail-ai.lua #max_fangan：Friends_AI 取
            // min(2, #friends)，自指允许）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_fangan')) return -1;
                const score = (t) => {
                    let v = t.isDamaged() ? 1.5 : 0; // 回复1点（满血浪费）
                    if (lib.bts.api.abnormalCount(t)) v += 0.7; // 可移除1层异常
                    return v;
                };
                let v = score(player); // 源 filter 允许自指
                let bestFriend = 0;
                for (const t of game.players) {
                    if (!t.isAlive() || t === player || get.attitude(player, t) <= 0) continue;
                    bestFriend = Math.max(bestFriend, score(t));
                }
                v += bestFriend; // 两个名额：自身+最需要友军为典型下界
                if (!v) return -1; // 无可治目标：不空放（白费3怒）
                return Math.min(8, Math.round(4 + v));
            },
            result: {
                // 状态倍率自算（关引擎血线/手牌倍率，同风堇·晨昏口径）；下限1.5防敌方被洗正
                ignoreStatus: true,
                player: 0.6,
                target: (player, target) => {
                    let v = target.isDamaged() ? 2 : 1.5;
                    if (lib.bts.api.abnormalCount(target)) v += 0.7; // 移除1层异常
                    return v;
                },
            },
        },
    },

    // ── 锁定技·经验（源 st_jingyan = TriggerSkill Compulsory PreHpRecover，L4023-4040）──
    bts_sk_jingyan: {
        bts_profile: [
            {
                timing: '给其他角色回复时', condition: '对方不在濒死，锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '取消回复改为治愈祝福', tags: ['赠祝福', '治疗替代'],
            },
        ],
        // 源 L4027：PreHpRecover —— 回复结算前，防止回复并令被回复者附加等量治愈祝福。
        // recoverBefore 取消 → 事件走 recoverOmitted，不触发 recoverEnd（避免被误判为已回复，
        // 与源「return true 完全阻止恢复链」语义一致；recoverBegin 取消会误走 recoverEnd）。
        trigger: { source: 'recoverBefore' },
        forced: true,
        filter(event, player) {
            // 源 L4029：被回复者≠你、且其 hp>0（不处于濒死，濒死救回不转化）
            return (
                event.player !== player &&
                event.player.hp > 0 &&
                event.num > 0
            );
        },
        async content(event, trigger, player) {
            // 源 L4029-4034：AddBless(被回复者, 治愈, recover.recover, 你) + return true 取消本次回复
            await lib.bts.api.addBless(trigger.player, 'zhiyu', trigger.num, player);
            trigger.cancel();
        },
    },

    // ── 罐头（源 st_guantou = TriggerSkill DamageInflicted + OneCardViewAsSkill，L4041-4090）：
    // 补给和代受在同一伤害的两个时点处理，代受不依赖玲可是否再次支付。
    bts_sk_guantou: {
        bts_profile: [
            {
                timing: '受伤时', condition: '弃杀，其他受伤或有盾者', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '至对方下回合结束前',
                effect: '令其摸一张并尝试治疗，对方可代受本次及后续伤害', tags: ['自身受伤', '弃杀', '补给他人', '有来源获牌', '需带盾目标'],
            },
        ],
        trigger: { player: 'damageBegin2' },
        filter(event, player) {
            return (
                event.num > 0 &&
                player.getCards('h').some((c) => lib.bts.api.canDiscardSha(c, player)) &&
                game.hasPlayer(
                    (t) =>
                        t.isIn() &&
                        t !== player &&
                        (t.isDamaged() || lib.bts.api.getShield(t)),
                )
            );
        },
        async cost(event, trigger, player) {
            event.result = await player
                .chooseCardTarget({
                    prompt: '罐头：弃置一张【杀】，令一名受伤或拥有护盾的其他角色摸1张牌并回复1点体力，至其下回合结束时可代你承受本次及后续伤害',
                    position: 'h',
                    filterCard: (c) => lib.bts.api.canDiscardSha(c, player),
                    selectCard: 1,
                    filterTarget: (c, s, x) =>
                        x.isIn() &&
                        x !== s &&
                        (x.isDamaged() || lib.bts.api.getShield(x)),
                    selectTarget: 1,
                    // 本技为 cost 型触发技：发动与否由本处 ai1/ai2 决定（最高分≤0→取消）。
                    // AI 口径：ai1=弃估值最低的【杀】；ai2=只选友军（源 AI Friends_ThrowSlash_AI：
                    // 需受伤或持盾的友方，hp 序）；受伤越重/持盾者优先（源 st_guantou L4041-4090）
                    ai1: (c) => 6 - get.value(c),
                    ai2: (x) => {
                        const att = get.attitude(player, x);
                        if (att <= 0) return att; // 敌方/中立不给分：全非友军→本次取消
                        let v = att + 0.5; // 摸1牌基本收益
                        if (x.isDamaged()) v += 0.5; // 回复1点不浪费
                        if (lib.bts.api.getShield(x)) v += 0.3; // 持盾者更可能作为承伤位
                        return v;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards) await player.discard(event.cards); // cost 的弃牌移入结算
            const target = event.targets[0]; // event=技能事件，cost 结果目标
            // 源 L4048-4049：targets[1]:drawCards(1) + room:recover(targets[1], 玲可)
            await target.draw(player, 1);
            await target.recover(player, 1);
            // 源 L4050，D-045：按玲可分别记录庇护者的个人回合数，重复选择只刷新期限。
            if (target.isIn()) {
                player.setStorage('bts_sk_guantou', {
                    ...player.getStorage('bts_sk_guantou', {}),
                    [target.playerid]: target.phaseNumber,
                });
            }
        },
        onremove: true,
        group: ['bts_sk_guantou_transfer', 'bts_sk_guantou_clear'],
        subSkill: {
            transfer: {
                // 源 L4073-4086：同一伤害先结算补给，再询问庇护者。后续受伤无需再次弃杀。
                trigger: { player: 'damageBegin2' },
                lastDo: true,
                popup: false, // 只记录实际代受，避免再次显示玲可发动罐头。
                filter(event, player) {
                    const guards = player.getStorage('bts_sk_guantou', {});
                    return event.num > 0 && game.hasPlayer((target) => target.playerid in guards);
                },
                async cost(event, trigger, player) {
                    const guards = player.getStorage('bts_sk_guantou', {});
                    for (const target of lib.bts.api.seatOrder(game.players)) {
                        if (!target.isIn() || !(target.playerid in guards)) continue;
                        const result = await target
                            .chooseBool(`罐头：是否为${get.translation(player)}承受本次伤害？`)
                            // AI 只在能承受本次伤害时保护友方。
                            .set('ai', () => get.attitude(target, player) > 0 && target.hp > trigger.num)
                            .forResult();
                        if (result.bool) {
                            event.result = { bool: true, targets: [target] };
                            return;
                        }
                    }
                    event.result = { bool: false };
                },
                async content(event, trigger, player) {
                    // 同本体「共患」直接更换受伤者，保留来源和属性，避免重发伤害时互相代受。
                    trigger.player = event.targets[0];
                    game.log(trigger.player, '因【罐头】代', player, '承受了本次伤害');
                },
            },
            clear: {
                // F-04：庇护者当回合获赠时，须等到其下一次回合结束。
                trigger: { global: ['phaseAfter', 'dieAfter'] },
                forced: true,
                silent: true,
                filter(event, player) {
                    const guards = player.getStorage('bts_sk_guantou', {});
                    const target = event.player;
                    return target.playerid in guards &&
                        (event.name === 'die' || target.phaseNumber > guards[target.playerid]);
                },
                async content(event, trigger, player) {
                    const guards = { ...player.getStorage('bts_sk_guantou', {}) };
                    delete guards[trigger.player.playerid];
                    player.setStorage('bts_sk_guantou', guards);
                },
            },
        },
        // 触发技（cost 型）：发动决策在 cost 内联 AI；result 供跨技能估值查询（弃1杀换配牌+承伤链条）
        ai: { result: { player: 1 } },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_lingke_skin1': '皮肤1',
    bts_ch_lingke: '玲可',
    bts_sk_fangan: '雪原急救方案',
    bts_sk_fangan_ab: '方案',
    bts_sk_fangan_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择一至两名角色，这些角色各回复1点体力并移除1层异常（由你选择移除哪种）。`,
    bts_sk_jingyan: '经验',
    bts_sk_jingyan_info: `锁定技，当你令一名不处于濒死的其他角色回复体力时，防止之，其改为附加等同于回复量的${get.poptip('bts_glossary_bless_zhiyu_faq')}。`,
    bts_sk_guantou: '罐头',
    bts_sk_guantou_info: `当你受到伤害时，你可以弃置一张【杀】并选择一名受伤或拥有${get.poptip('bts_glossary_hudun_faq')}的其他角色，其摸1张牌并回复1点体力；从本次伤害起，直到其下回合结束，每当你受到伤害时，按座次询问这些角色，首名同意者代你承受此次伤害。`,

    '$bts_sk_fangan1': "为了去往远方…",
    '$bts_sk_fangan2': "不管什么手段，通通拿出来吧！",
    '$bts_sk_jingyan1': "劳驾，让一让",
    '$bts_sk_jingyan2': "很好很好，看准机会…",
    '$bts_sk_guantou1': "放松，深呼吸",
    '$bts_sk_guantou2': "补充点盐分",
    '~bts_ch_lingke': "哥…姐……",
};

export const simpleTranslate = {
    bts_sk_fangan_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}令1-2名角色各+1体力并移除1层异常（由你选）`,
    bts_sk_jingyan_info: `锁；你令不濒死的其他角色回复时防止之，其改+等量${get.poptip('bts_glossary_bless_zhiyu_faq')}`,
    bts_sk_guantou_info: `受伤时可-1杀，令1名受伤或有${get.poptip('bts_glossary_hudun_faq')}的其他角色+1牌、+1体力；从本次起至其下回合结束，你每次受伤时按座次询问，首名同意者代受`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
