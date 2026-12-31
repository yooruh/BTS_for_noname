// 银狼（源 animal.lua L2445-2558）—— 封号终结技诅咒+异常、程序锁定随机异常、更改链接技转移属性。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'xinghelieshou';
export const title = '量子·虚无·封禁玩家'; // 属性·命途
export const intro =
    `${B('银狼')}　专给对手添麻烦。用【杀】点人就能靠${get.poptip('bts_sk_chengxu')}附加随机异常。场上有人带属性时，出牌开始还可弃【杀】发动${get.poptip('bts_sk_genggai')}。先用${get.poptip('bts_sk_fenghao')}挂${get.poptip('bts_curse')}再打伤害。` +
    `<br><b>主公</b>　优先管住下家能出手的人。` +
    `<br><b>忠臣</b>　给主公够得着的反贼挂${get.poptip('bts_curse')}。` +
    `<br><b>反贼</b>　${get.poptip('bts_sk_fenghao')}留给主公，提醒同伴趁早补刀。` +
    `<br><b>内奸</b>　对异常多的人开${get.poptip('bts_sk_fenghao')}，能省下${get.poptip('bts_glossary_nuqi_faq')}。` +
    `<br><b>克制</b>　在她出牌前拆走【杀】，中了${get.poptip('bts_curse')}尽量别接伤害。`;

export const character = {
    bts_ch_yinlang: {
        sex: 'female',
        group: 'xinghelieshou',
        hp: 4,
        skills: ['bts_sk_fenghao', 'bts_sk_chengxu', 'bts_sk_genggai'],
    },
};

