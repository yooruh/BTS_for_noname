// 那刻夏（源 animal.lua L7861-7959）—— 升华异常与随机元素伤害。
// 技能：世塑（终结技·升华异常）、揭露（他人附加异常后附加升华）、驱虚（结束阶段弃杀随机元素伤害）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '风·智识·纷争的魔术师'; // 属性·命途
export const intro =
    `${B('那刻夏')}　把不同异常凑到同一个人身上。满两种就会触发${get.poptip('bts_sk_jielu')}，给他${get.poptip('bts_glossary_abnormal_shenghua_faq')}。结束阶段弃【杀】发动${get.poptip('bts_sk_quxu')}，有人${get.poptip('bts_glossary_abnormal_shenghua_faq')}或首轮打中，就能再试一次${get.poptip('bts_glossary_yuansu_faq')}伤害。` +
    `<br><b>主公</b>　攒五点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_shisu')}，别只等别人帮忙。` +
    `<br><b>忠臣</b>　把${get.poptip('bts_sk_quxu')}留给主公身边的反贼。` +
    `<br><b>反贼</b>　先给主公${get.poptip('bts_glossary_abnormal_shenghua_faq')}，再让${get.poptip('bts_sk_quxu')}多打一次。` +
    `<br><b>内奸</b>　即使只剩主公，${get.poptip('bts_sk_shisu')}也能自己铺好条件。` +
    `<br><b>克制</b>　赶在结束阶段前拆掉他的【杀】，清异常要趁第二种还没挂上。`;

export const character = {
    bts_ch_nakexia: {
        sex: 'male',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_shisu', 'bts_sk_jielu', 'bts_sk_quxu'],
    },
};

