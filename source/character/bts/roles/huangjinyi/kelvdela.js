// 刻律德菈（源 animal.lua L8709-8844）—— 升变与可授予的军功。
// 技能：世棋（终结技·升变标记）、凯撒（失升变后转移/交换牌）、升变（结束阶段弃杀+标记并授予军功）、
//       军功（用/弃杀积累升变、出牌阶段结束时分摊伤害、防止终结技伤害）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
// 军功分摊的 sourceDamage 过滤谓词：源 damaged-play 仅在伤害来源处于出牌阶段时记录
//（源 L1364-1365），并于每名角色出牌阶段开始被 -play 清扫（源 L1563-1569）→ 只计「本出牌阶段」受害者；
// 无名杀以伤害事件父链中的 phaseUse（属于军功持有者自己）判定，排除响应他人回合等非出牌阶段伤害。

export const sort = 'huangjinyi';
export const title = '风·同谐·执棋的君主'; // 属性·命途
export const intro =
    `${B('刻律德菈')}　结束阶段弃【杀】攒${get.poptip('bts_glossary_shengbian_faq')}，场上还没人有${get.poptip('bts_sk_jungong')}时就选一人授予。持有人攒够六枚，出牌阶段打伤过人，阶段结束就能追伤。留意${get.poptip('bts_sk_jungong')}也会防止持有人的${get.poptip('bts_glossary_ultimate_faq')}伤害。` +
    `<br><b>主公</b>　把${get.poptip('bts_sk_jungong')}给常用【杀】和【决斗】的忠臣。` +
    `<br><b>忠臣</b>　用${get.poptip('bts_sk_shiqi')}攒标记，借${get.poptip('bts_sk_kaisa')}把好牌换给持有人。` +
    `<br><b>反贼</b>　挑能靠普通牌打到主公的同伴。` +
    `<br><b>内奸</b>　没有合适人选时给自己，单挑也能追伤。` +
    `<br><b>克制</b>　在持有人出牌前拆掉进攻牌，别让他有可追击的目标。`;

export const character = {
    bts_ch_kelvdela: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_shiqi', 'bts_sk_kaisa', 'bts_sk_shengbian'],
    },
};

// 同回合可能有多个出牌阶段，按阶段事件本身归属伤害。
export function jungongDamage(player, phase) {
    return player.getHistory('sourceDamage', (evt) =>
        evt.num > 0 && evt.player?.isIn() && evt.player !== player &&
        evt.getParent('phaseUse', true) === phase,
    );
}

