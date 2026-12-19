// 风堇（源 animal.lua L7960-8110）—— 小伊卡忆灵组合模板。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '风·记忆·天空的医师'; // 属性·命途
export const intro = `${B('风堇')}用${get.poptip('bts_glossary_bless_yuguotianqing_faq')}召${get.poptip('bts_ch_xiaoyika')}，边奶队友边用${get.poptip('bts_glossary_nature_wind_faq')}追着收残。`;
export const character = {
    bts_ch_fengjin: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_chenhun', 'bts_sk_yuchen', 'bts_sk_hongguang'],
    },
};
export const transformCharacter = {
    bts_ch_xiaoyika: {
        isUnseen: true,
        sex: 'female',
        group: 'huangjinyi',
        hp: 2,
        skills: ['bts_sk_qingkong', 'bts_sk_zoukai', 'bts_sk_zhanluo'],
    },
    bts_ch_fengjin_and_xiaoyika: {
        isUnseen: true,
        sex: 'female',
        group: 'huangjinyi',
        hp: 6,
        skills: [
            'bts_sk_chenhun',
            'bts_sk_yuchen',
            'bts_sk_hongguang',
            'bts_sk_qingkong',
            'bts_sk_zoukai',
            'bts_sk_zhanluo',
        ],
    },
};

// 替代形态注册：风堇召唤小伊卡进入组合形态的 substitute 登记。
export const characterSubstitute = {
    bts_ch_fengjin: [['bts_ch_fengjin_and_xiaoyika', []]],
};

// 晴空 AI 共用口径（cost 内联 chooseBool=发动决策；content 只执行）：
// 仅救治友方，且自身体力高于当前诅咒+1——每层诅咒会在你下次受伤时追加等量伤害
//（rules/globalBuffs.js DamageInflicted 结算；源 StarRail-ai.lua st_qingkong：asFriend 且自身不虚弱）。
// 保留模块级函数（棘轮允许项）：门槛依赖角色专属诅咒层数与自身体力，无通用下沉项。
export function qingkongWorth(player, target) {
    if (!lib.bts.aiHelpers.isAllyTarget(player, target)) return false;
    return player.hp > lib.bts.api.getCurse(player) + 1;
}

// 晨昏回复量：源 GetXiLian 拥有爱诗时 1→2（D-026 显式跨角色判定唯一入口）。
export function chenhunHeal(player) {
    return player.hasSkill('bts_sk_aishi') ? 2 : 1;
}