export const skill = {
    // ── 终结技·世塑（源 st_shisu = SkillCard + ZeroCardViewAsSkill，L7862-7883）──
    // 出牌阶段，失5怒气，令任意名其他角色各附加1层升华异常。
    bts_sk_shisu: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给其他角色附加升华', tags: ['施加升华', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7881）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L7865）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_shisu');
            lib.bts.api.loseAngry(player, 5); // 源 L7868：LoseAngry(player, 5)
            // 源 L7869-7871：AddAbnormal(p, "@abnormal_shenghua", 1, player)
            for (const target of event.targets)
                lib.bts.api.addAbnormal(target, 'shenghua', 1, player);
        },
        ai: {
            // AI 口径：怒气≥5（filter 同门）；对每名敌方各附1层升华（元素易伤：附加元素时再附加该元素，
            // 并与揭露≥2种异常连锁、驱虚重复轮联动）；无敌人不放（对友方挂升华是纯负收益）
            //（源 animal.lua L7862-7883；源 AI max_shisu 估值 8/优先 5.3，StarRail-ai.lua L893-909）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_shisu')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 怒气<5 且无额外怒气上限：不可用
                let value = 0; // 敌方侧收益合计
                for (const target of game.players) {
                    if (!target.isAlive() || target === player) continue;
                    if (get.attitude(player, target) >= 0) continue; // 只算敌方
                    let v = 1.4; // 1层升华
                    if (lib.bts.api.abnormalCount(target) >= 1) v += 0.4; // 已有异常：更接近揭露连锁
                    value += v;
                }
                if (!value) return -1; // 无敌人：不放
                return Math.min(8, 4.5 + value);
            },
            result: {
                // 目标受损：升华≈元素易伤（附加元素时再附加该元素），已有异常者另有揭露/驱虚联动
                target: (player, target) => {
                    let v = 1.2;
                    if (lib.bts.api.abnormalCount(target) >= 1) v += 0.3;
                    return -v;
                },
            },
        },
    },

    // ── 锁定技·揭露（源 st_jielu = TriggerSkill Compulsory MarkChanged，L7885-7901）──
    // 当其他角色附加异常后，若其拥有至少2种异常且不处于升华，其附加1层升华异常。
    bts_sk_jielu: {
        bts_profile: [
            {
                timing: '他人附加异常后', condition: '该角色至少有两种异常且没有升华', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '附加升华', tags: ['观察多种异常'],
            },
        ],
        // 源 st_jielu（animal.lua L7885-7902）：MarkChanged；源代码作 mark.gain<0，翻译写
        // 「当其他角色附加异常后」——同族 7 处 gain 方向与描述相反的系统性笔误，
        // 按描述方向实现（D-007；addMark）。事件在新值写入后派发，
        // 升华自身附加时 guard「不处于升华」即拍住，不会自附加连环。
        trigger: { global: 'addMark' },
        forced: true,
        filter(event, player) {
            // 源 L7891：@abnormal_ 标记被附加、获得后其仍有≥2种异常、且不处于升华
            return (
                event.player &&
                event.player !== player &&
                typeof event.markName === 'string' &&
                event.markName.startsWith('bts_abnormal_') &&
                lib.bts.api.abnormalCount(event.player) >= 2 &&
                !lib.bts.api.getAbnor(event.player, 'shenghua')
            );
        },
        async content(event, trigger, player) {
            // 源 L7894：AddAbnormal(player, "@abnormal_shenghua", 1, p)（trigger=addMark 事件）
            lib.bts.api.addAbnormal(trigger.player, 'shenghua', 1, player);
        },
    },

    // ── 触发技·驱虚（源 st_quxu = TriggerSkill EventPhaseStart Finish + OneCardViewAsSkill，L7903-7958）──
    // 结束阶段开始时，可弃置一张【杀】并选择至少一名其他角色：这些角色各有25%（组合形态40%）
    // 受到1点随机元素通常伤害；失败则下次以双倍概率判定。若有角色处于升华或以此法受到伤害，
    // 所有目标角色重复此流程（最多两轮）。
    bts_sk_quxu: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '弃杀，概率随失败提升', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '随机元素伤害，升华或命中时可重复', tags: ['弃杀', '概率伤害', '需要升华', '爱诗受益'],
            },
        ],
        bts_nature_player: true,
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 源 L7954：结束阶段且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return player
                .getCards('h')
                .some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L7955：askForUseCard("@@st_quxu") —— 仅选择弃【杀】与目标，弃牌移入 content 结算
            event.result = await player
                .chooseCardTarget({
                    prompt: '驱虚：是否弃置一张【杀】并选择至少一名其他角色？',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    selectCard: 1,
                    filterTarget: (card, source, target) => target !== source,
                    selectTarget: [1, Infinity],
                    ai1: (card) => 6 - get.value(card),
                    // AI 口径：只选敌方；上次失败者（本次概率翻倍）、已处升华者（命中触发重复轮）、
                    // 残血者（1点伤害可击杀）加分；全 ≤0 → 取消
                    ai2: (target) => {
                        if (target === player) return -1;
                        if (get.attitude(player, target) >= 0) return -1;
                        let s = 2;
                        if (target.countMark('bts_sk_quxu') > 0) s += 1; // 失败补偿：概率翻倍
                        if (lib.bts.api.getAbnor(target, 'shenghua')) s += 0.5; // 升华：重复轮
                        if (target.hp <= 1) s += 0.5; // 残血：可击杀
                        return s;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            lib.bts.aiGuard.record(player, 'bts_sk_quxu');
            let repeat = false;
            // 源 L7910：for i=1..2（最多两轮）
            for (let round = 0; round < 2; round++) {
                for (const target of event.targets.filter((target) =>
                    target.isAlive(),
                )) {
                    // 源 L7912-7913：n=25，组合形态（GetXiLian）+15
                    let chance = player.hasSkill('bts_sk_aishi') ? 40 : 25;
                    // 源 L7914-7916：此前失败过的目标（st_quxu 标记）概率翻倍
                    if (target.countMark('bts_sk_quxu') > 0) {
                        lib.bts.api.removeMark(target, 
                            'bts_sk_quxu',
                            target.countMark('bts_sk_quxu'),
                        );
                        chance *= 2;
                    }
                    // 源 L7918-7920：目标处于升华 → 需重复流程
                    if (lib.bts.api.getAbnor(target, 'shenghua')) repeat = true;
                    // 源 L7921-7930：按概率造成随机元素通常伤害，失败则打标记
                    if (Math.random() * 100 <= chance) {
                        // 源 L7922-7924：组合形态时先给无升华目标附加升华
                        if (
                            !lib.bts.api.getAbnor(target, 'shenghua') &&
                            player.hasSkill('bts_sk_aishi')
                        ) {
                            lib.bts.api.addAbnormal(target, 'shenghua', 1, player);
                        }
                        repeat = true;
                        // 源 V2.7 L8926：随机六元素之一，reason 含 "_common_<nature>"
                        const nature = ['wind', 'flame', 'frost', 'earth', 'elec', 'dark'][
                            Math.floor(Math.random() * 6)
                        ];
                        const damage = target.damage(player, 1, 'nocard');
                        damage.reason = `bts_sk_quxu_bts_reason_common_${nature}`;
                        lib.bts.api.setDamageNature(damage, nature);
                        await damage;
                    } else {
                        // 源 L7929：失败 → addPlayerMark(self:objectName()) 记录
                        lib.bts.api.addMark(target, 'bts_sk_quxu', 1, false);
                    }
                }
                // 源 L7932：本轮无升华/无命中则不重复
                if (!repeat) break;
            }
        },
        ai: {
            // AI 口径：结束阶段弃1张【杀】换敌方每人25%（爱诗40%；上次失败者翻倍）的1点随机元素伤；
            // 期望随敌方人数与失败补偿增长，【杀】富余时可接受单敌低概率（源 animal.lua L7903-7958；
            // 源 AI 有敌可伤即发动，StarRail-ai.lua L911-926）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_quxu')) return -1;
                if (!player.getCards('h').some((card) => get.name(card) === 'sha'))
                    return -1; // filter 同门：无【杀】可弃
                const base = player.hasSkill('bts_sk_aishi') ? 0.4 : 0.25; // 组合形态：概率+15
                let ev = 0; // 敌方期望命中量（每点伤害≈2分）
                for (const target of game.players) {
                    if (!target.isAlive() || target === player) continue;
                    if (get.attitude(player, target) >= 0) continue;
                    let p = base;
                    if (target.countMark('bts_sk_quxu') > 0) p = Math.min(1, p * 2); // 失败补偿
                    if (lib.bts.api.getAbnor(target, 'shenghua')) p = Math.min(1, p * 1.3); // 升华：重复轮
                    ev += p * 2;
                }
                const spare = player.countCards('h', 'sha') >= 2; // 余杀：机会成本更低
                if (ev < 1 && !spare) return -1; // 期望不足且无余杀：不发动
                return Math.min(7, 3 + ev);
            },
            result: {
                player: -1, // 弃1张【杀】成本
                // 目标受损：命中=1点随机元素通常伤害（升华目标附带重复轮联动）
                target: (player, target) => {
                    let v = 1.2;
                    if (lib.bts.api.getAbnor(target, 'shenghua')) v += 0.2;
                    return -v;
                },
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_nakexia_skin1': '皮肤1',
    'bts_ch_nakexia_skin2': '皮肤2',
    'bts_ch_nakexia_skin3': '皮肤3',
    'bts_ch_nakexia_skin4': '皮肤4',
    'bts_ch_nakexia_skin5': '皮肤5',
    'bts_ch_nakexia_skin6': '皮肤6',
    'bts_ch_nakexia_skin7': '皮肤7',
    bts_ch_nakexia: '那刻夏',
    bts_sk_shisu: '生息破土，世界塑造',
    bts_sk_shisu_ab: '世塑',
    bts_sk_shisu_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，这些角色各附加1层${get.poptip('bts_glossary_abnormal_shenghua_faq')}。`,
    bts_sk_jielu: '揭露',
    bts_sk_jielu_info: `锁定技，当其他角色附加异常后，若其拥有至少2种异常且不处于${get.poptip('bts_glossary_abnormal_shenghua_faq')}，其附加1层${get.poptip('bts_glossary_abnormal_shenghua_faq')}。`,
    bts_sk_quxu: '驱虚',
    bts_sk_quxu_info: `结束阶段开始时，你可以弃置一张【杀】并选择至少一名其他角色，这些角色各有25%受到1点随机${get.poptip('bts_glossary_yuansu_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}（风、炎、霜、物理、电或量子）；失败则下次以双倍概率判定。`
        + `若有角色处于${get.poptip('bts_glossary_abnormal_shenghua_faq')}或以此法受到伤害，所有目标角色重复此流程（每阶段限一次）。`,
    bts_abnormal_shenghua: '升华',

    '$bts_sk_shisu1': "看呐，表演开始了……",
    '$bts_sk_shisu2': "依此神技，萃精于糙，重塑万物！",
    '$bts_sk_jielu1': "等价交换？不，无中生有！",
    '$bts_sk_jielu2': "魔术技巧！",
    '$bts_sk_quxu1': "彻底疯狂吧！",
    '$bts_sk_quxu2': "直击灵魂！",
    '~bts_ch_nakexia': "这点代价而已……",
};

export const simpleTranslate = {
    bts_sk_shisu_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}并选择至少1名其他角色，这些角色各+1${get.poptip('bts_glossary_abnormal_shenghua_faq')}`,
    bts_sk_jielu_info: `锁；他人附加异常后若其有≥2种异常且未${get.poptip('bts_glossary_abnormal_shenghua_faq')}，令其+1${get.poptip('bts_glossary_abnormal_shenghua_faq')}`,
    bts_sk_quxu_info: `结束阶段开始时，可-1杀选择至少1名其他角色：这些角色各有25%（拥有${get.poptip('bts_sk_aishi')}时为40%，且命中无${get.poptip('bts_glossary_abnormal_shenghua_faq')}目标时为其附加1层）概率受到1点随机${get.poptip('bts_glossary_yuansu_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}（不含虚数），失败则该目标下次概率翻倍；若本轮有目标处于升华或以此法受到伤害，则对所有所选且仍存活的目标再重复一轮（最多2轮）`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_abnormal_shenghua: {
        markKind: 'abnormal',
        glossaryId: 'bts_glossary_abnormal_shenghua_faq',
        trigger: { player: 'bts_nature_added' },
        forced: true,
        silent: true,
        priority: -1, // 等败谢弃牌完成，再重复附加一次。
        async content(event, trigger, player) {
            await lib.bts.api.addNature(player, trigger.nature, true);
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_abnormal_shenghua_faq',
        name: '|升华|',
        info: `异常状态：由技能效果赋予；附加元素时再次附加该元素。`,
    },
];