export const skill = {
    // ── 终结技·世棋（源 st_shiqi = SkillCard + ZeroCardViewAsSkill，L8710-8730）──
    // 出牌阶段，失5怒气，获得2枚升变标记；若你为星启，将手牌补至五张。
    bts_sk_shiqi: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '获得升变，星启时手牌补至五张', tags: ['依缺口摸牌', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L8728）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_shiqi');
            lib.bts.api.loseAngry(player, 5); // 源 L8714：LoseAngry(player, 5)
            lib.bts.api.addMark(player, 'bts_mk_shengbian', 2); // 源 L8715：gainMark(@st_shengbian, 2)
            // 源 L8716-8718：星启且手牌<5时补至5张
            if (lib.bts.api.god(player) && player.countCards('h') < 5)
                await player.draw(player, 5 - player.countCards('h'));
        },
        ai: {
            // AI 口径：怒气≥5（filter 同门）且非空转；收益=2枚升变（军功用杀/决斗攒6层分摊的进度）
            // ＋星启补牌至5张；升变已近6层或血线告急时更积极（源 animal.lua L8710-8730；源 AI max_shiqi
            // 估值 9/优先 1：仅 isWeak 或手牌≤2 时使用，StarRail-ai.lua L1375-1394）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_shiqi')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 怒气<5 且无额外怒气上限：不可用
                let value = 4.5; // 2枚升变：长期资源（供军功分摊/凯撒转移）
                if (player.countMark('bts_mk_shengbian') >= 4) value += 0.8; // 距6层一步：即将兑现
                if (player.hp <= 2) value += 0.5; // 血线告急：补牌与推进价值上升（源 AI isWeak 分支）
                if (lib.bts.api.god(player)) {
                    const drawn = 5 - player.countCards('h');
                    if (drawn > 0) value += Math.min(1.5, drawn * 0.4); // 星启：补牌（每张≈0.4）
                }
                return Math.min(8, value);
            },
            result: { player: 2 },
        },
    },

    // ── 锁定技·凯撒（源 st_kaisa = TriggerSkill Compulsory MarkChanged，L8732-8766）──
    // 源描述：「当其他角色获得升变标记后，你获得其一张牌，然后交给其一张牌；
    // 当你获得升变标记后，若有其他角色拥有『军功』，你将全部升变标记转移给其。」
    // 源代码作失去方向（gain<0）——同族 7 处 gain 方向与描述相反的系统性笔误，
    // 按描述方向实现（D-007；addMark，两分支结算对象随描述重构）。
    bts_sk_kaisa: {
        bts_profile: [
            {
                timing: '他人获升变后', condition: '锁定', cost: '无',
                target: '自身及其他角色', choice: '自动', duration: '按效果结算',
                effect: '先取其牌再交还一张，自己所得升变转给军功持有者', tags: ['取牌', '交换牌'],
            },
        ],
        trigger: { global: 'addMark' },
        forced: true,
        filter(event) {
            return event.markName === 'bts_mk_shengbian' && event.num > 0;
        },
        async content(event, trigger, player) {
            // trigger=addMark 事件；trigger.player=获得升变者
            const gainer = trigger.player;
            if (!gainer || gainer === player) {
                // 分支 B（源描述）：你获得升变后，若有其他角色拥有军功，将全部升变转移给其
                const owner = game
                    .filterPlayer(
                        (target) =>
                            target !== player &&
                            target.hasSkill('bts_sk_jungong'),
                    )
                    .at(0);
                if (!owner) return;
                const count = player.countMark('bts_mk_shengbian');
                if (count) {
                    lib.bts.api.removeMark(player, 'bts_mk_shengbian', count);
                    lib.bts.api.addMark(owner, 'bts_mk_shengbian', count);
                }
                return;
            }
            // 分支 A（源描述）：其他角色获得升变后，你获得其一张牌并交给其一张牌（交换）
            if (gainer.countCards('he')) {
                await player.gainPlayerCard(gainer, 'he', true);
                if (player.countCards('h')) {
                    const give = await player
                        .chooseCard('h', '凯撒：交给获得升变者一张手牌')
                        // AI 口径：锁定技必须交出——取分值最低的手牌；分值保底为正，避免引擎按
                        // 「最高分≤0」取消而令强制交换只执行一半
                        .set('ai', (card) =>
                            typeof card === 'object' && card
                                ? 100 - get.value(card)
                                : -1,
                        )
                        .forResult();
                    if (give.bool) await player.give(give.cards, gainer);
                }
            }
        },
    },

    // ── 触发技·升变（源 st_shengbian = TriggerSkill EventPhaseStart Finish，L8819-8842）──
    // 结束阶段开始时，可弃置一张【杀】获得1枚升变标记；若没有角色拥有军功，选择一名角色获得军功。
    bts_sk_shengbian: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '弃杀', cost: '弃杀',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '获升变，无人有军功时授予一人', tags: ['弃杀', '授军功'],
            },
        ],
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 源 L8823：结束阶段且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player));
        },
        async cost(event, trigger, player) {
            // 源 L8823：askForCard(player, "Slash") —— 弃【杀】移入 content 结算
            // AI 口径：弃1张【杀】换1枚升变；弃分值最低者，垫底也≥6分则放弃（同风堇·虹光 ai1 范式）
            const ai1 = (card) =>
                typeof card === 'object' && card ? 6 - get.value(card) : -1;
            const hasJungong = !!game
                .filterPlayer((target) => target.hasSkill('bts_sk_jungong'))
                .at(0);
            if (hasJungong) {
                // 场上已有军功持有者：只需选弃牌
                event.result = await player
                    .chooseCard({
                        position: 'h',
                        filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                        prompt: '升变：是否弃置一张【杀】？',
                        ai: ai1,
                    })
                    .forResult();
                return;
            }
            // 无军功角色：弃【杀】与授予军功的目标一并选择并确认（chooseCardTarget 一体化）
            event.result = await player
                .chooseCardTarget({
                    prompt: '升变：弃置一张【杀】，并选择一名角色获得军功',
                    position: 'h',
                    filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                    filterTarget: () => true,
                    ai1,
                    // AI 口径：只给友方（军功=用杀/决斗攒升变并在出牌阶段结束分摊伤害，敌方持有反成
                    // 威胁）；自己保底（世棋为非伤害必杀，不受「防止你终结技伤害」副作用影响）；
                    // 全负→引擎取消（源 AI 优先持「身炬」的友方、其次任意友方，StarRail-ai.lua L1396-1407）
                    ai2: (target) => {
                        if (target === player) return 0.5;
                        const att = get.attitude(player, target);
                        return att > 0 ? att + 1 : -1;
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            lib.bts.api.addMark(player, 'bts_mk_shengbian', 1); // 源 L8824：gainMark(@st_shengbian)
            const target = event.targets?.[0];
            if (target?.isIn()) await target.addSkills('bts_sk_jungong');
        },
        ai: {
            // 发动决策在 cost 内联（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能估值——
            // 弃1张【杀】（≈-1）换1枚升变（长期资源≈+1），净期望≈0.5
            result: { player: 0.5 },
        },
    },

    // ── 锁定技·军功（源 st_jungong = TriggerSkill Compulsory CardUsed/CardsMoveOneTime/EventPhaseEnd/DamageCaused，L8768-8817）──
    // 使用【杀】或【决斗】、弃置【杀】后获得1枚升变标记；出牌阶段结束时，升变不少于6枚则弃6枚，
    // 对本阶段受到过你伤害的角色造成分摊伤害；防止你终结技造成的伤害（源 L8810-8814）。
    // 爱诗『律法』诗：升变拥有者（刻律德菈）拥有爱诗时，分摊额外+1升变（源 L8800）。
    bts_sk_jungong: {
        bts_acquire: '升变授予后',
        bts_profile: [
            {
                timing: '军功持有期间', condition: '用杀、决斗或弃手牌杀积累升变', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '达标后追加伤害，防止终结技伤害', tags: ['追加伤害', '限制伤害'],
            },
        ],
        charlotte: true,
        group: 'bts_sk_jungong_record',
        subSkill: {
            record: {
                sub: true,
                sourceSkill: 'bts_sk_jungong',
                charlotte: true,
                trigger: { player: 'loseBegin' },
                silent: true,
                forced: true,
                filter(event) {
                    return event.type === 'discard';
                },
                async content(event, trigger, player) {
                    // 千役等改名只在手牌区有效。离手前记下牌名，离手后再核对实际弃掉的手牌。
                    trigger.bts_sk_jungong_sha = trigger.cards.filter((card) =>
                        get.name(card, player) === 'sha',
                    );
                },
            },
        },
        trigger: {
            player: ['useCard', 'loseAfter', 'phaseUseEnd'],
            source: 'damageBegin1',
        },
        forced: true,
        filter(event, player, triggername) {
            // triggername 判变体（event.name 为基名）
            if (triggername === 'useCard')
                // 源 L8773-8777：使用【杀】或【决斗】
                return ['sha', 'juedou'].includes(event.card?.name);
            if (triggername === 'loseAfter')
                // 源 L8779-8786：从手牌弃置【杀】
                return (
                    event.type === 'discard' &&
                    event.getl?.(player)?.hs?.some((card) => event.bts_sk_jungong_sha?.includes(card))
                );
            if (triggername === 'phaseUseEnd')
                // 源 L8787：出牌阶段结束、升变≥6 且本阶段受到过你伤害的角色存在（谓词见文件头注释）。
                return (
                    player.countMark('bts_mk_shengbian') >= 6 &&
                    jungongDamage(player, event).length > 0
                );
            // 源 L8810-8814：DamageCaused 且为终结技 → return true 防止（判定用 bts_ultimate 标签，
            // 勿用 includes('st_')；同混乱/海妖祝福 DamageCaused 防止范式）
            return lib.bts.api.isUltimateReason(event.reason);
        },
        async content(event, trigger, player) {
            if (event.triggername === 'useCard' || event.triggername === 'loseAfter') {
                // 源 L8777/L8784：gainMark(@st_shengbian)
                lib.bts.api.addMark(player, 'bts_mk_shengbian', 1);
                return;
            }
            if (event.triggername === 'damageBegin1') {
                // 源 L8810-8814：AddNew(damage,"max_") + return true —— 防止（原实现误标 _fatal
                // 只免怒气仍造成伤害，已改）
                trigger.cancel();
                return;
            }
            // 源 L8787-8808：弃6枚升变，对本阶段受过你伤害的角色分摊伤害（谓词见文件头注释）。
            const damages = jungongDamage(player, trigger);
            if (!damages.length) return;
            const targets = [];
            const seen = new Set();
            let total = 0;
            for (const evt of damages) {
                total += evt.num || 0;
                if (!seen.has(evt.player.playerid)) {
                    seen.add(evt.player.playerid);
                    targets.push(evt.player);
                }
            }
            lib.bts.api.removeMark(player, 'bts_mk_shengbian', 6); // 源 L8798：loseMark(@st_shengbian, 6)
            // 源 L8800：若有升变拥有者（刻律德菈）拥有爱诗，军功持有者额外+1升变（『律法』诗）
            if (
                game.filterPlayer(
                    (p) =>
                        p.hasSkill('bts_sk_shengbian') && p.hasSkill('bts_sk_aishi'),
                ).length > 0
            )
                lib.bts.api.addMark(player, 'bts_mk_shengbian', 1);
            for (const target of targets) {
                if (!target.isIn()) continue;
                // 源 L8805-8807：room:damage(... sum/人数)
                const damage = target.damage(
                    player,
                    Math.max(1, Math.floor(total / targets.length)),
                    'nocard',
                );
                damage.reason = 'bts_sk_jungong';
                await damage;
            }
        },
    },
};

export const marks = {
    bts_mk_shengbian: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_shengbian_faq',
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_kelvdela_skin1': '皮肤1',
    'bts_ch_kelvdela_skin2': '皮肤2',
    'bts_ch_kelvdela_skin3': '皮肤3',
    'bts_ch_kelvdela_skin4': '皮肤4',
    'bts_ch_kelvdela_skin5': '皮肤5',
    'bts_ch_kelvdela_skin6': '皮肤6',
    bts_ch_kelvdela: '刻律德菈',
    bts_sk_shiqi: '世事如棋，四步堪杀',
    bts_sk_shiqi_ab: '世棋',
    bts_sk_shiqi_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，获得2枚${get.poptip('bts_glossary_shengbian_faq')}标记；`
        + `若你为${get.poptip('bts_glossary_xingqi_faq')}，将手牌补至五张。`,
    bts_sk_kaisa: '凯撒',
    bts_sk_kaisa_info: `锁定技，当其他角色获得${get.poptip('bts_glossary_shengbian_faq')}标记后，你获得其一张牌，然后交给其一张牌；当你获得${get.poptip('bts_glossary_shengbian_faq')}标记后，`
        + `若有其他角色拥有「${get.poptip('bts_sk_jungong')}」，你将全部${get.poptip('bts_glossary_shengbian_faq')}转移给其。`,
    bts_sk_shengbian: '升变',
    bts_sk_shengbian_info: `结束阶段开始时，你可以弃置一张【杀】获得1枚${get.poptip('bts_glossary_shengbian_faq')}；若没有角色拥有${get.poptip('bts_sk_jungong')}，你选择一名角色获得${get.poptip('bts_sk_jungong')}。`,
    bts_sk_jungong: '军功',
    bts_sk_jungong_info: `锁定技，使用【杀】、使用【决斗】或弃置手牌中的【杀】后，你获得1枚${get.poptip('bts_glossary_shengbian_faq')}。出牌阶段结束时，若你有至少6枚${get.poptip('bts_glossary_shengbian_faq')}，且本阶段受到过你伤害的其他角色仍在场，你移去6枚，`
        + `对这些角色各造成（你本阶段对其造成的伤害之和÷角色数，向下取整且至少1）点伤害；防止你${get.poptip('bts_glossary_ultimate_faq')}造成的伤害。`,
    bts_mk_shengbian: '升变',

    '$bts_sk_shiqi1': "败者成灰，胜者为王……",
    '$bts_sk_shiqi2': "我以「律法」之名宣判——汝等，满盘皆输！",
    '$bts_sk_kaisa1': "血战到底",
    '$bts_sk_kaisa2': "为我厮杀吧！",
    '$bts_sk_shengbian1': "请你，以身入局吧！",
    '$bts_sk_shengbian2': "哼，继续冲锋",
    '~bts_ch_kelvdela': "为了…大业……",
};

export const simpleTranslate = {
    bts_sk_shiqi_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}，+2${get.poptip('bts_glossary_shengbian_faq')}；若你为${get.poptip('bts_glossary_xingqi_faq')}，手牌补至5张`,
    bts_sk_kaisa_info: `锁；其他角色获得${get.poptip('bts_glossary_shengbian_faq')}后，若其手牌或装备区有牌，你获得其1牌，然后交给其1张手牌；你获得${get.poptip('bts_glossary_shengbian_faq')}后，若有其他角色拥有${get.poptip('bts_sk_jungong')}，你将全部${get.poptip('bts_glossary_shengbian_faq')}转移给其`,
    bts_sk_shengbian_info: `结束阶段，可-1杀+1${get.poptip('bts_glossary_shengbian_faq')}；若没有角色拥有${get.poptip('bts_sk_jungong')}，你选择一名角色获得之`,
    bts_sk_jungong_info: `锁；用杀或决斗、弃手牌中的杀后，你+1${get.poptip('bts_glossary_shengbian_faq')}；出牌阶段结束时，若${get.poptip('bts_glossary_shengbian_faq')}不少于6枚且本阶段伤过的其他角色仍在场，`
        + `-6枚并对这些角色各造成（对其伤害之和÷人数，向下取整且至少1）点伤害；防止你${get.poptip('bts_glossary_ultimate_faq')}造成的伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_shengbian_faq',
        name: '|升变|',
        info: `${get.poptip('bts_sk_shiqi')}获得2枚，${get.poptip('bts_sk_shengbian')}弃杀获得1枚。${get.poptip('bts_sk_jungong')}持有者使用【杀】或【决斗】、弃置手牌中的【杀】也能获得1枚。出牌阶段结束时，若本阶段受过其伤害的其他角色仍在场且标记不少于6枚，消耗6枚对这些角色分摊伤害。`,
    },
];
