// 丹恒·腾荒（源 animal.lua L9320-9441）—— 护盾与连续【杀】。
// 技能：辟世（终结技·护盾+连续虚拟杀）、八荒（扣血弃杀加护盾）、生德（角色获护盾后移除异常）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '物理·存护·腾飞的荒龙'; // 属性·命途
export const intro =
    `${B('丹恒·腾荒')}　护人和连杀能在同一次${get.poptip('bts_sk_pishi')}里完成。花五点${get.poptip('bts_glossary_nuqi_faq')}给一人${get.poptip('bts_glossary_hudun_faq')}，再连续出【杀】。自己扣血后也能弃【杀】给盾，有人失盾时还可用${get.poptip('bts_sk_shengde')}替他清一种异常。` +
    `<br><b>主公</b>　${get.poptip('bts_glossary_xingqi_faq')}能多出几刀，别急着分散目标。` +
    `<br><b>忠臣</b>　优先保主公，等他掉盾再清异常。` +
    `<br><b>反贼</b>　先逼主公交【闪】，再把连杀留给他。` +
    `<br><b>内奸</b>　留够${get.poptip('bts_glossary_nuqi_faq')}，单挑时给自己上盾再连杀。` +
    `<br><b>克制</b>　拉开距离，趁他够不到你时拆武器，别在快破的盾上堆异常。`;

export const character = {
    bts_ch_danheng_tenghuang: {
        sex: 'male',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_pishi', 'bts_sk_bahuang', 'bts_sk_shengde'],
    },
};

