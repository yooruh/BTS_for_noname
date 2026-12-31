// 大黑塔（源 animal.lua L3251-3364）—— 魔法终结技霜伤+灵感+额外回合、视界锁定谜底、格局结束阶段追击。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'heitakongjianzhan';
export const title = '冰·智识·视界来信'; // 属性·命途
export const intro =
    `${B('大黑塔')}　擅长连着两回合清场。准备阶段和场上有人造成伤害时都能攒${get.poptip('bts_glossary_midi_faq')}。${get.poptip('bts_sk_mofa')}打所选目标里体力最高的人，攒够九十九枚就能全打。结束时留张【杀】给${get.poptip('bts_sk_geju')}补伤害。` +
    `<br><b>主公</b>　${get.poptip('bts_glossary_xingqi_faq')}时只选一名反贼，伤害更高。` +
    `<br><b>忠臣</b>　先打主公面前血多的反贼，额外回合再追。` +
    `<br><b>反贼</b>　主公血少就单独选，别让高血量忠臣分走目标。` +
    `<br><b>内奸</b>　算好额外回合，在反贼倒下前留足${get.poptip('bts_glossary_nuqi_faq')}。` +
    `<br><b>克制</b>　尽量拆她留到结束阶段的【杀】，别把防牌全花在第一轮。`;

export const character = {
    bts_ch_daheita: {
        sex: 'female',
        group: 'heitakongjianzhan',
        hp: 4,
        skills: ['bts_sk_mofa', 'bts_sk_shijie', 'bts_sk_geju'],
    },
};

