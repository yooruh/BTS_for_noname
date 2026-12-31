// 星期日（源 animal.lua L5353-5444）—— 赞颂和恩赐。
// 技能：赞颂（终结技·致命/暴击祝福）、恩赐（弃杀跳摸牌+出牌阶段令目标额外回合）、倾诉（判定阶段看牌堆顶7张并重排）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xingqionglieche';
export const title = '虚数·同谐·向星举目'; // 属性·命途
export const intro =
    `${B('星期日')}　准备时先看牌堆顶七张。发动${get.poptip('bts_sk_enci')}要让出摸牌和出牌阶段，换队友多动一回合。对方没有${get.poptip('bts_glossary_bless_fatal_faq')}时还得弃【杀】。要让他打得更疼，可以先用${get.poptip('bts_sk_zansong')}。` +
    `<br><b>主公</b>　看清接下来能摸什么，再决定让不让牌。` +
    `<br><b>忠臣</b>　主公手里有牌可打时再送回合。` +
    `<br><b>反贼</b>　把机会给能连打主公的人。` +
    `<br><b>内奸</b>　进单挑前攒好伤害牌，两个人时别给对方送回合。` +
    `<br><b>克制</b>　先拆掉他要扶的那个人的手牌。`;

export const character = {
    bts_ch_xingqiri: {
        sex: 'male',
        group: 'xingqionglieche',
        hp: 4,
        skills: ['bts_sk_zansong', 'bts_sk_enci', 'bts_sk_qingsu'],
    },
};

