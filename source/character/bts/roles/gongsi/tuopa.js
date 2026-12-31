// 托帕（源 animal.lua L4410-4513）—— 负债循环与涨幅。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'gongsi';
export const title = '火·巡猎·落日条款'; // 属性·命途
export const intro =
    `${B('托帕')}　专追欠债的人。准备阶段弃【杀】用${get.poptip('bts_sk_touzhi')}给对方三层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}，攒到四层，${get.poptip('bts_sk_jinrong')}便会扣三层并追一张【杀】。开${get.poptip('bts_sk_niukui')}取得${get.poptip('bts_sk_zhangfu')}后，${get.poptip('bts_glossary_abnormal_fuzhai_faq')}者受伤还会再添一层。` +
    `<br><b>主公</b>　把${get.poptip('bts_glossary_abnormal_fuzhai_faq')}挂给离你最近的反贼。` +
    `<br><b>忠臣</b>　追着正在集火主公的人打。` +
    `<br><b>反贼</b>　先给主公三层，等同伴补伤害引出追杀。` +
    `<br><b>内奸</b>　单挑前拿到${get.poptip('bts_sk_zhangfu')}，自己也能把追击接起来。` +
    `<br><b>克制</b>　身上已有三层时优先防住下一击，别让追杀接上。`;
