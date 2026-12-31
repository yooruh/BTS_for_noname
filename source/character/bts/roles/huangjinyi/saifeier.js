// 赛飞儿（源 animal.lua L8111-8222）—— 主顾、欺诈与顺手牵羊追击。
// 技能：敬上（终结技·顺手+诅咒）、热情（顺手标主顾/主顾受伤积欺诈+追杀）、套银（结束阶段顺手+混乱）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '量子·虚无·捷足的羁客'; // 属性·命途
export const intro =
    `${B('赛飞儿')}　靠偷牌选定集火目标。单独对一人用【顺手牵羊】，他就成了${get.poptip('bts_glossary_zhugu_faq')}。别人打伤${get.poptip('bts_glossary_zhugu_faq')}时你能追杀，攒下的${get.poptip('bts_glossary_qizha_faq')}又能让${get.poptip('bts_sk_jingshang')}附加${get.poptip('bts_curse')}。` +
    `<br><b>主公</b>　用${get.poptip('bts_sk_taoyin')}盯住近身的反贼。` +
    `<br><b>忠臣</b>　等主公准备出手再选${get.poptip('bts_glossary_zhugu_faq')}，别中途换人。` +
    `<br><b>反贼</b>　偷主公的牌，让同伴先打伤他。` +
    `<br><b>内奸</b>　单挑后没人替你触发追杀，靠${get.poptip('bts_sk_taoyin')}拆防具、挂${get.poptip('bts_glossary_abnormal_confuse_faq')}。` +
    `<br><b>克制</b>　拉开距离，或在她结束阶段前拆掉用来发动${get.poptip('bts_sk_taoyin')}的【杀】。`;

export const character = {
    bts_ch_saifeier: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_jingshang', 'bts_sk_reqing', 'bts_sk_taoyin'],
    },
};