export const skill = {
    // ── 终结技·魔法（源 st_mofa = ZeroCardViewAsSkill，L3252-3285）──
    bts_sk_mofa: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒，选定目标中体力最高者或谜底达标', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '伤害并得灵感，回合末额外回合', tags: ['直接伤害', '自获回合', '终结技', '怒气终结技'],
            },
        ],
        bts_nature_player: { angry: 5 },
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
            lib.bts.aiGuard.record(player, 'bts_sk_mofa');
            lib.bts.api.loseAngry(player, 5); // 源 L3259
            // 源 L3398-3401：n（灵感）= God?2:1；m（伤害）= (God and #targets==1)?2:1 —— 二者判定独立
            const n = lib.bts.api.god(player) ? 2 : 1;
            const m = lib.bts.api.god(player) && event.targets.length === 1 ? 2 : 1;
            const maxHp = Math.max(...event.targets.map((t) => t.hp));
            const players = event.targets.filter(
                (t) => t.hp === maxHp || player.countMark('bts_mk_midi') > 98,
            );
            for (const p of players) {
                const damage = p.damage(player, m, 'nocard');
                damage.reason = 'bts_sk_mofa_bts_reason_common'; // 霜属性通常伤害
                lib.bts.api.setDamageNature(damage, 'frost');
                await damage;
            }
            lib.bts.api.addMark(player, 'bts_mk_linggan', n); // 源 gainMark(@linggan, n)
            lib.bts.api.extraTurn(player, 'bts_extra_turn'); // 源 extra_turn
        },
        ai: {
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_mofa')) return -1;
                // 存在敌方目标时才有出手价值（目标估值见 result.target）。
                if (
                    !game.hasPlayer(
                        (t) => t !== player && get.attitude(player, t) < 0,
                    )
                )
                    return -1;
                return 6;
            },
            threaten: 2.5,
            // AI 选目标：不配 result.target 时各候选恒正，AI 会全选（含友军）；技能只打击选中集内
            // 体力最大者（谜底≥99 时改为打击全部选中者），故非星启仅纳入敌方体力最高组，
            // 其余以最终值≤0 排除（final = result.player×施动态度 + result.target×目标态度，敌方态度为负）。
            result: {
                player: 1,
                target(player, target) {
                    if (target === player) return -1;
                    if (get.attitude(player, target) >= 0) return -2;
                    // 谜底≥99（content 判定 >98）：无视体力限制，低体力敌方同样受损 → 一并纳入
                    if (player.countMark('bts_mk_midi') > 98) return -1;
                    const topEnemyHp = Math.max(
                        ...game
                            .filterPlayer(
                                (t) => t !== player && get.attitude(player, t) < 0,
                            )
                            .map((t) => t.hp),
                    );
                    return target.hp >= topEnemyHp ? -1 : 1;
                },
            },
        },
    },

    // ── 锁定技·视界（源 st_shijie = TriggerSkill EventPhaseStart/Damage，L3286-3311）──
    // 锁定技（forced，含 damage 子技）：自动累计谜底、无询问 → 不配 ai。
    bts_sk_shijie: {
        bts_profile: [
            {
                timing: '准备阶段或角色造成伤害后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '按人数或伤害量积累谜底', tags: ['观察伤害', '准备攒标记'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        forced: true,
        async content(event, trigger, player) {
            lib.bts.api.addMark(player, 
                'bts_mk_midi',
                lib.bts.api.alivePlayerCount() + 25,
            ); // 源 角色数+25
        },
        group: ['bts_sk_shijie_damage'],
        subSkill: {
            damage: {
                trigger: { global: 'damageEnd' },
                filter(event, player) {
                    return event.num > 0;
                },
                async content(event, trigger, player) {
                    let num = trigger.num;
                    if (trigger.reason?.includes('_bts_reason_common')) num = (num * 2) ** 2; // 通常伤害翻倍再平方
                    lib.bts.api.addMark(player, 'bts_mk_midi', num);
                },
            },
        },
    },

    // ── 格局（源 st_geju = TriggerSkill EventPhaseStart，L3312-3364）──
    bts_sk_geju: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '弃杀，有灵感可追加弃牌', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '造成霜伤，弃置本回合被自己伤害过的角色的手牌', tags: ['弃杀', '直接伤害', '破坏手牌'],
            },
        ],
        bts_nature_player: true,
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 须有【杀】可弃且存在其他存活角色，否则表面满足却无牌/无目标可选（filterCard/filterTarget 同款判据）
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((target) => target !== player && target.isAlive())
            );
        },
        async cost(event, trigger, player) {
            // 弃【杀】与选目标一体化：chooseCardTarget 一次对话完成选择并确认，取消即不发动。
            // 发动决策由 ai1/ai2 承担（两侧最高分≤0→引擎自动取消，不会白弃）。
            event.result = await player
                .chooseCardTarget({
                    prompt: '格局：弃置一张【杀】并选择一名其他角色',
                    position: 'h',
                    filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) =>
                        target !== source,
                    ai1: (card) =>
                        typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                    // 目标估值：优先敌方（态度为负），其中优先低体力（击杀压力）；友方排斥。
                    ai2: (target) => {
                        const attitude = get.attitude(player, target);
                        if (attitude >= 0) return -1;
                        return -attitude * 10 - target.hp * 2;
                    },
                })
                .forResult();
        },
        async content(event, t, player) {
            await player.discard(event.cards); // 源：弃置【杀】移入 content 结算
            const x = event.targets[0]; // event=技能事件（自选弃牌/目标经 cost 拷入）
            const damage = x.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_geju';
            lib.bts.api.setDamageNature(damage, 'frost');
            await damage;
            if (player.countMark('bts_mk_linggan') > 0) {
                // 消耗1枚灵感：源描述（L12226"弃1枚灵感标记"）与源代码（L3326 只判有、从不
                // loseMark，源里无任何处消耗灵感）矛盾——用户定夺「按无名杀来」，保留消耗（跟随描述）。
                lib.bts.api.removeMark(player, 'bts_mk_linggan', 1);
                // 源 L3328：DamageLink-clear（-clear 后缀标记，每名角色回合结束 NotActive 清理，
                // 源 L1603）→ 只计"本回合内"受到过你伤害的角色。已修正：原用从不清理的
                // bts_damage_link_（全游戏累计，与军功原实现同坑，第三批已修军功、此处漏），
                // 改按当前回合 sourceDamage 历史（本回合任意阶段造成的伤害，故不加 phaseUse 限定）。
                const damagedThisTurn = new Set(
                    player
                        .getHistory('sourceDamage', (evt) => evt.num > 0 && !!evt.player)
                        .map((evt) => evt.player.playerid),
                );
                for (const p of lib.bts.api.seatOrder(
                    game.filterPlayer(
                        (p) =>
                            p.isAlive() &&
                            damagedThisTurn.has(p.playerid) &&
                            p.countCards('h') > 0,
                    ),
                )) {
                    await lib.bts.api.chooseHandDiscard(p, '格局');
                }
                const midi = player.countMark('bts_mk_midi');
                if (midi > 40 && Math.random() * 100 <= midi) {
                    // 源 X% 概率
                    lib.bts.api.removeMark(player, 'bts_mk_midi', 41);
                    const damage2 = x.damage(player, 1, 'nocard');
                    damage2.reason = 'bts_sk_geju';
                    lib.bts.api.setDamageNature(damage2, 'frost');
                    await damage2;
                }
            }
        },
        ai: { result: { player: 1, target: -1 } },
    },
};

export const marks = {
    bts_mk_midi: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_midi_faq',
    },
    bts_mk_linggan: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_linggan_faq',
    },
};

