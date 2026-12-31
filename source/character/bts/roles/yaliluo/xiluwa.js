// 希露瓦（源 animal.lua L3365-3432）—— 热潮终结技麻痹、和弦空手回怒、电光弃杀点麻痹。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'yaliluo';
export const title = '雷·智识·贯通天穹的一曲'; // 属性·命途
export const intro =
    `${B('希露瓦')}　放弃摸牌，再弃一张【杀】用${get.poptip('bts_sk_dianguang')}，能给两层${get.poptip('bts_glossary_mabi_faq')}。对方摸牌时会掉血，还要少摸牌。三点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_rechao')}再加两层。出牌开始时空手还能靠${get.poptip('bts_sk_hexian')}回怒。` +
    `<br><b>主公</b>　有${get.poptip('bts_glossary_xingqi_faq')}时可直接用${get.poptip('bts_sk_rechao')}点人，留住摸牌阶段。` +
    `<br><b>忠臣</b>　找下一个要摸牌的反贼。` +
    `<br><b>反贼</b>　拿最后一张【杀】给主公上${get.poptip('bts_glossary_mabi_faq')}，正好空手回怒。` +
    `<br><b>内奸</b>　别每轮都放弃摸牌，手里得有【闪】。` +
    `<br><b>克制</b>　她发动${get.poptip('bts_sk_dianguang')}后手牌少，趁这时动手。`;

export const character = {
    bts_ch_xiluwa: {
        sex: 'female',
        group: 'yaliluo',
        hp: 3,
        skills: ['bts_sk_rechao', 'bts_sk_hexian', 'bts_sk_dianguang'],
    },
};

