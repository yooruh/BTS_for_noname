// 寒鸦（源 animal.lua L5924-5995）—— 补牌支援与系缚。
// 技能：遵行（终结技·令目标补牌至与你相同）、系缚（准备阶段将一张【杀】交给其他角色）、罚恶（出牌阶段开始补牌至上限）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';

export const sort = 'xianzhou';
export const title = '物理·同谐·十王司判官'; // 属性·命途
export const intro =
    `${B('寒鸦')}　准备阶段用${get.poptip('bts_sk_xifu')}送出一张【杀】，出牌开始时${get.poptip('bts_sk_fae')}会把手牌补到上限。花三点${get.poptip('bts_glossary_nuqi_faq')}发动${get.poptip('bts_sk_zunxing')}，队友就能把手牌补到和你一样多。自己靠补来的牌打伤害。` +
    `<br><b>主公</b>　先给确认过身份的忠臣送牌。` +
    `<br><b>忠臣</b>　先补主公，再用自己的手牌，顺序反了就少补几张。` +
    `<br><b>反贼</b>　把【杀】交给能打到主公的人。` +
    `<br><b>内奸</b>　给弱势一方少量支援，单挑时用${get.poptip('bts_sk_fae')}补回消耗。` +
    `<br><b>克制</b>　压低她的手牌上限，别在${get.poptip('bts_sk_fae')}发动前费力拆光手牌。`;

export const character = {
    bts_ch_hanya: {
        sex: 'female',
        group: 'xianzhou',
        hp: 3,
        skills: ['bts_sk_zunxing', 'bts_sk_xifu', 'bts_sk_fae'],
    },
};

