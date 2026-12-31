// 椒丘（源 animal.lua L7278+）—— 鼎阵与烧伤扩散。
// 技能：鼎阵（终结技·烧伤对齐最高值+鼎阵异常）、燔燎（失装备后弃杀加烧伤）、精味（必杀/燔燎/杀指定目标后加烧伤）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'xianzhou';
export const title = '火·虚无·曜青丹士'; // 属性·命途
export const intro =
    `${B('椒丘')}　用【杀】指定目标能挂${get.poptip('bts_glossary_abnormal_burn_faq')}。失去装备区的牌后，还可弃【杀】用${get.poptip('bts_sk_fanliao')}再添异常。${get.poptip('bts_sk_dingzhen')}会把所选目标的${get.poptip('bts_glossary_abnormal_burn_faq')}补到其中的最高层数，适合先烧一人再扩散。` +
    `<br><b>主公</b>　把${get.poptip('bts_glossary_abnormal_burn_faq')}从近身的反贼传给后排。` +
    `<br><b>忠臣</b>　换装备前给${get.poptip('bts_sk_fanliao')}留张【杀】，先盯住主公身边的人。` +
    `<br><b>反贼</b>　把主公和${get.poptip('bts_glossary_abnormal_burn_faq')}最重的人一起选进${get.poptip('bts_sk_dingzhen')}。` +
    `<br><b>内奸</b>　单挑没有第二人可供复制，多靠【杀】和换装备叠层。` +
    `<br><b>克制</b>　优先清掉层数最高的${get.poptip('bts_glossary_abnormal_burn_faq')}，拆他装备前先拆手牌。`;

export const character = {
    bts_ch_jiaoqiu: {
        sex: 'male',
        group: 'xianzhou',
        hp: 4,
        skills: ['bts_sk_dingzhen', 'bts_sk_fanliao', 'bts_sk_jingwei'],
    },
};

