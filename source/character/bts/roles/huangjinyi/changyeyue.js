// 长夜月（源 animal.lua L8845-8960）—— 长夜忆灵组合模板。
// 技能：无眠（终结技·至暗之谜+召唤长夜）、同行（扣血得忆质+致命）、昼离（结束阶段失体召唤长夜）、
//       长夜：漆黑（自己回合内失去体力后回复）、雨露（忆质≥8霜伤收束）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '冰·记忆·隐秘的陌客'; // 属性·命途
export const intro =
    `${B('长夜月')}　擅长挨打后反击。结束阶段可用一点体力召唤${get.poptip('bts_ch_changye')}。${get.poptip('bts_sk_wumian')}给的${get.poptip('bts_glossary_bless_zhianzhimi_faq')}能让一次扣血攒七枚${get.poptip('bts_glossary_yizhi_faq')}，攒到八枚，${get.poptip('bts_sk_yulu')}会移走${get.poptip('bts_ch_changye')}并打出霜伤。` +
    `<br><b>主公</b>　先用${get.poptip('bts_sk_wumian')}再接伤害，少花自己的体力。` +
    `<br><b>忠臣</b>　攒好忆质，让攻击你的反贼承受雨露的霜伤。` +
    `<br><b>反贼</b>　盯着主公打，别让反击落到无关的人身上。` +
    `<br><b>内奸</b>　${get.poptip('bts_ch_changye')}在场时，自己回合内失去体力后能回复1点，受到伤害不会触发。` +
    `<br><b>克制</b>　先拆她的进攻牌，${get.poptip('bts_glossary_bless_zhianzhimi_faq')}在身时别轻易打出第一点伤害。`;

export const character = {
    bts_ch_changyeyue: {
        sex: 'female',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_wumian', 'bts_sk_tongxing', 'bts_sk_zhouli'],
    },
};

export const transformCharacter = {
    // 长夜（源 changye，L8907 起）：长夜月的忆灵，1体力。
    bts_ch_changye: {
        isUnseen: true,
        sex: 'female',
        group: 'huangjinyi',
        hp: 1,
        skills: ['bts_sk_qihei', 'bts_sk_yulu'],
    },
    // 组合形态（源 changyeyue_and_changye，L8954-8960）：5体力，技能并集。
    bts_ch_changyeyue_and_changye: {
        isUnseen: true,
        sex: 'female',
        group: 'huangjinyi',
        hp: 5,
        skills: [
            'bts_sk_wumian',
            'bts_sk_tongxing',
            'bts_sk_zhouli',
            'bts_sk_qihei',
            'bts_sk_yulu',
        ],
    },
};

// 替代形态注册：长夜月召唤长夜进入组合形态的 substitute 登记。
export const characterSubstitute = {
    bts_ch_changyeyue: [['bts_ch_changyeyue_and_changye', []]],
};