export const skill = {
    // ── 终结技·热潮（源 st_rechao = SkillCard + ZeroCardViewAsSkill，L3366-3389）──
    // 出牌阶段，失3怒气并选择至少一名处于麻痹的其他角色，这些角色各附加2层麻痹
    //（若你为星启，也可选择不处于麻痹的角色，仅附加1层）。
    bts_sk_rechao: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒，目标有麻痹', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '追加两层麻痹', tags: ['需要麻痹', '施加麻痹', '终结技', '怒气终结技'],
            },
            {
                timing: '出牌阶段', condition: '星启，3怒，目标没有麻痹', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给其一层麻痹', tags: ['施加麻痹', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L3387）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L3369）：目标 ≠ 自己且（处于麻痹 或 星启）
            return (
                target !== player &&
                (lib.bts.api.getAbnor(target, 'numb') || lib.bts.api.god(player))
            );
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_rechao');
            lib.bts.api.loseAngry(player, 3); // 源 L3372：LoseAngry(player, 3)
            for (const target of event.targets || []) {
                // 源 L3374-3376：星启且目标未麻痹 → +1，否则 +2
                const num =
                    lib.bts.api.god(player) &&
                    !lib.bts.api.getAbnor(target, 'numb')
                        ? 1
                        : 2;
                lib.bts.api.addAbnormal(target, 'numb', num, player); // 源 L3376：AddAbnormal(@abnormal_numb, n)
            }
        },
        ai: {
            // AI 口径：怒气≥3 才可用；非星启仅在敌方已处麻痹时可选（filterTarget 同门），星启可点名任意敌方
            //（未麻痹+1层/已麻痹+2层）。收益=麻痹层数（每层≈1回合：目标摸牌阶段受1点无来源伤害且额定
            //摸牌-1，回合结束自然减1层）。（源 animal.lua L3366-3389；源 AI max_rechao L2065-2096）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_rechao')) return -1;
                if (!lib.bts.api.getAngry(player, 3)) return -1; // 怒气<3 且无怒气豁免：不可用
                const god = lib.bts.api.god(player);
                let best = 0;
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    const numb = lib.bts.api.getAbnor(t, 'numb');
                    if (!numb && !god) continue; // 非星启只能选已麻痹者
                    const num = numb ? 2 : 1; // 施加层数（麻痹者+2；星启未麻痹者+1）
                    best = Math.max(best, num * 1.2);
                }
                if (!best) return -1;
                return best >= 2.4 ? 6 : 5; // 2层麻痹≈6、星启1层≈5
            },
            result: {
                player: 1,
                // 目标受损=麻痹层数×1.2（每层1回合：受1伤+少摸1牌；引擎按态度加权区敌我）
                target: (player, target) => {
                    const num =
                        lib.bts.api.god(player) &&
                        !lib.bts.api.getAbnor(target, 'numb')
                            ? 1
                            : 2;
                    return -num * 1.2;
                },
            },
        },
    },

    // ── 锁定技·和弦（源 st_hexian = TriggerSkill EventPhaseStart Play，L3391-3400）──
    // 出牌阶段开始时，若你没有手牌，你回复1点怒气。
    // 源描述 L12904「锁定技」，源代码无询问自动触发 → 标 forced 防引擎弹 chooseBool。
    bts_sk_hexian: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '手牌为零', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '回复一点怒气', tags: ['空手'],
            },
        ],
        trigger: { player: 'phaseUseBegin' },
        forced: true,
        filter(event, player) {
            // 源 L3395：出牌阶段且空手
            return player.countCards('h') === 0;
        },
        async content(event, trigger, player) {
            // 源 L3397：AddAngry(player)
            lib.bts.api.addAngry(player, 1);
        },
    },

    // ── 触发技·电光（源 st_dianguang = TriggerSkill EventPhaseStart Draw + OneCardViewAsSkill，L3402-3431）──
    // 摸牌阶段开始时，你可以弃置一张【杀】并选择一名角色，令其附加2层麻痹。
    bts_sk_dianguang: {
        bts_profile: [
            {
                timing: '摸牌阶段开始', condition: '放弃摸牌并弃一张杀', cost: '弃杀并放弃摸牌',
                target: '可选自身', choice: '可选', duration: '按效果结算',
                effect: '令一人附加两层麻痹', tags: ['弃杀', '施加麻痹'],
            },
        ],
        trigger: { player: 'phaseDrawBegin' },
        filter(event, player) {
            // 源 L3429：摸牌阶段且手牌有【杀】可弃
            return player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L3429：askForUseCard("@@st_dianguang")
            // 弃【杀】与选目标一体化：chooseCardTarget 一次对话完成选择并确认，取消即不发动。
            // AI 口径：代价=放弃摸牌（≈2张）+弃1张【杀】（≈0.8）；收益=敌方+2层麻痹（=2回合：各受1点
            // 无来源伤害+额定摸牌-1）。已是麻痹目标（续期）或血线≤2（2回合内击杀/濒死压力）时收益
            // 明确高于成本才发动；弃后至少留1张手牌防自废防御。
            // ai1/ai2 兼作发动决策：ai1 对「弃后不留手牌」的【杀】给负分，ai2 对非敌方给负分；
            // 两侧最高分≤0 时引擎自动取消（cost 型触发技不询顶层 check）。
            event.result = await player
                .chooseCardTarget({
                    prompt: '电光：弃置一张【杀】，令一名角色附加2层麻痹',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    filterTarget: () => true,
                    // AI 口径：弃分值最低的【杀】（≥6 视为过贵→放弃发动；同风堇·虹光 ai1 范式）；
                    // 手牌≤1 时无牌可留，直接给负分取消
                    ai1: (card) => {
                        if (typeof card !== 'object' || !card) return -1;
                        if (player.countCards('h') < 2) return -1;
                        return 6 - get.value(card);
                    },
                    // AI 口径：只对敌方（麻痹=减益，默认态度2会误选友方）；续期与低血线优先，
                    // 收益门槛对齐原 worth（≈3.0 明显高于成本）
                    ai2: (target) => {
                        if (
                            target === player ||
                            get.attitude(player, target) >= 0
                        )
                            return -1;
                        let s = 2.4; // 2层麻痹
                        if (lib.bts.api.getAbnor(target, 'numb')) s += 0.6; // 已有麻痹：续期
                        if (target.hp <= 2) s += 0.8; // 血线低：击杀/濒死压力
                        return s >= 3.0 ? s : -1;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // event=技能事件；cost 所选目标在技能事件 event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // cost 的弃牌移入结算
            // 源 L3408：AddAbnormal(targets[1], "@abnormal_numb", 2, player)
            lib.bts.api.addAbnormal(event.targets[0], 'numb', 2, player);
            // 源 L3570：返回 true 跳过摸牌阶段（代价=放弃本次摸牌）。phaseDrawBegin 的 trigger 即
            // phaseDraw 事件本身（loop Begin 派生点，F-07）；勿用 getParent——排除自身恒返回 {}。
            // audit-triggername: skip — trigger 是阶段事件，.name 为基名，不是触发变体判据。
            if (trigger.name === 'phaseDraw') {
                trigger.isSkipped = true;
                trigger.finish();
            }
        },
        ai: {
            // 发动决策在 cost 内联（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能估值——
            // 施动方放弃摸牌+弃1杀（记负）；目标受损=2层麻痹（源 animal.lua L3402-3431）
            result: { player: -1, target: -2.4 },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_xiluwa_skin1': '皮肤1',
    'bts_ch_xiluwa_skin2': '皮肤2',
    'bts_ch_xiluwa_skin3': '皮肤3',
    'bts_ch_xiluwa_skin4': '皮肤4',
    'bts_ch_xiluwa_skin5': '皮肤5',
    bts_ch_xiluwa: '希露瓦',
    bts_sk_rechao: '机械热潮登场！',
    bts_sk_rechao_ab: '热潮',
    bts_sk_rechao_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名处于${get.poptip('bts_glossary_mabi_faq')}的其他角色，`
        + `这些角色各附加2层${get.poptip('bts_glossary_mabi_faq')}（若你为${get.poptip('bts_glossary_xingqi_faq')}，也可选择不处于${get.poptip('bts_glossary_mabi_faq')}的角色，`
        + `仅附加1层）。`,
    bts_sk_hexian: '和弦',
    bts_sk_hexian_info: `锁定技，出牌阶段开始时，若你没有手牌，你回复1点${get.poptip('bts_glossary_nuqi_faq')}。`,
    bts_sk_dianguang: '电光',
    bts_sk_dianguang_info: `摸牌阶段开始时，你可以放弃摸牌并弃置一张【杀】并选择一名角色，令其附加2层${get.poptip('bts_glossary_mabi_faq')}。`,

    '$bts_sk_rechao1': "准备好释放自己了么？",
    '$bts_sk_rechao2': "不管是反抗，摇摆，沉沦，都将……",
    '$bts_sk_hexian1': "摇滚不止！",
    '$bts_sk_hexian2': "躁起来！",
    '$bts_sk_dianguang1': "跟上，我的节奏！",
    '$bts_sk_dianguang2': "尖叫，还不够热烈！",
    '~bts_ch_xiluwa': "演出…还没……",
};

export const simpleTranslate = {
    bts_sk_rechao_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}令至少1名处于${get.poptip('bts_glossary_mabi_faq')}的其他角色各+2层${get.poptip('bts_glossary_mabi_faq')}（${get.poptip('bts_glossary_xingqi_faq')}时也可选不处于${get.poptip('bts_glossary_mabi_faq')}的其他角色，其仅+1层${get.poptip('bts_glossary_mabi_faq')}）`,
    bts_sk_hexian_info: `锁；出牌阶段开始时，若无手牌则+1${get.poptip('bts_glossary_nuqi_faq')}`,
    bts_sk_dianguang_info: `摸牌阶段开始时，可放弃本次摸牌并-1杀，令1名角色+2层${get.poptip('bts_glossary_mabi_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
