// 波提欧（源 animal.lua L5157-5263）—— 物理属性决斗与口袋契约。
// 技能：日落（终结技·弃牌附物理+翻面+决斗）、炽烁（弃杀获口袋标记并缔约）、装填（决斗伤害时目标弃牌）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xunhaiyouxia';
export const title = '物理·巡猎·扬尘孤星'; // 属性·命途
export const intro =
    `${B('波提欧')}　弃【杀】用${get.poptip('bts_sk_chishuo')}盯住一人，接下来的【杀】都当【决斗】用。${get.poptip('bts_glossary_koudai_faq')}越多，打中后${get.poptip('bts_sk_zhuangtian')}拆的手牌越多。对方空手或进濒死才解开限制。${get.poptip('bts_sk_riluo')}还能先翻面再决斗。` +
    `<br><b>主公</b>　救人、拆牌都办完再选对手。` +
    `<br><b>忠臣</b>　挑手牌少的反贼，尽快打空他。` +
    `<br><b>反贼</b>　瞄准主公，先逼他交【杀】再开${get.poptip('bts_sk_riluo')}。` +
    `<br><b>内奸</b>　单挑时不怕选错人，留点手牌给${get.poptip('bts_sk_riluo')}。` +
    `<br><b>克制</b>　多留【杀】接招，别只攒【闪】。`;

export const character = {
    bts_ch_botiou: {
        sex: 'male',
        group: 'xunhaiyouxia',
        hp: 4,
        skills: ['bts_sk_riluo', 'bts_sk_chishuo', 'bts_sk_zhuangtian'],
    },
};

// 暂时离场不解除契约。死亡时目标已移到 game.dead，清理时也要检查。
export function chishuoTarget(player) {
    const mark = `bts_mk_botiou_target_${player.playerid}`;
    return game.players.find((target) => target.countMark(mark) > 0);
}

export function releaseChishuo(player) {
    const mark = `bts_mk_botiou_target_${player.playerid}`;
    for (const target of [...game.players, ...game.dead]) {
        const count = target.countMark(mark);
        if (count) lib.bts.api.removeMark(target, mark, count);
    }
    // 内部子技能，不触发 changeSkills 事件
    player.removeSkill('bts_sk_chishuo_buff');
}

