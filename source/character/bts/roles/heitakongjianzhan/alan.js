// 阿兰（源 animal.lua L2814-2880）—— 狂裁终结技拿牌、至痛锁定防异常伤害、解禁反伤。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';export const sort = 'heitakongjianzhan';
export const title = '雷·毁灭·「黑塔」防卫科负责人'; // 属性·命途
export const intro =
    `${B('阿兰')}　受伤后只要还站得住，就能用${get.poptip('bts_sk_jiejin')}反打来源。${get.poptip('bts_sk_kuangcai')}花三点${get.poptip('bts_glossary_nuqi_faq')}取牌，自己掉血越多，通常能选的人越多。${get.poptip('bts_sk_zhitong')}能防异常伤害，防过后再受伤就会失去这层保护。` +
    `<br><b>主公</b>　别为了多拿一张牌把血线压到濒死。` +
    `<br><b>忠臣</b>　挑有手牌的反贼，取走他够得到主公的武器。` +
    `<br><b>反贼</b>　先取主公的牌再出【杀】，逼他还手。` +
    `<br><b>内奸</b>　少掉血，单挑时${get.poptip('bts_sk_kuangcai')}也只需要一个目标。` +
    `<br><b>克制</b>　先把他的【桃】拆掉，能一击打进濒死就别分两次。`;

export const character = {
    bts_ch_alan: {
        sex: 'male',
        group: 'heitakongjianzhan',
        hp: 3,
        skills: ['bts_sk_kuangcai', 'bts_sk_zhitong', 'bts_sk_jiejin'],
    },
};