export const skill = {
    // ── 终结技·无眠（源 st_wumian = SkillCard + ZeroCardViewAsSkill，L8846-8868）──
    // 出牌阶段，失5怒气，附加2层至暗之谜祝福（星启改为4层），并召唤长夜。
    bts_sk_wumian: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '召唤长夜并附加祝福', tags: ['召唤', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L8866）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_wumian');
            lib.bts.api.loseAngry(player, 5); // 源 L8850：LoseAngry(player, 5)
            // 源 L8851-8855：AddBless(@bless_zhianzhimi, n)，星启时 n=4 否则 n=2
            await lib.bts.api.addBless(
                player,
                'zhianzhimi',
                lib.bts.api.god(player) ? 4 : 2,
                player,
            );
            // 源 L8856：AddPet(player, "changye")
            await lib.bts.api.addPet(player, 'changye');
        },
        ai: {
            // AI 口径：怒气≥5 发动；收益=至暗之谜（扣血获忆质×7；星启 2层→4层）+召唤长夜
            // 首召增加体力上限和体力并获得漆黑与雨露。
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_wumian'))
                    return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // filter 同门：怒气不足不可用
                let value = 7; // 基础：至暗之谜 + 长夜召唤
                if (!lib.bts.api.getPet(player, 'changye')) value += 1; // 首召：+1体力上限/体力并得漆黑、雨露
                if (lib.bts.api.god(player)) value += 1; // 星启：至暗之谜 2层→4层（×7忆质窗口翻倍）
                if (lib.bts.api.getBless(player, 'zhianzhimi')) value -= 1; // 已有层数：刷新延长而非首入
                return Math.min(9, value);
            },
            result: {
                // 供跨技能估值：至暗之谜（星启4层）+长夜召唤
                player: (player) => (lib.bts.api.god(player) ? 3 : 2),
            },
        },
    },

    // ── 锁定技·同行（源 st_tongxing = TriggerSkill Compulsory HpChanged，L9228-9246）──
    // 扣减体力后，获得1枚忆质；若拥有至暗之谜祝福，改为7枚。然后若没有致命祝福，附加1层。
    bts_sk_tongxing: {
        bts_profile: [
            {
                timing: '扣减体力后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '积累标记并按条件获得致命', tags: ['自身扣血'],
            },
        ],
        trigger: { player: ['damageEnd', 'loseHpEnd'] },
        forced: true,
        filter(event) {
            // 源 L9233：扣减量>0
            return lib.bts.api.getLostHp(event) > 0;
        },
        async content(event, trigger, player) {
            // 源 L9236-9240：n=1（有至暗之谜 ×7）gainMark。历史锚点 C-03：倍率 ×7；基数沿用
            // lostHp 失血量（既有取舍，仅倍率对齐）。
            const amount =
                lib.bts.api.getLostHp(trigger) *
                (lib.bts.api.getBless(player, 'zhianzhimi') ? 7 : 1);
            lib.bts.api.addMark(player, 'bts_mk_yizhi', amount);
            // 源 L8885-8887：无致命祝福则附加1层
            if (!lib.bts.api.getBless(player, 'fatal'))
                await lib.bts.api.addBless(player, 'fatal', 1, player);
        },
    },

    // ── 触发技·昼离（源 st_zhouli = TriggerSkill EventPhaseStart Finish，L8892-8905）──
    // 结束阶段开始时，可失去1点体力，召唤长夜。
    bts_sk_zhouli: {
        bts_profile: [
            {
                timing: '结束阶段', condition: '支付一点体力', cost: '失去体力',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '召唤长夜', tags: ['主动失血', '召唤', '爱诗受益'],
            },
        ],
        bts_nature_player: true,
        // 召唤忆灵的技能均为 unique:true（实现约定：防被复制或随技能检索异常）
        unique: true,
        trigger: { player: 'phaseJieshuBegin' },
        filter(event, player) {
            // 源 L8896：结束阶段且未召唤长夜（无名杀在 filter 排除已召唤）
            return !lib.bts.api.getPet(player, 'changye');
        },
        async cost(event, trigger, player) {
            // 源 L8896-8898：askForSkillInvoke 确认（仅选择），失体移入 content 结算
            const result = await player
                .chooseBool('昼离：是否失去1点体力并召唤长夜？')
                .set(
                    'ai',
                    // AI 口径：体力>1 才发动——失体后靠合体回复1（净 hp 不变、上限+1），
                    // hp=1 时会先濒死；有至暗之谜时另得 7 忆质（同行）（源 L8892-8905）
                    () => player.hp > 1,
                )
                .forResult();
            event.result = { bool: result.bool };
        },
        async content(event, trigger, player) {
            await player.loseHp(); // 源 L8898：room:loseHp(player)
            // 源 L8899：AddPet(player, "changye")
            await lib.bts.api.addPet(player, 'changye');
            // 源 L8900-8902：源为 GetXiLian 时额外 +1 忆质（D-026：按拥有 bts_sk_aishi 判定）
            if (player.hasSkill('bts_sk_aishi')) lib.bts.api.addMark(player, 'bts_mk_yizhi', 1);
        },
        ai: { result: { player: 1 } },
    },

    // 漆黑（源 V2.7 L10038–10050）：仅监听失去体力，伤害扣血不触发。
    bts_sk_qihei: {
        bts_acquire: '长夜在场',
        bts_profile: [
            {
                timing: '自己回合内失去体力后', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '回复体力', tags: ['自疗'],
            },
        ],
        charlotte: true,
        trigger: { player: 'loseHpEnd' },
        // 先于忆灵生命池扣减结算，否则长夜归零换回本体时会先失去漆黑。
        firstDo: true,
        forced: true,
        filter(event, player) {
            return _status.currentPhase === player && event.num > 0;
        },
        async content(event, trigger, player) {
            await player.recover(player);
        },
    },

    // ── 锁定技·雨露（源 st_yulu，L8916-8933）──
    // 忆质≥8 时移除全部忆质与长夜，对上个伤害你者造成 1 点霜伤害。源在 MarkChanged（累计>7）
    // 触发、无需实际扣血——引擎差异（有意简化）：以 addMark 事件承接。
    bts_sk_yulu: {
        bts_acquire: '长夜在场',
        bts_profile: [
            {
                timing: '长夜在场时', condition: '忆质增加后达到八枚且上次伤害来源仍存活，锁定', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '移除长夜及标记，伤害关联角色', tags: ['直接伤害', '反伤关联角色'],
            },
        ],
        trigger: { player: 'addMark' },
        forced: true,
        filter(event, player) {
            // 源 L8936：LastDamagedLink>0（只记最近伤害者，L1275-1283）须存活
            const last = lib.bts.api.lastDamageSource(player);
            return (
                event.markName === 'bts_mk_yizhi' &&
                player.countMark('bts_mk_yizhi') >= 8 &&
                !!last?.isAlive()
            );
        },
        async content(event, trigger, player) {
            // 源 L8923-8929：对上个伤害你且存活者造成霜属性伤害（LastDamagedLink 只记最近）。
            const target = lib.bts.api.lastDamageSource(player);
            // 源 L8925-8928：移除全部忆质与长夜
            lib.bts.api.removeMark(player, 'bts_mk_yizhi', player.countMark('bts_mk_yizhi'));
            await lib.bts.api.removePet(player, 'changye');
            if (target?.isAlive()) {
                const damage = target.damage(player, 1, 'nocard');
                damage.reason = 'bts_sk_yulu_frost';
                lib.bts.api.setDamageNature(damage, 'frost');
                await damage;
            }
        },
    },
};

