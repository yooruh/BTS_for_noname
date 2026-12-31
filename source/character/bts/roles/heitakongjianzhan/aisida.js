// 艾丝妲（源 animal.lua L2729-2813）—— 星空终结技摸牌、星座锁定蓄能、星群弃杀五谷丰登。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'heitakongjianzhan';
export const title = '火·同谐·「黑塔」空间站站长'; // 属性·命途
export const intro =
    `${B('艾丝妲')}　补牌时要算全场的手牌数。三点${get.poptip('bts_glossary_nuqi_faq')}可用${get.poptip('bts_sk_xingkong')}和队友各摸一张。手牌并列最多就能弃【杀】发动${get.poptip('bts_sk_xingqun')}，开【五谷丰登】。自己用牌打伤害，${get.poptip('bts_glossary_bless_xuneng_faq')}满三层还能附火。` +
    `<br><b>主公</b>　没看清身份前慎开【五谷丰登】。` +
    `<br><b>忠臣</b>　先用${get.poptip('bts_sk_xingkong')}补主公的手牌。` +
    `<br><b>反贼</b>　先看座次，若主公能比同伴先挑走【桃】，就别开【五谷丰登】。` +
    `<br><b>内奸</b>　手牌多就留下【杀】，单挑时开【五谷丰登】先挑一张。` +
    `<br><b>克制</b>　她出牌前拆一张手牌，让她够不到全场最多。`;

export const character = {
    bts_ch_aisida: {
        sex: 'female',
        group: 'heitakongjianzhan',
        hp: 3,
        skills: ['bts_sk_xingkong', 'bts_sk_xingzuo', 'bts_sk_xingqun'],
    },
};

export const skill = {
    // ── 终结技·星空（源 st_xingkong = ZeroCardViewAsSkill，L2730-2749）──
    bts_sk_xingkong: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒，至少一名其他目标', cost: '3怒',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '自己与所选目标各摸一张', tags: ['补给他人', '过牌', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(event, player, target) {
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_xingkong');
            lib.bts.api.loseAngry(player, 3); // 源 L2736
            // 自己与各目标同时摸一张牌（asyncDraw：多人同时摸）
            await game.asyncDraw([player, ...(event.targets || [])], 1);
            if (lib.bts.api.god(player)) lib.bts.api.addMark(player, 'bts_mk_xingkong-clear', 1); // 星启防止蓄能移除
        },
        ai: {
            // AI 口径：3怒气换「自己与友方各摸1张」；无友方不发动（对敌=白送牌），友方越多越值
            //（源 st_xingkong，animal.lua L2730-2749）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_xingkong'))
                    return -1;
                const friends = game.countPlayer(
                    (t) =>
                        t.isAlive() &&
                        t !== player &&
                        get.attitude(player, t) > 0,
                );
                if (!friends) return -1;
                return friends >= 2 ? 6 : 5;
            },
            result: {
                player: 1, // 自己摸1张
                target: 1, // 目标各摸1张（正值=目标获益；引擎按态度加权，敌方自然排除）
            },
        },
    },

    // ── 锁定技·星座（源 st_xingzuo = TriggerSkill TargetSpecified，L2750-2764）──
    // 锁定技（forced）：自动结算无询问，且无协议标签消费方 → 不配 ai。
    bts_sk_xingzuo: {
        bts_profile: [
            {
                timing: '用牌指定目标后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '目标烧伤或有火元素时多得蓄能', tags: ['需要烧伤', '需要火'],
            },
        ],
        trigger: { player: 'useCard' },
        forced: true,
        filter(event, player) {
            return event.targets?.length;
        },
        async content(event, trigger, player) {
            let n = 0;
            for (const t of trigger.targets || []) { // trigger=useCard 事件
                n += 1;
                if (
                    lib.bts.api.getAbnor(t, 'burn') ||
                    lib.bts.api.getNature(null, t) === 'flame'
                )
                    n += 2;
            }
            await lib.bts.api.addBless(player, 'xuneng', n); // 源 AddBless(@bless_xuneng, n)
        },
    },

    // ── 星群（源 st_xingqun = OneCardViewAsSkill + SkillCard，L2765-2813）──
    bts_sk_xingqun: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '手牌数并列最多也可，弃一张杀', cost: '弃杀',
                target: '全场', choice: '可选', duration: '按效果结算',
                effect: '视为使用五谷丰登，按目标状态附加火元素', tags: ['手牌最多', '弃杀', '出牌弃杀', '群体取牌'],
            },
        ],
        enable: 'phaseUse',
        filter(event, player) {
            // 若你为手牌数最多的角色
            const n = player.countCards('h');
            return game.players.every(
                (p) => p === player || p.countCards('h') <= n,
            );
        },
        filterCard(card, player) {
            return get.name(card) === 'sha';
        },
        selectCard: 1,
        position: 'h',
        prompt: '弃置一张【杀】，视为使用【五谷丰登】',
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_xingqun');
            // 目标须可被指定（isProhibited/目标禁用过滤，如残梦封锁等；源 L2768 isProhibited）
            const targets = game.players.filter(
                (p) =>
                    p.isAlive() &&
                    player.canUse({ name: 'wugu', isCard: true }, p, false),
            );
            const use = player.useCard({ name: 'wugu', isCard: true }, targets); // 视为【五谷丰登】
            await use;
            for (const p of lib.bts.api.seatOrder(game.players)) {
                if (
                    p.isAlive() &&
                    (lib.bts.api.getAbnor(p, 'burn') ||
                        lib.bts.api.getNature(null, p) === 'flame')
                ) {
                    await lib.bts.api.addNature(p, 'flame');
                }
            }
        },
        ai: {
            // AI 口径：弃1【杀】换五谷（全场各摸1、自己先选）+ 星座蓄能（每目标≈1层）；
            // 炎系联动为主要加分——敌方燃烧/炎者叠燃（+），友方被叠燃（-），净正才主动
            //（源 st_xingqun，animal.lua L2765-2813）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_xingqun'))
                    return -1;
                let net = 0; // 炎系联动净收益
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (
                        lib.bts.api.getAbnor(t, 'burn') ||
                        lib.bts.api.getNature(null, t) === 'flame'
                    )
                        net += get.attitude(player, t) < 0 ? 1 : -1;
                }
                if (net >= 2) return 6;
                if (net >= 1) return 4;
                return 3; // 无炎系联动：与引擎五谷自身 order=3（standard.js basic.order）持平，作备选
            },
            useful: 2,
            value: 4,
            result: { player: 1 },
        },
    },
};