export const skill = {
    // ── 终结技·封号（源 st_fenghao = ZeroCardViewAsSkill，L2446-2470）──
    bts_sk_fenghao: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5 怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给另一人附加随机基础异常和诅咒，按其异常种类回怒', tags: ['施加诅咒', '终结技', '怒气终结技'],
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
            lib.bts.aiGuard.record(player, 'bts_sk_fenghao');
            const target = event.targets[0];
            if (!target) return;
            lib.bts.api.loseAngry(player, 5); // 源 L2452
            // st_chengxu 联动（源 TargetSpecified 先于 on_use）；随机基础异常内联
            lib.bts.api.addAbnormal(
                target,
                ['numb', 'burn', 'poison', 'sleep', 'freeze', 'fossilize'][
                    Math.floor(Math.random() * 6)
                ],
                1,
                player,
            );
            lib.bts.api.addCurse(target, lib.bts.api.god(player) ? 3 : 2, player); // 源 L2454-2455
            // 源 L2461-2462 把怒气给【目标】（笔误）；按描述「你回复」定夺为回复银狼。
            // 阈值 ≥5→2、≥3→1 按描述「大于2/4」，不随源码 >3/>5。
            const types = lib.bts.api.abnormalCount(target);
            if (types >= 5)
                lib.bts.api.addAngry(player, 2, player);
            else if (types >= 3) lib.bts.api.addAngry(player, 1, player);
        },
        ai: {
            // AI 口径：5怒气换敌方2/3层诅咒（下次受伤放大等量）+1种随机基础异常；
            // 异常种类≥3/5 时回1/2怒气，优先异常已堆积的敌人（源 animal.lua L2446-2470）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_fenghao'))
                    return -1;
                let best = 0; // 最佳敌方收益（诅咒≈0.9/层 + 随机异常，返还怒气加分）
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    let v = (lib.bts.api.god(player) ? 3 : 2) * 0.9 + 1;
                    const types = lib.bts.api.abnormalCount(t);
                    if (types >= 5) v += 1; // 回2怒气（接近抵消大招成本）
                    else if (types >= 3) v += 0.5; // 回1怒气
                    if (v > best) best = v;
                }
                if (!best) return -1;
                return best >= 3.5 ? 7 : best >= 2.5 ? 5 : 3;
            },
            threaten: 2,
            result: {
                player: 1,
                // 目标受损=诅咒放大器+随机异常；异常种类≥3者额外优先（怒气返还驱动）
                target: (player, target) => {
                    const curse = lib.bts.api.god(player) ? 3 : 2;
                    return -(
                        curse * 0.9 +
                        0.8 +
                        (lib.bts.api.abnormalCount(target) >= 3 ? 0.4 : 0)
                    );
                },
            },
        },
    },

    // ── 锁定技·程序（源 st_chengxu = TriggerSkill Compulsory TargetSpecified/MarkChanged，V2.5）──
    bts_sk_chengxu: {
        bts_profile: [
            {
                timing: '发动封号、更改、用杀指定目标或回合内他人获附加时', condition: '锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '给目标施加随机基础异常', tags: ['施加随机异常', '用杀受益'],
            },
        ],
        // 源为锁定触发技（Skill_Compulsory）、非终结技本体 → 勿标 bts_ultimate（S-B/缇宝忙碌先例）。
        // V2.5 描述：「当你发动终结技、使用【杀】指定一个目标后，或当其他角色于你的回合内
        // 附加或移除属性后，其附加一种随机基础异常」——新增「终结技」与「移除属性」两条入口。
        trigger: { player: ['useCard', 'useSkillAfter'] },
        forced: true,
        filter(event, player, triggername) {
            if (triggername === 'useSkillAfter')
                return lib.skill[event.skill]?.bts_ultimate === true; // 发动终结技
            return event.card?.name === 'sha' && event.targets?.length; // 使用【杀】指定目标后
        },
        async content(event, trigger, player) {
            const pick = ['numb', 'burn', 'poison', 'sleep', 'freeze', 'fossilize'][
                Math.floor(Math.random() * 6)
            ];
            // useSkillAfter 事件不复制 useSkill 的 targets → 读触发源事件 trigger.targets
            const list =
                event.triggername === 'useSkillAfter'
                    ? trigger.targets || []
                    : trigger.targets || [];
            for (const t of list.filter((t) => t.isAlive()))
                lib.bts.api.addAbnormal(t, pick, 1, player);
        },
        group: ['bts_sk_chengxu_nature'],
        subSkill: {
            nature: {
                // 源 st_chengxu MarkChanged 分支（Skill_Compulsory，无询问）→ forced。
                // V2.5：gain>0 → gain<0 为新增，且描述写明「附加或移除属性」→ 两个事件都接。
                audio: 'bts_sk_chengxu',
                trigger: { global: ['addMark', 'removeMark'] },
                forced: true,
                filter(event, player) {
                    // 其他角色于你的回合内获得/失去属性
                    return (
                        _status.currentPhase === player &&
                        typeof event.markName === 'string' &&
                        event.markName.startsWith('bts_n_')
                    );
                },
                async content(event, trigger, player) {
                    lib.bts.api.addAbnormal(
                        trigger.player,
                        ['numb', 'burn', 'poison', 'sleep', 'freeze', 'fossilize'][
                            Math.floor(Math.random() * 6)
                        ],
                        1,
                        player,
                    );
                },
            },
        },
    },

    // ── 出牌阶段开始·更改（源 st_genggai = TriggerSkill EventPhaseStart + OneCardViewAsSkill，V2.5 L3309-3345）──
    // V2.5 重做：只能出牌阶段开始时发动；目标由「有属性者 + 另一角色继承」改为
    // 「弃【杀】选一名其他角色，其附加场上有属性中的随机一种」。
    bts_sk_genggai: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '有人持有元素，弃杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '从有属性的角色中随机复制元素给另一人', tags: ['弃杀', '需要元素', '附元素'],
            },
        ],
        trigger: { player: 'phaseUseBegin' },
        filter(event, player) {
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((p) => lib.bts.api.getNature(null, p))
            );
        },
        async cost(event, trigger, player) {
            event.result = await player
                .chooseCardTarget({
                    prompt: '更改：弃置一张【杀】，令一名其他角色附加场上随机一种属性',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) => target !== source,
                    // cost 型触发技由内联 ai 决定是否发动：有敌方才换（属性会使程序追加异常）
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) =>
                        get.attitude(player, target) < 0 ? 2 : -1,
                })
                .forResult();
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_genggai');
            await player.discard(event.cards);
            const target = event.targets[0];
            if (!target) return;
            // 源 on_use：收集全场有属性者的属性 → 随机取一种 AddNature(targets[1], nature[rand])
            const natures = [];
            for (const p of game.filterPlayer(
                (p) => lib.bts.api.getNature(null, p),
            ))
                natures.push(lib.bts.api.getNature(null, p));
            if (!natures.length) return;
            await lib.bts.api.addNature(
                target,
                natures[Math.floor(Math.random() * natures.length)],
            );
            // 随机异常不再由本技能内联（程序已监听「属性获得」自动追加）
        },
        ai: {
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_genggai')) return -1;
                if (!game.hasPlayer((p) => lib.bts.api.getNature(null, p))) return -1;
                const sha = player.countCards('h', (c) => get.name(c) === 'sha');
                if (!sha) return -1;
                return sha >= 2 ? 4 : 2;
            },
            result: { target: -1.2 },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_yinlang_skin1': '皮肤1',
    'bts_ch_yinlang_skin2': '皮肤2',
    'bts_ch_yinlang_skin3': '皮肤3',
    bts_ch_yinlang: '银狼',
    bts_sk_fenghao: '账号已封禁',
    bts_sk_fenghao_ab: '封号',
    bts_sk_fenghao_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择一名其他角色，`
        + `先令其附加1层随机${get.poptip('bts_glossary_jichu_abnormal_faq')}，再附加2层诅咒，若你为${get.poptip('bts_glossary_xingqi_faq')}，额外附加1层，若其拥有的异常种类数大于2/4，你回复1/2点${get.poptip('bts_glossary_nuqi_faq')}。`,
    bts_sk_chengxu: '程序',
    bts_sk_chengxu_info: `锁定技，当你发动${get.poptip('bts_glossary_ultimate_faq')}或使用【杀】指定目标后，这些目标各附加1层随机${get.poptip('bts_glossary_jichu_abnormal_faq')}（同一次结算的目标共享同一种异常）；你的回合内，任意角色（含你）增加或移除属性标记后，该角色附加1层随机${get.poptip('bts_glossary_jichu_abnormal_faq')}。`,
    bts_sk_genggai: '更改',
    bts_sk_genggai_info: '出牌阶段开始时，若场上有属性，你可以弃置一张【杀】并选择一名其他角色，随机从场上有属性的角色中选取一名，将其属性附加给目标。',

    '$bts_sk_fenghao1': "战斗体验该优化了",
    '$bts_sk_fenghao2': "哼，就这速度？太慢了！",
    '$bts_sk_chengxu1': "这么快就上钩了",
    '$bts_sk_chengxu2': "这次能让我玩得开心点么？",
    '$bts_sk_genggai1': "来点刺激的",
    '$bts_sk_genggai2': "百分百弱点击破",
    '~bts_ch_yinlang': "我…",
};

export const simpleTranslate = {
    bts_sk_fenghao_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}并选1名其他角色，先令其附加1层随机基础异常（麻痹、烧伤、中毒、睡眠、冻结或石化之一），再+2层${get.poptip('bts_curse')}（若你为${get.poptip('bts_glossary_xingqi_faq')}额外+1层）；随后若其异常种类不少于5种则你+2${get.poptip('bts_glossary_nuqi_faq')}，否则若不少于3种则你+1${get.poptip('bts_glossary_nuqi_faq')}`,
    bts_sk_chengxu_info: `锁；你发动${get.poptip('bts_glossary_ultimate_faq')}或使用杀指定目标后，这些目标各+1层随机${get.poptip('bts_glossary_jichu_abnormal_faq')}（同一次共享同一种）；你的回合内任意角色（含你）增加或移除属性标记后，该角色+1层随机${get.poptip('bts_glossary_jichu_abnormal_faq')}`,
    bts_sk_genggai_info: '出牌阶段开始时，若场上有属性，可-1杀选择1名其他角色，将场上随机一名有属性角色的属性附加给目标',
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