export const character = {
    bts_ch_tuopa: {
        sex: 'female',
        group: 'gongsi',
        hp: 4,
        skills: ['bts_sk_niukui', 'bts_sk_jinrong', 'bts_sk_touzhi'],
    },
};
export const skill = {
    bts_sk_niukui: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '获得额外技能', tags: ['授予自身', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return (
                lib.bts.api.getAngry(player, 5) && !player.hasSkill('bts_sk_zhangfu')
            );
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_niukui');
            lib.bts.api.loseAngry(player, 5);
            // 内部子技能，不触发 changeSkills 事件
            await player.addSkill('bts_sk_zhangfu');
        },
        ai: {
            // AI 口径：怒气≥5 且未持涨幅即接（源 AI StarRail-ai.lua max_niukui，估值 9）；涨幅的负债
            // 引擎随负债角色数放大（任意负债者受伤+1、虚拟杀再叠1，指向金融兑现），有负债者时更积极。
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_niukui'))
                    return -1;
                let value = 7;
                if (
                    game.hasPlayer(
                        (p) =>
                            p.isAlive() && lib.bts.api.getAbnor(p, 'fuzhai'),
                    )
                )
                    value += 1;
                return value;
            },
            result: { player: 1 },
        },
    },
    bts_sk_zhangfu: {
        bts_acquire: '扭亏后',
        bts_profile: [
            {
                timing: '有负债者受伤后', condition: '已获得此技能，锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '增加负债，虚拟杀积累到阈值后失去技能', tags: ['需要负债'],
            },
        ],
        charlotte: true,
        forced: true,
        // 负债②（源 st_zhangfu Damaged 分支）：任意负债角色受伤后 +1（按源改；取代原「仅持有者自身」口径）。
        trigger: { player: ['useCard'], global: ['damageEnd'] },
        filter(event, player, triggername) {
            // 源 L4812（use.card:getSubcards():isEmpty()）→ 虚拟判定统一 get.is.virtualCard
            //（待实机复核）。
            return triggername === 'damageEnd'
                ? event.num > 0 && lib.bts.api.getAbnor(event.player, 'fuzhai')
                : event.card?.name === 'sha' && get.is.virtualCard(event.card);
        },
        async content(event, trigger, player) {
            if (event.triggername === 'damageEnd')
                lib.bts.api.addAbnormal(trigger.player, 'fuzhai', 1, player);
            else {
                lib.bts.api.addMark(player, 'bts_mk_zhangfu', 1);
                const threshold = lib.bts.api.god(player) ? 2 : 1;
                if (player.countMark('bts_mk_zhangfu') > threshold) {
                    lib.bts.api.removeMark(player, 'bts_mk_zhangfu', player.countMark('bts_mk_zhangfu'));
                    // 内部子技能，不触发 changeSkills 事件
                    player.removeSkill('bts_sk_zhangfu');
                }
            }
        },
    },
    bts_sk_jinrong: {
        bts_profile: [
            {
                timing: '角色负债达四层', condition: '锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '移除三层并视为对其用杀', tags: ['视为杀', '需要负债'],
            },
        ],
        // 源 st_jinrong（animal.lua L4462-4479）：MarkChanged 时负债≥4 即移除3层并视为用杀，
        // 不限于受伤（原实现误挂 damageEnd，导致透支/涨幅叠层后不即时触发）。
        trigger: { global: ['addMark', 'removeMark'] },
        logTarget: 'player',
        forced: true,
        filter(event, player) {
            return (
                event.markName === 'bts_abnormal_fuzhai' &&
                event.player?.isAlive() &&
                lib.bts.api.getAbnor(event.player, 'fuzhai', 4)
            );
        },
        async content(event, trigger, player) {
            const target = trigger.player; // trigger=addMark/removeMark 事件
            lib.bts.api.removeAbnormal(target, 'fuzhai', 3);
            await player.useCard(
                {
                    name: 'sha',
                    isCard: true,
                    storage: { bts_sk_jinrong: true },
                },
                target,
            );
        },
    },
    bts_sk_touzhi: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '弃杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给另一人三层负债', tags: ['弃杀', '施加负债'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            return player
                .getCards('h')
                .some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            event.result = await player
                .chooseCardTarget({
                    prompt: '透支：弃置一张【杀】令一名其他角色附加3层负债',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) => source !== target,
                    // cost 型触发技：引擎不询顶层 check，发动与否由 ai1/ai2 定（最高分 ≤0 → 取消）。
                    // AI 口径（源 AI StarRail-ai st_touzhi）：ai1 弃价值最低的【杀】；ai2 只给敌方，
                    // 已有负债者优先（+3 触达金融 4 层结算线），残血目标更佳。
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) => {
                        const att = get.attitude(player, target);
                        if (att >= 0) return att - 2; // 队友/中立不给分，全员非敌方时整体取消
                        let score = -att;
                        if (lib.bts.api.getAbnor(target, 'fuzhai'))
                            score += 1.5;
                        if (target.hp <= 2) score += 0.5;
                        return score;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选【杀】在技能事件 event.cards，结算弃置
            await player.discard(event.cards);
            lib.bts.api.addAbnormal(event.targets[0], 'fuzhai', 3, player);
        },
        ai: {
            // 供跨技能估值：目标被附加3层负债（已有≥1层时金融立即兑现）
            result: {
                target: (player, target) =>
                    lib.bts.api.getAbnor(target, 'fuzhai') ? -2 : -1,
            },
        },
    },
};
export const translate = {
    bts_ch_tuopa: '托帕',
    bts_sk_niukui: '扭亏为盈！',
    bts_sk_niukui_ab: '扭亏',
    bts_sk_niukui_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，获得“${get.poptip('bts_sk_zhangfu')}”。`,
    bts_sk_zhangfu: '涨幅',
    bts_sk_zhangfu_info: `锁定技，任意角色拥有${get.poptip('bts_glossary_abnormal_fuzhai_faq')}时受伤后，其附加1层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}；当你使用虚拟【杀】后，你获得1枚涨幅标记，若涨幅标记超过1枚（若你为${get.poptip('bts_glossary_xingqi_faq')}则为2枚），清空涨幅标记并失去此技能。`,
    bts_sk_jinrong: '金融',
    bts_sk_jinrong_info: `锁定技，当角色拥有至少4层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}后，你移除其3层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}并视为对其使用【杀】。`,
    bts_sk_touzhi: '透支',
    bts_sk_touzhi_info: `准备阶段开始时，你可以弃置一张【杀】，令一名其他角色附加3层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}。`,

    '$bts_sk_niukui1': "行情扑朔迷离……",
    '$bts_sk_niukui2': "啊？对哦。目光放远，聚焦长线…就是投资成功的秘诀！",
    '$bts_sk_jinrong1': "还不还款？",
    '$bts_sk_jinrong2': "我看涨哦",
    '$bts_sk_touzhi1': "账账，狠狠地砸！",
    '$bts_sk_touzhi2': "清算时间到啦！",
    '$bts_sk_zhangfu1': "连本带息，还债！",
    '$bts_sk_zhangfu2': "全部资产，没收！",
    '~bts_ch_tuopa': "还没填…事假申请……",
    bts_abnormal_fuzhai: '负债',
    bts_mk_zhangfu: '涨幅',
    bts_mk_zhangfu_info: `来源：${get.poptip('bts_sk_niukui')}赋予；任意负债角色受伤后+1层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}；你使用虚拟【杀】后+1枚，超过1枚（星启为2枚）时清空并失去${get.poptip('bts_sk_zhangfu')}`,
};
export const simpleTranslate = {
    bts_sk_niukui_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，未拥有${get.poptip('bts_sk_zhangfu')}时可-5${get.poptip('bts_glossary_nuqi_faq')}获得${get.poptip('bts_sk_zhangfu')}`,
    bts_sk_jinrong_info: `锁；角色${get.poptip('bts_glossary_abnormal_fuzhai_faq')}≥4时移除其3层并视为对其用杀`,
    bts_sk_touzhi_info: `准备阶段开始时，可-1杀，令1名其他角色+3层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}`,
    bts_sk_zhangfu_info: `锁；有${get.poptip('bts_glossary_abnormal_fuzhai_faq')}的角色受伤后，其+1层${get.poptip('bts_glossary_abnormal_fuzhai_faq')}；你使用虚拟杀后+1枚涨幅标记，标记超过1枚（${get.poptip('bts_glossary_xingqi_faq')}为2枚）时清空标记并失去此技能`,
};
export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const marks = {
    bts_mk_zhangfu: {
        // 涨幅计数：使用虚拟【杀】后+1，达阈值失去涨幅技能；图标已就位（image/mark/bts_mk_zhangfu.png）
        markKind: 'mark',
    },
};