export const skill = {
    // ── 终结技·鼎阵（源 st_dingzhen = SkillCard + ZeroCardViewAsSkill，L6917-6945）──
    // 出牌阶段，失5怒气选至少一名其他角色：烧伤补至所选最高值，再各附加1层鼎阵异常。
    bts_sk_dingzhen: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒，选择另一人或多人', cost: '5怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '按所选烧伤最高值补齐并附加鼎阵', tags: ['需要烧伤', '施加鼎阵', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L6943）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(card, player, target) {
            // 源 Card filter（L6920）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_dingzhen');
            lib.bts.api.loseAngry(player, 5); // 源 L6923：LoseAngry(player, 5)
            // 源 L6924-6927：取目标中烧伤最高层数
            const max = Math.max(
                0,
                ...event.targets.map((target) =>
                    lib.bts.api.getAbnor(target, 'burn', -1),
                ),
            );
            for (const target of event.targets) {
                // 源 L6928-6930：AddAbnormal(p, "@abnormal_fire", n - 当前) —— 补足至最高
                const now = lib.bts.api.getAbnor(target, 'burn', -1);
                if (max > now)
                    lib.bts.api.addAbnormal(target, 'burn', max - now, player);
                // 源 L6931-6933：AddAbnormal(p, "@abnormal_dingzhen", 1, player)
                lib.bts.api.addAbnormal(target, 'dingzhen', 1, player);
            }
        },
        ai: {
            // AI 口径：5怒气将敌方烧伤拉齐到其中最高值，精味再全员+1；收益=（最高×敌数−层数和）
            // +精味追加+鼎阵标记折算，不足3层不动（源 max_dingzhen，animal.lua L7621-7658；源 AI StarRail-ai.lua L2630-2641 全敌对齐）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_dingzhen')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 与 filter 同门
                let count = 0;
                let max = 0;
                let sum = 0;
                for (const target of game.players) {
                    if (!target.isAlive() || target === player) continue;
                    if (get.attitude(player, target) >= 0) continue; // 只对齐敌方
                    const layers = lib.bts.api.getAbnor(target, 'burn', -1);
                    count++;
                    max = Math.max(max, layers);
                    sum += layers;
                }
                if (!count) return -1;
                let gain = max * count - sum; // 拉齐溢出层数
                if (player.hasSkill('bts_sk_jingwei')) gain += count; // 精味：各目标再+1层
                gain += count * 0.5; // 鼎阵异常（层数联动）折算
                if (gain < 3) return -1; // 吃不满3层级收益：留给后续必杀
                return Math.min(9, 5 + Math.round(gain * 0.5));
            },
            result: {
                // 对敌：拉齐到敌方当前最高层+精味1层（越空的敌方目标收益越大）；友方由态度加权排除
                target: (player, target) => {
                    let max = 0;
                    for (const t of game.players) {
                        if (!t.isAlive() || t === player) continue;
                        if (get.attitude(player, t) >= 0) continue;
                        max = Math.max(max, lib.bts.api.getAbnor(t, 'burn', -1));
                    }
                    const layers = lib.bts.api.getAbnor(target, 'burn', -1);
                    let harm = Math.max(0, max - layers);
                    if (player.hasSkill('bts_sk_jingwei')) harm += 1;
                    return -(harm + 0.5);
                },
            },
        },
    },

    // ── 触发技·燔燎（源 st_fanliao = TriggerSkill CardsMoveOneTime + OneCardViewAsSkill，V2.5 L8118-8151）──
    // 你失去装备区里的牌后，可弃置一张【杀】，令一名其他角色附加1层鼎阵和1层烧伤。
    bts_sk_fanliao: {
        bts_profile: [
            {
                timing: '失去装备区的牌后', condition: '弃一张杀', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '给另一人依次附加鼎阵和烧伤', tags: ['弃杀', '施加烧伤', '同时提供两种异常'],
            },
        ],
        trigger: { player: 'loseAfter' },
        filter(event, player) {
            // 转交装备也算失去。lose 的 getlx 可能为 false，直接读本次装备区记录。
            return (
                event.es?.length > 0 &&
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player))
            );
        },
        async cost(event, trigger, player) {
            // 源 L6975：askForUseCard("@@st_fanliao") —— 弃【杀】选目标
            event.result = await player
                .chooseCardTarget({
                    prompt: '燔燎：弃置一张【杀】令一名其他角色附加烧伤',
                    position: 'h',
                    filterCard: (card) =>
                        lib.bts.api.canDiscardSha(card, player),
                    filterTarget: (card, source, target) => target !== source,
                    // cost 型触发技：发动与否由内联 ai1/ai2 决定（最高分≤0 → 引擎取消）。
                    // AI 口径：ai1=弃分值最低的【杀】；ai2=只挑敌方（烧伤为害），精味在则更优先
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) => {
                        const att = get.attitude(player, target);
                        if (att >= 0) return att - 10; // 友方/中立不浇油
                        return (
                            -att + (player.hasSkill('bts_sk_jingwei') ? 1 : 0)
                        );
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards?.length) await player.discard(event.cards); // 弃置所选【杀】作为代价
            // event=技能事件；cost 所选目标在技能事件 event.targets（标准约定）
            // 源 V2.5 L8124-8125：先附加1层鼎阵，再附加1层烧伤
            lib.bts.api.addAbnormal(event.targets[0], 'dingzhen', 1, player);
            lib.bts.api.addAbnormal(event.targets[0], 'burn', 1, player);
            // 源精味联动：燔燎 SkillCard 触发 TargetSpecified → 再+1烧伤（无名杀直接结算；
            // 曾漏触发，已补「终结技/燔燎/杀」三联动中的燔燎分支）。
            if (player.hasSkill('bts_sk_jingwei'))
                lib.bts.api.addAbnormal(event.targets[0], 'burn', 1, player);
        },
        ai: {
            // 对敌：弃1【杀】换1层烧伤（精味在则共2层）；目标受损为负
            result: {
                target: (player, target) =>
                    -(player.hasSkill('bts_sk_jingwei') ? 2 : 1),
            },
        },
    },

    // ── 锁定技·精味（源 st_jingwei = TriggerSkill Compulsory TargetSpecified，L6980-6996）──
    // 你发动终结技、发动燔燎或使用【杀】指定目标后，令其附加1层烧伤。
    bts_sk_jingwei: {
        bts_profile: [
            {
                timing: '终结技、燔燎或用杀指定目标后', condition: '锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '给目标附加烧伤', tags: ['施加烧伤', '用杀受益', '锁定附异常'],
            },
        ],
        trigger: { player: ['useCardToPlayered', 'useSkillAfter'] },
        forced: true,
        filter(event, player, triggername) {
            if (triggername === 'useSkillAfter') {
                // 源 L6986：鼎阵 TargetSpecified → 各目标+1烧伤。无名杀鼎阵为主动技、不发牌事件，
                // 改经 useSkillAfter 以 bts_ultimate 判定（勿用子串匹配如 includes('st_')）。
                return lib.skill[event.skill]?.bts_ultimate === true;
            }
            // 源 L6986：使用【杀】指定目标 → 各目标+1烧伤（燔燎联动见 st_fanliao content）
            return event.card?.name === 'sha';
        },
        async content(event, trigger, player) {
            // 源 L6991-6993：对所有目标 AddAbnormal(p, "@abnormal_burn", 1, player)
            if (event.triggername === 'useSkillAfter') {
                // 触发技事件不复制 useSkill 的 targets（无 cost/logTarget 时 undefined → filter 抛错）；
                // 目标读触发源事件（trigger.targets 恒为数组，见 useSkill 兜底 next.targets=[]）。
                for (const target of (trigger.targets || []).filter((t) => t.isAlive()))
                    lib.bts.api.addAbnormal(target, 'burn', 1, player);
                return;
            }
            if (trigger.target) lib.bts.api.addAbnormal(trigger.target, 'burn', 1, player);
        },
    },
};

