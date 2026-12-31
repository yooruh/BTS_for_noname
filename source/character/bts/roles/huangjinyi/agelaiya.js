// 阿格莱雅（源 animal.lua L7350-7460）—— 衣匠忆灵组合模板。
// 技能：共舞（终结技·至高之姿+召唤衣匠）、金玫（电或麻痹目标受伤后弃手牌）、名讳（回合末弃杀召唤衣匠）、
//       衣匠：匠躯（受伤弃牌）、飞驰（出牌结束附加虚数）、刺纹（决斗指定虚数伤害）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '雷·记忆·黄金裔的织者'; // 属性·命途
export const intro =
    `${B('阿格莱雅')}　靠连续回合追打。没有${get.poptip('bts_ch_yijiang')}时，回合结束弃【杀】发动${get.poptip('bts_sk_minghui')}就能召来${get.poptip('bts_ch_yijiang')}并再行动。合体后用【决斗】指定目标，${get.poptip('bts_sk_ciwen')}先打一点虚数伤害。电伤害能叠加至高之姿。受伤会弃光手牌。` +
    `<br><b>主公</b>　先把防具穿好，再考虑合体。` +
    `<br><b>忠臣</b>　盯住反贼中有${get.poptip('bts_glossary_mabi_faq')}的人，打伤后还可逼他弃牌。` +
    `<br><b>反贼</b>　在额外回合接着对主公用【决斗】。` +
    `<br><b>内奸</b>　留${get.poptip('bts_glossary_nuqi_faq')}给${get.poptip('bts_sk_gongwu')}，已有${get.poptip('bts_ch_yijiang')}时还能回血。` +
    `<br><b>克制</b>　合体后先打出一点伤害，等她弃光手牌再出重手。`;

export const character = {
    bts_ch_agelaiya: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_gongwu', 'bts_sk_jinmeiag', 'bts_sk_minghui'],
    },
};

export const transformCharacter = {
    // 衣匠（源 yijiang，L7409 起）：阿格莱雅的忆灵，3体力。
    bts_ch_yijiang: {
        isUnseen: true,
        sex: 'male',
        group: 'huangjinyi',
        hp: 3,
        skills: ['bts_sk_jiangqu', 'bts_sk_feichi', 'bts_sk_ciwen'],
    },
    // 组合形态（源 agelaiya_and_yijiang，L7454-7460）：7体力，技能并集。
    bts_ch_agelaiya_and_yijiang: {
        isUnseen: true,
        sex: 'female',
        group: 'huangjinyi',
        hp: 7,
        skills: [
            'bts_sk_gongwu',
            'bts_sk_jinmeiag',
            'bts_sk_minghui',
            'bts_sk_jiangqu',
            'bts_sk_feichi',
            'bts_sk_ciwen',
        ],
    },
};

// 替代形态注册：阿格莱雅召唤衣匠进入组合形态的 substitute 登记。
export const characterSubstitute = {
    bts_ch_agelaiya: [['bts_ch_agelaiya_and_yijiang', []]],
};

