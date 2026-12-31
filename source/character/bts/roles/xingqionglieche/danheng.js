// 丹恒（源 animal.lua L1740-1828）—— 三技能范式模板：
// 终结技（零牌主动技，怒气门槛）+ 锁定触发技 + 转化技（弃杀发动）
// 技能命名：bts_ 前缀保留原 ID（st_/st_），便于对照 Lua 源码。
import {
    lib,
    game,
    ui,
    get,
    ai,
    _status,
    X,
    Y,
    Z,
    styleText,
    B,
    
} from '../../shared.js';

export const sort = 'xingqionglieche';
export const title = '风·巡猎·迷离过去的陌客'; // 属性·命途
export const intro =
    `${B('丹恒')}　别人给牌、回血、回怒或给盾，都有机会让你拿到${get.poptip('bts_glossary_guantong_faq')}。弃【杀】用${get.poptip('bts_sk_jiyu')}打范围内的人，打出${get.poptip('bts_glossary_dmg_special_faq')}还能${get.poptip('bts_glossary_abnormal_fossilize_faq')}。对方已有异常时，三点${get.poptip('bts_glossary_nuqi_faq')}的${get.poptip('bts_sk_dongtian')}能打两点。` +
    `<br><b>主公</b>　留武器，免得摸不到远处的反贼。` +
    `<br><b>忠臣</b>　接上主公给的异常打${get.poptip('bts_sk_dongtian')}。` +
    `<br><b>反贼</b>　把${get.poptip('bts_sk_jiyu')}和${get.poptip('bts_sk_dongtian')}留给同一个目标。` +
    `<br><b>内奸</b>　没人再给牌时，先用手里的牌逼出防具效果再开${get.poptip('bts_sk_dongtian')}。` +
    `<br><b>克制</b>　拆武器，身上有异常就尽量离他远些。`;

export const character = {
    bts_ch_danheng: {
        sex: 'male',
        group: 'xingqionglieche',
        hp: 3,
        skills: ['bts_sk_dongtian', 'bts_sk_cunqiang', 'bts_sk_jiyu'],
    },
};