export const skill = {
    // ── 终结技·狂裁（源 st_kuangcai = ZeroCardViewAsSkill，L2815-2838）──
    bts_sk_kuangcai: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '3 怒，选择有手牌的其他角色', cost: '3怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '获取目标的手牌或装备，通常按已损失体力决定人数', tags: ['取牌', '已损体力', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            return lib.bts.api.getAngry(player, 3);
        },
        filterTarget(event, player, target) {
            if (target === player || target.countCards('h') === 0) return false;
            // 源 L2916：#targets <= max(getLostHp,1) or God —— 非星启上限 = X
            return (
                lib.bts.api.god(player) ||
                ui.selected.targets.length <
                    Math.max(player.maxHp - player.hp, 1)
            );
        },
        selectTarget(card, player) {
            // 源 L2918-2920：#targets == X or God —— 非星启恰好 X 名、星启不限目标数，返回 [min,max]。
            // 函数式 selectTarget 被引擎零参调用（get.select(fn) 与 game.check 皆然），故自事件栈取
            // player（_status.event.player；与 mod.selectTarget 带参 checkMod 约定区分——两种调用姿势兼容）。
            player ??= _status.event?.player;
            if (!player) return [1, 1]; // 兜底：无上下文（异常调用）不崩；正常流程由 filterTarget 控上限
            return lib.bts.api.god(player)
                ? [1, Infinity]
                : [Math.max(player.maxHp - player.hp, 1), Math.max(player.maxHp - player.hp, 1)];
        },
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_kuangcai');
            lib.bts.api.loseAngry(player, 3); // 源 L2833
            for (const t of event.targets || []) {
                // 源 L2925-2926：askForCardChosen(p, "he") + obtainCard —— 获得一张手牌或装备牌
                if (t.isIn() && t.countGainableCards(player, 'he'))
                    await player.gainPlayerCard(t, 'he', 'visible', true);
            }
        },
        ai: {
            // AI 口径：3怒气换「至多X名敌方各一张牌」（X=已损体力，星启不限）；目标牌越多越优先；
            // 非星启 selectTarget 恰需X名且只选敌方，敌数不足X时不可用（源 st_kuangcai，animal.lua L2815-2838）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_kuangcai'))
                    return -1;
                let avail = 0; // 可拿牌的敌方数（filterTarget 要求有手牌）
                for (const t of game.players) {
                    if (!t.isAlive() || t === player) continue;
                    if (get.attitude(player, t) >= 0) continue;
                    if (t.countCards('h') > 0) avail++;
                }
                if (!avail) return -1;
                const x = Math.max(player.maxHp - player.hp, 1);
                if (!lib.bts.api.god(player) && avail < x) return -1;
                const cap = lib.bts.api.god(player) ? avail : x; // 预期可得牌数
                if (cap >= 3) return 7;
                if (cap >= 2) return 6;
                return 5;
            },
            result: {
                player: 1,
                // 目标受损=失去一张牌；牌越多可选价值越高（细化首选顺序）；空目标兜底不抛错
                target: (player, target) =>
                    -1 -
                    Math.min(1, (target?.countCards('he') ?? 0) * 0.25),
            },
        },
    },

    // ── 锁定技·至痛（源 st_zhitong = TriggerSkill Compulsory DamageInflicted/Damaged，L2839-2861）──
    // 锁定技（forced，含 lose 子技）：防止异常伤害与防止后失技能均自动结算 → 不配 ai。
    bts_sk_zhitong: {
        bts_profile: [
            {
                timing: '受到异常伤害时', condition: '防止过后下次受伤失效', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '防止异常伤害', tags: ['伤害防止'],
            },
        ],
        trigger: { player: 'damageBegin2' },
        forced: true,
        filter(event, player) {
            return event.reason?.includes('abnormal');
        },
        async content(event, trigger, player) {
            trigger.cancel(); // 防止此异常伤害（取消触发事件 damageBegin2）
            lib.bts.api.addMark(player, 'bts_sk_zhitong', 1);
        },
        group: ['bts_sk_zhitong_lose'],
        subSkill: {
            lose: {
                trigger: { player: 'damageEnd' },
                filter(event, player) {
                    return player.countMark('bts_sk_zhitong') > 0 && event.num > 0;
                },
                async content(event, trigger, player) {
                    lib.bts.api.removeMark(player,
                        'bts_sk_zhitong',
                        player.countMark('bts_sk_zhitong'),
                    );
                    await player.removeSkills('bts_sk_zhitong'); // 源 detachSkillFromPlayer：失去可见技能，走 changeSkills 事件
                },
            },
        },
    },

    // ── 解禁（源 st_jiejin = TriggerSkill Damaged，L2862-2880）──
    bts_sk_jiejin: {
        bts_profile: [
            {
                timing: '受伤后', condition: '体力至少一', cost: '无',
                target: '事件关联角色', choice: '可选', duration: '按效果结算',
                effect: '可获不死并反击来源', tags: ['自身受伤', '直接伤害', '反伤来源'],
            },
        ],
        trigger: { player: 'damageEnd' },
        logTarget: (trigger, player) => trigger.source,
        filter(event, player) {
            // 源 L2974：getHp() >= 1（不是 >1）；无来源伤害也附加不死祝福（L2975-2976）
            return player.hp >= 1 && event.num > 0;
        },
        async cost(event, trigger, player) {
            // 源 askForSkillInvoke 可选（描述「你可以」）——须保留选择权，勿自动发动
            // AI 口径：+1不死祝福为纯收益；仅来源为友方且体力>1时不还手（避免内耗），
            // 体力≤1时保命优先（源 st_jiejin，animal.lua L2862-2880）
            const src = trigger.source;
            const accept = !src || player.hp <= 1 || get.attitude(player, src) <= 0;
            event.result = await player
                .chooseBool(
                    '解禁：是否附加1层不死祝福并对来源造成1点伤害？',
                    () => accept,
                )
                .forResult();
        },
        async content(event, trigger, player) {
            await lib.bts.api.addBless(player, 'busi'); // 源 AddBless(@bless_busi)
            // 源 L2976-2980：仅在有来源时反伤（无来源伤害只附加不死祝福）
            if (trigger.source)
                await trigger.source.damage(player, 1, 'nocard').set("reason", 'bts_sk_jiejin');
        },
        ai: {
            result: { player: 1, target: -1 },
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_alan_skin1': '皮肤1',
    bts_ch_alan: '阿兰',
    bts_sk_kuangcai: '狂者制裁',
    bts_sk_kuangcai_ab: '狂裁',
    bts_sk_kuangcai_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去3点${get.poptip('bts_glossary_nuqi_faq')}并选择X名有手牌的其他角色（X为你已损失的体力值且至少为1，`
        + `若你为${get.poptip('bts_glossary_xingqi_faq')}则无限制），获得这些角色各一张牌（手牌或装备牌）。`,
    bts_sk_zhitong: '至痛',
    bts_sk_zhitong_info: `锁定技，当你受到由异常造成的伤害时，防止此伤害。若你以此法防止过伤害，你下一次受到伤害后，失去此技能。`,
    bts_sk_jiejin: '解禁',
    bts_sk_jiejin_info: `当你受到伤害后，若你的体力值不小于1，你可以附加1层${get.poptip('bts_glossary_bless_busi_faq')}，对来源造成1点伤害。`,

    '$bts_sk_kuangcai1': "这点疼痛不足挂齿",
    '$bts_sk_kuangcai2': "而你们将会，痛苦万倍！嘿啊！",
    '$bts_sk_zhitong1': "嗯？",
    '$bts_sk_zhitong2': "真碍事",
    '$bts_sk_jiejin1': "成全你们",
    '$bts_sk_jiejin2': "都给我闭嘴",
    '~bts_ch_alan': "不能保护大家了……",
};

export const simpleTranslate = {
    bts_sk_kuangcai_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-3${get.poptip('bts_glossary_nuqi_faq')}，选有手牌的其他角色并获得其各1张手牌或装备牌（非${get.poptip('bts_glossary_xingqi_faq')}恰选X名，X为你已损失的体力且至少为1；${get.poptip('bts_glossary_xingqi_faq')}至少1名且人数不限）`,
    bts_sk_zhitong_info: '锁；防止异常造成的伤害；若曾以此法防止伤害，受到伤害后失去此技能',
    bts_sk_jiejin_info: `受到伤害后，若体力≥1可+1${get.poptip('bts_glossary_bless_busi_faq')}并对来源造成1点伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音
