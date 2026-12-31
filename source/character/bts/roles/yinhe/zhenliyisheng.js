// 真理医生（源 animal.lua L3164-3250）—— 悖论终结技短见、推理锁定追击、助产结束阶段判定。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'yinhe';
export const title = '虚数·巡猎·万物皆流'; // 属性·命途
export const intro =
    `${B('真理医生')}　五点${get.poptip('bts_glossary_nuqi_faq')}开${get.poptip('bts_sk_beilun')}，打一点并挂${get.poptip('bts_glossary_abnormal_duanjian_faq')}。目标再被别人打中，${get.poptip('bts_sk_tuili')}就会追杀。结束阶段弃【杀】用${get.poptip('bts_sk_zhuchan')}拆一张手牌，判定点数不超过对方异常种类数的三倍，还能再追一刀。` +
    `<br><b>主公</b>　优先点身上已有几种异常的人。` +
    `<br><b>忠臣</b>　在主公要打的人身上挂${get.poptip('bts_glossary_abnormal_duanjian_faq')}。` +
    `<br><b>反贼</b>　趁队友还没动先对主公开${get.poptip('bts_sk_beilun')}。` +
    `<br><b>内奸</b>　少了队友触发${get.poptip('bts_sk_tuili')}，留【杀】给${get.poptip('bts_sk_zhuchan')}。` +
    `<br><b>克制</b>　及时解异常，压低他判定成功的机会。`;

export const character = {
    bts_ch_zhenliyisheng: {
        sex: 'male',
        group: 'yinhe',
        hp: 4,
        skills: ['bts_sk_beilun', 'bts_sk_tuili', 'bts_sk_zhuchan'],
    },
};

