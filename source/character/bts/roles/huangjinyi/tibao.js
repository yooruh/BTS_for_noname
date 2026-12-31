// 缇宝（源 animal.lua L7812-7907）—— 诅咒、贯通礼物与忙碌追击。
// 技能：猜猜（终结技·诅咒+星启用杀）、礼物（准备阶段弃杀分发贯通/暴击祝福）、忙碌（他人必杀后追击）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '量子·同谐·黄金裔的半神'; // 属性·命途
export const intro =
    `${B('缇宝')}　给出${get.poptip('bts_glossary_guantong_faq')}，等别人开${get.poptip('bts_glossary_ultimate_faq')}时用${get.poptip('bts_sk_manglu')}追杀。${get.poptip('bts_sk_liwu')}要在准备阶段弃一张【杀】，优先给快攒够${get.poptip('bts_glossary_nuqi_faq')}的人。${get.poptip('bts_sk_caicai')}能给多人附加${get.poptip('bts_curse')}。` +
    `<br><b>主公</b>　${get.poptip('bts_glossary_xingqi_faq')}时${get.poptip('bts_sk_caicai')}还能一起出【杀】，先逼出反贼的防牌。` +
    `<br><b>忠臣</b>　把${get.poptip('bts_sk_liwu')}给主公，追杀他正在打的人。` +
    `<br><b>反贼</b>　${get.poptip('bts_curse')}挂给主公，挑队友能接着打的时机。` +
    `<br><b>内奸</b>　单挑时得等带${get.poptip('bts_glossary_guantong_faq')}的主公开${get.poptip('bts_glossary_ultimate_faq')}才能追杀。自己留张【杀】，配合${get.poptip('bts_curse')}进攻。` +
    `<br><b>克制</b>　在她准备阶段前拆【杀】，身上有${get.poptip('bts_curse')}时优先防住下一击。`;

export const character = {
    bts_ch_tibao: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_caicai', 'bts_sk_liwu', 'bts_sk_manglu'],
    },
};