export const marks = {
    'bts_mk_xingkong-clear': { markKind: 'record' },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_aisida_skin1': '皮肤1',
    'bts_ch_aisida_skin2': '皮肤2',
    'bts_mk_xingkong-clear': '星空已用',
    bts_ch_aisida: '艾丝妲',
    bts_sk_xingkong: '星空祝言',
    bts_sk_xingkong_ab: '星空',
    bts_sk_xingkong_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `你与这些角色各摸一张牌，若你为${get.poptip('bts_glossary_xingqi_faq')}，防止你于此回合内因${get.poptip('bts_glossary_bless_xuneng_faq')}的效果移除${get.poptip('bts_glossary_bless_faq')}。`,
    bts_sk_xingzuo: '星座',
    bts_sk_xingzuo_info: `锁定技，当你使用牌指定目标后，每名目标各获得1层${get.poptip('bts_glossary_bless_xuneng_faq')}；若其处于${get.poptip('bts_glossary_abnormal_burn_faq')}或为${get.poptip('bts_glossary_nature_flame_faq')}角色，则额外获得2层（该目标共3层）。`,
    bts_sk_xingqun: '星群',
    bts_sk_xingqun_info: `出牌阶段，若你的手牌数为全场最多（可并列），你可以弃置一张【杀】并视为使用【五谷丰登】，然后处于${get.poptip('bts_glossary_abnormal_burn_faq')}或为${get.poptip('bts_glossary_nature_flame_faq')}的目标各附加${get.poptip('bts_glossary_nature_flame_faq')}。`,

    '$bts_sk_xingkong1': "一切，都是星辰的选择",
    '$bts_sk_xingkong2': "渴望着星星奥秘的钥匙啊，向开拓者们赐予你真正的祝福吧！",
    '$bts_sk_xingzuo1': "要躲开哟",
    '$bts_sk_xingzuo2': "露出破绽咯~",
    '$bts_sk_xingqun1': "幸运儿会是哪个呢~",
    '$bts_sk_xingqun2': "接受星星的祝福吧~",
    '~bts_ch_aisida': "还想…知道更多……",
    bts_bless_xuneng: '蓄能祝福',
    bts_bless_xuneng_info: `来源：${get.poptip('bts_sk_xingzuo')}赋予；造伤后≥3层移除3层并附炎属性；回合结束自然减少1层`,
};

export const simpleTranslate = {
    bts_sk_xingkong_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}与至少1名其他角色各+1牌；${get.poptip('bts_glossary_xingqi_faq')}则此回合${get.poptip('bts_glossary_bless_xuneng_faq')}不消耗`,
    bts_sk_xingzuo_info: `锁；你使用牌指定目标后，每名目标+1层${get.poptip('bts_glossary_bless_xuneng_faq')}；处于${get.poptip('bts_glossary_abnormal_burn_faq')}或为炎属性的目标再+2层（该目标共3层）`,
    bts_sk_xingqun_info: `出牌阶段，手牌最多（可并列）时，可-1杀视为使用五谷丰登，然后令所有处于${get.poptip('bts_glossary_abnormal_burn_faq')}或为${get.poptip('bts_glossary_nature_flame_faq')}的角色各附加${get.poptip('bts_glossary_nature_flame_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_xuneng: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_xuneng_faq',
        trigger: { source: 'damageEnd' },
        forced: true,
        silent: true,
        filter(event, player) {
            return event.source === player && event.num > 0 && !!event.player;
        },
        async content(event, trigger, player) {
            if (!lib.bts.api.getBless(player, 'xuneng', 3)) return;
            const keep = player.countMark('bts_mk_xingkong-clear') > 0;
            if (!keep) await lib.bts.api.removeBless(player, 'xuneng', 3);
            game.log(
                player,
                `因【${get.translation('bts_bless_xuneng')}】${keep ? '（星启免消耗）' : '移除3层'}，令${get.translation(trigger.player)}附加${get.translation('nature_flame')}`,
            );
            await lib.bts.api.addNature(trigger.player, 'flame');
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_xuneng_faq',
        name: '蓄能祝福',
        info: `当你对其他角色造成伤害后，若拥有至少3层此${get.poptip('bts_glossary_bless_faq')}，移除3层并令其附加${get.poptip('bts_glossary_nature_flame_faq')}。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