export const skill = {
    // ── 终结技·赞颂（源 st_zansong = SkillCard + ZeroCardViewAsSkill，L5354-5382）──
    // 出牌阶段，失5怒气，令一名其他角色附加3层致命祝福；若你为星启，其额外附加3层暴击祝福。
    bts_sk_zansong: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给其他角色怒气与致命，星启追加暴击', tags: ['赠怒气', '赠致命', '赠祝福', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5380）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L5358）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: 1,
        logTarget: 'player',
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zansong');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 5); // 源 L5361：LoseAngry(player, 5)
            // 源 L5362：AddAngry(targets[1], 1, player) —— 目标回复1点怒气（按源补）
            lib.bts.api.addAngry(target, 1, player);
            // 源 L5363：AddBless(targets[1], "@bless_fatal", 3, player)
            await lib.bts.api.addBless(target, 'fatal', 3, player);
            // 源 L5363-5369：星启时额外+3暴击祝福，并将「暴击数>致命数」的差值一半
            // 折转为等量致命祝福（平衡转换，源描述 L13237 同步承诺）。
            if (lib.bts.api.god(player)) {
                await lib.bts.api.addBless(target, 'critical', 3, player);
                const x = Math.floor(
                    (lib.bts.api.getBless(target, 'critical', -1) -
                        lib.bts.api.getBless(target, 'fatal', -1)) /
                        2,
                );
                if (x > 0) {
                    await lib.bts.api.removeBless(target, 'critical', x, player);
                    await lib.bts.api.addBless(target, 'fatal', x, player);
                }
            }
        },
        ai: {
            // AI 口径：怒气≥5 且有受益友方时接（源 AI StarRail-ai.lua max_zansong：估值 9、给怒气最高的
            // 友方）。3层致命祝福使其伤害令受击者无法回怒气，目标另回1怒气；星启+3暴击并折转一半为致命。
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zansong'))
                    return -1;
                if (
                    !game.hasPlayer(
                        (t) =>
                            t !== player &&
                            t.isAlive() &&
                            get.attitude(player, t) > 0,
                    )
                )
                    return -1; // 无友方可给（result.target 对非友方 ≤0，选不出目标）
                let value = 6;
                if (lib.bts.api.god(player)) value += 1;
                if (
                    game.hasPlayer(
                        (t) =>
                            t !== player &&
                            t.isAlive() &&
                            get.attitude(player, t) > 0 &&
                            lib.bts.api.getAngry(t, 4),
                    )
                )
                    value += 1; // 有接近接满怒气的友方（+1 怒气可能刚好补满）
                return Math.min(9, value);
            },
            result: {
                // 友方收益：3层致命祝福 + 回复1怒气；星启附加3层暴击（半数折转致命）；非友方负分排除
                target: (player, target) => {
                    if (target === player) return 0;
                    if (get.attitude(player, target) <= 0) return -1;
                    let v = 2;
                    if (lib.bts.api.god(player)) v += 0.5;
                    v += Math.min(1, lib.bts.api.getAngry(target) * 0.1); // 源 AI：优先怒气最高友方
                    return v;
                },
            },
        },
    },

    // ── 触发技·恩赐（D-069，源 st_enci = TriggerSkill EventPhaseChanging + ViewAsSkill，L5384-5423）──
    // 摸牌阶段开始时，可跳过摸牌与出牌阶段并选择一名其他角色（若其没有致命祝福，你弃置一张
    // 【杀】），此回合结束时其附加1层暴击祝福，其执行一个额外的回合，若其拥有其武将牌上没有的
    // 技能，其再执行一个额外的出牌阶段。
    bts_sk_enci: {
        freeTarget(target) {
            return !!lib.bts.api.getBless(target, 'fatal');
        },
        bts_profile: [
            {
                timing: '进入摸牌阶段前', condition: '目标没有致命祝福，弃一张杀并跳过摸牌与出牌', cost: '弃杀并跳过摸牌和出牌',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '回合结束时给目标祝福和额外回合', tags: ['赠回合', '弃杀'],
            },
            {
                timing: '进入摸牌阶段前', condition: '目标已有致命祝福，免弃杀，仍跳过摸牌与出牌', cost: '跳过摸牌和出牌',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '回合结束时给目标祝福和额外回合', tags: ['赠回合', '致命免付'],
            },
        ],
        // 源：EventPhaseChanging（即将进入摸牌阶段前，to==Draw）询问，发动后
        // skip(Draw)+skip(Play)；无名杀对应 phaseChange（阶段切换前触发，content.js
        // phase 主循环），此时标记 skip 才会在阶段事件启动时被 checkSkipped 消费。
        // 摸牌阶段被跳过（phaseList 为 skipPhaseDraw 或 skipList 已含 phaseDraw）时不可发动。
        trigger: { player: 'phaseChange' },
        filter(event, player) {
            // 源 L5418：即将进入摸牌阶段且摸牌/出牌均未被跳过
            return (
                event.phaseList?.[event.num]?.startsWith('phaseDraw') &&
                !player.skipList.includes('phaseDraw') &&
                !player.skipList.includes('phaseUse') &&
                (game.hasPlayer(target => target !== player && lib.skill.bts_sk_enci.freeTarget(target)) ||
                    (game.hasPlayer(target => target !== player) &&
                        player.getCards('h').some(card => lib.bts.api.canDiscardSha(card, player))))
            );
        },
        async cost(event, trigger, player) {
            const freeEnci = lib.skill.bts_sk_enci.freeTarget;
            const enciScore = (source, target) => {
                const attitude = get.attitude(source, target);
                if (target === source || attitude <= 0) return -1;
                return attitude * 2 + (freeEnci(target) ? 0.5 : -0.5) - (target.countCards('h') ? 0 : 0.5);
            };
            const pool = player.getCards('h').filter(card => lib.bts.api.canDiscardSha(card, player));
            const candidates = game.filterPlayer(target => target !== player);
            if (!candidates.some(target => freeEnci(target) || pool.length)) {
                event.result = { bool: false };
                return;
            }
            // 引擎先询问 ai1。先比较两类目标，避免有【杀】时错过更合适的免弃目标。
            const best = free => Math.max(0, ...candidates.filter(t => freeEnci(t) === free)
                .map(t => enciScore(player, t)));
            const pay = best(false) > best(true);
            const prompt = '恩赐：跳过摸牌和出牌阶段，选择一名其他角色获得额外回合（无致命祝福须弃一张【杀】）';
            const ask = player.chooseCardTarget({
                prompt,
                position: 'h',
                selectCard: [0, 1],
                selectTarget: 1,
                // 选牌缓存不含目标。禁用该缓存，保留单独取消任意一侧的能力。
                complexCard: true,
                filterCard(card, source) {
                    return !ui.selected.targets.some(freeEnci) && lib.bts.api.canDiscardSha(card, source);
                },
                filterTarget(card, source, target) {
                    if (target === source) return false;
                    return freeEnci(target) ? !ui.selected.cards.length : pool.length > 0;
                },
                filterOk() {
                    const [target] = ui.selected.targets;
                    return !!target && ui.selected.cards.length === (freeEnci(target) ? 0 : 1);
                },
                ai1: card => pay && typeof card === 'object' && card ? 6 - get.value(card) : -1,
                ai2: target => freeEnci(target) === !ui.selected.cards.length ? enciScore(player, target) : -1,
            });
            ask.custom.add.target = () => {
                const [target] = ui.selected.targets;
                const paid = ui.selected.cards.length > 0;
                const caption = target
                    ? freeEnci(target) ? '目标已有致命祝福，无须弃【杀】' : paid ? '弃置所选【杀】，令目标获得额外回合' : '请选择一张可弃置的【杀】'
                    : paid ? '请选择一名没有致命祝福的其他角色' : prompt;
                ask.dialog?.setCaption?.(caption);
            };
            const result = await ask.forResult();
            const target = result.targets?.[0];
            const cards = result.cards || [];
            const valid = result.bool && target && target !== player &&
                (freeEnci(target) ? !cards.length : cards.length === 1 && pool.includes(cards[0]));
            event.result = valid ? { bool: true, targets: [target], cards } : { bool: false };
        },
        async content(event, trigger, player) {
            // cost 所选【杀】在技能事件 event.cards，结算弃置（目标无致命祝福时才有）
            if (event.cards?.length) await player.discard(event.cards);
            // 源 L5419-5420：skip(Draw) + skip(Play)
            player.skip('phaseDraw');
            player.skip('phaseUse');
            const target = event.targets[0];
            if (!target.isIn()) return;
            // 祝福归属本次恩赐，先于额外回合结算。跳过或取消回合都不应把它留给下一次。
            lib.bts.api.queuePhaseEvent(
                target,
                'bts_sk_enci_resolve',
                async (next, trigger, receiver) => {
                    if (!receiver.isIn()) return;
                    await lib.bts.api.addBless(receiver, 'critical', 1, next.source);
                    if (!receiver.isIn()) return;
                    // 结算时再查武将牌外的可见技能。标记和内部子技不计，授予的军功仍计入。
                    const base = new Set(
                        [receiver.name1, receiver.name2]
                            .filter(Boolean)
                            .flatMap((name) => get.character(name)?.skills || []),
                    );
                    const offCard = receiver.getSkills(null, false, false).some((name) => {
                        const info = lib.skill[name];
                        return info && !base.has(name) && !info.sub && !info.hiddenSkill && !info.markKind;
                    });
                    // 在本次排队事件内顺序执行，避免把恩赐重新排到后来插入的回合之后。
                    await receiver.phase('bts_extra_turn');
                    if (offCard && receiver.isIn()) {
                        const extra = receiver.phase('bts_sk_enci');
                        extra._noTurnOver = true;
                        extra.phaseList = ['phaseUse'];
                        await extra;
                    }
                },
                { source: player },
            );
        },
        // AI 口径：发动决策在 cost 的 chooseCardTarget 内联 ai（cost 型触发技，引擎不询顶层
        // check）；此 result 供跨技能估值查询——自身跳摸牌/出牌且可能弃【杀】（-1），目标得额外回合（+1）。
        ai: { result: { player: -1, target: 1 } },
    },

    // ── 锁定技·倾诉（源 st_qingsu = TriggerSkill Compulsory EventPhaseStart Judge，L5425-5443）──
    // 准备阶段开始时，你观看牌堆顶七张牌（仅你能看，保持原序放回牌堆顶）。
    //（定夺按源描述「准备阶段」回改；源代码为判定阶段口径。）
    bts_sk_qingsu: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '观看牌堆顶七张，不改变次序', tags: ['观牌', '准备观牌'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        forced: true,
        async content(event, trigger, player) {
            // 源 L5430-5440：getNCards(7) + fillAG 展示给拥有者 + returnToTopDrawPile 保序放回
            const cards = get.cards(7);
            // 展示：addKnower 仅让拥有者知道牌面（观星式窥牌，源 fillAG 只展示给 owner）
            for (const card of cards) card.addKnower(player);
            // 保序放回：get.cards(7) 顶→底，从底往顶逐个插顶 = 保持原序
            // （原实现正序插顶成倒序，会实际改变后续摸牌，已修）
            for (let i = cards.length - 1; i >= 0; i--)
                ui.cardPile.insertBefore(cards[i], ui.cardPile.firstChild);
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_xingqiri_skin1': '皮肤1',
    'bts_ch_xingqiri_skin2': '皮肤2',
    'bts_ch_xingqiri_skin3': '皮肤3',
    bts_ch_xingqiri: '星期日',
    bts_sk_zansong: '轻与伤痕的赞颂',
    bts_sk_zansong_ab: '赞颂',
    bts_sk_zansong_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，令一名其他角色回复1点${get.poptip('bts_glossary_nuqi_faq')}并附加3层${get.poptip('bts_glossary_bless_fatal_faq')}；`
        + `若你为${get.poptip('bts_glossary_xingqi_faq')}，其额外附加3层${get.poptip('bts_glossary_bless_critical_faq')}，`
        + `若其${get.poptip('bts_glossary_bless_critical_faq')}数大于${get.poptip('bts_glossary_bless_fatal_faq')}数，`
        + `移除差值一半的${get.poptip('bts_glossary_bless_critical_faq')}并附加等量的${get.poptip('bts_glossary_bless_fatal_faq')}。`,
    bts_sk_enci: '恩赐',
    bts_sk_enci_info: `摸牌阶段开始时，你可以跳过摸牌阶段和出牌阶段并选择一名其他角色（若其没有${get.poptip('bts_glossary_bless_fatal_faq')}，你弃置一张【杀】），此回合结束时，令其附加1层${get.poptip('bts_glossary_bless_critical_faq')}，`
        + `其执行一个额外的回合，若其拥有其武将牌上没有的技能，其再执行一个额外的出牌阶段。`,
    bts_sk_qingsu: '倾诉',
    bts_sk_qingsu_info: '锁定技，准备阶段开始时，你观看牌堆顶七张牌并保持原序置于牌堆顶。',

    '$bts_sk_zansong1': "以此身躯……",
    '$bts_sk_zansong2': "与你同道，护你左右，领你远行",
    '$bts_sk_enci1': "苦惘，敬请离身",
    '$bts_sk_enci2': "宁静，宛然在目",
    '$bts_sk_qingsu1': "安息之日",
    '$bts_sk_qingsu2': "改悔吧",
    '~bts_ch_xingqiri': "失约了……",
};

export const simpleTranslate = {
    bts_sk_zansong_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}，令1名其他角色+1${get.poptip('bts_glossary_nuqi_faq')}并+3层${get.poptip('bts_glossary_bless_fatal_faq')}（若你处于${get.poptip('bts_glossary_xingqi_faq')}，其再+3层${get.poptip('bts_glossary_bless_critical_faq')}，且当其暴击祝福层数大于致命祝福层数时，将差值向下取整的一半转为致命祝福）`,
    bts_sk_enci_info: `摸牌阶段开始时，可跳过摸牌阶段和出牌阶段并选择1名其他角色（若其没有${get.poptip('bts_glossary_bless_fatal_faq')}，你-1杀）；此回合结束时，其+1层${get.poptip('bts_glossary_bless_critical_faq')}并执行一个额外回合，`
        + `若其拥有武将牌上没有的技能，再执行一个额外出牌阶段`,
    bts_sk_qingsu_info: '锁；准备阶段开始时，你观看牌堆顶7张牌并保持原序放回牌堆顶',
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