export const skill = {
    // ── 终结技·悖论（源 st_beilun = ZeroCardViewAsSkill，L3165-3187）──
    bts_sk_beilun: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '为另一人附加短见并造成伤害', tags: ['直接伤害', '施加短见', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(event, player, target) {
            return target !== player;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_beilun');
            const target = event.targets[0];
            if (!target) return;
            lib.bts.api.loseAngry(player, 5); // 源 L3171
            lib.bts.api.addAbnormal(
                target,
                'duanjian',
                lib.bts.api.god(player) ? 3 : 2,
                player,
            ); // 源 AddAbnormal(duanjian)
            const damage = target.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_beilun';
            await damage;
        },
        ai: {
            // AI 口径：5怒气必杀对1名敌方「2/3层短见+1伤」；短见（本文件 bts_abnormal_duanjian）令伤害来源摸1，
            // 此伤来源=你；每层短见≈一次「他人伤害→推理追加【杀】」机会，残血击杀优先（源 L3165-3187）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_beilun')) return -1;
                const isGod = lib.bts.api.god(player);
                const layers = isGod ? 3 : 2; // 短见层数（描述：星启改3）
                const d = isGod ? 2 : 1; // 星启：终结技伤害+1（rules/globalrules.js L54-55）
                let best = 0;
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    let v = d * 1.5 + 0.8; // 伤害 + 短见令伤害来源（你）摸1
                    v += layers * 0.8; // 每层短见：需他人伤害方可触发推理追击，按半值估
                    if (t.hp <= d) v += 2.5; // 击杀
                    if (v > best) best = v;
                }
                if (!best) return -1;
                return best >= 5 ? 8 : best >= 3.5 ? 6 : best >= 2 ? 4 : 2;
            },
            result: {
                player: 1,
                // 目标受损=1点伤害（星启2）+短见层×0.8（供他人伤害→推理追击）+击杀加分
                target: (player, target) => {
                    const isGod = lib.bts.api.god(player);
                    const d = isGod ? 2 : 1;
                    let v = d * 1.5 + (isGod ? 3 : 2) * 0.8;
                    if (target.hp <= d) v += 2.5;
                    return -v;
                },
            },
        },
    },

    // ── 锁定技·推理（源 st_tuili = TriggerSkill DamageInflicted，L3188-3215）──
    bts_sk_tuili: {
        bts_profile: [
            {
                timing: '短见角色受到他人伤害时', condition: '锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '消耗短见并视为用杀', tags: ['观察伤害', '视为杀'],
            },
        ],
        trigger: { global: 'damageBegin2' },
        forced: true,
        logTarget: 'player',
        filter(event, player) {
            if (!event.player || !event.source) return false;
            if (!lib.bts.api.getAbnor(event.player, 'duanjian')) return false;
            if (event.source === player) return false; // 不为你造成的伤害
            return true;
        },
        async content(event, trigger, player) {
            lib.bts.api.removeAbnormal(trigger.player, 'duanjian', 1); // 源 RemoveAbnormal（trigger=damageBegin2 事件）
            const use = player.useCard(
                { name: 'sha', isCard: true },
                trigger.player,
            ); // 视为【杀】
            await use;
        },
    },

    // ── 助产（源 st_zhuchan = TriggerSkill EventPhaseStart + 判定，L3216-3250）──
    bts_sk_zhuchan: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '弃杀且目标有手牌', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '弃其手牌后按判定点数与异常种类数决定是否用杀', tags: ['弃杀', '判定', '破坏手牌', '需要异常', '视为杀'],
            },
        ],
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 源 askForUseCard(Slash) 无【杀】自动取消；收紧为手牌有【杀】可弃（与其他弃杀技能同款）。
            // 另需存在「其他存活角色」这一合法目标，否则表面满足却无目标可选（filterTarget 要求 t!==p）。
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((target) => target !== player && target.isAlive())
            );
        },
        async cost(event, trigger, player) {
            // 弃【杀】与选目标一体化：chooseCardTarget 在同一对话内完成选择并确认，
            // 取消即视为不发动（不再有「是否发动」的独立弹窗）。
            // ai1/ai2 兼作发动决策：最高分≤0 时引擎自动取消（cost 型触发技不询顶层 check）。
            event.result = await player
                .chooseCardTarget({
                    prompt: '助产：弃置一张【杀】并选择一名其他角色',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    // 源 Card filter（L3193-3196）只 #targets==0 且 to_select~=Self，未限手牌；
                    // 空手目标可被选中（跳过弃牌仍判定），按源放开
                    filterTarget: (card, source, target) => target !== source,
                    // AI 口径：弃估值最低的【杀】（同风堇·虹光 ai1 范式）
                    ai1: (card) =>
                        typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                    // AI 口径：收益=弃其1手牌（有则≈1）+判定命中视为【杀】（概率≈异常种类×3/13）；
                    // 期望≥1.5（约抵弃【杀】成本）的敌方才选，否则负分取消（源 L3216-3250）
                    ai2: (target) => {
                        if (target === player || get.attitude(player, target) >= 0)
                            return -1;
                        const p = Math.min(
                            1,
                            (lib.bts.api.abnormalCount(target) * 3) / 13,
                        );
                        const v =
                            (target.countCards('h') > 0 ? 1 : 0) + p * 1.5;
                        return v >= 1.5 ? v : -1;
                    },
                })
                .forResult();
        },
        async content(event, t, player) {
            await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            const x = event.targets[0]; // event=技能事件（自选弃牌/目标经 cost 拷入）
            // 目标可能在上一段结算（含弃置触发族）中阵亡：跨玩家操作前门控（死者不再弃牌/判定）。
            if (!x.isAlive()) return;
            // 源 askForCardChosen + throwCard（目标侧强制弃牌，保留在 content）；
            // 目标无手牌则跳过弃牌仅判定（源 on_use 空手可判定，L3197-3200）。
            // 唯一手牌时直接弃置，不弹单选项窗。
            if (x.countCards('h'))
                await lib.bts.api.forceDiscardOne(x, '助产：弃置一张手牌');
            // 判定：点数不大于其异常种类数的3倍
            const layers = lib.bts.api.abnormalCount(x);
            // 源 L3328：judge.who = targets[1]（判定牌归属目标）；无名杀以目标 x 发起判定等效
            //（定夺（B-05）：由 player.judge 改为目标判定）
            const judge = await x.judge((card) => true).forResult();
            // 判定「无结果」契约：判定对象死亡（judge() 不设 forceDie）/离场除名/被移除时，引擎逐步骤拦截
            //（ContentCompilerBase.js isPrevented；player.js:9482）→ event.result 永不写入，
            // forResult()=undefined = 判定未发生；牌堆+弃牌堆双空亦早退（get/index.js:3484）。
            // 须按契约终止后续（不再视为对目标使用【杀】），勿用 ?? 0 伪造点数。
            if (!judge) return;
            const num = judge.number; // forResult 判定结果：{ card, name, number, suit, color }
            if (num <= layers * 3) {
                // 源 judge.pattern "0~layers*3"
                const use = player.useCard({ name: 'sha', isCard: true }, x); // 视为【杀】
                await use;
            }
        },
        ai: {
            result: {
                player: 1,
                // 目标受损=弃1手牌（有则≈1）+判定命中追击【杀】（概率≈异常种类×3/13）
                target: (player, target) => {
                    const p = Math.min(
                        1,
                        (lib.bts.api.abnormalCount(target) * 3) / 13,
                    );
                    return -(
                        (target.countCards('h') > 0 ? 1 : 0) +
                        p * 1.5
                    );
                },
            },
        },
    },
};

