// 翡翠（源 animal.lua L4797-4899）—— BOSS/高数值示例
// 狱契终结技消耗怒气打量子属性通常伤害并积累狱契；肆保给无契约者附加契约祝福；
// 烁牙在你或契约者造成伤害后累计烁牙，攒满8枚对全部受害者挥出量子【杀】。
import {
    lib,
    game,
    ui,
    get,
    ai,
    _status,
    X,
    Y,
    Z,
    styleText,
    B,

} from '../../shared.js';
import { extensionPath } from '../../../../tool/utils/paths.js';

export const sort = 'gongsi';
export const title = '量子·智识·慈玉女士'; // 属性·命途
export const intro =
    `${B('翡翠')}　自己或有${get.poptip('bts_glossary_bless_yingzi_faq')}的人打出伤害，都能攒${get.poptip('bts_sk_shuoya')}。没人有${get.poptip('bts_glossary_bless_yingzi_faq')}时，出牌开始可弃【杀】给队友${get.poptip('bts_glossary_bless_yingzi_faq')}。先用${get.poptip('bts_sk_yuqi')}打伤几人，攒够八枚${get.poptip('bts_sk_shuoya')}就能追杀旧目标。` +
    `<br><b>主公</b>　先标记能威胁你的几名反贼。` +
    `<br><b>忠臣</b>　把${get.poptip('bts_glossary_bless_yingzi_faq')}给能连续出伤的人。` +
    `<br><b>反贼</b>　先用${get.poptip('bts_sk_yuqi')}打到主公，后面追杀还能消耗标记封住响应。` +
    `<br><b>内奸</b>　进单挑前留好${get.poptip('bts_sk_yuqi')}标记，靠自己的伤害凑追击。` +
    `<br><b>克制</b>　看她离八枚还差多少，快满时先保血，光留【闪】未必管用。`;

export const character = {
    bts_ch_feicui: {
        sex: 'female',
        group: 'gongsi',
        hp: 4,
        skills: ['bts_sk_yuqi', 'bts_sk_sibao', 'bts_sk_shuoya'],
    },
};