export const skill = {
    // ── 终结技·日落（源 st_riluo = OneCardViewAsSkill + SkillCard，L5158-5183）──
    // 出牌阶段，失5怒气并弃置一张牌，令一名其他角色附加物理属性、翻面，然后视为对其使用【决斗】。
    bts_sk_riluo: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒并弃一张牌', cost: '五怒并弃牌',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '目标附加物理并翻面，再对其使用虚拟决斗', tags: ['需任意牌', '翻面', '附元素', '视为伤害锦囊', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5181）：怒气≥5 且可弃手牌
            return lib.bts.api.getAngry(player, 5) && player.countCards('h');
        },
        filterCard: () => true, // 源 filter_pattern = "."（任意一张牌）
        position: 'h',
        selectCard: 1,
        filterTarget(card, player, target) {
            // 源 Card filter（L5163）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: 1,
        logTarget: 'player',
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_riluo');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 5); // 源 L5166：LoseAngry(player, 5)
            await lib.bts.api.addNature(target, 'earth'); // 源 L5167：AddNature(targets[1], "earth")
            target.turnOver(); // 源 L5168：targets[1]:turnOver()
            // 源 L5169：ViewAsCardOnly "duel" —— 视为使用【决斗】
            await player.useCard({ name: 'juedou', isCard: true }, target);
        },
        ai: {
            // AI 口径：怒气≥5＋有手牌可弃（filter 同门）；失5怒弃1牌换目标翻面（跳过其下回合，强控场）
            // ＋【决斗】期望1点伤害；已是背面的目标会被翻回正面（跳过失效）应回避；击杀加分
            //（源 animal.lua L5158-5183）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_riluo')) return -1;
                if (!lib.bts.api.getAngry(player, 5) || !player.countCards('h'))
                    return -1; // filter 同门
                let best = 0;
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    let v = 4; // 翻面（跳过下回合）2.5＋【决斗】期望1点1.5
                    if (t.isTurnedOver()) v -= 4; // 本次会将其翻回正面：等于帮其恢复行动
                    if (t.hp <= 1) v += 2.5; // 决斗击杀
                    if (v > best) best = v;
                }
                if (best <= 0) return -1;
                return best >= 6 ? 8 : best >= 4 ? 6 : best >= 2 ? 4 : 2;
            },
            result: {
                // 对敌：翻面（跳过下回合）＋【决斗】期望1伤；已翻面者翻回正面→目标获益（AI 不选）
                target: (player, target) => {
                    let harm = 4; // 翻面2.5＋决斗1.5
                    if (target.isTurnedOver()) harm = -1; // 翻回正面：目标获益
                    if (target.hp <= 1) harm += 2.5;
                    return -harm;
                },
            },
        },
    },

    // ── 主动技·炽烁（源 st_chishuo = OneCardViewAsSkill + TriggerSkill，L5185-5236）──
    // 出牌阶段，弃置一张【杀】，获得1枚口袋标记并指定一名其他角色为契约目标。
    // 缔约期间你的手牌【杀】视为【决斗】（源 #st_chishuo FilterSkill L5517-5529）；
    // 契约目标进入濒死或失去所有手牌时解除契约（源 st_chishuo TriggerSkill L5492-5515）。
    // 定夺（D-03）：去 usable 对齐源（源无每回合限一次，只禁"场上已有契约"）；filterTarget
    // 的"场上无目标契约标记"检查即源 enabled_at_play（L5206-5208）语义，解契后可再契。
    bts_sk_chishuo: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃杀，选择一名其他角色', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '至目标空手或濒死',
                effect: '杀转决斗并限制目标，直至对方濒死或空手', tags: ['弃杀', '出牌弃杀', '视为伤害锦囊'],
            },
        ],
        enable: 'phaseUse',
        filterCard: (card) => get.name(card) === 'sha', // 源 filter_pattern = "Slash"
        position: 'h',
        selectCard: 1,
        filterTarget(card, player, target) {
            return target !== player && target.isIn() && !chishuoTarget(player);
        },
        onremove(player) {
            releaseChishuo(player);
        },
        selectTarget: 1,
        logTarget: 'player',
        group: ['bts_sk_chishuo_break'],
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_chishuo');
            const target = event.targets[0];
            // 引擎已在 useSkill 中弃置费用牌。
            if (!player.isIn() || !target.isIn() || chishuoTarget(player)) return;
            // 源 L5191：player:gainMark("@koudai") —— 获得1枚口袋标记
            lib.bts.api.addMark(player, 'bts_mk_koudai', 1);
            // 源 L5192：addPlayerMark(targets[1], "duizxhi"..id) —— 记录契约目标
            // 动态键（含来源 playerid）运行时注册：引擎 addMark/removeMark 在 log!==false 时
            // 会 get.info(key)，未注册即告警「孩子，你的技能…」（同上文解契移除路径）。
            const contractMark = `bts_mk_botiou_target_${player.playerid}`;
            lib.skill[contractMark] ??= { markKind: 'record' };
            lib.translate[contractMark] ??= '炽烁契约';
            lib.bts.api.addMark(target, contractMark, 1);
            // 源 L5193-5194：acquireSkill("#st_chishuo") + filterCards —— 挂载【杀】→【决斗】转化
            // 内部子技能，不触发 changeSkills 事件
            await player.addSkill('bts_sk_chishuo_buff');
        },
        subSkill: {
            // 源 st_chishuo TriggerSkill（L5492-5515）：契约目标进入濒死或失去最后手牌 → 解除契约
            break: {
                trigger: { global: ['dying', 'loseAfter', 'dieAfter'] },
                forceDie: true,
                forceOut: true,
                forced: true,
                filter(event, player) {
                    // player = 契约缔结者（拥有炽烁技能者）；event.player = 濒死/失牌角色
                    const mark = `bts_mk_botiou_target_${player.playerid}`;
                    if (event.name === 'die' && event.player === player) return !!chishuoTarget(player);
                    if (!event.player || event.player.countMark(mark) <= 0)
                        return false;
                    // 源 L5498-5503：EnterDying 或 最后手牌移出手牌区（is_last_handcard）
                    if (event.name === 'dying' || event.name === 'die') return true;
                    return event.hs?.length > 0 && event.player.countCards('h') === 0;
                },
                async content(event, trigger, player) {
                    releaseChishuo(player);
                },
            },
            // ── 关联技·契约状态（源 #st_chishuo FilterSkill L5517-5529 + gamerule_pro 目标限制 L1782-1786）──
            // 缔约期间你的手牌【杀】视为【决斗】（无距离限制，走 canUse 规则）；
            // 契约存在期间除契约目标（与你自己）外，其他角色不是你使用牌的合法目标。
            buff: {
                sub: true,
                sourceSkill: 'bts_sk_chishuo',
                charlotte: true,
                hiddenSkill: true,
                mod: {
                    cardname(card, player, name) {
                        if (name === 'sha' && get.position(card, true) === 'h') return 'juedou';
                    },
                    playerEnabled(card, player, target) {
                        if (target !== player && target !== chishuoTarget(player)) return false;
                    },
                },
            },
        },
        ai: {
            // AI 口径：弃1【杀】（filterCard 同门）换取1枚口袋标记（装填：决斗伤害令目标弃至多3牌）
            // 与契约期「手牌【杀】→【决斗】」的弹药；手牌杀多、契约目标手牌少（决斗大概率命中）时积极；
            // 场上已有契约（filterTarget 同门）或无敌人时不发动（源 animal.lua L5185-5236）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_chishuo')) return -1;
                const sha = player.countCards('h', (card) => get.name(card) === 'sha');
                if (!sha) return -1; // 需弃1张【杀】
                if (chishuoTarget(player)) return -1;
                let best = 0;
                for (const t of game.players) {
                    if (!t.isIn() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue; // 缔约对象应是主攻敌人（契约期只能对其用牌）
                    let v = 2; // 1枚口袋＋【杀】转【决斗】的开战权
                    v += Math.min(2, Math.max(0, sha - 1) * 0.6); // 余下【杀】都是弹药
                    if (t.countCards('h') <= 1) v += 1; // 目标缺牌：决斗大概率命中
                    if (v > best) best = v;
                }
                if (!best) return -1;
                return best >= 4 ? 6 : best >= 2.5 ? 4 : 2;
            },
            result: { target: -1 },
        },
    },

    // ── 锁定技·装填（源 st_zhuangtian = TriggerSkill Compulsory DamageCaused，L5251-5262）──
    // 当你以【决斗】造成伤害时，目标弃置至多三张手牌（不超过你的口袋标记数）。
    bts_sk_zhuangtian: {
        bts_profile: [
            {
                timing: '决斗造成伤害时', condition: '锁定，受口袋数量限制', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '目标弃至多三张手牌', tags: ['破坏手牌', '回合外清手'],
            },
        ],
        trigger: { source: 'damageBegin1' },
        forced: true,
        filter(event, player) {
            // 源 L5257：决斗伤害、目标可弃手牌、且你有口袋标记
            return (
                event.card?.name === 'juedou' &&
                player.countMark('bts_mk_koudai') &&
                event.player.countCards('h')
            );
        },
        async content(event, trigger, player) {
            // 源 L5259：askForDiscard(damage.to, min(3, koudai)) —— 目标弃至多3张手牌（trigger=damageBegin1 事件）
            await trigger.player.chooseToDiscard(
                '装填：弃置手牌',
                'h',
                Math.min(3, player.countMark('bts_mk_koudai')),
                true,
            );
        },
    },

};