export const translate = {
    bts_ch_zhenliyisheng: '真理医生',
    bts_sk_beilun: '三段悖论',
    bts_sk_beilun_ab: '悖论',
    bts_sk_beilun_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择一名其他角色，`
        + `令其附加2层${get.poptip('bts_glossary_abnormal_duanjian_faq')}（若你为${get.poptip('bts_glossary_xingqi_faq')}则改为3层），`
        + `对其造成1点伤害。`,
    bts_sk_tuili: '推理',
    bts_sk_tuili_info: `锁定技，当处于${get.poptip('bts_glossary_abnormal_duanjian_faq')}的角色受到不为你造成的伤害时，移除其1层${get.poptip('bts_glossary_abnormal_duanjian_faq')}，你视为对其使用【杀】。`,
    bts_sk_zhuchan: '助产',
    bts_sk_zhuchan_info: '结束阶段开始时，你可以弃置一张【杀】并选择一名其他角色，弃置其一张手牌，判定，若结果不大于其的异常种类数的3倍，视为对其使用【杀】。',

    '$bts_sk_beilun1': "存在即被感知——",
    '$bts_sk_beilun2': "知识既为万物尺度，定将穷尽真理、根除谬误",
    '$bts_sk_tuili1': "零分，下一个！",
    '$bts_sk_tuili2': "负分，给我滚！",
    '$bts_sk_zhuchan1': "让我来考考你",
    '$bts_sk_zhuchan2': "不能停止思考",
    '~bts_ch_zhenliyisheng': "「庸人」么…呵……",
    bts_abnormal_duanjian: '短见',
};

export const simpleTranslate = {
    bts_sk_beilun_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}，令1名其他角色+2层${get.poptip('bts_glossary_abnormal_duanjian_faq')}（${get.poptip('bts_glossary_xingqi_faq')}改为3层），你对其造成1点伤害`,
    bts_sk_tuili_info: `锁；${get.poptip('bts_glossary_abnormal_duanjian_faq')}角色受到非你的伤害时，移除1层${get.poptip('bts_glossary_abnormal_duanjian_faq')}并视为对其用杀`,
    bts_sk_zhuchan_info: '结束阶段开始时，可-1杀并选1名其他角色，若其有手牌则由其自行弃置1张手牌，随后由其判定：点数不大于其异常种类数的3倍时视为对其用杀',
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_abnormal_duanjian: {
        markKind: 'abnormal',
        glossaryId: 'bts_glossary_abnormal_duanjian_faq',
        trigger: { player: 'damageEnd' },
        forced: true,
        silent: true,
        filter(event, player) {
            return event.player === player && event.num > 0 && !!event.source;
        },
        async content(event, trigger, player) {
            game.log(
                trigger.source,
                `因${get.translation(player)}的【${get.translation('bts_abnormal_duanjian')}】，摸1张牌`,
            );
            trigger.source.draw(player, 1);
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_abnormal_duanjian_faq',
        name: '|短见|',
        info: `异常状态：由技能效果赋予；持有者受到伤害时，伤害来源摸1张牌。`,
    },
];