export const skill = {
    // ── 终结技·共舞（源 st_gongwu = SkillCard + ZeroCardViewAsSkill，L7351-7377）──
    // 出牌阶段，失5怒气，附加3层至高之姿；召唤衣匠（已存在则回复至组合形态体力），然后执行额外回合。
    bts_sk_gongwu: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '召唤衣匠，已有时回复，然后获得额外回合', tags: ['召唤', '自获回合', '爱诗受益', '终结技', '怒气终结技', '自疗'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7375）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_gongwu');
            lib.bts.api.loseAngry(player, 5); // 源 L7355：LoseAngry(player, 5)
            // 源 L7356：AddBless(player, "@bless_zhigaozhizi", 3)
            await lib.bts.api.addBless(player, 'zhigaozhizi', 3, player);
            if (lib.bts.api.getPet(player, 'yijiang')) {
                // 源 L7357-7359（GetPetLostHp L884-888）：已召唤衣匠 → 回复「忆灵上限−当前忆灵生命」
                //（D-008：统一生命池）。
                const lost = lib.bts.api.getPetLostHp(player, 'yijiang');
                if (lost) await player.recover(player, lost);
            } else {
                // 源 L7360：AddPet(player, "yijiang") —— 召唤衣匠
                await lib.bts.api.addPet(player, 'yijiang');
            }
            // 源 L7362：addPlayerMark(player, "extra_turn") —— 额外回合
            lib.bts.api.extraTurn(player, 'bts_extra_turn');
            // 源 L7363-7365：Global_PlayPhaseTerminated（结束本出牌阶段），GetXiLian(爱诗) 时不结束
            //（D-026：按拥有 bts_sk_aishi 判定）
            if (!player.hasSkill('bts_sk_aishi'))
                lib.bts.api.endPlayPhase(player);
        },
        ai: {
            // AI 口径：怒气≥5 发动；收益=3 层至高之姿（【杀】视为【决斗】、电伤补层）+额外回合
            //（本出牌阶段被结束由额外回合补偿；爱诗在队时不结束），首召衣匠另得合体+3体力/上限、
            // 重复召唤回补忆灵已损体力（源 animal.lua L7351-7377）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_gongwu'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // filter 同门：怒气不足不可用
                let value = 7; // 基础：3 层至高之姿 + 额外回合
                if (!lib.bts.api.getPet(player, 'yijiang')) value += 1; // 首召：合体 +3体力/+3上限并得刺纹/飞驰
                else if (lib.bts.api.getPetLostHp(player, 'yijiang')) value += 1; // 重复召唤回补忆灵已损体力
                if (player.countCards('h', (card) => get.name(card) === 'sha')) value += 1; // 有【杀】供至高之姿转化
                if (lib.bts.api.getBless(player, 'zhigaozhizi')) value -= 1; // 已有层数：刷新而非首入，价值略降
                return Math.min(9, value);
            },
            result: {
                // 供跨技能估值：3 层至高之姿 + 额外回合；首召衣匠合体另计
                player: (player) =>
                    2 + (lib.bts.api.getPet(player, 'yijiang') ? 0 : 1),
            },
        },
    },

    // ── 锁定技·金玫（源 st_jinmei = TriggerSkill Compulsory Damage，L7379-7390）──
    // 你对电或麻痹角色造成伤害后，其弃置一张手牌。
    bts_sk_jinmeiag: {
        bts_profile: [
            {
                timing: '造成伤害后', condition: '目标有手牌且有电或麻痹', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '强制其弃一张手牌', tags: ['需要麻痹', '破坏手牌', '回合外清手'],
            },
        ],
        trigger: { source: 'damageEnd' },
        forced: true,
        filter(event, player) {
            // 源 V2.7 L8412：检查目标的电属性和麻痹。
            return (
                event.player?.countCards('h') &&
                (lib.bts.api.getAbnor(event.player, 'numb') ||
                    lib.bts.api.getNature(null, event.player) === 'elec')
            );
        },
        async content(event, trigger, player) {
            // 源 L7387：askForDiscard(damage.to, 1, 1) —— 目标弃置一张手牌（trigger=damageEnd 事件）
            await lib.bts.api.chooseHandDiscard(trigger.player, '金玫');
        },
    },

    // ── 触发技·名讳（源 st_minghui = TriggerSkill EventPhaseStart NotActive，L7392-7407）──
    // 回合结束后，可弃置一张【杀】：衣匠已存在则回复1点体力；否则召唤衣匠并执行额外回合。
    bts_sk_minghui: {
        bts_profile: [
            {
                timing: '回合结束后', condition: '弃杀，衣匠在场时改为回复', cost: '弃杀',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '否则召唤并获额外回合', tags: ['弃杀', '召唤', '自获回合'],
            },
        ],
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        trigger: { player: 'phaseEnd' },
        filter(event, player) {
            // 源 L7396-7400：回合结束（NotActive）且手牌有【杀】可弃；
            // 源 L7397：衣匠存在时仅受伤（isWounded）才提供恢复分支，满血不发起
            if (!player.isAlive()) return false;
            const hasPet = lib.bts.api.getPet(player, 'yijiang');
            return (
                player.getCards('h').some((card) => lib.bts.api.canDiscardSha(card, player)) &&
                (!hasPet || player.isDamaged())
            );
        },
        async cost(event, trigger, player) {
            // 源 L7397/7400：askForCard(player, "Slash") —— 仅选择弃【杀】，弃牌移入 content 结算
            const hasPet = lib.bts.api.getPet(player, 'yijiang');
            event.result = await player
                .chooseCard(
                    'h',
                    (card) => lib.bts.api.canDiscardSha(card, player),
                    hasPet
                        ? '名讳：是否弃置一张【杀】回复1点体力？'
                        : '名讳：是否弃置一张【杀】召唤衣匠并执行额外回合？',
                )
                .set(
                    'ai',
                    // AI 口径：无衣匠=召唤+额外回合（高收益）；有衣匠=回复1点（对齐风堇虹光 6 分口径）。
                    // 引擎取消阈值：分值 ≤0 即不发动（ai/basic.js chooseCard）（源 L7392-7407）
                    (card) => (hasPet ? 6 : 9) - get.value(card),
                )
                .forResult();
        },
        async content(event, trigger, player) {
            if (event.cards) await player.discard(event.cards); // cost 所选弃牌
            const hasPet = lib.bts.api.getPet(player, 'yijiang');
            if (hasPet) {
                // 源 L7398-7399：回复1点体力
                await player.recover(player);
            } else {
                // 源 L7402-7403：召唤衣匠并执行额外回合
                await lib.bts.api.addPet(player, 'yijiang');
                lib.bts.api.extraTurn(player, 'bts_extra_turn');
            }
        },
        ai: {
            // 供跨技能估值：无衣匠=召唤衣匠+额外回合；有衣匠=回复1点体力
            result: {
                player: (player) =>
                    lib.bts.api.getPet(player, 'yijiang') ? 1 : 2,
            },
        },
    },

    // ── 锁定技·匠躯（源 st_jiangqu = TriggerSkill Compulsory Damaged）──
    // 你受到伤害后，弃置所有手牌（源已更新为 throwAllHandCards）。
    bts_sk_jiangqu: {
        bts_acquire: '与衣匠合体',
        bts_profile: [
            {
                timing: '衣匠受伤后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '弃置全部手牌', tags: ['自清手牌', '回合外清手'],
            },
        ],
        trigger: { player: 'damageEnd' },
        forced: true,
        filter(event, player) {
            return player.countCards('h') > 0;
        },
        async content(event, trigger, player) {
            // 源（现行）throwAllHandCards = 弃置所有手牌
            await player.discard(player.getCards('h'));
        },
    },

    // ── 锁定技·飞驰（源 st_feichi = TriggerSkill Compulsory EventPhaseEnd Play，L7423-7437）──
    // 出牌阶段结束时，若你造成过伤害，令所有伤害关联角色获得虚数属性。
    bts_sk_feichi: {
        bts_acquire: '与衣匠合体',
        bts_profile: [
            {
                timing: '衣匠出牌阶段结束', condition: '造成过伤害', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '令关联角色附加虚数', tags: ['附元素'],
            },
        ],
        trigger: { player: 'phaseUseEnd' },
        forced: true,
        filter(event, player) {
            // 源 L7428：出牌阶段且伤害标记 > 0（本回合造成过伤害）
            return player.getHistory('sourceDamage').length > 0;
        },
        async content(event, trigger, player) {
            // 源 L7429-7434：令最近伤害关联角色获得虚数属性；取 sourceDamage 历史末条受害者
            //（不依赖自维护标记）。
            const history = player.getHistory('sourceDamage');
            const target = history[history.length - 1]?.player;
            if (target?.isAlive())
                await lib.bts.api.addNature(target, 'light');
        },
    },

    // ── 锁定技·刺纹（源 st_ciwen = TriggerSkill Compulsory TargetSpecified，L7439-7452）──
    // 你使用【决斗】指定目标后，对其造成1点虚数伤害。
    bts_sk_ciwen: {
        bts_acquire: '与衣匠合体',
        bts_profile: [
            {
                timing: '衣匠用决斗指定目标后', condition: '锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '对其造成虚数伤害', tags: ['直接伤害'],
            },
        ],
        bts_nature_player: true,
        trigger: { player: 'useCardToPlayered' },
        forced: true,
        filter(event) {
            // 源 L7445：使用【决斗】指定目标
            return event.card?.name === 'juedou' && !!event.target;
        },
        async content(event, trigger, player) {
            // 源 L7448：reason 含 "_light" 的伤害（trigger=useCardToPlayered 事件）
            const damage = trigger.target.damage(player, 1, 'nocard');
            damage.reason = 'bts_sk_ciwen_light';
            lib.bts.api.setDamageNature(damage, 'light');
            await damage;
        },
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_agelaiya_skin1': '皮肤1',
    'bts_ch_agelaiya_skin2': '皮肤2',
    'bts_ch_agelaiya_skin3': '皮肤3',
    'bts_ch_agelaiya_skin4': '皮肤4',
    'bts_ch_agelaiya_skin5': '皮肤5',
    bts_ch_agelaiya: '阿格莱雅',
    bts_ch_yijiang: '衣匠',
    bts_ch_agelaiya_and_yijiang: '阿格莱雅&衣匠',
    bts_pet_yijiang: '衣匠',
    bts_pet_yijiang_info: `来源：${get.poptip('bts_sk_gongwu')}、${get.poptip('bts_sk_minghui')}召唤；忆灵体力：本体受伤等量扣减、回复等量回补（封顶忆灵上限），归零后离场并+1${get.poptip('bts_glossary_nuqi_faq')}`,
    bts_sk_gongwu: '共舞吧，命定的衣匠',
    bts_sk_gongwu_ab: '共舞',
    bts_sk_gongwu_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，附加3层至高之姿${get.poptip('bts_glossary_bless_faq')}并召唤${get.poptip('bts_ch_yijiang')}；`
        + `若${get.poptip('bts_ch_yijiang')}已存在，改为回复体力。然后执行一个额外回合。`,
    bts_sk_jinmeiag: '金玫',
    bts_sk_jinmeiag_info: `锁定技，当你对${get.poptip('bts_glossary_nature_elec_faq')}或处于${get.poptip('bts_glossary_mabi_faq')}的角色造成伤害后，若其有手牌，其弃置一张手牌。`,
    bts_sk_minghui: '名讳',
    bts_sk_minghui_info: `回合结束后，你可以弃置一张【杀】：若${get.poptip('bts_ch_yijiang')}已存在，你回复1点体力；否则召唤${get.poptip('bts_ch_yijiang')}并执行一个额外回合。`,
    bts_sk_jiangqu: '匠躯',
    bts_sk_jiangqu_info: '锁定技，受到伤害后，弃置所有手牌。',
    bts_sk_feichi: '飞驰',
    bts_sk_feichi_info: `锁定技，出牌阶段结束时，若你造成过伤害，令最近伤害关联角色获得${get.poptip('bts_glossary_nature_light_faq')}。`,
    bts_sk_ciwen: '刺纹',
    bts_sk_ciwen_info: `锁定技，当你使用【决斗】指定目标后，对其造成1点${get.poptip('bts_glossary_nature_light_dmg_faq')}伤害。`,

    '$bts_sk_gongwu1': "万缕千丝，在我指尖",
    '$bts_sk_gongwu2': "你我的命运，由此交织",
    '$bts_sk_jinmeiag1': "伪饰",
    '$bts_sk_jinmeiag2': "一针见血才好",
    '$bts_sk_minghui1': "沐浴黄金",
    '$bts_sk_minghui2': "予你盛装",
    '$bts_sk_ciwen1': "生命啊，脆若游丝",
    '$bts_sk_feichi1': "裁断之时",
    '$bts_sk_jiangqu1': "静息宁神，启示便会显现",
    '$bts_sk_ciwen2': "谎言啊，纤毫毕现",
    '$bts_sk_feichi2': "与我共舞",
    '$bts_sk_jiangqu2': "阻碍重重",
    '~bts_ch_agelaiya': "作茧…自缚……",
    '~bts_ch_yijiang': "作茧…自缚……",
    bts_bless_zhigaozhizi: '至高之姿祝福',
    bts_bless_zhigaozhizi_info: `来源：${get.poptip('bts_glossary_bless_gongwu_faq')}赋予；杀当决斗、造成电伤害后+1层；回合结束自然减少1层`,

    '~bts_ch_agelaiya_and_yijiang': "作茧…自缚……",
};

export const simpleTranslate = {
    bts_sk_gongwu_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}，+3层${get.poptip('bts_glossary_bless_zhigaozhizi_faq')}，召唤${get.poptip('bts_ch_yijiang')}（已存在则改为回复体力，回复量等于衣匠已损失的生命值）；随后结束当前出牌阶段（拥有${get.poptip('bts_sk_aishi')}则不结束），并执行一个额外回合`,
    bts_sk_jinmeiag_info: `锁；对${get.poptip('bts_glossary_nature_elec_faq')}或${get.poptip('bts_glossary_mabi_faq')}角色造成伤害后其-1手牌`,
    bts_sk_minghui_info: `回合结束后，若${get.poptip('bts_ch_yijiang')}未存在或你已受伤，可-1杀：有${get.poptip('bts_ch_yijiang')}则+1体力，否则召唤${get.poptip('bts_ch_yijiang')}并执行额外回合`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const marks = {
    bts_pet_yijiang: {
        // 忆灵体力（lib.bts.api 忆灵系统，markKind:'pet' 使体力可见）
        markKind: 'pet',
    },
};

export const buffSkills = {
    bts_bless_zhigaozhizi: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_zhigaozhizi_faq',
        trigger: { source: 'damageEnd', player: 'useCard' },
        forced: true,
        silent: true,
        filter(event, player, triggername) {
            if (triggername === 'useCard') {
                const card = event.card;
                return (
                    event.player === player &&
                    !!card &&
                    card.name === 'sha' &&
                    lib.bts.api.getBless(player, 'zhigaozhizi')
                );
            }
            return (
                event.source === player &&
                event.num > 0 &&
                lib.bts.api.getNature(event) === 'elec'
            );
        },
        async content(event, trigger, player) {
            if (event.triggername === 'useCard') {
                lib.bts.api.convertToDuel(trigger, player, '至高之姿祝福');
                return;
            }
            await lib.bts.api.addBless(player, 'zhigaozhizi', 1, player);
        },
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_zhigaozhizi_faq',
        name: '至高之姿祝福',
        info: `你的【杀】视为【决斗】；当你造成电属性伤害后，附加1层此${get.poptip('bts_glossary_bless_faq')}。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
];
