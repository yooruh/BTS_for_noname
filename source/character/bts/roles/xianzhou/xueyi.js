// 雪衣（源 animal.lua L5996-6086）—— 天罚、业报和诸恶。
// 技能：天罚（终结技·有元素则增伤+移除元素）、业报（他人弃手牌/得元素积累，10枚时量子杀）、诸恶（量子角色受伤弃杀补量子属性伤害）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '量子·毁灭·十王司判官'; // 属性·命途
export const intro =
    `${B('雪衣')}　专抓身上有${get.poptip('bts_glossary_yuansu_faq')}的人。花三点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_tianfa')}，普通目标只受一点伤害，有${get.poptip('bts_glossary_yuansu_faq')}则改为三点并清掉${get.poptip('bts_glossary_yuansu_faq')}。别人弃手牌或失去${get.poptip('bts_glossary_yuansu_faq')}还能帮你攒${get.poptip('bts_glossary_ebao_faq')}，满十枚有机会追杀。` +
    `<br><b>主公</b>　留【杀】给${get.poptip('bts_sk_zhue')}，追打身上有${get.poptip('bts_glossary_nature_dark_faq')}的人。` +
    `<br><b>忠臣</b>　优先处理主公身边已经沾上${get.poptip('bts_glossary_yuansu_faq')}的反贼。` +
    `<br><b>反贼</b>　让队友先给主公附${get.poptip('bts_glossary_yuansu_faq')}，轮到你就开${get.poptip('bts_sk_tianfa')}。` +
    `<br><b>内奸</b>　留武器保住射程，别急着用一点伤害换掉${get.poptip('bts_glossary_nuqi_faq')}。` +
    `<br><b>克制</b>　她攒够${get.poptip('bts_glossary_nuqi_faq')}时先清${get.poptip('bts_glossary_yuansu_faq')}或拉开距离。`;

export const character = {
    bts_ch_xueyi: {
        sex: 'female',
        group: 'xianzhou',
        hp: 3,
        skills: ['bts_sk_tianfa', 'bts_sk_yebao', 'bts_sk_zhue'],
    },
};