export const skill = {
    // ── 终结技·敬上（源 st_jingshang = SkillCard + ZeroCardViewAsSkill，L8112-8139）──
    // 出牌阶段，失5怒气，对攻击范围内一名区域有牌的角色视为使用【顺手牵羊】；
    // 弃置全部欺诈标记，其附加 欺诈数/4（星启为3） 层诅咒。
    bts_sk_jingshang: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒，范围内有牌目标', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '视为顺手牵羊，按欺诈数施加诅咒', tags: ['取牌', '施加诅咒', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L8137）：怒气≥5（无名杀把选目标条件并入 filter 可行性）
            return (
                lib.bts.api.getAngry(player, 5) &&
                game.hasPlayer(
                    (target) =>
                        target !== player &&
                        player.distanceTo(target) <= player.getAttackRange() &&
                        target.countCards('hej') > 0,
                )
            );
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L8118）：目标 ≠ 自己、不空区域、在攻击范围内
            return (
                target !== player &&
                player.distanceTo(target) <= player.getAttackRange() &&
                target.countCards('hej') > 0
            );
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_jingshang');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 5); // 源 L8121：LoseAngry(player, 5)
            // 源 L8122：ViewAsCardOnly "snatch" —— 视为使用【顺手牵羊】
            const fraud = player.countMark('bts_mk_qizha');
            lib.bts.api.removeMark(player, 'bts_mk_qizha', fraud); // 源 L8126：loseAllMarks(@qizha)
            await player.useCard(
                {
                    name: 'shunshou',
                    isCard: true,
                    storage: { bts_sk_jingshang: true },
                },
                target,
            );
            // 源 L8123-8127：n = 欺诈数/4（星启为3），AddCurse(targets[1], nil, n, player)
            const divisor = lib.bts.api.god(player) ? 3 : 4;
            const curse = Math.floor(fraud / divisor);
            if (curse > 0) lib.bts.api.addCurse(target, curse);
        },
        ai: {
            // AI 口径：怒气≥5 且攻击范围内有带牌目标（filter 同门）；收益=视为【顺手牵羊】夺1张＋
            // 弃全部欺诈换诅咒（每4层1枚、星启3层1枚；诅咒=目标下次受伤追加等量并清空）
            //（源 animal.lua L8112-8139；源 AI max_jingshang=Snatch+2，StarRail-ai.lua L979-1002）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_jingshang')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 怒气<5 且无额外怒气上限：不可用
                const fraud = player.countMark('bts_mk_qizha');
                const curse = Math.floor(
                    fraud / (lib.bts.api.god(player) ? 3 : 4),
                );
                let value = 6; // 顺手牵羊：夺1张牌（约2~4分）
                value += Math.min(2, curse * 0.8); // 诅咒：每枚≈下次受伤+1（延迟收益）
                return Math.min(9, value);
            },
            result: {
                player: 1, // 夺得1张牌入己手
                // 目标受损：失1张牌＋诅咒（下次受伤追加等量）
                target: (player, target) => {
                    const fraud = player.countMark('bts_mk_qizha');
                    const curse = Math.floor(
                        fraud / (lib.bts.api.god(player) ? 3 : 4),
                    );
                    return -(1.6 + Math.min(2, curse * 0.8));
                },
            },
        },
    },

    // ── 锁定技·热情（源 st_reqing = TriggerSkill Compulsory TargetSpecified/Damaged，L8141-8173）──
    // 你用【顺手牵羊】指定唯一目标后：其获得1枚主顾标记，其他角色失去全部主顾标记；
    // 主顾受伤时你获得等量欺诈，若伤害来源不为你，可视为对其使用【杀】（每回合限一次）。
    bts_sk_reqing: {
        bts_profile: [
            {
                timing: '主顾受伤时', condition: '以顺手牵羊指定唯一目标设主顾', cost: '无',
                target: '事件关联角色', choice: '自动含可选分支', duration: '按效果结算',
                effect: '积累欺诈，他人造成伤害时可追杀', tags: ['观察伤害', '视为杀', '爱诗受益'],
            },
        ],
        trigger: { player: 'useCard', global: 'damageEnd' },
        forced: true,
        filter(event, player, triggername) {
            if (triggername === 'useCard')
                // 源 L8148：使用【顺手牵羊】且仅指定一个目标
                return (
                    event.card?.name === 'shunshou' &&
                    event.targets?.length === 1
                );
            // 源 L8157：拥有主顾标记的角色受到伤害
            return event.player?.countMark('bts_mk_zhugu') > 0 && event.num > 0;
        },
        async content(event, trigger, player) {
            if (event.triggername === 'useCard') {
                // 源 L8150-8153：全场清空主顾标记，目标获得1枚
                // 含死者（源 getAllPlayers 清标记，V2.5 §四-C）：includeOut = true
                const target = trigger.targets[0];
                for (const current of lib.bts.api.seatOrder(
                    game.filterPlayer(
                        (current) => current.countMark('bts_mk_zhugu') > 0,
                        [],
                        true,
                    ),
                )) {
                    lib.bts.api.removeMark(current, 'bts_mk_zhugu', current.countMark('bts_mk_zhugu'));
                }
                lib.bts.api.addMark(target, 'bts_mk_zhugu', 1);
                return;
            }
            // 源 L8159：p:gainMark("@qizha", damage.damage)（trigger=damageEnd 事件）
            const target = trigger.player;
            lib.bts.api.addMark(player, 'bts_mk_qizha', trigger.num);
            // 源 L8160-8164：伤害来源不为你且每回合未用过 → 视为对受伤者使用【杀】
            if (
                !trigger.source ||
                trigger.source === player ||
                player.getStorage('bts_mk_reqing-clear', 0) > 0
            )
                return;
            const choice = await player
                .chooseBool(
                    `热情：是否视为对${get.translation(target)}使用【杀】？`,
                )
                // AI 口径：只追击存活敌方，且【杀】须能作用于目标（含距离限制；避免白耗每回合限次）
                .set('ai', () => {
                    if (!target.isAlive()) return false;
                    if (get.attitude(player, target) >= 0) return false;
                    return player.canUse({ name: 'sha', isCard: true }, target);
                })
                .forResult();
            if (!choice.bool) return;
            // 源 L8162-8164：非组合形态时标记本回合已用（组合形态不限次）
            if (!player.hasSkill('bts_sk_aishi'))
                player.setStorage('bts_mk_reqing-clear', 1, true);
            await player.useCard(
                { name: 'sha', isCard: true, storage: { bts_sk_reqing: true } },
                target,
            );
        },
    },

    // ── 触发技·套银（源 st_taoyin = TriggerSkill EventPhaseStart Finish + OneCardViewAsSkill，L8175-8221）──
    // 结束阶段开始时，可弃置一张【杀】并选择距离1以内一名区域有牌的其他角色，
    // 视为对其使用【顺手牵羊】，其附加1层混乱异常。
    bts_sk_taoyin: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '弃杀，距离一以内有牌目标', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '视为顺手牵羊并附加混乱', tags: ['弃杀', '取牌', '施加混乱'],
            },
        ],
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 源 L8210-8216：结束阶段且存在距离1内不空区域的角色
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer(
                    (target) =>
                        target !== player &&
                        player.distanceTo(target) <= 1 &&
                        target.countCards('hej') > 0,
                )
            );
        },
        async cost(event, trigger, player) {
            // 源 L8217：askForUseCard("@@st_taoyin") —— 仅选择弃【杀】与目标，弃牌移入 content 结算
            event.result = await player
                .chooseCardTarget({
                    prompt: '套银：弃置一张【杀】并选择距离1以内有牌的一名其他角色',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    selectCard: 1,
                    filterTarget: (card, source, target) =>
                        target !== source &&
                        source.distanceTo(target) <= 1 &&
                        target.countCards('hej') > 0,
                    selectTarget: 1,
                    ai1: (card) => 6 - get.value(card),
                    // AI 口径：只选敌方；视为【顺手牵羊】夺1张＋附1层混乱（其造成的伤害无效），
                    // 区域牌多者被夺价值高；全 ≤0 → 取消
                    ai2: (target) => {
                        if (target === player) return -1;
                        if (get.attitude(player, target) >= 0) return -1;
                        let s = 2.5; // 顺手牵羊≈2＋混乱≈0.5
                        s += Math.min(1, target.countCards('hej') * 0.2); // 牌多优先
                        return s;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            const target = event.targets[0];
            // 源 L8186：room:useCard snatch —— 视为使用【顺手牵羊】
            await player.useCard(
                {
                    name: 'shunshou',
                    isCard: true,
                    storage: { bts_sk_taoyin: true },
                },
                target,
            );
            // 源 L8187：AddAbnormal(targets[1], "@abnormal_confuse", 1, player)
            lib.bts.api.addAbnormal(target, 'confuse', 1, player);
        },
        ai: {
            // 发动决策在 cost 内联（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能估值——
            // 代价=弃1张【杀】；目标失1张牌＋附1层混乱（伤害无效）（源 animal.lua L8175-8221）
            result: { player: -1, target: -2 },
        },
    },
};

export const marks = {
    bts_mk_zhugu: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_zhugu_faq',
    },
    bts_mk_qizha: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_qizha_faq',
    },
    'bts_mk_reqing-clear': {
        markKind: 'record',
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_saifeier_skin1': '皮肤1',
    'bts_ch_saifeier_skin2': '皮肤2',
    'bts_ch_saifeier_skin3': '皮肤3',
    'bts_ch_saifeier_skin4': '皮肤4',
    'bts_ch_saifeier_skin5': '皮肤5',
    'bts_ch_saifeier_skin6': '皮肤6',
    'bts_ch_saifeier_skin7': '皮肤7',
    'bts_ch_saifeier_skin8': '皮肤8',
    'bts_ch_saifeier_skin9': '皮肤9',
    bts_ch_saifeier: '赛飞儿',
    bts_sk_jingshang: '猫咪怪盗，敬上！',
    bts_sk_jingshang_ab: '敬上',
    bts_sk_jingshang_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择攻击范围内一名区域里有牌的角色，`
        + `视为对其使用【顺手牵羊】。你弃置全部${get.poptip('bts_glossary_qizha_faq')}标记，其附加弃置数量/4层诅咒（若你为${get.poptip('bts_glossary_xingqi_faq')}则改为3）。`,
    bts_sk_reqing: '热情',
    bts_sk_reqing_info: `锁定技，当你使用【顺手牵羊】指定唯一目标后，其获得1枚${get.poptip('bts_glossary_zhugu_faq')}标记，其他角色失去全部${get.poptip('bts_glossary_zhugu_faq')}标记；`
        + `当拥有${get.poptip('bts_glossary_zhugu_faq')}标记的角色受到伤害时，你获得等同于伤害值的${get.poptip('bts_glossary_qizha_faq')}标记，`
        + `然后若伤害来源不为你，你可以视为对其使用【杀】（每回合限一次）。`,
    'bts_mk_reqing-clear': '热情追击已用',
    bts_sk_taoyin: '套银',
    bts_sk_taoyin_info: `结束阶段开始时，你可以弃置一张【杀】并选择距离1以内一名区域里有牌的其他角色，视为对其使用【顺手牵羊】，其附加1层${get.poptip('bts_glossary_abnormal_confuse_faq')}。`,
    bts_mk_zhugu: '主顾',
    bts_mk_qizha: '欺诈',

    '$bts_sk_jingshang1': "随便玩玩的把戏结束了",
    '$bts_sk_jingshang2': "一人传虚，万人传实。骗到你咯~",
    '$bts_sk_reqing1': "轻轻挠一下就受不了了？",
    '$bts_sk_reqing2': "猫鼠游戏，开始！",
    '$bts_sk_taoyin1': "财宝…让我吸吸！",
    '$bts_sk_taoyin2': "猫咪…大开口！",
    '~bts_ch_saifeier': "这就是…逐火……",
    bts_mk_zhugu_info: `来源：${get.poptip('bts_sk_reqing')}赋予（使用【顺手牵羊】指定唯一目标）；其受到伤害时，你+等量${get.poptip('bts_glossary_qizha_faq')}`,
};

export const simpleTranslate = {
    bts_sk_jingshang_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}，视为对攻击范围内一名区域里有牌的其他角色使用顺手牵羊；你-全部${get.poptip('bts_glossary_qizha_faq')}，其附加（弃置数÷4，若你为${get.poptip('bts_glossary_xingqi_faq')}则改为÷3，向下取整）层诅咒`,
    bts_sk_reqing_info: `锁；使用顺手牵羊指定唯一目标后，其+1${get.poptip('bts_glossary_zhugu_faq')}，其他角色-全部${get.poptip('bts_glossary_zhugu_faq')}；拥有${get.poptip('bts_glossary_zhugu_faq')}的角色受到伤害时，你+等量${get.poptip('bts_glossary_qizha_faq')}，若伤害来源存在且不为你，可视为对该受伤角色用杀（每回合限一次，拥有${get.poptip('bts_sk_aishi')}则不限次）`,
    bts_sk_taoyin_info: `结束阶段，可-1杀，视为对距离1以内一名区域里有牌的其他角色使用顺手牵羊，其+1层${get.poptip('bts_glossary_abnormal_confuse_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_zhugu_faq',
        name: '|主顾|',
        info: `赛飞儿专属：${get.poptip('bts_sk_reqing')}以【顺手牵羊】指定目标；${get.poptip('bts_glossary_zhugu_faq')}角色受伤后赛飞儿获得等量${get.poptip('bts_glossary_qizha_faq')}。`,
    },
    {
        id: 'bts_glossary_qizha_faq',
        name: '|欺诈|',
        info: `赛飞儿专属：${get.poptip('bts_glossary_zhugu_faq')}角色受伤后获得等量；${get.poptip('bts_sk_jingshang')}消耗全部，按数量令目标获得诅咒。`,
    },
];