export const translate = {
    bts_ch_jiaoqiu: '椒丘',
    bts_sk_dingzhen: '鼎阵妙法，奇正相生',
    bts_sk_dingzhen_ab: '鼎阵',
    bts_sk_dingzhen_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `将其${get.poptip('bts_glossary_abnormal_burn_faq')}层数补至所选角色中的最高值，然后各附加1层${get.poptip('bts_glossary_abnormal_dingzhen_faq')}。`,
    bts_sk_fanliao: '燔燎',
    bts_sk_fanliao_info: `失去装备区里的牌后，你可以弃置一张【杀】，令一名其他角色附加1层${get.poptip('bts_glossary_abnormal_dingzhen_faq')}和1层${get.poptip('bts_glossary_abnormal_burn_faq')}。`,
    bts_sk_jingwei: '精味',
    bts_sk_jingwei_info: `锁定技，当你发动${get.poptip('bts_glossary_ultimate_faq')}、发动${get.poptip('bts_sk_fanliao')}或使用【杀】指定目标后，令其附加1层${get.poptip('bts_glossary_abnormal_burn_faq')}。`,

    '$bts_sk_dingzhen1': "承蒙诸位赏脸……",
    '$bts_sk_dingzhen2': "来都来了，不如吃过再走",
    '$bts_sk_fanliao1': "还差点火候",
    '$bts_sk_fanliao2': "再来些大料",
    '$bts_sk_jingwei1': "添把火呗",
    '$bts_sk_jingwei2': "文火慢熬，抑或武火爆炒？",
    '~bts_ch_jiaoqiu': "对不起…将军……",
    bts_abnormal_dingzhen: '鼎阵',
};

export const simpleTranslate = {
    bts_sk_dingzhen_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}选择至少1名其他角色，将其${get.poptip('bts_glossary_abnormal_burn_faq')}补至所选角色中的最高层数，再令这些角色各+1层${get.poptip('bts_glossary_abnormal_dingzhen_faq')}`,
    bts_sk_fanliao_info: `失去装备区的牌后，可-1杀令1名其他角色+1${get.poptip('bts_glossary_abnormal_dingzhen_faq')}和+1${get.poptip('bts_glossary_abnormal_burn_faq')}`,
    bts_sk_jingwei_info: `锁；你发动${get.poptip('bts_glossary_ultimate_faq')}、${get.poptip('bts_sk_fanliao')}或用杀指定目标后，令对应目标各+1层${get.poptip('bts_glossary_abnormal_burn_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_abnormal_dingzhen: {
        markKind: 'abnormal',
        glossaryId: 'bts_glossary_abnormal_dingzhen_faq',
        // 源描述承诺（动物.lua L18954「鼎阵:准备阶段开始时，若你处于烧伤，附加1层烧伤」）——源代码
        // 无消费点（同巡游·附加护盾先例：描述即意图），按其补：准备阶段开始若持有烧伤则+1烧伤。
        trigger: { player: 'phaseZhunbeiBegin' },
        forced: true,
        silent: true,
        filter(event, player) {
            return event.player === player && lib.bts.api.getAbnor(player, 'burn');
        },
        async content(event, trigger, player) {
            lib.bts.api.addAbnormal(player, 'burn', 1, player);
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_abnormal_dingzhen_faq',
        name: '|鼎阵|',
        info: `异常状态：由${get.poptip('bts_sk_dingzhen')}赋予。准备阶段开始时，若你处于${get.poptip('bts_glossary_abnormal_burn_faq')}，附加1层${get.poptip('bts_glossary_abnormal_burn_faq')}。`,
    },
];
