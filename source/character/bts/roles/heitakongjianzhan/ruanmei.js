// 阮梅（源 animal.lua L3074-3163）—— 摇缎终结技残梅贯通、分型令失手牌者绽放、慢捻准备阶段弦外音。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'heitakongjianzhan';
export const title = '冰·同谐·疏影三迭'; // 属性·命途
export const intro =
    `${B('阮梅')}　擅长逼人留牌。花五点${get.poptip('bts_glossary_nuqi_faq')}用${get.poptip('bts_sk_yaoduan')}给自己和同伴${get.poptip('bts_glossary_guantong_faq')}，自己还拿到${get.poptip('bts_glossary_bless_canmei_faq')}。敌人一旦失去最后一张手牌，就能用${get.poptip('bts_sk_fenxing')}给他${get.poptip('bts_glossary_abnormal_zhanfang_faq')}。出伤靠【杀】和伤害锦囊。` +
    `<br><b>主公</b>　准备阶段留【杀】给${get.poptip('bts_sk_mannian')}，和忠臣一起拿${get.poptip('bts_glossary_bless_xianwaiyin_faq')}。` +
    `<br><b>忠臣</b>　把${get.poptip('bts_glossary_guantong_faq')}交给下一位能出手的人。` +
    `<br><b>反贼</b>　先拆主公手牌，再用【杀】逼他交最后一张【闪】。` +
    `<br><b>内奸</b>　把最后的拆牌留到单挑，自己也能用${get.poptip('bts_glossary_guantong_faq')}进攻。` +
    `<br><b>克制</b>　她有${get.poptip('bts_glossary_bless_canmei_faq')}时留一张不急着打的牌，别轻易空手。`;

export const character = {
    bts_ch_ruanmei: {
        sex: 'female',
        group: 'heitakongjianzhan',
        hp: 4,
        skills: ['bts_sk_yaoduan', 'bts_sk_fenxing', 'bts_sk_mannian'],
    },
};