export const marks = {
    bts_mk_koudai: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_koudai_faq',
    },
};

export const translate = {
    bts_ch_botiou: '波提欧',
    bts_sk_riluo: '尘魔舞者的日落秀',
    bts_sk_riluo_ab: '日落',
    bts_sk_riluo_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并弃置一张牌，令一名其他角色获得${get.poptip('bts_glossary_nature_earth_faq')}、翻面，然后视为对其使用【决斗】。`,
    bts_sk_chishuo: '炽烁',
    bts_sk_chishuo_info: `出牌阶段，你可以弃置一张【杀】并选择一名其他角色，你获得1枚${get.poptip('bts_glossary_koudai_faq')}。其下次进入濒死或失去所有手牌前：你的【杀】视为【决斗】；除其与你自己外，其他角色不是你使用牌的合法目标。`,
    bts_sk_zhuangtian: '装填',
    bts_sk_zhuangtian_info: `锁定技，当你以【决斗】造成伤害时，若你有${get.poptip('bts_glossary_koudai_faq')}标记且目标有手牌，目标须弃置X张手牌（X为3与你的${get.poptip('bts_glossary_koudai_faq')}数中的较小值；手牌不足X张则全部弃置）。`,

    '$bts_sk_riluo1': "和你们，已经没道理可讲",
    '$bts_sk_riluo2': "世上只有两种人——要么手枪上膛…要么自掘坟墓！",
    '$bts_sk_chishuo1': "来吧！公平决斗",
    '$bts_sk_chishuo2': "放马过来，宝贝！",
    '$bts_sk_zhuangtian1': "我可没说数到三！",
    '$bts_sk_zhuangtian2': "最后这发赏给你！",
    '~bts_ch_botiou': "哈哈，好枪法……",
    bts_mk_koudai: '口袋',
    bts_mk_koudai_info: `来源：${get.poptip('bts_sk_chishuo')}赋予；${get.poptip('bts_sk_zhuangtian')}：决斗伤弃敌牌`,
};

export const simpleTranslate = {
    bts_sk_riluo_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}并-1手牌，令1名其他角色获得${get.poptip('bts_glossary_nature_earth_faq')}、翻面，然后视为对其用决斗`,
    bts_sk_chishuo_info: `出牌阶段，若你当前没有炽烁契约目标，可-1杀选择1名其他角色，你+1${get.poptip('bts_glossary_koudai_faq')}；在其进入濒死、死亡或失去最后一张手牌而解除契约前，你的手牌杀可当决斗使用，且除其与你外其他角色不是你使用牌的合法目标`,
    bts_sk_zhuangtian_info: `锁；你以决斗造成伤害时，若你有${get.poptip('bts_glossary_koudai_faq')}且目标有手牌，目标须弃置X张手牌（X为3与你的${get.poptip('bts_glossary_koudai_faq')}数中的较小值，不足则全弃）`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_koudai_faq',
        name: '|口袋|',
        info: `波提欧专属：${get.poptip('bts_sk_chishuo')}弃杀赋予；${get.poptip('bts_sk_zhuangtian')}以【决斗】造成伤害时，令目标弃置X张手牌（X为3与${get.poptip('bts_glossary_koudai_faq')}数中的较小值，不足则全弃）。`,
    },
];