export const buffSkills = {
    bts_abnormal_fuzhai: {
        markKind: 'abnormal',
        glossaryId: 'bts_glossary_abnormal_fuzhai_faq',
        trigger: { player: 'damageEnd' },
        forced: true,
        silent: true,
        filter(event, player) {
            // 源 L1393（damage.card:subcardsLength()==0）→ 虚拟判定统一 get.is.virtualCard
            //（待实机复核）。
            return (
                event.player === player &&
                event.num > 0 &&
                event.card?.name === 'sha' &&
                get.is.virtualCard(event.card)
            );
        },
        async content(event, trigger, player) {
            lib.bts.api.addAbnormal(player, 'fuzhai');
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_abnormal_fuzhai_faq',
        name: '|负债|',
        // 两条 +1 路径（按源对齐）：
        // ① 全局分支（参照本 L1393-1395）：持有者受「视为使用【杀】」（无实体牌）伤害后 +1；
        // ② 涨幅分支（源 st_zhangfu Damaged）：任意负债角色受伤后 +1（按源改；取代原「仅持有者自身」口径）。
        info: `异常状态：由${get.poptip('bts_sk_zhangfu')}、${get.poptip('bts_sk_touzhi')}赋予；受到视为使用的【杀】的伤害后+1层（任意${get.poptip('bts_glossary_abnormal_fuzhai_faq')}角色受伤后另+1层）；层数≥4时由${get.poptip('bts_sk_jinrong')}移除3层并视为对其使用【杀】。`,
    },
];