export const skill = {
    // ── 终结技·天罚（源 st_tianfa = SkillCard + ZeroCardViewAsSkill，L5997-6026）──
    // 出牌阶段，失3怒气，对攻击范围内一名其他角色造成1点伤害；若其拥有元素，改为造成3点伤害并移除其元素。
    bts_sk_tianfa: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒，范围内其他角色', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '有元素时改为三点伤害并移除元素', tags: ['直接伤害', '需要元素', '移除元素', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L6024）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L6005）：目标 ≠ 自己在攻击范围内
            return target !== player && player.inRange(target);
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_tianfa');
            const target = event.targets[0];
            lib.bts.api.loseAngry(player, 3); // 源 L6008：LoseAngry(player, 3)
            // 源 L6009-6014：有元素则 n=3 并 RemoveNature，伤害 reason 无后缀
            const nature = lib.bts.api.getNature(null, target),
                damage = target.damage(player, nature ? 3 : 1, 'nocard');
            damage.reason = 'bts_sk_tianfa';
            if (nature) lib.bts.api.removeNature(target); // 源 L6012：RemoveNature(targets[1])
            await damage;
        },
        ai: {
            // AI 口径：攻击范围内有元素之敌=3伤并移除其元素（8分档），仅1伤时降至5；无合法敌方不发动
            //（源 AI max_tianfa：CanMaxSkillDamage(3)、优先有元素之敌，StarRail-ai L2576-2601）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_tianfa'))
                    return -1;
                let best = 0; // 0=无合法敌方；1=仅1伤目标；2=有元素目标
                for (const t of game.players) {
                    if (
                        !t.isAlive() ||
                        t === player ||
                        get.attitude(player, t) >= 0 ||
                        !player.inRange(t)
                    )
                        continue;
                    best = Math.max(
                        best,
                        lib.bts.api.getNature(null, t) ? 2 : 1,
                    );
                }
                if (!best) return -1;
                return best === 2 ? 8 : 5;
            },
            result: {
                // 有元素3伤、无元素1伤
                target: (player, target) =>
                    lib.bts.api.getNature(null, target) ? -4.5 : -1.5,
            },
        },
    },

    // ── 锁定技·业报（源 st_yebao = TriggerSkill Compulsory CardsMoveOneTime/MarkChanged，L6028-6067）──
    // 其他角色弃置手牌（任意张）或获得元素后，你获得1枚业报；
    // 业报达到10枚且你曾伤害该角色时，弃10枚并视为对其使用量子【杀】。
    bts_sk_yebao: {
        bts_profile: [
            {
                timing: '他人弃手牌或失去元素后', condition: '锁定，十枚且曾伤害该角色时触发追击', cost: '无',
                target: '事件关联角色', choice: '自动含可选分支', duration: '按效果结算',
                effect: '积累业报并可使用虚拟杀', tags: ['观察弃手牌', '观察失元素', '视为杀'],
            },
        ],
        bts_nature_player: { mark: 'bts_mk_ebao', above: 5 },
        // 源 st_yebao（animal.lua L6028-6067）：CardsMoveOneTime 任意手牌因「弃置」（DISCARD）
        // 进入弃牌堆即触发（无空城要求，源描述「手牌被弃置后」亦一致），
        // 或 MarkChanged 其他角色获得元素（@n_ 前缀、gain>0）。
        // 无名杀映射：全局 discard 事件（仅真正的「弃置」，对应源 DISCARD reason）+ addMark。
        // 防回归：①原 filter 误写 e.markname（应为 markName）→ 元素分支永不触发；
        // ②原用空城口径（countCards('h')===0），已按原版改回任意弃手牌。
        // 触发阈值：按源描述「达到至少10枚」（定夺；源代码口径 ≥9）。
        trigger: { global: ['discard', 'removeMark'] },
        forced: true,
        filter(event, player, triggername) {
            if (event.player === player) return false;
            // 源 V2.5 L7108：其他角色弃置手牌（至少1张自手牌）或**失去**元素（`mark.gain < 0`，
            // bts_n_ 标记移除）——V2.3 为「获得元素」，已随 V2.5 反转。
            return triggername === 'discard'
                ? event.player?.isAlive() &&
                  event.cards?.some((card) => card.original === 'h')
                : event.num > 0 &&
                      String(event.markName || '').startsWith('bts_n_');
        },
        async content(event, trigger, player) {
            // 源 L6051：p:gainMark("@ebao")
            lib.bts.api.addMark(player, 'bts_mk_ebao', 1);
            const target = trigger.player;
            // 源 L6052-6058：业报≥10（按描述定夺）且曾伤害该角色 → 弃10并视为使用量子【杀】
            if (
                player.countMark('bts_mk_ebao') >= 10 &&
                target?.isAlive() &&
                player.countMark(`bts_damage_link_${target.playerid}`)
            ) {
                lib.bts.api.removeMark(player, 'bts_mk_ebao', 10); // 源 L6054：loseMark("@ebao", 10)
                // 源 L6056：ViewAsCardOnly "_st_yebao_dark" —— 量子【杀】
                await player.useCard(
                    {
                        name: 'sha',
                        isCard: true,
                        storage: { _btsNature: 'dark' },
                    },
                    target,
                );
            }
        },
    },

    // ── 触发技·诸恶（源 st_zhue = TriggerSkill Damaged，L6069-6085）──
    // 量子属性角色受到伤害后，你可以弃置一张【杀】，对其造成1点量子属性伤害。
    bts_sk_zhue: {
        bts_profile: [
            {
                timing: '其他暗属性角色受伤后', condition: '弃杀', cost: '弃杀',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '对其造成暗伤', tags: ['弃杀', '直接伤害', '需要暗'],
            },
        ],
        trigger: { global: 'damageEnd' },
        logTarget: 'player',
        filter(event, player) {
            // 源 L6076：受伤者为量子属性，且手牌有【杀】可弃（无名杀把弃牌放进 cost）
            return (
                event.player &&
                event.player !== player &&
                lib.bts.api.getNature(null, event.player) === 'dark' &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player))
            );
        },
        async cost(event, trigger, player) {
            // 源 L6076：askForCard(p, "Slash") —— 仅选择要弃置的【杀】（弃置移到 content）。
            // 发动 AI 在本内联选择（cost 型触发技引擎不询顶层 check）：只打敌方（源 AI
            // @st_zhue→ThrowSlash_AI typ1 非敌不发，StarRail-ai L2603-2605）；可击杀时优先。
            const target = trigger.player;
            event.result = await player
                .chooseCard(
                    'h',
                    (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    '诸恶：是否弃置一张【杀】对量子属性受伤角色造成1点量子属性伤害？',
                    (card) => {
                        if (!card || typeof card !== 'object') return -1; // 技能按钮候选（非牌）不选
                        if (get.attitude(player, target) >= 0) return -1;
                        let v = 6; // 1点量子伤(≈1.5)+暗属性位转睡眠（元素体系）
                        if (target.hp <= 1) v += 3; // 可击杀
                        return v - get.value(card);
                    },
                )
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            // 源 L6078：reason 含 "_dark" 的量子属性伤害
            const damage = trigger.player.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_zhue_dark';
            lib.bts.api.setDamageNature(damage, 'dark');
            await damage;
        },
        ai: {
            // 目标受损：1点量子伤(≈1.5)+其暗属性位在伤害结算后替换为睡眠异常(≈1)
            result: { target: -2.5 },
        },
    },
};

