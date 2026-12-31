// 万敌（源 animal.lua L7903-8054，V2.2 重做血仇/登神）—— 血仇阈值、登神与濒死回收。
// 技能：诛天（终结技·血仇+回复1点）、无悔（出牌开始失体+血仇+结束出牌）、血仇（扣血积累/登神/反击）、登神（弃手换回复/濒死退出）。
import { lib, game, ui, get, ai, _status, styleText, X, Y, Z, B, O } from '../../shared.js';
export const sort = 'huangjinyi';
export const title = '虚数·毁灭·黄金裔的角斗士'; // 属性·命途
export const intro =
    `${B('万敌')}　靠掉血攒${get.poptip('bts_sk_xuechou')}。${get.poptip('bts_sk_wuhui')}会让你在出牌阶段开始时失去两点体力并结束该阶段。${get.poptip('bts_sk_xuechou')}达到体力上限就能${get.poptip('bts_sk_dengshen')}，之后再攒满可反击上次打伤你的人。` +
    `<br><b>主公</b>　算好下一次${get.poptip('bts_sk_wuhui')}前能不能活下来，手里留【桃】。` +
    `<br><b>忠臣</b>　替主公分担火力，别指望主动出牌救场。` +
    `<br><b>反贼</b>　让同伴先压主公血量，你的反击未必打得到他。` +
    `<br><b>内奸</b>　${get.poptip('bts_sk_dengshen')}后手牌能换回复，进单挑前别耗空。` +
    `<br><b>克制</b>　避开零碎伤害，算好他还差几枚${get.poptip('bts_sk_xuechou')}，别帮他提前${get.poptip('bts_sk_dengshen')}。`;

export const character = {
    bts_ch_wandi: {
        sex: 'male',
        group: 'huangjinyi',
        hp: 4,
        skills: ['bts_sk_zhutian', 'bts_sk_wuhui', 'bts_sk_xuechou'],
    },
};