export const skill = {
    // ── 终结技·狱契（源 st_yuqi，L4799-4818）──
    bts_sk_yuqi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '对目标造成伤害并积累标记', tags: ['直接伤害', '终结技', '怒气终结技'],
            },
        ],
        bts_nature_player: { angry: 5 },
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // enabled_at_play：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(event, player, target) {
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_yuqi');
            lib.bts.api.loseAngry(player, 5); // 源 L4806
            lib.bts.api.addMark(player, 'bts_sk_yuqi', 2); // 获得2枚狱契标记（源 L4807）
            for (const t of event.targets || []) {
                // 1点量子属性通常伤害：reason 带 _common（普通伤害不可被强化）+ 元素暗。
                // player.damage() 不读取任意对象字段，需先创建事件再附加扩展元数据。
                const damage = t.damage(player, 1, 'nocard');
                damage.reason = 'bts_sk_yuqi_bts_reason_common_dark';
                lib.bts.api.setDamageNature(damage, 'dark');
                await damage;
            }
        },
        ai: {
            // AI 口径：怒气≥5（filter 同门）；失5怒对每名敌人1点暗伤（星启：全局必杀基数+1→2点；
            // 元素相克再+1）并自得2枚狱契（烁牙满8时弃1枚令量子【杀】不可响应）；怒≥7（留一发余量）时更积极
            //（源 animal.lua L4799-4818；可选链守卫写法保留）
            order(item, player) {
                if (lib.bts?.aiGuard?.blocked(player, 'bts_sk_yuqi'))
                    return -1;
                return lib.bts.api.getAngry(player) >= 7 ? 6 : 3;
            },
            threaten: 3,
            result: {
                player: 1, // 得2枚狱契
                // 对敌：1点暗伤（星启2点）＋相克+1；击杀加分
                target: (player, target) => {
                    const d = lib.bts.api.god(player) ? 2 : 1;
                    let v = d * 1.5;
                    const nat = lib.bts.api.getNature(null, target);
                    if (nat && nat !== 'dark') v += 1.5;
                    if (target.hp <= d) v += 2.5;
                    return -v;
                },
            },
        },
    },

    // ── 肆保（源 st_sibao，L4820-4852；对应源 Play 阶段开始时强制发动）──
    bts_sk_sibao: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '无人有英姿，弃杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给另一人三层英姿', tags: ['弃杀', '赠英姿'],
            },
        ],
        trigger: { player: 'phaseUseBegin' },
        filter(event, player) {
            // 若没有角色拥有契约祝福；且手牌有【杀】可弃（源 askForUseCard 的 Slash 限定——
            // 无杀时不可发动，否则空跑一轮询问后取消）；另需存在其他存活角色（filterTarget 要求 t!==p）
            return (
                !game.hasPlayer(
                    (p) => p.isAlive() && lib.bts.api.getBless(p, 'yingzi'),
                ) &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((target) => target !== player && target.isAlive())
            );
        },
        async cost(event, trigger, player) {
            // 选目标与弃【杀】一体化：chooseCardTarget 一次对话完成选择并确认，取消即不发动。
            // 发动决策由 ai1/ai2 承担（两侧最高分≤0→引擎自动取消）。
            event.result = await player
                .chooseCardTarget({
                    prompt: '肆保：选择一名其他角色，弃置一张【杀】令其附加3层契约祝福',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) =>
                        target !== source,
                    // AI 口径：代价=献出价值最低的【杀】；分值≤0（杀太珍贵）则整体取消发动
                    ai1: (card) =>
                        typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                    // AI 口径：契约祝福=额定摸牌+1（3层≈3回合）且其造成伤害助烁牙累积 → 只给友军，
                    // 属性型盟友更优；敌方/中立不给分（全部非友军→取消）（源 animal.lua L4820-4852）
                    ai2: (target) => {
                        const attitude = get.attitude(player, target);
                        if (attitude <= 0) return -1;
                        let v = 2 + attitude / 2;
                        if (lib.bts.api.naturePlayer(target)) v += 1;
                        return v;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_sibao');
            // cost 所选【杀】在技能事件 event.cards，结算弃置（源 L4826）
            await player.discard(event.cards);
            lib.bts.api.addBless(event.targets[0], 'yingzi', 3, player); // 源 L4827
        },
        ai: {
            // 触发技+cost：此 order 与 content 首行 record 为 aiGuard 既有接线（按批次要求保留）；
            // 发动与否的实际决策在 cost 内联 ai（cost 型触发技无默认 chooseBool 读取点）
            order(item, player) {
                return lib.bts.aiGuard.blocked(player, 'bts_sk_sibao') ? -1 : 5;
            },
        },
    },

    // ── 锁定技·烁牙（源 st_shuoya，L4854-4899）──
    bts_sk_shuoya: {
        bts_profile: [
            {
                timing: '自己或英姿角色造成伤害后', condition: '锁定，累积至八枚', cost: '无',
                target: '事件关联角色', choice: '自动含可选分支', duration: '按效果结算',
                effect: '对曾被自己伤害的角色视为用杀', tags: ['视为杀', '观察英姿伤害'],
            },
        ],
        bts_nature_player: { mark: 'bts_sk_shuoya', above: 4 },
        trigger: { global: 'damageEnd' },
        forced: true,
        filter(event, player) {
            // 你 或 拥有契约祝福的角色 造成伤害
            if (!event.source || !event.player) return false;
            if (event.source === player) return true;
            return lib.bts.api.getBless(event.source, 'yingzi');
        },
        async content(event, trigger, player) {
            // 记录所有受到过由你造成的伤害的角色（trigger=damageEnd 事件）
            player.storage.bts_damagedBy ??= [];
            if (!player.storage.bts_damagedBy.includes(trigger.player)) {
                player.storage.bts_damagedBy.push(trigger.player);
            }
            lib.bts.api.addMark(player, 'bts_sk_shuoya', 1); // 获得1枚烁牙标记（源 L4869）
            if (player.countMark('bts_sk_shuoya') < 8) return;
            // 攒满8枚：弃8枚烁牙，视为对所有受到过由你造成的伤害的角色使用量子【杀】
            lib.bts.api.removeMark(player, 'bts_sk_shuoya', 8);
            // 源 L5406：量子【杀】目标须在你的攻击范围内（canSlash 范围判定）
            const targets = (player.storage.bts_damagedBy || []).filter(
                (p) => p.isAlive() && player.inRange(p),
            );
            if (!targets.length) return;
            const use = player.useCard(
                { name: 'sha', isCard: true, storage: { _btsNature: 'dark' } },
                targets,
            );
            // 有狱契时，本体 directHit 集合会让此次【杀】无法被目标响应。
            if (player.countMark('bts_sk_yuqi') > 0) {
                lib.bts.api.removeMark(player, 'bts_sk_yuqi', 1);
                // 事件刚创建、未开始结算：本体还没在 useCard 内容里把 directHit 转成数组，
                // 此刻不能 addArray；直接以数组赋值——本体的初始化只对“非数组”补空数组，
                // 该值会被保留并在此【杀】的逐目标结算中生效。slice 断开与事件 targets 的引用。
                use.directHit = targets.slice();
                game.log(player, '弃1枚狱契标记，令此【杀】不能被响应');
            }
            await use;
        },
        // 攒标进度在头像可见（真技能 mark:true 范式，素材文件名即技能 ID）
        mark: true,
        intro: {
            name: '烁牙',
            content: (storage) =>
                `当前有${storage}枚烁牙；达到8枚时弃8枚，视为对所有受到过由你造成的伤害的角色使用量子【杀】。`,
        },
        markimage: `${extensionPath}/image/mark/bts_sk_shuoya.png`,
    },
};