export const marks = {
    bts_mk_ebao: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_ebao_faq',
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_xueyi_skin1': '皮肤1',
    bts_ch_xueyi: '雪衣',
    bts_sk_tianfa: '天罚贯身',
    bts_sk_tianfa_ab: '天罚',
    bts_sk_tianfa_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}，对攻击范围内一名其他角色造成1点伤害；`
        + `若其拥有${get.poptip('bts_glossary_yuansu_faq')}，改为造成3点伤害并移除其${get.poptip('bts_glossary_yuansu_faq')}。`,
    bts_sk_yebao: '业报',
    bts_sk_yebao_info: `锁定技，其他角色弃置手牌或失去${get.poptip('bts_glossary_yuansu_faq')}后，你获得1枚${get.poptip('bts_glossary_ebao_faq')}；达到10枚且你曾伤害该角色时，弃10枚并视为对其使用量子【杀】。`,
    bts_sk_zhue: '诸恶',
    bts_sk_zhue_info: `其他${get.poptip('bts_glossary_nature_dark_faq')}角色受到伤害后，你可以弃置一张【杀】，对其造成1点${get.poptip('bts_glossary_nature_dark_dmg_faq')}伤害。`,

    '$bts_sk_tianfa1': "承十王敕…",
    '$bts_sk_tianfa2': "入魔，必诛！",
    '$bts_sk_yebao1': "魔阴，不赦",
    '$bts_sk_yebao2': "伏诛罢",
    '$bts_sk_zhue1': "束手就擒！",
    '$bts_sk_zhue2': "邪煞退散",
    '~bts_ch_xueyi': "对不起，姐姐不能……",
    bts_mk_ebao: '恶报',
    bts_mk_ebao_info: `来源：${get.poptip('bts_sk_yebao')}赋予；${get.poptip('bts_sk_yebao')}：满10枚弃10枚，视为对其使用量子【杀】`,
};

export const simpleTranslate = {
    bts_sk_tianfa_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}对攻击范围内一名其他角色造成1点伤害；若其拥有${get.poptip('bts_glossary_yuansu_faq')}，改为造成3点伤害并移除其${get.poptip('bts_glossary_yuansu_faq')}`,
    bts_sk_yebao_info: `锁；其他角色弃置手牌或失去${get.poptip('bts_glossary_yuansu_faq')}后，你+1枚${get.poptip('bts_glossary_ebao_faq')}；达到10枚且你曾伤害过该角色时，-10枚并视为对其用量子杀`,
    bts_sk_zhue_info: `其他${get.poptip('bts_glossary_nature_dark_faq')}角色受到伤害后，可-1杀对其造成1点量子属性伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_ebao_faq',
        name: '|恶报|',
        info: `雪衣专属：${get.poptip('bts_sk_yebao')}获得；满10弃10枚，对最近伤害者使用量子【杀】。`,
    },
];