export const skill = {
    // ── 终结技·诛天（源 max_zhutian = SkillCard + ZeroCardViewAsSkill，L7904-7925）──
    // 出牌阶段，失5怒气获得2枚血仇；若受伤回复1点体力（源 RecoverStruct 默认 1，V2.2 描述同步）。
    bts_sk_zhutian: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '5怒', cost: '5怒',
                target: '自身', choice: '可选', duration: '按效果结算',
                effect: '获两枚血仇并回复体力', tags: ['自疗', '爱诗受益', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // 源 enabled_at_play（L7921）：怒气≥5
            return lib.bts.api.getAngry(player, 5);
        },
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_zhutian');
            lib.bts.api.loseAngry(player, 5); // 源 L7908：LoseAngry(player, 5)
            lib.bts.api.addMark(player, 'bts_mk_xuechou', 2); // 源 L7909：addPlayerMark(@st_xuechou, 2)
            // 源 L7910-7912：受伤回复1点（RecoverStruct 默认 1；V2.0 描述与代码不符，V2.2 已修正）。
            if (player.hp < player.maxHp) await player.recover(player, 1);
        },
        ai: {
            // AI 口径：5怒气换2枚血仇（受伤时回复1）；血仇将触体力上限阈值时更积极——未登神即
            // 登神（上限祝福/回满/额外回合），已登神即反击1点（爱诗『纷争』再取回血仇，可循环）
            //（源 max_zhutian StarRail-ai.lua L3913 估值9；阈值源 st_xuechou L7946-7988）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_zhutian')) return -1;
                if (!lib.bts.api.getAngry(player, 5)) return -1; // filter 同门（含怒气豁免）
                let value = 6; // 基础：2枚血仇层数
                if (player.hp < player.maxHp) value += 1; // 回复1可兑现
                if (player.maxHp - player.countMark('bts_mk_xuechou') <= 2)
                    value += 2; // 本次即触阈值（未登神→登神；已登神→反击）
                if (
                    player.hasSkill('bts_sk_dengshen') &&
                    player.hasSkill('bts_sk_aishi')
                )
                    value += 1; // 『纷争』诗：反击后取回血仇，压线可循环
                return Math.min(9, value);
            },
            result: {
                // 施动方：2枚血仇＋（受伤时）回复1
                player: (player) =>
                    2 + (player.hp < player.maxHp ? 1 : 0),
            },
        },
    },

    // ── 锁定技·无悔（源 st_wuhui = TriggerSkill Compulsory EventPhaseStart Play，L7926-7940）──
    // 出牌阶段开始时失去2点体力、获得1枚血仇（V2.2 重做：原「+体力上限祝福+跳弃牌」删去）。
    bts_sk_wuhui: {
        bts_profile: [
            {
                timing: '出牌阶段开始', condition: '锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '失去两点体力、获得一枚血仇并结束该阶段', tags: ['烧血', '积累血仇', '结束出牌'],
            },
        ],
        trigger: { player: 'phaseUseBegin' },
        forced: true,
        async content(event, trigger, player) {
            // 源 L7933：room:loseHp(player, 2)
            await player.loseHp(2);
            // 源 L7934：player:gainMark("@st_xuechou")
            lib.bts.api.addMark(player, 'bts_mk_xuechou', 1);
            // 源 L7936 return true → 立即终止出牌阶段。trigger 即 phaseUse 事件本身（Begin 派生点，
            // 见核实 F-07）；勿用 getParent（排除自身、恒返回 {}，跳过块永不执行）。
            // audit-triggername: skip — trigger 是阶段事件，.name 为基名，不是触发变体判据。
            if (trigger.name === 'phaseUse') {
                trigger.isSkipped = true;
                trigger.finish();
            }
        },
    },

    // ── 锁定技·血仇（源 st_xuechou = TriggerSkill Compulsory HpChanged，L7941-7988）──
    // 扣减体力后获得等量血仇；达体力上限时：未登神 → 附加等量上限祝福、回复等量、获得
    // 登神并于回合结束时额外出回合；已登神 → 对最近伤害来源造成1点暴击伤害。
    bts_sk_xuechou: {
        bts_profile: [
            {
                timing: '受到伤害或失去体力后', condition: '事件数值为正', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '获得等量血仇，达到体力上限时结算', tags: ['自身扣血'],
            },
            {
                timing: '血仇达体力上限', condition: '未登神时消耗血仇，登神后须有伤害来源', cost: '无',
                target: '自身及其他角色', choice: '自动', duration: '按效果结算',
                effect: '前者回复并登神，后者反击，爱诗追加血仇', tags: ['爱诗受益', '登神反击'],
            },
        ],
        trigger: { player: ['damageEnd', 'loseHpEnd'] },
        forced: true,
        filter(event) {
            return event.num > 0; // 源 L7955：x（扣减量）> 0 才积累
        },
        async content(event, trigger, player) {
            // 源 L7956：player:gainMark("@st_xuechou", x)（trigger=伤害/失血事件）
            lib.bts.api.addMark(player, 'bts_mk_xuechou', trigger.num);
            // 源 L7957：血仇 ≥ 体力上限 才结算
            if (player.countMark('bts_mk_xuechou') < player.maxHp) return;
            // 源 L7965/7976：清空血仇
            lib.bts.api.removeMark(player, 'bts_mk_xuechou', player.countMark('bts_mk_xuechou'));
            if (!player.hasSkill('bts_sk_dengshen')) {
                // 源 L7975-7981：未登神 → n 取加祝福前的体力上限；附加 n 层上限祝福、回复 n、
                // 获得登神、额外回合。
                const n = player.maxHp;
                await lib.bts.api.addBless(player, 'maxhp', n, player);
                await player.recover(player, n);
                if (!player.isIn()) return;
                await player.addSkills('bts_sk_dengshen');
                if (player.isIn()) lib.bts.api.extraTurn(player, 'bts_extra_turn');
            } else {
                // 源 L7959-7969：已登神 → 对最近一名伤害来源造成1点 "_critical" 伤害（V2.2 改为
                // 固定 1 点）。源 LastDamagedLink 为单槽（每次伤害先清键再只记最近来源）→ 目标恒为
                // 最近伤害者；以 damage 历史末条有来源事件替代（原实现对全部历史来源各打一次，
                // 目标数错——C-01；参照 ren.js 倏忽同款取末事件 source）。
                const target = lib.bts.api.lastDamageSource(player);
                // isIn()：来源取自历史，需排除已离场者（B23）
                if (target?.isIn()) {
                    const damage = target.damage(player, 1, 'nocard');
                    damage.reason = 'bts_sk_xuechou_bts_reason_critical';
                    await damage;
                    // 源 L7967-7969：拥有爱诗（GetXiLian = hasSkill st_aishi）时，
                    // 登神造成伤害后获得等同体力上限祝福数的血仇标记（『纷争』诗）
                    if (player.hasSkill('bts_sk_aishi'))
                        lib.bts.api.addMark(player, 
                            'bts_mk_xuechou',
                            lib.bts.api.getBless(player, 'maxhp', -1) || 1,
                        );
                }
            }
        },
    },

    // ── 锁定技·登神（源 st_dengshen = TriggerSkill Compulsory MarkChanged/EnterDying，L7989-8054）──
    // 登神期间：怒气≥5 自动触发诛天；获得血仇后弃全部手牌并回复等量体力；濒死时回复1点、
    // 移除全部上限祝福、退出登神。
    bts_sk_dengshen: {
        bts_acquire: '血仇触发登神后',
        bts_profile: [
            {
                timing: '登神期间', condition: '回怒、获血仇或濒死时锁定', cost: '无',
                target: '自身', choice: '自动', duration: '按效果结算',
                effect: '自动发动终结技、弃光手牌回血或解除登神', tags: ['自清手牌', '需要回怒', '回合外清手', '濒死自救'],
            },
        ],
        charlotte: true,
        trigger: { player: ['dying', 'addMark', 'removeMark'] },
        forced: true,
        filter(event, player, triggername) {
            if (triggername === 'dying') return true;
            return ['bts_mk_xuechou', 'bts_mk_angry'].includes(event.markName);
        },
        async content(event, trigger, player) {
            if (event.triggername === 'dying') {
                // 源 L8036-8048：回复1点、移除全部上限祝福、退出登神。对致死父事件设 nodying 阻断濒死
                //（busi 范式：不 cancel 濒死事件，否则结算不完、_status.dying 不清；hp>0 后 step2 收尾）。
                const evt = trigger.getParent();
                if (evt && (evt.name === 'damage' || evt.name === 'loseHp')) evt.nodying = true;
                await player.recover(player, 1);
                await lib.bts.api.removeBless(player, 'maxhp', -1, player);
                await player.removeSkills('bts_sk_dengshen');
                return;
            }
            if (trigger.markName === 'bts_mk_angry') {
                // 源 L7997-8011：登神期间怒气≥5 → 自动触发诛天（失5怒气+2血仇+回复1点）
                if (player.countMark('bts_mk_angry') >= 5) {
                    lib.bts.api.loseAngry(player, 5);
                    lib.bts.api.addMark(player, 'bts_mk_xuechou', 2);
                    if (player.hp < player.maxHp) await player.recover(player, 1);
                }
                return;
            }
            // trigger.markName === 'bts_mk_xuechou'：弃全部手牌并回复等量体力（源 L8012-8015）
            const hands = player.getCards('h');
            const n = hands.length;
            if (n) {
                await player.discard(hands);
                await player.recover(player, n);
            }
        },
    },
};