export const skill = {
    // ── 终结技·猜猜（源 st_caicai = SkillCard + ZeroCardViewAsSkill，L7812-7837）──
    // 出牌阶段，失5怒气，令任意名其他角色各附加1层诅咒；若你为星启，视为对这些角色使用【杀】。
    bts_sk_caicai: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给其他角色诅咒，星启再视为用杀', tags: ['施加诅咒', '视为杀', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7484）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L7814-7816）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_caicai');
            lib.bts.api.loseAngry(player, 5); // 源 L7818：LoseAngry(player, 5)
            for (const target of event.targets) {
                // 源 L7820：AddACurse(p, player) —— 附加1层诅咒
                lib.bts.api.addCurse(target, 1);
            }
            // 源 L7822-7824：星启时一次性视为对全部所选角色使用【杀】（ViewAsCardSkill，非逐个）。
            if (lib.bts.api.god(player) && event.targets.length)
                await player.useCard(
                    {
                        name: 'sha',
                        isCard: true,
                        skill: 'bts_sk_caicai',
                        storage: { bts_sk_caicai: true },
                    },
                    event.targets,
                );
        },
        // 源以 "_max_caicai" 为 skillName（含 "max_"），ConfirmDamage L1117/L1124 据此给星启必杀+1
        // 与增幅祝福+1；无名杀须于 damageBegin1 显式设 reason（飞霄 bts_sk_zaohuang 范式）。
        group: ['bts_sk_caicai_damage'],
        subSkill: {
            damage: {
                trigger: { source: 'damageBegin1' },
                forced: true,
                priority: 10,
                filter(event, player) {
                    return event.card?.storage?.bts_sk_caicai;
                },
                async content(event, trigger, player) {
                    trigger.reason = 'bts_sk_caicai_bts_reason_fatal';
                },
            },
        },
        ai: {
            // AI 口径：5怒气换「敌各1层诅咒（其下次受伤+N，随后清空）」；无敌人不空放；星启追加
            // 对所选敌人视为【杀】（必杀增伤通道），敌数越多群体收益越高（源 max_caicai
            // StarRail-ai.lua L765-781：GetAngry(5)&&敌>0，估值9；诅咒结算 globalBuffs.js L383-396）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_caicai')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // filter 同门（含怒气豁免）
                const enemies = lib.bts.aiHelpers.enemiesOf(player).length;
                if (!enemies) return -1; // 诅咒无对象：空放（源 AI 无敌人不发动）
                if (lib.bts.api.god(player)) return Math.min(9, 7 + enemies);
                return enemies >= 2 ? 8 : 7;
            },
            result: {
                // 目标受损：1层诅咒；星启另挨1【杀】（约1点+必杀加成）
                target: (player, target) =>
                    -1 - (lib.bts.api.god(player) ? 1.5 : 0),
            },
        },
    },

    // ── 触发技·礼物（源 st_liwu = TriggerSkill EventPhaseStart Start + OneCardViewAsSkill，L7838-7879）──
    // 准备阶段开始时，可弃一张【杀】：你与任意名其他角色各+3层贯通祝福；拥有爱诗时你与
    // 这些角色额外各+1层暴击祝福。
    bts_sk_liwu: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '弃杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给自己和目标贯通，爱诗追加暴击', tags: ['弃杀', '赠祝福', '爱诗受益', '赠贯通'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            // 源 L7524：准备阶段开始且手牌非空（有【杀】可弃）
            return player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L7525：askForUseCard("@@st_liwu") —— 仅选择弃【杀】与目标，弃牌移入 content 结算
            event.result = await player
                .chooseCardTarget({
                    prompt: '礼物：弃置一张【杀】令你与一名其他角色各获得3层贯通祝福',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    selectCard: 1,
                    filterTarget: (card, source, target) => target !== source,
                    // 源 filter 仅 to_select~=self、无上限（翻译「至少一名其他角色」）；曾误收窄
                    // 为一名，已改回任意多名
                    selectTarget: [1, Infinity],
                    // cost 型触发技：发动与否由此处 ai1/ai2 决定（引擎 ai/basic.js：单项最高分≤0 即取消）
                    // 源 AI（StarRail-ai.lua @@st_liwu）：已有贯通且仅此1张【杀】→不发动（保留杀）；
                    // 否则弃价值最低的【杀】。可发时恒正＋弃牌价值越低越优先
                    ai1: (card) => {
                        if (
                            lib.bts.api.getBless(player, 'through') &&
                            player.countCards('h', 'sha') <= 1
                        )
                            return -1;
                        return 10 - get.value(card);
                    },
                    ai2: (target) => get.attitude(player, target), // 目标=全体友方（敌方态度为负被排除）
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            // 源 L7839-7851：自己+3贯通；目标各+3贯通（星启暴击分支源代码不存在——曾误搬
            // 飞霄 max_zaohuang 的 God 分支，已删）。
            await lib.bts.api.addBless(player, 'through', 3, player);
            for (const target of event.targets)
                await lib.bts.api.addBless(target, 'through', 3, player);
            // 源 L7845-7851：拥有爱诗（『门径』诗）时自己与每个目标各额外+1暴击
            if (player.hasSkill('bts_sk_aishi')) {
                await lib.bts.api.addBless(player, 'critical', 1, player);
                for (const target of event.targets)
                    await lib.bts.api.addBless(target, 'critical', 1, player);
            }
        },
        ai: {
            // 发动决策在 cost 的 ai1/ai2（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能
            // 估值——自己与各目标各+3贯通（伤害无视护盾与防具，回合结束-1层）；爱诗另+1暴击
            //（源 st_liwu L7838-7879；『门径』诗 A10.1）
            result: {
                player: 1.5,
                target: (player, target) =>
                    player.hasSkill('bts_sk_aishi') ? 2.5 : 2,
            },
        },
    },

    // ── 触发技·忙碌（源 st_manglu = TriggerSkill CardFinished，L7880-7907）──
    // 其他角色发动终结技后，若其拥有贯通祝福，你可以视为对攻击范围内一名其他角色使用【杀】。
    bts_sk_manglu: {
        bts_profile: [
            {
                timing: '他人终结技后', condition: '其有贯通且攻击范围内有其他角色', cost: '无',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '可视为对另一人使用杀', tags: ['视为杀', '需要贯通'],
            },
        ],
        // 源 st_manglu 为 TriggerSkill（终结技消费端，非终结技本身）——bts_ultimate 曾误标
        //（浮元/悦王先例），已去标；filter 仍按 event.skill 的 bts_ultimate 标签识别他人终结技。
        trigger: { global: 'useSkillAfter' },
        filter(event, player) {
            // 源 L7886：他人使用含 "max_" 的 SkillCard 且有贯通祝福；无名杀以 bts_ultimate 标签判定
            //（勿用子串匹配如 includes('st_')）。
            return (
                event.player !== player &&
                lib.skill[event.skill]?.bts_ultimate === true &&
                lib.bts.api.getBless(event.player, 'through')
            );
        },
        async cost(event, trigger, player) {
            // 源 L7890-7895：canSlash 限定攻击范围内目标（可取消）
            event.result = await player
                .chooseTarget(
                    '忙碌：是否视为对攻击范围内一名其他角色使用【杀】？',
                    [1, 1],
                    (card, source, target) =>
                        target !== source && source.inRange(target),
                    // 源 AI（playerchosen.st_manglu）：选敌且【杀】可用（slashIsEffective）；
                    // 不可用不给分（cost 型：最高分≤0 引擎取消）；残血敌人优先补刀
                    (target) => {
                        if (get.attitude(player, target) >= 0) return -1;
                        if (
                            !player.canUse(
                                { name: 'sha', isCard: true },
                                target,
                            )
                        )
                            return 0;
                        return (
                            -get.attitude(player, target) +
                            (target.hp <= 1 ? 1 : 0)
                        );
                    },
                )
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选目标在技能事件 event.targets（标准约定）
            // 源 L7897：ViewAsCardOnly —— 视为对目标使用【杀】
            await player.useCard({ name: 'sha', isCard: true }, event.targets);
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_tibao_skin1': '皮肤1',
    'bts_ch_tibao_skin2': '皮肤2',
    'bts_ch_tibao_skin3': '皮肤3',
    'bts_ch_tibao_skin4': '皮肤4',
    'bts_ch_tibao_skin5': '皮肤5',
    'bts_ch_tibao_skin6': '皮肤6',
    'bts_ch_tibao_skin7': '皮肤7',
    'bts_ch_tibao_skin8': '皮肤8',
    bts_ch_tibao: '缇宝',
    bts_sk_caicai: '猜猜这里住着谁',
    bts_sk_caicai_ab: '猜猜',
    bts_sk_caicai_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，令至少一名其他角色各附加1层诅咒；若你为${get.poptip('bts_glossary_xingqi_faq')}，视为对这些角色使用【杀】。`,
    bts_sk_liwu: '礼物',
    bts_sk_liwu_info: `准备阶段开始时，你可以弃置一张【杀】，令你与任意名其他角色各附加3层${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}；`
        + `若你拥有${get.poptip('bts_sk_aishi')}，你与这些角色额外各获得1层${get.poptip('bts_glossary_bless_critical_faq')}。`,
    bts_sk_manglu: '忙碌',
    bts_sk_manglu_info: `其他角色发动${get.poptip('bts_glossary_ultimate_faq')}后，若其拥有${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}，你可以视为对攻击范围内一名其他角色使用【杀】。`,

    '$bts_sk_caicai1': "要来了么？嘿嘿",
    '$bts_sk_caicai2': "预备，起——乘着西风，出发咯~",
    '$bts_sk_liwu1': "特大喜讯~",
    '$bts_sk_liwu2': "送温暖~",
    '$bts_sk_manglu1': "给我冲呀——！BANG！",
    '$bts_sk_manglu2': "走——起飞咯！BANG！",
    '~bts_ch_tibao': "明天…见……",
};

export const simpleTranslate = {
    bts_sk_caicai_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}令至少1名其他角色各+1层诅咒，${get.poptip('bts_glossary_xingqi_faq')}时视为对这些角色各用1张杀`,
    bts_sk_liwu_info: `准备阶段开始时，可-1杀令你和至少1名其他角色各+3${get.poptip('bts_glossary_bless_through_faq')}；你拥有${get.poptip('bts_sk_aishi')}时，你与这些角色再各+1${get.poptip('bts_glossary_bless_critical_faq')}`,
    bts_sk_manglu_info: `其他角色发动${get.poptip('bts_glossary_ultimate_faq')}后，若其拥有${get.poptip('bts_glossary_bless_through_faq')}，你可视为对攻击范围内1名其他角色用杀`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
