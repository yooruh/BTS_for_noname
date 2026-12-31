// 卡芙卡（源 animal.lua L2328-2444）—— 颤音终结技麻痹+异常引爆、残酷锁定反击、摩挲点引爆。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';


export const sort = 'xinghelieshou';
export const title = '雷·虚无·夜将不眠'; // 属性·命途
export const intro =
    `${B('卡芙卡')}　擅长引爆异常。弃【杀】用${get.poptip('bts_sk_mosuo')}，能让同一个人身上的${get.poptip('bts_glossary_mabi_faq')}、${get.poptip('bts_glossary_abnormal_burn_faq')}和${get.poptip('bts_glossary_zhongdu_faq')}各结算一层。${get.poptip('bts_sk_chanyin')}先给${get.poptip('bts_glossary_mabi_faq')}，再一次引爆全部三类异常。` +
    `<br><b>主公</b>　自己没被【杀】指定时，可用${get.poptip('bts_sk_canku')}追刀挂${get.poptip('bts_glossary_mabi_faq')}。` +
    `<br><b>忠臣</b>　盯住威胁主公的人，必要时改选送牌。` +
    `<br><b>反贼</b>　集中给主公叠不同异常，等同伴挂好再引爆。` +
    `<br><b>内奸</b>　单挑少了追刀，留五点${get.poptip('bts_glossary_nuqi_faq')}自己挂${get.poptip('bts_glossary_mabi_faq')}并引爆。` +
    `<br><b>克制</b>　先清这三种异常，只有${get.poptip('bts_glossary_abnormal_freeze_faq')}时她用不了${get.poptip('bts_sk_mosuo')}。`;

export const character = {
    bts_ch_kafuka: {
        sex: 'female',
        group: 'xinghelieshou',
        hp: 4,
        skills: ['bts_sk_chanyin', 'bts_sk_canku', 'bts_sk_mosuo'],
    },
};