export const skill = {
    // ── 终结技·遵行（源 st_zunxing = SkillCard + ZeroCardViewAsSkill，L5925-5947）──
    // 出牌阶段，失3怒气并选择一名其他角色，其将手牌补至与你相同。
    bts_sk_zunxing: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3 怒，指定其他角色，手牌较少才摸牌', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '令另一人摸到与自己等量', tags: ['补给他人', '有来源获牌', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L5945）：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L5928）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zunxing');
            const target = event.targets[0];
            if (!target?.isIn()) return;
            lib.bts.api.loseAngry(player, 3); // 源 L5931：LoseAngry(player, 3)
            // 源 L5932-5935：n = 你的手牌数 - 目标手牌数，>0 时目标摸 n 张
            const count = player.countCards('h') - target.countCards('h');
            if (count > 0) await target.draw(player, count);
        },
        ai: {
            // AI 口径：友方补牌数=双方手牌差（缺口越大越值）；无友方缺口则不动
            //（源 max_zunxing，animal.lua L5925-5947；源 AI StarRail-ai.lua L2553-2569）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zunxing')) return -1;
                if (!lib.bts.api.getAngry(player, 3)) return -1; // 与 filter 同门
                let best = 0;
                for (const target of game.players) {
                    if (!target.isAlive() || target === player) continue;
                    if (get.attitude(player, target) <= 0) continue; // 只给友方补牌
                    // 同缺口改选并不改变最大补牌量。
                    if (!lib.bts.aiHelpers.legalSkillTarget('bts_sk_zunxing', player, target)) continue;
                    best = Math.max(best, player.countCards('h') - target.countCards('h'));
                }
                if (best <= 0) return -1;
                return Math.min(9, 4 + best);
            },
            result: {
                player: 1,
                // 遵行只能在寒鸦自己的出牌阶段发动。下次检查和弦前仍有机会用牌，
                // 只在另有同样空手的友方时让出补牌机会，不猜测下次摸到的牌。
                target(player, target) {
                    const gap = player.countCards('h') - target.countCards('h');
                    if (gap <= 0) return 0;
                    const emptyBonus = t => lib.bts.aiHelpers.emptyHandAnger(t);
                    if (emptyBonus(target) && game.hasPlayer(t =>
                        t !== player && t !== target && t.countCards('h') === 0 && !emptyBonus(t) &&
                        get.attitude(player, t) > 0 && lib.bts.aiHelpers.legalSkillTarget('bts_sk_zunxing', player, t)
                    )) return 0;
                    return gap;
                },
            },
        },
    },

    // ── 触发技·系缚（源 st_xifu = TriggerSkill EventPhaseStart Start + OneCardViewAsSkill，L5949-5981）──
    // 准备阶段开始时，你可以将一张【杀】交给一名其他角色。
    bts_sk_xifu: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '手里有杀', cost: '交杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '可交给另一人一张杀', tags: ['交杀'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            // 源 L5977：准备阶段且手牌非空（有【杀】可交）
            return (
                player.getCards('h').some((card) => get.name(card) === 'sha') &&
                game.hasPlayer((target) => target !== player)
            );
        },
        async cost(event, trigger, player) {
            // 源 L5978：askForUseCard("@@st_xifu") —— 仅选【杀】与目标（移交由 content 结算）
            event.result = await player
                .chooseCardTarget({
                    prompt: '系缚：将一张【杀】交给一名其他角色',
                    position: 'h',
                    filterCard: (card) => get.name(card) === 'sha',
                    selectCard: 1,
                    filterTarget: (card, source, target) => target !== source,
                    // cost 型触发技：发动与否由内联 ai1/ai2 决定（最高分≤0 → 引擎取消）。
                    // AI 口径：ai1=交分值最低的【杀】；ai2=只交友方（受伤者略优先，源 AI L2571-2572 仅交受伤友军）
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) => {
                        const att = get.attitude(player, target);
                        if (att <= 0) return att; // 非友军不交
                        return att + (target.isDamaged() ? 0.5 : 0);
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // 源 L5956：obtainCard 交给牌 —— 结算移入 content（自选数据在 event.cards/targets）
            if (event.cards?.length && event.targets?.length)
                await player.give(event.cards, event.targets[0]);
        },
        ai: {
            // 收益=友方获得1张【杀】（罚恶已于 V2.5 改为出牌阶段开始补牌，不再由此处结算）
            result: { target: 1 },
        },
    },

    // ── 锁定技·罚恶（源 st_fae = TriggerSkill Compulsory EventPhaseStart，V2.5 L7056-7066）──
    // V2.2 及以前：发动终结技或系缚后摸一张（监听 CardUsed）。V2.5 重做为：
    // 出牌阶段开始时，将手牌数补至上限（源译文 `:st_fae` 与此一致）。
    // 注：源代码未写相位判定（EventPhaseStart 会在每个阶段触发 6 次）；按「描述先于实现」口径，
    // 取译文的「出牌阶段开始」。
    bts_sk_fae: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '手牌不足上限', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '自己补至上限', tags: ['自身补牌', '出牌前补牌'],
            },
        ],
        // 源为锁定触发技（Skill_Compulsory），非终结技本体 → 勿标 bts_ultimate（S-B/寒鸦/缇宝忙碌先例）
        trigger: { player: 'phaseUseBegin' },
        forced: true,
        filter(event, player) {
            return player.countCards('h') < player.getHandcardLimit();
        },
        async content(event, trigger, player) {
            // 源 L7061-7063：drawCards(getMaxCards() - getHandcardNum())
            await player.draw(player.getHandcardLimit() - player.countCards('h'));
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_hanya_skin1': '皮肤1',
    'bts_ch_hanya_skin2': '皮肤2',
    bts_ch_hanya: '寒鸦',
    bts_sk_zunxing: '十王敕令，遍土遵行',
    bts_sk_zunxing_ab: '遵行',
    bts_sk_zunxing_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择一名其他角色，其将手牌补至与你相同。`,
    bts_sk_xifu: '系缚',
    bts_sk_xifu_info: '准备阶段开始时，你可以将一张【杀】交给一名其他角色。',
    bts_sk_fae: '罚恶',
    bts_sk_fae_info: `锁定技，出牌阶段开始时，你将手牌数补至上限。`,

    '$bts_sk_zunxing1': "幽府判罚，命尔臂助……",
    '$bts_sk_zunxing2': "十王敕令，在此成书",
    '$bts_sk_xifu1': "我代十王判罚",
    '$bts_sk_xifu2': "细思你的罪业",
    '~bts_ch_hanya': "姐姐，我……",

    '$bts_sk_fae1': "束手就缚罢",
    '$bts_sk_fae2': "群邪避让",
};

export const simpleTranslate = {
    bts_sk_zunxing_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}并选1名其他角色，其手牌较少时将手牌补至与你相同`,
    bts_sk_xifu_info: '准备阶段开始时，可将手牌中的1杀交给1名其他角色',
    bts_sk_fae_info: `锁；出牌阶段开始时，将手牌补至上限`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