// 分型 AI 口径（顶层 check 与 cost 内联 ai 共用）：只对敌方发动——绽放令其进入摸牌阶段时跳过
//（≈少摸2张）；友方/死者不发动（源 L3099-3133）。check 成立即「失去所有手牌者为敌方」，
// 给敌方附加1层绽放无任何代价 → 满足 ≥90% 门槛。
export const skill = {
    // ── 终结技·摇缎（源 st_yaoduan = ZeroCardViewAsSkill，L3075-3098）──
    bts_sk_yaoduan: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '自得残梅，自己及目标获得贯通', tags: ['赠祝福', '赠贯通', '终结技', '怒气终结技'],
            },
        ],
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
            lib.bts.aiGuard.record(player, 'bts_sk_yaoduan');
            lib.bts.api.loseAngry(player, 5); // 源 L3082
            const n = lib.bts.api.god(player) ? 3 : 2;
            await lib.bts.api.addBless(player, 'canmei', n); // 源 AddBless(canmei)
            await lib.bts.api.addBless(player, 'through', n); // 源 AddBless(through)
            for (const t of event.targets || [])
                await lib.bts.api.addBless(t, 'through', n, player);
        },
        ai: {
            // AI 口径：5怒气必杀，自身与目标各附加2层（星启3层）残梅/贯通；残梅令「除你外」持贯通者摸牌+1，
            // 故只在至少1名友方可承接时发动（无友方时贯通只能给敌方，反而利敌）（源 L3075-3098）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_yaoduan')) return -1;
                const allies = game.countPlayer(
                    (t) =>
                        t.isAlive() &&
                        t !== player &&
                        get.attitude(player, t) > 0,
                );
                if (!allies) return -1;
                return allies >= 2 ? 8 : lib.bts.api.god(player) ? 6 : 5;
            },
            result: {
                player: 1,
                // 目标获贯通=后续每回合约换1张摸牌（残梅在你处；星启层数2/3）——引擎按态度加权，敌方自然低分
                target: (player, target) => (lib.bts.api.god(player) ? 2.5 : 2),
            },
        },
    },

    // ── 分型（源 st_fenxing = TriggerSkill CardsMoveOneTime，L3099-3133）──
    bts_sk_fenxing: {
        bts_profile: [
            {
                timing: '他人失去最后手牌后', condition: '有残梅且目标没有绽放', cost: '无',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '可给失牌者附加绽放', tags: ['观察敌方空手', '施加绽放'],
            },
        ],
        trigger: { global: 'loseAfter' },
        logTarget: 'player',
        // frequent:'check'：check 成立（失去所有手牌者为敌方）时引擎自动确认，免去每次手点；
        // 不成立时照常弹询问。check 与 cost 内联 ai 共用 lib.bts.aiHelpers.isEnemyTarget。
        check(trigger, player) {
            return lib.bts.aiHelpers.isEnemyTarget(player, trigger.player);
        },
        frequent: 'check',
        filter(event, player) {
            if (!event.player || event.player === player) return false;
            // 源 L3265：from_places 含手牌 且 失去的是最后手牌 —— 空手弃装备不触发
            if (!(event.cards || []).some((card) => card.original === 'h'))
                return false;
            if (event.player.countCards('h') > 0) return false; // 失去所有手牌
            if (!lib.bts.api.getBless(player, 'canmei')) return false; // 你有残梅
            if (lib.bts.api.getAbnor(event.player, 'zhanfang')) return false; // 不处于绽放
            return true;
        },
        async cost(event, trigger, player) {
            const ask = player.chooseBool(
                '分型：是否令' +
                    get.translation(trigger.player) +
                    '附加1层绽放？',
            );
            // 本体·狂骨范式（bingshi/skill.js potkuanggu）：frequent 型触发技的自动确认须由 cost 自行
            // 转发 frequentSkill（引擎只把它挂在 <技能>_cost 事件上）；此处仅在引擎判定命中时转发。
            if (event.frequentSkill) ask.set('frequentSkill', event.skill);
            event.result = await ask
                .set('ai', () => lib.bts.aiHelpers.isEnemyTarget(player, trigger.player))
                .forResult();
        },
        async content(event, trigger, player) {
            lib.bts.api.addAbnormal(trigger.player, 'zhanfang', 1, player); // 源 AddAbnormal(@abnormal_zhanfang)（trigger=loseAfter 事件）
        },
        ai: { result: { player: 1, target: -1 } },
    },

    // ── 慢捻（源 st_mannian = TriggerSkill EventPhaseStart，L3134-3163）──
    bts_sk_mannian: {
        bts_profile: [
            {
                timing: '准备阶段', condition: '弃杀', cost: '弃杀',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '给自己与其他目标附加弦外音', tags: ['弃杀', '赠祝福'],
            },
        ],
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            // 源 L3254：askForUseCard filter_pattern="Slash" 兜底 —— 须有【杀】可弃
            //（否则手牌非空但无【杀】时选牌处无可弃杀卡死）；另需存在其他存活角色（filterTarget 要求 t!==p）
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                game.hasPlayer((target) => target !== player && target.isAlive())
            );
        },
        async cost(event, trigger, player) {
            // 弃【杀】与选目标一体化：chooseCardTarget 一次对话完成选择并确认，取消即不发动。
            // ai1/ai2 兼作发动决策（两侧最高分≤0→引擎自动取消）。
            event.result = await player
                .chooseCardTarget({
                    prompt: '慢捻：弃置一张【杀】并选择至少一名其他角色',
                    position: 'h',
                    filterCard: (card) => lib.bts.api.canDiscardSha(card, player),
                    selectCard: 1,
                    selectTarget: [1, Infinity],
                    filterTarget: (card, source, target) =>
                        target !== source,
                    ai1: (card) =>
                        typeof card === 'object' && card
                            ? 6 - get.value(card)
                            : -1,
                    // AI 口径：弦外音=弃置他人手牌后的追击，只给友方；且仅当「友方≥2 或有多余【杀】」
                    // 才值得弃1【杀】换祝福（否则不选目标→取消发动）（源 L3134-3163）
                    ai2: (target) => {
                        const allies = game.countPlayer(
                            (q) =>
                                q.isAlive() &&
                                q !== player &&
                                get.attitude(player, q) > 0,
                        );
                        const worth =
                            allies >= 2 || player.countCards('h', 'sha') >= 2;
                        if (!worth) return -1;
                        return get.attitude(player, target) > 0 ? 2 : -1;
                    },
                })
                .forResult();
        },
        async content(event, t, player) {
            await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            await lib.bts.api.addBless(player, 'xianwaiyin', 3); // 源 AddBless(xianwaiyin)
            for (const x of event.targets || []) // event=技能事件，cost 结果目标
                await lib.bts.api.addBless(x, 'xianwaiyin', 3, player);
        },
        ai: {
            result: {
                player: 1,
                // 目标获3层弦外音（每次弃他人手牌的追击机会）——恒定+值，敌友由引擎态度加权分流
                target: (player, target) => 2,
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_ruanmei_skin1': '皮肤1',
    bts_ch_ruanmei: '阮梅',
    bts_sk_yaoduan: '摇花缎水，沾衣不摘',
    bts_sk_yaoduan_ab: '摇缎',
    bts_sk_yaoduan_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `你附加2层${get.poptip('bts_glossary_bless_canmei_faq')}，和这些角色各附加2层${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}。`
        + `（若你为${get.poptip('bts_glossary_xingqi_faq')}则上述改为3层）`,
    bts_sk_fenxing: '分型',
    bts_sk_fenxing_info: `当其他角色失去所有手牌后，若你拥有${get.poptip('bts_glossary_bless_canmei_faq')}且其不处于${get.poptip('bts_glossary_abnormal_zhanfang_faq')}，`
        + `你可以令其附加1层${get.poptip('bts_glossary_abnormal_zhanfang_faq')}。`,
    bts_sk_mannian: '慢捻',
    bts_sk_mannian_info: `准备阶段开始时，你可以弃置一张【杀】并选择至少一名其他角色，你与这些角色各附加3层${get.poptip('bts_glossary_bless_xianwaiyin_faq')}。`,

    '$bts_sk_yaoduan1': "生命里的每一片花瓣……",
    '$bts_sk_yaoduan2': "无论何时盛放，都会有被风吹落的…那一天",
    '$bts_sk_fenxing1': "余音不绝",
    '$bts_sk_fenxing2': "生命，不仅存在于呼吸之间",
    '$bts_sk_mannian1': "琴音周而复始",
    '$bts_sk_mannian2': "万物本质如一",
    '~bts_ch_ruanmei': "还没有…答案……",
    bts_bless_canmei: '残梅祝福',
    bts_bless_canmei_info: `来源：${get.poptip('bts_sk_yaoduan')}赋予；有${get.poptip('bts_glossary_bless_through_faq')}的角色（除你外）摸牌+1；回合结束自然减少1层`,
    bts_bless_xianwaiyin: '弦外音祝福',
    bts_bless_xianwaiyin_info: `来源：${get.poptip('bts_sk_mannian')}赋予；弃他人剩1张时追击弃牌；回合结束自然减少1层`,
    bts_abnormal_zhanfang: '绽放',
};

export const simpleTranslate = {
    bts_sk_yaoduan_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-5${get.poptip('bts_glossary_nuqi_faq')}，你+2层${get.poptip('bts_glossary_bless_canmei_faq')}和${get.poptip('bts_glossary_bless_through_faq')}，并令至少1名其他角色各+2层${get.poptip('bts_glossary_bless_through_faq')}（若为${get.poptip('bts_glossary_xingqi_faq')}，上述均改为+3层）`,
    bts_sk_fenxing_info: `其他角色失去所有手牌后，若你有${get.poptip('bts_glossary_bless_canmei_faq')}且其未${get.poptip('bts_glossary_abnormal_zhanfang_faq')}，`
        + `可令其+1层${get.poptip('bts_glossary_abnormal_zhanfang_faq')}`,
    bts_sk_mannian_info: `准备阶段开始时，可-1杀并选择至少1名其他角色，你与这些角色各+3层${get.poptip('bts_glossary_bless_xianwaiyin_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_canmei: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_canmei_faq',
        trigger: { global: 'phaseDrawBegin2' },
        forced: true,
        silent: true,
        filter(event, player) {
            if (
                event.player === player ||
                event.num <= 0 ||
                !lib.bts.api.getBless(event.player, 'through')
            )
                return false;
            // 防重：仅序号最小的残梅持有者结算（源为布尔判断，多持有者仍只+1）。
            return !game.filterPlayer(
                (q) =>
                    q !== player &&
                    lib.bts.api.getBless(q, 'canmei') &&
                    q.playerid < player.playerid,
            ).length;
        },
        async content(event, trigger, player) {
            game.log(
                trigger.player,
                `因【${get.translation('bts_bless_canmei')}】，额定摸牌+1`,
            );
            trigger.num += 1;
        },
    },
    bts_bless_xianwaiyin: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_xianwaiyin_faq',
        trigger: { global: 'discard' },
        forced: true,
        silent: true,
        filter(event, player) {
            const from = event.discarder;
            return (
                lib.bts.api.getBless(player, 'xianwaiyin') &&
                !!from &&
                from === player &&
                from.isAlive() &&
                event.player !== player &&
                event.cards?.some((card) => card.original === 'h') &&
                event.player.countCards('h') === 1
            );
        },
        async content(event, trigger, player) {
            game.log(player, '触发了弦外音祝福，', trigger.player, '须弃置一张手牌');
            await trigger.player.chooseToDiscard(
                '弦外音祝福：请弃置一张手牌',
                'h',
                1,
                true,
            );
        },
    },
    bts_abnormal_zhanfang: {
        markKind: 'abnormal',
        glossaryId: 'bts_glossary_abnormal_zhanfang_faq',
        trigger: { player: 'phaseChange' },
        forced: true,
        silent: true,
        filter(event, player) {
            const next = String(event.phaseList?.[event.num] || '')
                .split('|')[0]
                .split('-')[0];
            return event.player === player && next === 'phaseDraw';
        },
        async content(event, trigger, player) {
            game.log(
                player,
                `因【${get.translation('bts_abnormal_zhanfang')}】，跳过了摸牌阶段`,
            );
            player.skip('phaseDraw');
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_canmei_faq',
        name: '残梅祝福',
        info: `拥有${get.poptip('bts_glossary_bless_through_faq')}的其他角色额定摸牌数+1。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
    {
        id: 'bts_glossary_bless_xianwaiyin_faq',
        name: '弦外音祝福',
        info: `当你弃置其他角色的手牌后，若其手牌数为1，其须弃置一张手牌。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
    {
        id: 'bts_glossary_abnormal_zhanfang_faq',
        name: '|绽放|',
        info: `异常状态：由技能效果赋予；进入摸牌阶段时跳过该阶段。`,
    },
];