export const translate = {
    bts_ch_daheita: '大黑塔',
    bts_sk_mofa: '早说了是魔法吧',
    bts_sk_mofa_ab: '魔法',
    bts_sk_mofa_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `对其中体力值最大的所有角色造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}（若你拥有至少99枚${get.poptip('bts_glossary_midi_faq')}标记数则无视体力限制），`
        + `然后你获得1枚${get.poptip('bts_glossary_linggan_faq')}标记，若如此做，此回合结束时，你执行一个额外的回合。若你为${get.poptip('bts_glossary_xingqi_faq')}，`
        + `额外获得1枚${get.poptip('bts_glossary_linggan_faq')}标记，然后若以此法选择的目标数为1，伤害值+1。`,
    bts_sk_shijie: '视界',
    bts_sk_shijie_info: `锁定技，准备阶段开始时，你获得（存活角色数+25）枚${get.poptip('bts_glossary_midi_faq')}标记；当一名角色造成伤害后，你获得N枚${get.poptip('bts_glossary_midi_faq')}标记（N为伤害值），若此伤害为${get.poptip('bts_glossary_dmg_normal_faq')}，则改为获得(2N)²枚。`,
    bts_sk_geju: '格局',
    bts_sk_geju_info: `结束阶段开始时，你可以弃置一张【杀】并选择一名其他角色，对其造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害，若你拥有${get.poptip('bts_glossary_linggan_faq')}标记，`
        + `弃1枚${get.poptip('bts_glossary_linggan_faq')}标记，弃置于此回合内受到过由你造成的伤害的所有角色各一张手牌，然后若你拥有至少41枚${get.poptip('bts_glossary_midi_faq')}标记，`
        + `X%你弃41枚${get.poptip('bts_glossary_midi_faq')}标记并对其造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害。`,

    '$bts_sk_mofa1': "好奇心，可是很危险的",
    '$bts_sk_mofa2': "谜题千千万万，但谜底却是…乌有之物",
    '$bts_sk_shijie1': "新世界的大门~",
    '$bts_sk_shijie2': "就得打开思路~",
    '$bts_sk_geju1': "洞见未知的瞬间，为它沉迷吧",
    '$bts_sk_geju2': "筑就空域的壁垒，就此塌落吧",
    '~bts_ch_daheita': "我还会回来……",
    bts_mk_midi: '谜底',
    bts_mk_midi_info: `来源：${get.poptip('bts_sk_shijie')}赋予；${get.poptip('bts_sk_mofa')}、${get.poptip('bts_sk_geju')}：${get.poptip('bts_glossary_ultimate_faq')}更强`,
    bts_mk_linggan: '灵感',
    bts_mk_linggan_info: `来源：${get.poptip('bts_sk_mofa')}赋予；${get.poptip('bts_sk_geju')}：弃1令受伤者弃牌`,
};

export const simpleTranslate = {
    bts_sk_mofa_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}并选择至少1名其他角色，对其中体力值最大的所有角色各造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}${get.poptip('bts_glossary_dmg_normal_faq')}（${get.poptip('bts_glossary_midi_faq')}不少于99枚则对全部所选角色造成伤害），随后+1${get.poptip('bts_glossary_linggan_faq')}并于此回合结束时执行额外回合（若为${get.poptip('bts_glossary_xingqi_faq')}，额外+1${get.poptip('bts_glossary_linggan_faq')}且单目标时伤害+1点）`,
    bts_sk_shijie_info: `锁；准备阶段+（存活角色数+25）${get.poptip('bts_glossary_midi_faq')}；一名角色造成伤害后你+N枚${get.poptip('bts_glossary_midi_faq')}（N为伤害值；${get.poptip('bts_glossary_dmg_normal_faq')}改为+(2N)²枚）`,
    bts_sk_geju_info: `结束阶段开始时，可-1杀并选择1名其他角色，对其造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害；若你有${get.poptip('bts_glossary_linggan_faq')}，-1${get.poptip('bts_glossary_linggan_faq')}，令本回合受到过你造成的伤害且手牌数大于0的存活角色按座次各弃1张手牌，且若你当前${get.poptip('bts_glossary_midi_faq')}不少于41枚，有X%概率（X为当前${get.poptip('bts_glossary_midi_faq')}枚数）-41${get.poptip('bts_glossary_midi_faq')}并对最初选择的目标再造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_midi_faq',
        name: '|谜底|',
        info: `大黑塔专属：${get.poptip('bts_sk_shijie')}获得；${get.poptip('bts_sk_geju')}若拥有至少41枚，有概率弃41枚追加霜属性伤害。`,
    },
    {
        id: 'bts_glossary_linggan_faq',
        name: '|灵感|',
        info: `大黑塔专属：${get.poptip('bts_sk_mofa')}${get.poptip('bts_glossary_ultimate_faq')}获得；${get.poptip('bts_sk_geju')}弃1枚令受伤者各弃一张手牌。`,
    },
];