export const marks = {
    bts_mk_yizhi: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_yizhi_faq',
    },
    bts_pet_changye: {
        // 忆灵体力（lib.bts.api 忆灵系统，markKind:'pet' 使体力可见）
        markKind: 'pet',
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_changyeyue_skin1': '皮肤1',
    'bts_ch_changyeyue_skin10': '皮肤10',
    'bts_ch_changyeyue_skin11': '皮肤11',
    'bts_ch_changyeyue_skin12': '皮肤12',
    'bts_ch_changyeyue_skin2': '皮肤2',
    'bts_ch_changyeyue_skin3': '皮肤3',
    'bts_ch_changyeyue_skin4': '皮肤4',
    'bts_ch_changyeyue_skin5': '皮肤5',
    'bts_ch_changyeyue_skin6': '皮肤6',
    'bts_ch_changyeyue_skin7': '皮肤7',
    'bts_ch_changyeyue_skin8': '皮肤8',
    'bts_ch_changyeyue_skin9': '皮肤9',
    bts_ch_changyeyue: '长夜月',
    bts_ch_changye: '长夜',
    bts_ch_changyeyue_and_changye: '长夜月&长夜',
    bts_sk_wumian: '晚安，全世界无眠',
    bts_sk_wumian_ab: '无眠',
    bts_sk_wumian_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，附加2层${get.poptip('bts_glossary_bless_zhianzhimi_faq')}（若你为${get.poptip('bts_glossary_xingqi_faq')}则改为4层），`
        + `并召唤${get.poptip('bts_ch_changye')}。`,
    bts_sk_tongxing: '同行',
    bts_sk_tongxing_info: `锁定技，扣减体力后，你获得与扣减量等量的${get.poptip('bts_glossary_yizhi_faq')}；若你拥有${get.poptip('bts_glossary_bless_zhianzhimi_faq')}，`
        + `改为获得7倍。然后若没有${get.poptip('bts_glossary_bless_fatal_faq')}，附加1层${get.poptip('bts_glossary_bless_fatal_faq')}。`,
    bts_sk_zhouli: '昼离',
    bts_sk_zhouli_info: `结束阶段开始时，若${get.poptip('bts_ch_changye')}未在场，你可以失去1点体力，召唤${get.poptip('bts_ch_changye')}。若如此做且你拥有${get.poptip('bts_sk_aishi')}，你获得1枚${get.poptip('bts_glossary_yizhi_faq')}。`,
    bts_sk_qihei: '漆黑',
    bts_sk_qihei_info: '锁定技，当你于自己的回合内失去体力后，你回复1点体力。',
    bts_sk_yulu: '雨露',
    bts_sk_yulu_info: `锁定技，${get.poptip('bts_glossary_yizhi_faq')}增加后，若其不少于8枚且上次对你造成伤害的角色仍存活，移除全部${get.poptip('bts_glossary_yizhi_faq')}与${get.poptip('bts_ch_changye')}，`
        + `对该角色造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害。`,
    bts_bless_zhianzhimi: '至暗之谜祝福',
    bts_mk_yizhi: '忆质',
    bts_pet_changye: '长夜',
    bts_pet_changye_info: `来源：${get.poptip('bts_sk_wumian')}、${get.poptip('bts_sk_zhouli')}召唤；忆灵体力：本体受伤等量扣减、回复等量回补（封顶忆灵上限），归零后离场`,

    '$bts_sk_wumian1': "别担心，闭上双眼……",
    '$bts_sk_wumian2': "夜色将要落幕…嘘，晚安",
    '$bts_sk_tongxing1': "乖一点~",
    '$bts_sk_tongxing2': "好好记着",
    '$bts_sk_zhouli1': "好好招待大家~",
    '$bts_sk_zhouli2': "听话，该登场了~",
    '$bts_sk_yulu1': "天亮了，该醒啦~",
    '$bts_sk_yulu2': "诸位，后会有期~",
    '~bts_ch_changye': "没能…保护好……",
    '~bts_ch_changyeyue': "没能…保护好……",
    // ×6→×7 对齐源 L14486（历史锚点 C-03）。
    bts_bless_zhianzhimi_info: `来源：${get.poptip('bts_sk_wumian')}赋予；扣血获${get.poptip('bts_glossary_yizhi_faq')}×7；回合结束自然减少1层`,

    '~bts_ch_changyeyue_and_changye': "没能…保护好……",

    '$bts_sk_qihei1': "也算一段不错的回忆",
};

export const simpleTranslate = {
    bts_sk_wumian_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}，附加2层${get.poptip('bts_glossary_bless_zhianzhimi_faq')}（若为${get.poptip('bts_glossary_xingqi_faq')}则改为4层），并召唤${get.poptip('bts_ch_changye')}`,
    bts_sk_tongxing_info: `锁；-体力后+等量${get.poptip('bts_glossary_yizhi_faq')}（若你拥有${get.poptip('bts_glossary_bless_zhianzhimi_faq')}则改为7倍），然后确保拥有${get.poptip('bts_glossary_bless_fatal_faq')}`,
    bts_sk_zhouli_info: `结束阶段开始时，若${get.poptip('bts_ch_changye')}未在场，可-1体力召唤${get.poptip('bts_ch_changye')}（若你拥有${get.poptip('bts_sk_aishi')}，再+1枚${get.poptip('bts_glossary_yizhi_faq')}）`,
    bts_sk_qihei_info: '锁；自己回合内失去体力后+1体力',
    bts_sk_yulu_info: `锁；${get.poptip('bts_glossary_yizhi_faq')}不少于8枚时，若最近有角色对你造成过伤害且其仍存活，移除全部${get.poptip('bts_glossary_yizhi_faq')}与${get.poptip('bts_ch_changye')}，并对该角色造成1点${get.poptip('bts_glossary_nature_frost_dmg_faq')}伤害`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const buffSkills = {
    bts_bless_zhianzhimi: {
        markKind: 'bless',
        glossaryId: 'bts_glossary_bless_zhianzhimi_faq',
    },
};

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_bless_zhianzhimi_faq',
        name: '至暗之谜祝福',
        // ×6→×7 对齐源 L14486（历史锚点 C-03）。
        info: `你扣减体力获得${get.poptip('bts_glossary_yizhi_faq')}时，获得量×7。你的结束阶段开始时，此${get.poptip('bts_glossary_bless_faq')}减少1层。`,
    },
    {
        id: 'bts_glossary_yizhi_faq',
        name: '|忆质|',
        info: `长夜月专属：${get.poptip('bts_sk_tongxing')}受伤、${get.poptip('bts_sk_zhouli')}召唤各+量；满8由${get.poptip('bts_sk_yulu')}对最近伤害者造成伤害并解${get.poptip('bts_ch_changye')}。`,
    },
];