export const skill = {
    // ── 终结技·洞天（源 st_dongtian = ZeroCardViewAsSkill + SkillCard，L1744-1762）──
    bts_sk_dongtian: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3怒，攻击范围内目标', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '致命伤害，对异常目标加伤，星启击杀后获额外回合', tags: ['直接伤害', '需要异常', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // enabled_at_play：怒气≥3
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(event, player, target) {
            return (
                target !== player &&
                get.distance(player, target) <= player.getAttackRange()
            );
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_dongtian');
            const target = event.targets[0];
            if (!target) return;
            lib.bts.api.loseAngry(player, 3); // 源 L1752
            // 目标处于异常时伤害+1；reason 带 _fatal = 致命伤害（受伤者无法回怒气，见 resolver damageEnd）
            const num = lib.bts.api.getAbnor(target) ? 2 : 1; // 源 L1754
            const damage = target.damage(player, num, 'nocard');
            damage.reason = 'bts_sk_dongtian_bts_reason_fatal';
            await damage;
            // 星启且击杀 → 回合结束后由全局结算器插入一个完整回合。
            if (lib.bts.api.god(player) && target.isDead()) {
                lib.bts.api.extraTurn(player, 'bts_extra_turn');
                game.log(player, '因星启将执行一个额外回合');
            }
        },
        ai: {
            // AI 口径：怒气≥5 时施放后仍留有接续余量、乐观；仅够 3~4 时保守（读 bts_mk_angry）。
            // 局面：攻击范围内存在异常目标→伤害+1（源 L1754）；星启下可击杀→额外回合（源 L1759-1762）。
            // （源 animal.lua L1744-1762）
            order(item, player) {
                if (lib.bts?.aiGuard?.blocked(player, 'bts_sk_dongtian'))
                    return -1;
                let val = lib.bts.api.getAngry(player) >= 5 ? 7 : 4;
                const inRange = (t) =>
                    t.isAlive() &&
                    t !== player &&
                    get.distance(player, t) <= player.getAttackRange();
                if (game.hasPlayer((t) => inRange(t) && lib.bts.api.getAbnor(t)))
                    val += 1; // 异常目标吃 2 伤
                if (
                    lib.bts.api.god(player) &&
                    game.hasPlayer(
                        (t) =>
                            inRange(t) &&
                            get.attitude(player, t) < 0 &&
                            t.hp <= (lib.bts.api.getAbnor(t) ? 2 : 1),
                    )
                )
                    val += 1; // 星启击杀→额外回合
                return val;
            },
            threaten: 2.5,
            result: {
                player: 1,
                // 目标受损：1 点（异常者 2 点，源 L1754）；量纲对齐试点批（1 点伤害≈1.5）
                target: (player, target) =>
                    -1.5 * (lib.bts.api.getAbnor(target) ? 2 : 1),
            },
            effect: {
                target(card, player, target, current) {
                    // 优先对处于异常的目标使用
                    if (lib.bts.api.getAbnor(target)) return [1, 2];
                },
            },
        },
    },

    // ── 锁定技·寸强（源 st_cunqiang = TriggerSkill Compulsory，L1766-1790）──
    // 自注册重构：他人令你回复怒气/附加护盾经 lib.bts.api.addAngry/addShield 广播 bts_resource_add，
    // 本技能监听结算（取代 API 内按 hasSkill 内联代执行）。
    bts_sk_cunqiang: {
        bts_profile: [
            {
                timing: '其他角色给牌、回血、回怒或给盾后', condition: '没有贯通', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '自己获得贯通', tags: ['受援贯通'],
            },
        ],
        trigger: {
            player: ['recoverEnd', 'gainAfter', 'bts_resource_add'],
        },
        forced: true,
        filter(event, player, triggername) {
            if (lib.bts.api.getBless(player, 'through')) return false;
            if (triggername === 'bts_resource_add') {
                // 其他角色令你获得怒气/附加护盾（祝福不参与寸强）
                return (
                    event.from !== player &&
                    (event.kind === 'angry' || event.kind === 'shield')
                );
            }
            if (triggername === 'recoverEnd') {
                // 其他角色令你回复体力（源 HpRecover: recover.who != player）
                return !!event.source && event.source !== player;
            }
            if (triggername === 'gainAfter') {
                // 其他角色令你获得牌（源 CardsMoveOneTime: from 存活且非自己）
                return !!event.source && event.source !== player;
            }
            return false;
        },
        async content(event, trigger, player) {
            lib.bts.api.addBless(player, 'through'); // 源 L1788（发动由引擎自动记录）
        },
    },

    // ── 转化技·疾雨（源 st_jiyu = OneCardViewAsSkill + SkillCard + DamageCaused，L1792-1826）──
    bts_sk_jiyu: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃杀，攻击范围内目标', cost: '弃杀',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '直接造成伤害，特殊伤害时附加石化', tags: ['施加石化', '弃杀', '出牌弃杀', '直接伤害'],
            },
        ],
        enable: 'phaseUse',
        filterCard(card, player) {
            return get.name(card) === 'sha';
        }, // filter_pattern = Slash
        selectCard: 1,
        position: 'h',
        prompt: '弃置一张【杀】，对攻击范围内的一名角色造成1点伤害',
        filterTarget(event, player, target) {
            return (
                target !== player &&
                get.distance(player, target) <= player.getAttackRange()
            );
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_jiyu');
            const target = event.targets[0];
            if (!target) return;
            const damage = target.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_jiyu';
            await damage; // 源 L1805
            // 石化由子技能在 damageEnd 统一判定（仅"特殊伤害"才附加，源 L1821-1826）
        },
        group: ['bts_sk_jiyu_fossilize'],
        subSkill: {
            fossilize: {
                // 源 L1821-1826 为疾雨效果自动追加（无询问）→ forced。
                audio: 'bts_sk_jiyu',
                trigger: { source: 'damageEnd' },
                forced: true,
                filter(event, player) {
                    return (
                        !!event.reason?.includes('bts_sk_jiyu') &&
                        lib.bts.api.isSpecialDamage(event, '_allspecial')
                    );
                },
                async content(event, trigger, player) {
                    if (trigger.player)
                        lib.bts.api.addAbnormal(trigger.player, 'fossilize', 1, player);
                },
            },
        },
        ai: {
            // AI 口径：弃 1 张【杀】换 1 点直伤；手牌【杀】富余时果断、仅剩 1 张时保守留响应；
            // 攻击范围内存在异常目标时收益提升（契合 effect 双倍口径）。（源 animal.lua L1792-1826）
            order(item, player) {
                if (lib.bts?.aiGuard?.blocked(player, 'bts_sk_jiyu')) return -1;
                let val = player.countCards('h', 'sha') > 1 ? 5 : 4; // 读资源
                if (
                    game.hasPlayer(
                        (t) =>
                            t.isAlive() &&
                            t !== player &&
                            get.distance(player, t) <= player.getAttackRange() &&
                            lib.bts.api.getAbnor(t),
                    )
                )
                    val += 1; // 读局面
                return val;
            },
            useful: 2,
            value: 5,
            result: {
                player: 1,
                // 目标受损：1 点直伤；可击杀时加权（回怒滚入后续爆发）
                target: (player, target) => (target.hp <= 1 ? -3 : -1.5),
            },
            effect: {
                target(card, player, target, current) {
                    if (lib.bts.api.getAbnor(target)) return [1, 2]; // 目标有异常，疾雨价值翻倍
                },
            },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_danheng_skin1': '皮肤1',
    'bts_ch_danheng_skin10': '皮肤10',
    'bts_ch_danheng_skin11': '皮肤11',
    'bts_ch_danheng_skin12': '皮肤12',
    'bts_ch_danheng_skin13': '皮肤13',
    'bts_ch_danheng_skin14': '皮肤14',
    'bts_ch_danheng_skin2': '皮肤2',
    'bts_ch_danheng_skin3': '皮肤3',
    'bts_ch_danheng_skin4': '皮肤4',
    'bts_ch_danheng_skin5': '皮肤5',
    'bts_ch_danheng_skin6': '皮肤6',
    'bts_ch_danheng_skin7': '皮肤7',
    'bts_ch_danheng_skin8': '皮肤8',
    'bts_ch_danheng_skin9': '皮肤9',
    bts_ch_danheng: '丹恒',
    bts_sk_dongtian: '洞天幻化，长梦一觉',
    bts_sk_dongtian_ab: '洞天',
    bts_sk_dongtian_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择攻击范围内的一名角色，`
        + `对其造成1点${get.poptip('bts_glossary_bless_fatal_faq')}伤害（若其处于异常，伤害值+1），然后若其已死亡且你为${get.poptip('bts_glossary_xingqi_faq')}，`
        + `此回合结束时，你执行一个额外的回合。`,
    bts_sk_cunqiang: '寸强',
    bts_sk_cunqiang_info: `锁定技，当其他角色令你回复${get.poptip('bts_glossary_nuqi_faq')}或体力，或附加${get.poptip('bts_glossary_hudun_faq')}，或获得牌后，`
        + `若你没有${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}，你附加1层${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}。`,
    bts_sk_jiyu: '疾雨',
    bts_sk_jiyu_info: `出牌阶段，你可以弃置一张【杀】并选择攻击范围内的一名角色，对其造成1点伤害，若如此做，当你以此法对其造成${get.poptip('bts_glossary_dmg_special_faq')}时，令其附加1层${get.poptip('bts_glossary_abnormal_fossilize_faq')}。`,

    '$bts_sk_dongtian1': "生死虚实，一念之间",
    '$bts_sk_dongtian2': "洞天幻化，长梦一觉…破！",
    '$bts_sk_cunqiang1': "就是现在",
    '$bts_sk_cunqiang2': "这样就万无一失了",
    '$bts_sk_jiyu1': "争斗…并无意义",
    '$bts_sk_jiyu2': "让开，我无意挑起争端",
    '~bts_ch_danheng': "这…不可能……",
};

export const simpleTranslate = {
    bts_sk_dongtian_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}对攻击范围内1名其他角色造成1点${get.poptip('bts_glossary_bless_fatal_faq')}伤害（目标异常则+1），若击杀且${get.poptip('bts_glossary_xingqi_faq')}，回合结束后执行额外回合`,
    bts_sk_cunqiang_info: `锁；其他角色令你+${get.poptip('bts_glossary_nuqi_faq')}/体力、+${get.poptip('bts_glossary_hudun_faq')}或+牌后，若无${get.poptip('bts_glossary_guantong_faq')}${get.poptip('bts_glossary_bless_faq')}则+1层${get.poptip('bts_glossary_guantong_faq')}`,
    bts_sk_jiyu_info: `出牌阶段，-1杀对攻击范围内1名其他角色造成1点伤害；若以此法对其造成${get.poptip('bts_glossary_dmg_special_faq')}，其+1层${get.poptip('bts_glossary_abnormal_fossilize_faq')}`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