export const skill = {
    // ── 终结技·辟世（源 st_pishi = SkillCard + ZeroCardViewAsSkill，L8962-9027）──
    // 出牌阶段，失5怒气，令一名角色获得1点护盾（星启2点），然后连续2×n次视为使用【杀】；
    // 若你为星启，所有拥有护盾的角色各附加1层贯通祝福。
    bts_sk_pishi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '给盾并连续视为使用杀，星启给有盾者贯通，爱诗增加护盾', tags: ['给盾', '赠贯通', '视为杀', '爱诗受益', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        // audit-choosetarget: skip  —— 连续虚拟【杀】的每个目标在 content 循环内另选（依赖先加的护盾/本轮），无法上提；每次 chooseTarget 下限1不可取消
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L9013）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget() {
            // 源 Card filter（L8970）：目标数 ≤ n（含自己，可护盾任意角色）
            return true;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_pishi');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 5); // 源 L8973：LoseAngry(player, 5)
            // 源 L8974-8982：n=1（星启时 n=2；爱诗『大地』诗额外+1，源 L8978；D-026）
            const shield =
                (lib.bts.api.god(player) ? 2 : 1) +
                (player.hasSkill('bts_sk_aishi') ? 1 : 0);
            lib.bts.api.addShield(target, shield, player);
            // 源 L8983-8996：for i=1..2n askForUseCard("@@st_pishi_slash!") —— 连续虚拟【杀】
            // 候选唯一（攻击范围内只剩一名其他角色）时直接对该角色用【杀】，不再逐刀弹窗。
            for (let index = 0; index < shield * 2; index++) {
                const candidates = game.filterPlayer(
                    (target) => target !== player && player.inRange(target),
                );
                if (!candidates.length) break;
                let targets;
                if (candidates.length === 1) {
                    targets = candidates.slice();
                } else {
                    const result = await player
                        .chooseTarget(
                            '辟世：选择一名角色视为使用【杀】',
                            [1, 1],
                            (card, source, target) =>
                                target !== source && source.inRange(target),
                            (target) => -get.attitude(player, target),
                        )
                        .forResult();
                    if (!result.bool) break;
                    targets = result.targets;
                }
                await player.useCard(
                    {
                        name: 'sha',
                        isCard: true,
                        skill: 'bts_sk_pishi',
                        storage: { bts_sk_pishi: true },
                    },
                    targets,
                );
            }
            // 源 L8997-9003：星启时对所有拥有护盾的角色 AddBless(@bless_through)
            // 平衡改动（D-031）：出牌阶段叠1层会被当回合结束阶段自然衰减抹掉 → 改2层（源为1）。
            if (lib.bts.api.god(player))
                for (const target of lib.bts.api.seatOrder(
                    game.filterPlayer((target) => lib.bts.api.getShield(target)),
                ))
                    await lib.bts.api.addBless(target, 'through', 2, player);
        },
        // 源 L9383-9390：max_pishi_slash 设 setSkillName("max_pishi") —— 每刀 reason 含终结技名，
        // 源 ConfirmDamage L1117/L1124 据此给星启必杀+1 与增幅祝福+1。无名杀 damage() 不自动设
        // reason，须于 damageBegin1 显式设（飞霄 bts_sk_zaohuang 范式）。
        group: ['bts_sk_pishi_damage'],
        subSkill: {
            damage: {
                trigger: { source: 'damageBegin1' },
                forced: true,
                priority: 10,
                filter(event, player) {
                    return event.card?.storage?.bts_sk_pishi;
                },
                async content(event, trigger, player) {
                    trigger.reason = 'bts_sk_pishi_bts_reason_fatal';
                },
            },
        },
        ai: {
            // AI 口径：怒气≥5 发动（filter 同门）；给目标 1~3 点护盾并连续 2n 次虚拟【杀】；
            // 星启时护盾与刀数翻倍、有盾者另得+2贯通；无可攻击敌人时刀链落空（源 L8962-9027）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_pishi'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 怒气不足不可用
                let value = 8; // 基础：护盾 + 2n 刀虚拟【杀】的输出
                if (lib.bts.api.god(player)) value += 1; // 星启：护盾/刀数翻倍 + 有盾者+2贯通
                if (
                    !game.hasPlayer(
                        (target) =>
                            target.isAlive() &&
                            get.attitude(player, target) < 0 &&
                            player.inRange(target),
                    )
                )
                    value -= 2; // 无可攻击敌人：刀链无处释放，仅剩给盾/贯通价值
                return Math.min(9, value);
            },
            result: {
                // 受动方：护盾点数（星启2、爱诗再+1）；引擎按态度加权，敌方目标自动计负
                target: (player) =>
                    (lib.bts.api.god(player) ? 2 : 1) +
                    (player.hasSkill('bts_sk_aishi') ? 1 : 0),
            },
        },
    },

    // ── 触发技·八荒（源 st_bahuang = TriggerSkill HpChanged + OneCardViewAsSkill，L9030-9066）──
    // 你扣减体力后，可弃置一张【杀】，令一名角色获得1点护盾。
    bts_sk_bahuang: {
        bts_profile: [
            {
                timing: '扣减体力后', condition: '弃杀', cost: '弃杀',
                target: '可选自身', choice: '可选', duration: '按效果结算',
                effect: '令一人获得护盾', tags: ['弃杀', '自身扣血', '给盾'],
            },
        ],
        trigger: { player: ['damageEnd', 'loseHpEnd'] },
        filter(event, player) {
            // 源 L9062：扣减量>0，且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return (
                lib.bts.api.getLostHp(event) > 0 &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player))
            );
        },
        async cost(event, trigger, player) {
            // 源 L9063：askForUseCard("@@st_bahuang") —— 仅选择弃【杀】与目标，弃牌移入 content 结算
            event.result = await player
                .chooseCardTarget({
                    prompt: '八荒：弃置一张【杀】令一名角色获得1点护盾',
                    position: 'h',
                    filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                    selectCard: 1,
                    filterTarget: () => true,
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) => get.attitude(player, target),
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            lib.bts.api.addShield(event.targets[0], 1, player); // 源 L9037：AddAShield(p, player)
        },
        ai: {
            // 供跨技能估值：弃 1【杀】换 1 点护盾（发动决策在 cost 内联 ai1/ai2）
            result: {
                player: 1,
                target: 1, // 护盾目标获得1点护盾
            },
        },
    },

    // ── 触发技·生德（源 st_shengde = TriggerSkill MarkChanged，L9068-9083）──
    // 当一名角色失去护盾后，若其拥有异常，你可以移除其一种异常。
    bts_sk_shengde: {
        bts_profile: [
            {
                timing: '角色失去护盾后', condition: '其有异常', cost: '无',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '可移除一种异常', tags: ['观察失盾', '移除异常'],
            },
        ],
        // 源 st_shengde（animal.lua L9068-9083）：MarkChanged；源代码作 mark.gain>0（附加）、
        // 翻译写「失去护盾后」——同族 7 处 gain 方向与描述相反的系统性笔误，
        // 按描述方向实现（D-007）：护盾被移除时（removeMark）触发。
        // 范围按源描述「一名角色」取 global（源缺 can_trigger 属引擎层限制，作者原意以
        // 描述＋函数体〔findPlayers loop + mark.who〕为准；原 self 限制随本次定夺解除）。
        trigger: { global: 'removeMark' },
        filter(event, player) {
            // 源 L9076：mark 名为 @shield、被移除、该角色拥有异常
            return (
                event.markName === 'bts_shield' &&
                event.player &&
                lib.bts.api.getAbnor(event.player)
            );
        },
        // 源 st_shengde（animal.lua L9068-9083）：askForSkillInvoke 可选发动后，
        // RemoveAbnormal("choice") 内部 askForChoice 必选一种异常——可选确认与必选移除项
        // 均在 cost（取消 = 不发动），content 仅执行移除（选择结果经 cost_data 传入）。
        async cost(event, trigger, player) {
            const target = trigger.player;
            const choices = Object.keys(target.storage || {}).filter(
                (key) => key.startsWith('bts_abnormal_') && target.countMark(key),
            );
            if (!choices.length) {
                event.result = { bool: false };
                return;
            }
            const result = await player
                .chooseBool(
                    `生德：是否移除${get.translation(target)}的一种异常？`,
                )
                .set('ai', () => get.attitude(player, target) > 0)
                .forResult();
            if (!result.bool) {
                event.result = { bool: false };
                return;
            }
            // 修复：控件须为纯字符串（[键,文案] 数组会原样成为 result.control 致下游崩溃）；文案改走 set('prompt')
            const pick = await player
                .chooseControl(choices)
                .set('prompt', '生德：选择移除的异常')
                .set(
                    'ai',
                    // AI 口径：优先移除危害最重的异常（减上限/控制类 > 每回合掉血 > 其余；
                    // 螺旋回合末自动清理、地狱双刃不列入），目标为友军（chooseBool 已筛态度）
                    //（源 L9068-9083）
                    () => {
                        for (const name of [
                            'losemaxhp',
                            'confuse',
                            'fossilize',
                            'sleep',
                            'freeze',
                            'poison',
                            'numb',
                            'burn',
                            'scary',
                        ]) {
                            const key = `bts_abnormal_${name}`;
                            if (choices.includes(key)) return key;
                        }
                        return choices[0];
                    },
                )
                .forResult();
            event.result = { bool: true, cost_data: { control: pick.control } };
        },
        async content(event, trigger, player) {
            // cost 选择结果在技能事件 event.cost_data（标准约定）；trigger=removeMark 事件
            const target = trigger.player;
            // 源 L9078：RemoveAbnormal(mark.who, "choice", 1, p) —— 移除所选异常1层
            if (event.cost_data?.control)
                lib.bts.api.removeAbnormal(
                    target,
                    event.cost_data.control.replace('bts_abnormal_', ''),
                    1,
                );
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_danheng_tenghuang_skin1': '皮肤1',
    'bts_ch_danheng_tenghuang_skin2': '皮肤2',
    'bts_ch_danheng_tenghuang_skin3': '皮肤3',
    'bts_ch_danheng_tenghuang_skin4': '皮肤4',
    'bts_ch_danheng_tenghuang_skin5': '皮肤5',
    'bts_ch_danheng_tenghuang_skin6': '皮肤6',
    'bts_ch_danheng_tenghuang_skin7': '皮肤7',
    'bts_ch_danheng_tenghuang_skin8': '皮肤8',
    bts_ch_danheng_tenghuang: '丹恒·腾荒',
    bts_sk_pishi: '亢龙无悔，移山辟世',
    bts_sk_pishi_ab: '辟世',
    bts_sk_pishi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择一名角色，令其获得1点${get.poptip('bts_glossary_hudun_faq')}，`
        + `然后你可连续两次视为使用【杀】；若你为${get.poptip('bts_glossary_xingqi_faq')}，上述${get.poptip('bts_glossary_hudun_faq')}和【杀】次数翻倍，`
        + `所有拥有${get.poptip('bts_glossary_hudun_faq')}的角色各附加2层${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}；`
        + `若你拥有${get.poptip('bts_sk_aishi')}，${get.poptip('bts_glossary_hudun_faq')}额外+1。`,
    bts_sk_bahuang: '八荒',
    bts_sk_bahuang_info: `扣减体力后，你可以弃置一张【杀】，令一名角色获得1点${get.poptip('bts_glossary_hudun_faq')}。`,
    bts_sk_shengde: '生德',
    bts_sk_shengde_info: `当一名角色失去${get.poptip('bts_glossary_hudun_faq')}后，若其拥有异常，你可以移除其一种异常。`,

    '$bts_sk_pishi1': "群龙，依此号令",
    '$bts_sk_pishi2': "烈腾八荒，荡除凶灾，不灭不朽！",
    '$bts_sk_bahuang1': "山鸣，龙啸！",
    '$bts_sk_bahuang2': "掣地，擎天！",
    '$bts_sk_shengde1': "金石之志",
    '$bts_sk_shengde2': "小心了！",
    '~bts_ch_danheng_tenghuang': "使命…仍未完成……",
};

export const simpleTranslate = {
    bts_sk_pishi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}并选择1名角色，令其获得${get.poptip('bts_glossary_hudun_faq')}（${get.poptip('bts_glossary_xingqi_faq')}2点、否则1点；若你拥有${get.poptip('bts_sk_aishi')}再+1点），再连续视为使用杀，次数为本次所加护盾点数的2倍（每次对攻击范围内1名其他角色使用，无合法目标时停止）；若为${get.poptip('bts_glossary_xingqi_faq')}，所有拥有${get.poptip('bts_glossary_hudun_faq')}的角色各+2层${get.poptip('bts_glossary_bless_through_faq')}`,
    bts_sk_bahuang_info: `-体力后可-1杀令1名角色+1${get.poptip('bts_glossary_hudun_faq')}`,
    bts_sk_shengde_info: `角色-${get.poptip('bts_glossary_hudun_faq')}后，若其拥有异常，可移除其1层异常（种类由你选）`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