export const marks = {
    bts_mk_xuechou: {
        markKind: 'mark',
        glossaryId: 'bts_glossary_xuechou_faq',
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_wandi_skin1': '皮肤1',
    'bts_ch_wandi_skin2': '皮肤2',
    'bts_ch_wandi_skin3': '皮肤3',
    'bts_ch_wandi_skin4': '皮肤4',
    'bts_ch_wandi_skin5': '皮肤5',
    'bts_ch_wandi_skin6': '皮肤6',
    'bts_ch_wandi_skin7': '皮肤7',
    bts_ch_wandi: '万敌',
    bts_sk_zhutian: '诛天焚骨的王座',
    bts_sk_zhutian_ab: '诛天',
    bts_sk_zhutian_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去5点${get.poptip('bts_glossary_nuqi_faq')}，获得2枚${get.poptip('bts_glossary_xuechou_faq')}标记并回复1点体力。`,
    bts_sk_wuhui: '无悔',
    bts_sk_wuhui_info: `锁定技，出牌阶段开始时，你失去2点体力，获得1枚${get.poptip('bts_glossary_xuechou_faq')}标记并结束此阶段。`,
    bts_sk_xuechou: '血仇',
    bts_sk_xuechou_info: `锁定技，扣减体力后获得等量${get.poptip('bts_glossary_xuechou_faq')}；当${get.poptip('bts_glossary_xuechou_faq')}数达到你的体力上限时，`
        + `若你未拥有${get.poptip('bts_sk_dengshen')}，弃全部${get.poptip('bts_glossary_xuechou_faq')}，获得X层${get.poptip('bts_glossary_bless_maxhp_faq')}并回复X点体力（X为你获得祝福前的体力上限），`
        + `获得${get.poptip('bts_sk_dengshen')}并于此回合结束时执行额外回合；若你已拥有${get.poptip('bts_sk_dengshen')}，弃全部${get.poptip('bts_glossary_xuechou_faq')}，`
        + `若上次对你造成伤害的角色仍在场，对其造成1点${get.poptip('bts_glossary_bless_critical_faq')}伤害，若你拥有${get.poptip('bts_sk_aishi')}，`
        + `获得等同${get.poptip('bts_glossary_bless_maxhp_faq')}层数的${get.poptip('bts_glossary_xuechou_faq')}标记（至少1枚）。`,
    bts_sk_dengshen: '登神',
    bts_sk_dengshen_info: `锁定技，${get.poptip('bts_sk_dengshen')}期间：当你的${get.poptip('bts_glossary_xuechou_faq')}标记增加或减少后，你弃置所有手牌并回复等量体力；`
        + `当你的${get.poptip('bts_glossary_nuqi_faq')}标记增加或减少后，若你拥有至少5点${get.poptip('bts_glossary_nuqi_faq')}，你失去5点${get.poptip('bts_glossary_nuqi_faq')}，获得2枚${get.poptip('bts_glossary_xuechou_faq')}标记，若你已受伤则回复1点体力；`
        + `进入濒死状态时，你回复1点体力、移除全部${get.poptip('bts_glossary_bless_maxhp_faq')}并失去此技能。`,

    '$bts_sk_zhutian1': "垂死之魂，直面我！",
    '$bts_sk_zhutian2': "我允许你们…伏首受诛！",
    '$bts_sk_wuhui1': "玉石，俱焚！",
    '$bts_sk_wuhui2': "万劫，不复！",
    '$bts_sk_xuechou1': "赐你天谴！",
    '$bts_sk_xuechou2': "荡平万邦！",
    '$bts_sk_dengshen1': "流淌吧，悬锋之血！",
    '$bts_sk_dengshen2': "怒吼吧，吾即纷争",
    '~bts_ch_wandi': "结…束了…",
    bts_mk_xuechou: '血仇',
    bts_mk_xuechou_info: `来源：${get.poptip('bts_sk_zhutian')}、${get.poptip('bts_glossary_xuechou_faq')}赋予；${get.poptip('bts_sk_dengshen')}：满${get.poptip('bts_glossary_bless_maxhp_faq')}`,
};

export const simpleTranslate = {
    bts_sk_zhutian_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，可-5${get.poptip('bts_glossary_nuqi_faq')}+2${get.poptip('bts_glossary_xuechou_faq')}并+1体力`,
    bts_sk_wuhui_info: `锁；出牌阶段开始时-2体力+1${get.poptip('bts_glossary_xuechou_faq')}并结束出牌阶段`,
    bts_sk_xuechou_info: `锁；扣减体力后+等量${get.poptip('bts_glossary_xuechou_faq')}；血仇数达到你的体力上限时清空血仇：未拥有${get.poptip('bts_sk_dengshen')}则+X层${get.poptip('bts_glossary_bless_maxhp_faq')}并+X体力（X为你加祝福前的体力上限），获得${get.poptip('bts_sk_dengshen')}并于此回合结束时执行额外回合` + `；已拥有${get.poptip('bts_sk_dengshen')}且上个伤害你的角色在场时，对其造成1点${get.poptip('bts_glossary_bless_critical_faq')}伤害，若你拥有${get.poptip('bts_sk_aishi')}再+等同体力上限祝福层数的血仇（至少1枚）`,
    bts_sk_dengshen_info: `锁；${get.poptip('bts_sk_dengshen')}期间：${get.poptip('bts_glossary_xuechou_faq')}标记增加或减少后，弃置所有手牌并+等量体力；${get.poptip('bts_glossary_nuqi_faq')}标记增加或减少后若${get.poptip('bts_glossary_nuqi_faq')}不少于5点，-5${get.poptip('bts_glossary_nuqi_faq')}+2${get.poptip('bts_glossary_xuechou_faq')}（若已受伤+1体力）；进入濒死时+1体力、移除全部${get.poptip('bts_glossary_bless_maxhp_faq')}并失去此技能`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

// ── 角色专属词条（随角色包 gather('glossary') 聚合进 fullTranslate，详见 character/bts/index.js）。
export const glossary = [
    {
        id: 'bts_glossary_xuechou_faq',
        name: '|血仇|',
        info: `万敌专属：${get.poptip('bts_sk_zhutian')}${get.poptip('bts_glossary_ultimate_faq')}、${get.poptip('bts_sk_xuechou')}受伤各+层；标记数达${get.poptip('bts_glossary_bless_maxhp_faq')}后清空：未${get.poptip('bts_sk_dengshen')}则${get.poptip('bts_sk_dengshen')}，已${get.poptip('bts_sk_dengshen')}则对最近伤害者造成伤害。`,
    },
];