export const skill = {
    // ── 终结技·颤音（源 st_chanyin = ZeroCardViewAsSkill，L2329-2348）──
    bts_sk_chanyin: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给目标麻痹后立刻引爆全部麻痹、烧伤与中毒', tags: ['消耗异常', '即时麻痹', '终结技', '怒气终结技'],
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
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_chanyin');
            lib.bts.api.loseAngry(player, 5); // 源 L2336
            for (const t of event.targets || [])
                if (t.isIn()) await lib.bts.api.addAbnormal(t, 'numb', 1, player);
            for (const t of event.targets || [])
                await lib.bts.api.burstAbnormal(t, player); // 源 Kafuka：引爆并移除
        },
        ai: {
            // AI 口径：逐层引爆敌方异常（麻痹/烧伤各1伤害+中毒失去体力），层数越多越值；
            // 本次结算先附加1层麻痹，仍需检查异常伤害能否生效；5怒气大招收益不足时保守（源 animal.lua L2329-2348）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_chanyin'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1;
                const helpers = lib.bts.aiHelpers;
                const val = helpers.enemiesOf(player).reduce(
                    (sum, target) => sum + helpers.fullBurstLayers(player, target), 0,
                );
                if (val >= 4) return 8;
                if (val >= 2) return 6;
                return val >= 1 ? 2 : -1; // 仅1点伤害时低于出杀（杀 order≈3.2）
            },
            threaten: 2.5,
            result: {
                // 引擎会给每个候选目标叠加自身收益。不能因此多选会完全防住伤害的目标。
                player(player, target) {
                    if (!target) return 1;
                    const helpers = lib.bts.aiHelpers;
                    return helpers.isEnemyTarget(player, target) && helpers.fullBurstLayers(player, target) > 0 ? 1 : 0;
                },
                // 目标受损=层数合计（1点伤害/失去体力≈1.5评估单位，引擎 damage 卡标准）
                target(player, target) {
                    const helpers = lib.bts.aiHelpers;
                    return -helpers.damageValue(helpers.fullBurstLayers(player, target));
                },
            },
        },
    },

    // ── 锁定技·残酷（源 st_canku = TriggerSkill Compulsory TargetSpecified/DamageCaused，L2349-2408）──
    bts_sk_canku: {
        bts_profile: [
            {
                timing: '他人用杀指定目标后', condition: '自己不在目标中，选择追加杀', cost: '无',
                target: '事件关联角色', choice: '必选其一', duration: '至自身下回合开始前',
                effect: '向相同目标用杀，以麻痹替代伤害', tags: ['视为杀', '施加麻痹', '观察用杀'],
            },
            {
                timing: '他人用杀指定目标后', condition: '自己不在目标中且有牌，选择赠牌', cost: '交一张牌',
                target: '其他角色', choice: '必选其一', duration: '至受赠者回合开始前',
                effect: '给一人一张牌，暂时封锁本技能', tags: ['补给他人', '有来源获牌', '观察用杀'],
            },
        ],
        trigger: { global: 'useCard' },
        forced: true,
        filter(event, player) {
            if (event.card?.name !== 'sha') return false; // 其他角色使用【杀】
            if (event.player === player) return false;
            if (!event.targets?.length || event.targets.includes(player))
                return false; // 目标没有你
            return true; // 技能失效经 bts_sk_canku_blocker / gift_blocker 封锁，不在 filter 自判（A19）
        },
        async content(event, trigger, player) {
            // 控件须为纯字符串（[键,文案] 数组会原样成为 result.control 致下游崩溃）；文案走 set('prompt')。
            const choice = await player
                .chooseControl(
                    '视为对相同目标使用【杀】',
                    '令一名角色获得你一张牌',
                )
                .set('prompt', '残酷：选择一项')
                // AI 口径：选项1=对原【杀】目标各附加1层麻痹（伤害被转化），目标敌多友少才反击；
                // 否则选项2=送一张牌给友方（技能封至其回合开始）（源 st_canku，animal.lua L2349-2408）
                .set('ai', () => {
                    let v1 = 0; // 选项1：敌方+1（伤害转麻痹），误伤友方-1.2
                    for (const t of trigger.targets || []) {
                        if (!t.isAlive()) continue;
                        if (get.attitude(player, t) < 0) v1 += 1;
                        else v1 -= 1.2;
                    }
                    if (v1 >= 0.8) return 0;
                    if (
                        player.countCards('he') > 0 &&
                        game.hasPlayer(
                            (t) =>
                                t.isAlive() &&
                                t !== player &&
                                get.attitude(player, t) > 0,
                        )
                    )
                        return 1;
                    return 0;
                })
                .forResult();
            if (choice.index === 1) {
                if (player.countCards('he') > 0) {
                    const r = await player
                        .chooseTarget(
                            '残酷：选择一名角色获得你一张牌',
                            [1, 1],
                            // 源 L2449 全场任意；自指无意义（he 内自取自还即空转），排除之
                            (card, p, t) => t !== p,
                        )
                        // AI 口径：只送友方（敌方收益为负），缺牌友方优先；全负→选目标失败退回选项1
                        .set('ai', (t) => {
                            if (t === player) return -1;
                            const att = get.attitude(player, t);
                            if (att <= 0) return -1;
                            return att + (t.countCards('h') <= 1 ? 1 : 0);
                        })
                        .forResult();
                    if (r.bool && r.targets[0].isIn()) {
                        const target = r.targets[0];
                        // 源 L2452-2453：askForCardChosen(target, p, "he") + obtainCard
                        // —— 目标从你的手牌/装备牌中自选一张拿走
                        const pick = await target
                            .choosePlayerCard(player, 'he', true)
                            .forResult();
                        if (pick.cards?.length && target.isIn()) {
                            await player.give(pick.cards, target);
                            if (player.isAlive() && target.isAlive())
                                lib.skill.bts_sk_canku_gift_blocker.start(player, target);
                            return;
                        }
                    }
                }
                // 未能交牌，退回选项1
            }
            // 选项1：视为对相同目标使用【杀】，令技能于你下回合开始前无效（封锁器由全局规则解除）
            const targets = (trigger.targets || []).filter((t) => t.isIn());
            if (targets.length) {
                player.addSkillBlocker('bts_sk_canku_blocker');
                // 父技能已被封锁，group 不会展开。仅在本次用牌期间独立监听所有目标的伤害。
                // 内部子技能，不触发 changeSkills 事件
                player.addSkill('bts_sk_canku_numb');
                try {
                    await player.useCard(
                        {
                            name: 'sha',
                            isCard: true,
                            storage: { bts_sk_canku: true },
                        },
                        targets,
                    );
                } finally {
                    // 内部子技能，不触发 changeSkills 事件
                    player.removeSkill('bts_sk_canku_numb');
                }
            }
        },
        subSkill: {
            numb: {
                sub: true,
                sourceSkill: 'bts_sk_canku',
                charlotte: true,
                hiddenSkill: true,
                // 源 st_canku DamageCaused 分支（Skill_Compulsory）：残酷【杀】伤害改为附加麻痹，无询问。
                audio: 'bts_sk_canku',
                trigger: { source: 'damageBegin1' },
                forced: true,
                filter(event, player) {
                    return (
                        !!event.card?.storage?.bts_sk_canku && !!event.player
                    );
                },
                async content(event, trigger, player) {
                    trigger.cancel(); // 防止此伤害
                    lib.bts.api.addAbnormal(trigger.player, 'numb', 1, player); // 源 DamageCaused → 附加1层麻痹
                },
            },
        },
    },

    // 残酷封锁器：选项1 的自身封锁（至卡芙卡下回合开始）与选项2 的赠牌封锁（至目标回合开始或目标死亡），
    // 均由 rules/globalrules.js bts_gamerule_phase 定时解除；引擎经 get.is.blocked 过滤 hasSkill/getSkills（A19）。
    bts_sk_canku_blocker: {
        skillBlocker(skill) {
            return skill === 'bts_sk_canku';
        },
    },
    bts_sk_canku_gift_blocker: {
        // 每名赠牌人只等待自己的受赠者，暂时离场不改变计时关系。
        start(player, target) {
            player.setStorage('bts_sk_canku_gift_blocker', target.playerid);
            player.addSkillBlocker('bts_sk_canku_gift_blocker');
        },
        skillBlocker(skill) {
            return skill === 'bts_sk_canku';
        },
    },

    // ── 摩挲（源 st_mosuo = OneCardViewAsSkill + EventPhaseStart 询问，L2409-2444）──
    bts_sk_mosuo: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃一张杀，目标有麻痹、烧伤或中毒', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '各结算并移除一层对应异常', tags: ['弃杀', '出牌弃杀', '引爆异常'],
            },
        ],
        enable: 'phaseUse',
        filterCard(card, player) {
            return get.name(card) === 'sha';
        },
        selectCard: 1,
        position: 'h',
        prompt: '弃置一张【杀】，令一名处于麻痹/烧伤/中毒的角色各引爆并移除1层',
        filterTarget(event, player, target) {
            return (
                target !== player &&
                (lib.bts.api.getAbnor(target, 'numb') ||
                    lib.bts.api.getAbnor(target, 'burn') ||
                    lib.bts.api.getAbnor(target, 'poison'))
            );
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_mosuo');
            const target = event.targets[0];
            if (!target?.isIn()) return;
            await lib.bts.api.burstAbnormal(target, player, 1); // 源 Kafuka(p, player, 1)
        },
        ai: {
            // AI 口径：弃1杀引爆敌方各1层异常（上限2伤害+1失去体力）；读最佳敌方的异常层数定优先级
            // （源 st_mosuo，animal.lua L2409-2444）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_mosuo'))
                    return -1;
                if (!player.countCards('h', card => lib.bts.api.canDiscardSha(card, player))) return -1;
                const helpers = lib.bts.aiHelpers;
                const best = helpers.bestEnemyScore(player, target => helpers.burstKinds(player, target));
                if (!best) return -1;
                return best >= 3 ? 7 : best >= 2 ? 6 : 2; // 3类全中≥7；单类1点≈直接出杀，低优先
            },
            useful: 2,
            value: 4,
            result: {
                target(player, target) {
                    const helpers = lib.bts.aiHelpers;
                    return -helpers.damageValue(helpers.burstKinds(player, target));
                },
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_kafuka_skin1': '皮肤1',
    'bts_ch_kafuka_skin2': '皮肤2',
    'bts_ch_kafuka_skin3': '皮肤3',
    'bts_ch_kafuka_skin4': '皮肤4',
    'bts_ch_kafuka_skin5': '皮肤5',
    'bts_ch_kafuka_skin6': '皮肤6',
    'bts_ch_kafuka_skin7': '皮肤7',
    'bts_ch_kafuka_skin8': '皮肤8',
    'bts_ch_kafuka_skin9': '皮肤9',
    bts_ch_kafuka: '卡芙卡',
    bts_sk_chanyin: '悲剧尽头的颤音',
    bts_sk_chanyin_ab: '颤音',
    bts_sk_chanyin_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `这些角色各附加1层${get.poptip('bts_glossary_mabi_faq')}，然后令这些角色各结算并移除全部${get.poptip('bts_glossary_mabi_faq')}、${get.poptip('bts_glossary_abnormal_burn_faq')}、${get.poptip('bts_glossary_zhongdu_faq')}。`,
    bts_sk_canku: '残酷',
    bts_sk_canku_info: `锁定技，当其他角色使用【杀】指定目标后，若目标没有你，你选择一项：1.视为对相同目标使用【杀】且令此技能于你下回合开始前无效，若如此做，当你以此法对目标角色造成伤害时，防止此伤害，令其附加1层${get.poptip('bts_glossary_mabi_faq')}；2.令一名角色获得你一张牌，此技能于其回合开始前无效。`,
    bts_sk_mosuo: '摩挲',
    bts_sk_mosuo_info: `出牌阶段，你可以弃置一张【杀】并选择一名处于${get.poptip('bts_glossary_mabi_faq')}/${get.poptip('bts_glossary_abnormal_burn_faq')}/${get.poptip('bts_glossary_zhongdu_faq')}的其他角色，`
        + `令其结算并移除${get.poptip('bts_glossary_mabi_faq')}、${get.poptip('bts_glossary_abnormal_burn_faq')}、${get.poptip('bts_glossary_zhongdu_faq')}各1层。`,

    '$bts_sk_chanyin1': "美妙的时光总有尽头",
    '$bts_sk_chanyin2': "该说再见了…BONG",
    '$bts_sk_canku1': "放轻松",
    '$bts_sk_canku2': "站好了",
    '$bts_sk_mosuo1': "很快就好",
    '$bts_sk_mosuo2': "这样会痛么？",
    '~bts_ch_kafuka': "这还…不是结局",
};

export const simpleTranslate = {
    bts_sk_chanyin_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}令至少1名其他角色各+1层${get.poptip('bts_glossary_mabi_faq')}，`
        + `然后各结算并移除全部${get.poptip('bts_glossary_mabi_faq')}/${get.poptip('bts_glossary_abnormal_burn_faq')}/${get.poptip('bts_glossary_zhongdu_faq')}`,
    bts_sk_canku_info: `锁；其他角色用杀指定目标后，若目标中没有你，你选择一项：1.视为对相同目标用杀（此杀伤害改为令目标+1层${get.poptip('bts_glossary_mabi_faq')}），此技能于你下回合开始前无效；2.令一名其他角色选择并获得你的一张手牌或装备牌，此技能于其回合开始前无效（未能获得时执行1）`,
    bts_sk_mosuo_info: `出牌阶段，-1杀，选1名有${get.poptip('bts_glossary_mabi_faq')}、${get.poptip('bts_glossary_abnormal_burn_faq')}或${get.poptip('bts_glossary_zhongdu_faq')}的其他角色，其这三类异常各结算并移除1层`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