export const skill = {
    // ── 终结技·晨昏（源 st_chenhun = SkillCard + ZeroCardViewAsSkill，L7961-7995）──
    // 出牌阶段，失5怒气并选择至少一名其他角色，你附加3层雨过天晴祝福并召唤小伊卡；
    // 若你为星启，你与这些角色各附加2层体力上限祝福。然后你与这些角色各回复1点体力。
    bts_sk_chenhun: {
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7993）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        filterTarget(event, player, target) {
            // 源 Card filter（L7964）：目标 ≠ 自己
            return target !== player;
        },
        selectTarget: [1, Infinity],
        multitarget: true, // 一次性结算；非 multitarget 会按目标重跑 content（《技能开发规范》B14）
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_chenhun');
            lib.bts.api.loseAngry(player, 5); // 源 L7967：LoseAngry(player, 5)
            // 源 L7968-7969：AddBless(@bless_yuguotianqing, 3) + AddPet("xiaoyika")
            await lib.bts.api.addBless(player, 'yuguotianqing', 3, player);
            await lib.bts.api.addPet(player, 'xiaoyika');
            // 源 L7970-7975：星启时自己与目标各+2体力上限祝福
            if (lib.bts.api.god(player)) {
                await lib.bts.api.addBless(player, 'maxhp', 2, player);
                for (const target of event.targets)
                    await lib.bts.api.addBless(target, 'maxhp', 2, player);
            }
            // 源 L7976-7983：n=1；拥有爱诗（bts_sk_aishi）时 n=2，自己与目标各回复 n 点
            const amount = chenhunHeal(player);
            await player.recover(player, amount);
            for (const target of event.targets.filter((target) =>
                target.isAlive(),
            ))
                await target.recover(player, amount);
        },
        ai: {
            // AI 口径：怒气≥5 且非空转时发动；收益=3层雨过天晴（体力上限祝福翻倍）+召唤/重复召唤小伊卡
            // （展落回怒+1；缺场首召另得+2体力/+2上限）+星启上限祝福+对受伤友军的1~2点治疗；
            // 已有雨过天晴层数时视为刷新略降（源 animal.lua L7961-7995；源 AI StarRail-ai.lua 估值 9）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_chenhun'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // 怒气<5 且无额外上限：不可用（filter 同门）
                let value = 7; // 基础：3层雨过天晴（结束阶段每回合-1层，期间体力上限祝福全部翻倍）
                if (!player.countMark('bts_pet_xiaoyika')) value += 1; // 缺场首召：合体+2体力/+2上限的承伤池
                if (lib.bts.api.god(player)) value += 1; // 星启：自己与各目标+2上限祝福（雨过天晴翻倍=+4）
                if (
                    game.hasPlayer(
                        (t) =>
                            t !== player &&
                            t.isAlive() &&
                            t.isDamaged() &&
                            get.attitude(player, t) > 0,
                    )
                )
                    value += 1; // 有受伤友军：治疗不浪费（爱诗在队时回复量为2）
                if (lib.bts.api.getBless(player, 'yuguotianqing', -1) > 0)
                    value -= 1; // 已有层数：本次为刷新延续，价值低于首入
                return Math.min(9, value); // 上限对齐源 AI 估值 9（StarRail-ai.lua max_chenhun）
            },
            result: {
                // 状态倍率自算（关引擎血线/手牌倍率）：否则残血敌人会被「回血收益」洗正而误选
                ignoreStatus: true,
                // 施动方（每个候选目标各计一次）：回复1~2点 + 小伊卡养成（展落回怒）
                player: 0.6,
                // 受动方：可回复量（下限1.5：相对 player:0.6，敌方 attitude 为负时计分必为负，多目标不误选敌方）
                target: (player, target) => {
                    const heal = chenhunHeal(player);
                    let v = Math.max(
                        1.5,
                        Math.min(heal, Math.max(0, target.maxHp - target.hp)),
                    );
                    if (lib.bts.api.god(player)) v += 0.5; // 星启：目标另得+2上限祝福（雨过天晴翻倍）
                    return v;
                },
            },
        },
    },

    // ── 锁定技·愈世（源 st_yushi = TriggerSkill Compulsory PreHpRecover，L7997-8008）──
    // 当你回复体力前，你附加1层体力上限祝福；若你不处于恐惧，附加1层恐惧。
    bts_sk_yuchen: {
        trigger: { player: 'recoverBegin' },
        forced: true,
        filter(event) {
            return event.num > 0; // 源 L8000-8001：PreHpRecover
        },
        async content(event, trigger, player) {
            // 源 L8003：AddBless(player, "@bless_maxhp")
            await lib.bts.api.addBless(player, 'maxhp', 1, player);
            // 源 L8004-8006：未处于恐惧则附加1层恐惧
            if (!lib.bts.api.getAbnor(player, 'scary'))
                lib.bts.api.addAbnormal(player, 'scary', 1, player);
        },
    },

    // ── 触发技·虹光（源 st_hongguang = TriggerSkill EventPhaseStart Start + OneCardViewAsSkill，L8010-8055）──
    // 准备阶段开始时，可弃置一张【杀】并选择受伤的其他角色，召唤小伊卡并令其回复1点体力；
    // 若你的体力值为场上最低，你可以选择任意名角色。
    bts_sk_hongguang: {
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        trigger: { player: 'phaseZhunbeiBegin' },
        filter(event, player) {
            // 源 L8046-8053：准备阶段、存在受伤其他角色、且手牌有【杀】可弃
            return (
                player.getCards('h').some((card) => get.name(card) === 'sha') &&
                game.hasPlayer(
                    (target) =>
                        target !== player &&
                        target.isAlive() &&
                        target.isDamaged(),
                )
            );
        },
        async cost(event, trigger, player) {
            // 源 L8013-8019：你的体力为场上最低时目标数无上限（n=999），否则1名
            const maximum = !game.hasPlayer(
                (target) => target.hp < player.hp,
            )
                ? Infinity
                : 1;
            event.result = await player
                .chooseCardTarget({
                    prompt: `虹光：弃置一张【杀】并选择至多${maximum === Infinity ? '任意名' : '一名'}受伤其他角色回复1点体力`,
                    position: 'h',
                    filterCard: (card) =>
                        get.name(card) === 'sha' &&
                        lib.filter.cardDiscardable(card, player),
                    selectCard: 1,
                    filterTarget: (card, source, target) =>
                        target !== source &&
                        target.isAlive() &&
                        target.isDamaged(),
                    selectTarget: [1, maximum],
                    // 本技为 cost 型触发技：引擎不走默认 chooseBool、无顶层 check 读取点，发动与否完全由此处
                    // ai1/ai2 决定（两层均以「最高分 ≤0 → 取消」，见引擎 ai/basic.js chooseCard/chooseTarget）。
                    // AI 口径：ai1=弃分值最低的【杀】（≥6 分则整体放弃）；ai2=仅选友军、受伤越重越优先
                    //（源 animal.lua L8010-8055；源 AI @@st_hongguang：只带受伤友军、仅体力最低时可多选）
                    ai1: (card) => 6 - get.value(card),
                    ai2: (target) => {
                        const att = get.attitude(player, target);
                        if (att <= 0) return att; // 敌方/中立不给分：全员非友军→本次不发动（引擎取消）
                        const lost = Math.max(0, target.maxHp - target.hp);
                        return att + Math.min(2, lost) * 0.5; // 固定回1点：受伤越重越优先
                    },
                })
                .forResult();
        },
        async content(event, trigger, player) {
            // cost 所选弃牌/目标在技能事件 event.cards/event.targets（标准约定）
            // 源 L8022-8025：AddPet("xiaoyika") + 目标各回复1点
            if (event.cards) await player.discard(event.cards); // 源：弃【杀】移入 content 结算
            await lib.bts.api.addPet(player, 'xiaoyika');
            for (const target of event.targets.filter((target) =>
                target.isAlive(),
            ))
                await target.recover(player);
        },
        ai: {
            // 发动决策在 cost 的 ai1/ai2（cost 型触发技，引擎不询顶层 check）；此 result 供跨技能
            // 估值查询——治疗价值按目标受伤与否函数化（源 animal.lua L8010-8055）
            result: {
                player: 1,
                target: (player, target) =>
                    target.isDamaged() ? 1 : 0, // 回复1点体力；未受伤目标无收益
            },
        },
    },

    // ── 触发技·晴空（源 st_qingkong，L8058 起）──
    // 当其他角色扣减体力后，若你的诅咒层数少于忆灵当前体力，你可以获得1层诅咒并令其回复1点体力。
    //（定夺 C-04：阈值由固定 2 改为取小伊卡当前体力 bts_pet_xiaoyika。）
    bts_sk_qingkong: {
        trigger: { global: ['damageEnd', 'loseHpEnd'] },
        // frequent:'check'：扣减体力事件频发，qingkongWorth 成立（友方受伤且诅咒额度够）时
        // 引擎自动确认，免去每次手点；不成立时照常弹询问。check 与 cost 内联 ai 共用 qingkongWorth。
        check(trigger, player) {
            return qingkongWorth(player, trigger.player);
        },
        frequent: 'check',
        filter(event, player) {
            // 其他角色扣减体力、存活、且你的诅咒<忆灵当前体力（源 GetPetHp 语义；移除忆灵=0 则完全禁发）
            return (
                event.player &&
                event.player !== player &&
                event.player.isAlive() &&
                lib.bts.api.getLostHp(event) > 0 &&
                lib.bts.api.getCurse(player) <
                    player.countMark('bts_pet_xiaoyika')
            );
        },
        async cost(event, trigger, player) {
            // cost 型触发技：引擎不询顶层 check，发动与否由此处内联 ai 定
            const target = trigger.player; // trigger=伤害/失血事件
            // 询问是否获得1层诅咒并治疗目标
            const ask = player.chooseBool(
                `晴空：是否获得1层诅咒并令${get.translation(target)}回复1点体力？`,
            );
            // frequent 型触发技的自动确认须由 cost 转发 frequentSkill（本体·狂骨范式）
            if (event.frequentSkill) ask.set('frequentSkill', event.skill);
            event.result = await ask
                .set(
                    'ai',
                    // AI 口径：仅救治友方，且自身体力扛得住诅咒+1（qingkongWorth；诅咒会在下次受伤时
                    // 追加等量伤害）（源 L8058 起；源 AI asFriend）
                    () => qingkongWorth(player, target),
                )
                .forResult();
        },
        async content(event, trigger, player) {
            const target = trigger.player; // trigger=伤害/失血事件
            lib.bts.api.addCurse(player, 1);
            await target.recover(player);
        },
    },

    // ── 锁定技·走开（源 st_zoukai，L8082-8094）──
    // 结束阶段开始时，若你拥有雨过天晴祝福，对上个对你造成伤害的角色造成1点风属性伤害。
    bts_sk_zoukai: {
        bts_nature_player: true,
        trigger: { player: 'phaseJieshuBegin' },
        forced: true,
        filter(event, player) {
            return (
                lib.bts.api.getBless(player, 'yuguotianqing') &&
                // LastDamagedLink 记被伤者（键=来源）→ 取 getAllHistory('damage') 的 source
                //（ren.js 同范式；勿用 sourceDamage，方向相反）。
                player
                    .getAllHistory('damage')
                    .some((ev) => ev.source?.isAlive())
            );
        },
        async content(event, trigger, player) {
            // 源 L8088-8093：LastDamagedLink 每次伤害重置、只记最近一次来源 → 单目标「上个伤害者」
            const hist = player.getAllHistory('damage');
            const target = hist[hist.length - 1]?.source;
            if (!target || !target.isAlive()) return;
            const damage = target.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_zoukai_wind';
            lib.bts.api.setDamageNature(damage, 'wind');
            await damage;
        },
    },

    // ── 锁定技·展落（源 st_zhanluo，L8104 起）──
    // 源壳为空（效果硬编码在 AddPet/RemovePet）；监听 bts_pet_add（登场/重复召唤 +1 怒气，
    // 源 L819-822）与 bts_pet_remove（离场摸 1）（D-008）。
    bts_sk_zhanluo: {
        charlotte: true,
        trigger: { player: ['bts_pet_add', 'bts_pet_remove'] },
        forced: true,
        filter(event, player, triggername) {
            return (
                event.pet === 'xiaoyika' &&
                (triggername === 'bts_pet_add' || player.isAlive())
            );
        },
        async content(event, trigger, player) {
            if (event.triggername === 'bts_pet_add')
                lib.bts.api.addAngry(player); // 小伊卡登场/重复召唤：+1 怒气（源 L819-822）
            else await player.draw(player, 1); // 小伊卡离场：摸1（源 RemovePet）
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_fengjin_skin1': '皮肤1',
    'bts_ch_fengjin_skin2': '皮肤2',
    'bts_ch_fengjin_skin3': '皮肤3',
    'bts_ch_fengjin_skin4': '皮肤4',
    'bts_ch_fengjin_skin5': '皮肤5',
    'bts_ch_fengjin_skin6': '皮肤6',
    'bts_ch_fengjin_skin7': '皮肤7',
    'bts_ch_fengjin_skin8': '皮肤8',
    bts_ch_fengjin: '风堇',
    bts_ch_xiaoyika: '小伊卡',
    bts_ch_fengjin_and_xiaoyika: '风堇&小伊卡',
    bts_sk_chenhun: '飞入晨昏的我们',
    bts_sk_chenhun_ab: '晨昏',
    bts_sk_chenhun_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}并选择至少一名其他角色，`
        + `你附加3层${get.poptip('bts_glossary_bless_yuguotianqing_faq')}并召唤${get.poptip('bts_ch_xiaoyika')}。若你为${get.poptip('bts_glossary_xingqi_faq')}，`
        + `你与这些角色各附加2层${get.poptip('bts_glossary_bless_maxhp_faq')}。然后你与这些角色各回复1点体力。`,
    bts_sk_yuchen: '愈晨',
    bts_sk_yuchen_info: `锁定技，当你回复体力前，你附加1层${get.poptip('bts_glossary_bless_maxhp_faq')}；若你不处于${get.poptip('bts_glossary_abnormal_scary_faq')}，附加1层${get.poptip('bts_glossary_abnormal_scary_faq')}。`,
    bts_sk_hongguang: '虹光',
    bts_sk_hongguang_info: `准备阶段开始时，你可以弃置一张【杀】并选择一名受伤的其他角色，召唤${get.poptip('bts_ch_xiaoyika')}并令其回复1点体力；若你的体力值为场上最低，你可以选择任意名角色。`,
    bts_sk_qingkong: '晴空',
    bts_sk_qingkong_info: '当其他角色扣减体力后，若你的诅咒层数少于忆灵当前体力，你可以获得1层诅咒并令其回复1点体力。',
    bts_sk_zoukai: '走开',
    bts_sk_zoukai_info: `锁定技，结束阶段开始时，若你拥有${get.poptip('bts_glossary_bless_yuguotianqing_faq')}，对上个对你造成伤害的角色造成1点${get.poptip('bts_glossary_nature_wind_dmg_faq')}伤害。`,
    bts_sk_zhanluo: '展落',
    bts_sk_zhanluo_info: `锁定技，当${get.poptip('bts_ch_xiaoyika')}被召唤时，你获得1点${get.poptip('bts_glossary_nuqi_faq')}；当${get.poptip('bts_ch_xiaoyika')}离场时，你摸一张牌。`,
    bts_bless_yuguotianqing: '雨过天晴祝福',
    bts_pet_xiaoyika: '小伊卡',
    bts_pet_xiaoyika_info: `来源：${get.poptip('bts_sk_chenhun')}、${get.poptip('bts_sk_hongguang')}召唤；忆灵体力：本体受伤等量扣减、回复等量回补（封顶忆灵上限），归零后离场`,

    '$bts_sk_chenhun1': "愿这一抹微光……",
    '$bts_sk_chenhun2': "拨开阴翳与云雾，重见澄澈晴空！",
    '$bts_sk_yuchen1': "是不同的疗愈方法？我也想学",
    '$bts_sk_yuchen2': "请为我们照亮前路",
    '$bts_sk_hongguang1': "是得好好晒个太阳~",
    '$bts_sk_hongguang2': "大家等我们很久啦~",
    '$bts_sk_qingkong1': "未来，一定是光明的",
    '$bts_sk_zoukai1': "彻底迷失心智了吗…",
    '$bts_sk_qingkong2': "我会以虹桥为指引",
    '$bts_sk_zoukai2': "请冷静下来",
    '~bts_ch_fengjin': "先祖，我还没……",
    '~bts_ch_xiaoyika': "先祖，我还没……",
    bts_bless_yuguotianqing_info: `来源：${get.poptip('bts_sk_chenhun')}赋予；${get.poptip('bts_glossary_bless_maxhp_faq')}翻倍；回合结束自然减少1层`,

    '~bts_ch_fengjin_and_xiaoyika': "先祖，我还没……",

    '$bts_sk_zhanluo1': "荧荧微光，也将汇成璀璨星河",
};
export const simpleTranslate = {
    bts_sk_chenhun_info: `${get.poptip('bts_glossary_ultimate_faq')}；-5${get.poptip('bts_glossary_nuqi_faq')}+3${get.poptip('bts_glossary_bless_yuguotianqing_faq')}并召唤${get.poptip('bts_ch_xiaoyika')}，`
        + `${get.poptip('bts_glossary_xingqi_faq')}时你与目标各+2${get.poptip('bts_glossary_bless_maxhp_faq')}；然后你与目标各+1体力`,
    bts_sk_yuchen_info: `锁；回复体力前+${get.poptip('bts_glossary_bless_maxhp_faq')}，未${get.poptip('bts_glossary_abnormal_scary_faq')}则+${get.poptip('bts_glossary_abnormal_scary_faq')}`,
    bts_sk_hongguang_info: `准备阶段开始时，可-1杀选择1名受伤的其他角色，召唤${get.poptip('bts_ch_xiaoyika')}并令其+1体力；若你体力为全场最低，可选择任意名角色`,
    bts_sk_qingkong_info: `他人-体力且诅咒<忆灵体力时可+1诅咒并令其+1体力`,
    bts_sk_zoukai_info: `锁；有${get.poptip('bts_glossary_bless_yuguotianqing_faq')}时结束阶段对上个伤你的角色造成1风伤`,
    bts_sk_zhanluo_info: `锁；${get.poptip('bts_ch_xiaoyika')}登场+1${get.poptip('bts_glossary_nuqi_faq')}、离场+1牌`
};
export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const marks = {
    bts_pet_xiaoyika: {
        // 忆灵体力（lib.bts.api 忆灵系统，markKind:'pet' 使体力可见）
        markKind: 'pet',
    },
};

export const buffSkills = {
    bts_bless_yuguotianqing: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_yuguotianqing_faq',
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_yuguotianqing_faq',
        name: '雨过天晴祝福',
        info: `${get.poptip('bts_glossary_bless_maxhp_faq')}的效果翻倍。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