export const translate = {
    bts_ch_feicui: '翡翠',
    bts_sk_yuqi: '堕此欲渊，立此狱契',
    bts_sk_yuqi_ab: '狱契',
    bts_sk_yuqi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并对至少一名其他角色造成1点${get.poptip('bts_glossary_nature_dark_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}，`
        + `获得2枚${get.poptip('bts_sk_yuqi')}标记。`,
    bts_sk_sibao: '肆保',
    bts_sk_sibao_info: `出牌阶段开始时，若没有角色拥有${get.poptip('bts_glossary_bless_yingzi_faq')}，你可以弃置一张【杀】并选择一名其他角色，令其附加3层${get.poptip('bts_glossary_bless_yingzi_faq')}。`,
    bts_sk_shuoya: '烁牙',
    bts_sk_shuoya_info: `锁定技，当你或拥有${get.poptip('bts_glossary_bless_yingzi_faq')}的角色造成伤害后，你获得1枚${get.poptip('bts_sk_shuoya')}标记，`
        + `若你拥有至少8枚${get.poptip('bts_sk_shuoya')}标记，你弃8枚${get.poptip('bts_sk_shuoya')}标记，视为对所有受到过由你造成的伤害的角色使用量子【杀】，`
        + `若你拥有${get.poptip('bts_sk_yuqi')}标记，你弃1枚${get.poptip('bts_sk_yuqi')}标记，令此【杀】不能被响应。`,

    '$bts_sk_yuqi1': "协定已成",
    '$bts_sk_yuqi2': "以此为据，也就再无反悔的余地…你我都是",
    '$bts_sk_sibao1': "嗯。可别让我失望",
    '$bts_sk_sibao2': "哼，要说到做到哦~",
    '$bts_sk_shuoya1': "我看看，谁是食言的坏孩子？",
    '$bts_sk_shuoya2': "怎么了，还想继续自讨苦吃？",
    '~bts_ch_feicui': "是我失算了…",
};

export const simpleTranslate = {
    bts_sk_yuqi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}对至少1名其他角色造成1点${get.poptip('bts_glossary_nature_dark_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}，`
        + `+2${get.poptip('bts_sk_yuqi')}`,
    bts_sk_sibao_info: `出牌阶段开始时，若无人拥有${get.poptip('bts_glossary_bless_yingzi_faq')}，可-1杀令1名其他角色+3层${get.poptip('bts_glossary_bless_yingzi_faq')}`,
    bts_sk_shuoya_info: `锁；你或拥有${get.poptip('bts_glossary_bless_yingzi_faq')}的角色造成伤害后，你+1枚${get.poptip('bts_sk_shuoya')}；达到8枚时-8枚，视为对所有受到过你伤害的角色使用量子杀；若你有${get.poptip('bts_sk_yuqi')}，可-1枚令此杀不能被响应`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
