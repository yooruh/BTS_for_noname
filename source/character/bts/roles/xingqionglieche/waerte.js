// 瓦尔特（源 animal.lua L2117-2222）—— 拟洞终结技令目标跳过回合、扭曲强弃牌、断界拼点翻面+累计层数摸牌。
import { lib, game, ui, get, ai, _status, styleText, B, O } from '../../shared.js';import { extensionPath } from '../../../../tool/utils/paths.js';

export const sort = 'xingqionglieche';
export const title = '虚数·虚无·名的传承'; // 属性·命途
export const intro =
    `${B('瓦尔特')}　留一张【杀】和一张大点数牌。${get.poptip('bts_sk_duanjie')}要弃【杀】拼点，没赢的人翻面。四点${get.poptip('bts_glossary_nuqi_faq')}开${get.poptip('bts_sk_nidong')}可以直接让人跳过下回合。接着打伤他，${get.poptip('bts_sk_niuqu')}还能逼他弃手牌。` +
    `<br><b>主公</b>　没大牌时用${get.poptip('bts_sk_nidong')}，别赌掉自己的回合。` +
    `<br><b>忠臣</b>　让紧挨主公的反贼少动一次。` +
    `<br><b>反贼</b>　先停主公一轮，别再把背面朝上的人翻回来。` +
    `<br><b>内奸</b>　趁对方跳回合多打几张伤害牌。` +
    `<br><b>克制</b>　留大点数拼点，或在他出牌前拆光手牌。`;

export const character = {
    bts_ch_waerte: {
        sex: 'male',
        group: 'xingqionglieche',
        hp: 4,
        skills: ['bts_sk_nidong', 'bts_sk_niuqu', 'bts_sk_duanjie'],
    },
};

export const skill = {
    // ── 终结技·拟洞（源 st_nidong = ZeroCardViewAsSkill，L2118-2132）──
    bts_sk_nidong: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '4 怒', cost: '4怒',
                target: '其他角色', choice: '可选', duration: '按效果结算',
                effect: '令另一人跳过下个回合', tags: ['跳过他人回合', '终结技', '怒气终结技'],
            },
        ],
        // 终结技（源终结技 max_*，描述以「终结技」开头；bts_ultimate 标签供技能按 id 识别终结技）
        bts_ultimate: true,
        enable: 'phaseUse',
        filter(event, player) {
            // enabled_at_play：怒气≥4
            return lib.bts.api.getAngry(player, 4);
        },
        filterTarget(event, player, target) {
            return target !== player;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_nidong');
            const target = event.targets[0];
            if (!target) return;
            lib.bts.api.loseAngry(player, 4); // 源 L2122
            lib.bts.api.addMark(target, 'bts_mk_skip_turn', 1); // 源 L2123：跳过下个回合（由 resolver 结算）
            lib.bts.api.addMark(player, 'bts_mk_skill-clear', 1); // 源 gamerule_ex L1016：本回合发动过终结技（st_niuqu 用）
            lib.bts.api.addAngry(player, 1); // 源 L2124
            if (lib.bts.api.god(player)) lib.bts.api.addMark(player, 'bts_mk_skill_moment', 1); // 源 L2126：立即摸牌
        },
        ai: {
            // AI 口径：4 怒→净耗 3（施放回 1 怒，源 L2124）；跳过敌方下个回合≈废其一整轮行动，
            // 对存活强敌收益最大；星启赋予「立即摸牌」为断界资源（源 L2126）。（源 animal.lua L2118-2132）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_nidong'))
                    return -1;
                let val = lib.bts.api.getAngry(player) >= 6 ? 7 : 5;
                if (
                    game.hasPlayer(
                        (t) =>
                            t.isAlive() &&
                            t !== player &&
                            get.attitude(player, t) < 0 &&
                            t.hp > 2,
                    )
                )
                    val += 0.5; // 健康强敌更值得跳回合
                return val;
            },
            threaten: 2,
            result: {
                player: 1,
                // 目标受损：跳过下一回合（≈损失一次完整行动）；濒死目标可能先死，价值略降
                target: (player, target) => (target.hp <= 1 ? -1.5 : -2.5),
            },
        },
    },

    // ── 锁定技·扭曲（源 st_niuqu = TriggerSkill Compulsory，L2133-2151）──
    bts_sk_niuqu: {
        bts_profile: [
            {
                timing: '对他人造成伤害后', condition: '朝向不同或此阶段发动过终结技', cost: '无',
                target: '事件关联角色', choice: '自动', duration: '按效果结算',
                effect: '目标强制弃一张手牌', tags: ['破坏手牌', '需要翻面', '回合外清手'],
            },
        ],
        // 锁定技·扭曲（非终结技：源 st_niuqu 为 CreateTriggerSkill，不作终结技标记）
        trigger: { source: 'damageEnd' }, // 源 events={sgs.Damage}，瓦尔特为伤害来源
        forced: true,
        logTarget: 'player',
        filter(event, player) {
            if (event.player === player) return false; // 仅对其他角色
            if (event.player.countCards('h') === 0) return false; // 目标非空手（源 isKongcheng）
            // 你与其武将牌朝向不同，或你于此阶段内发动过终结技（st_skill-clear）
            return (
                player.isTurnedOver() !== event.player.isTurnedOver() ||
                player.countMark('bts_mk_skill-clear') > 0
            );
        },
        async content(event, trigger, player) {
            await lib.bts.api.chooseHandDiscard(trigger.player, '扭曲'); // 源 askForDiscard(damage.to, 1, 1)
        },
    },

    // ── 断界（源 st_duanjie = ViewAsSkill n=2 + TriggerSkill Pindian/TurnOver，L2152-2217）──
    bts_sk_duanjie: {
        bts_profile: [
            {
                timing: '出牌阶段', condition: '弃杀后另有手牌，对手有手牌', cost: '弃杀并拼点',
                target: '自身及其他角色', choice: '可选', duration: '按效果结算',
                effect: '拼点，没赢的一方翻面，可能包括自己', tags: ['弃杀', '出牌弃杀', '拼点', '翻面'],
            },
        ],
        enable: 'phaseUse',
        filter(event, player) {
            return player.countCards('h') > 1;
        }, // 源 enabled_at_play: 手牌>1
        filterCard(card, player) {
            return get.name(card) === 'sha';
        },
        selectCard: 1,
        position: 'h',
        prompt: '弃置一张【杀】，与一名角色拼点，没赢的角色翻面',
        filterTarget(event, player, target) {
            return target !== player && target.countCards('h') > 0;
        },
        selectTarget: 1,
        async content(event, trigger, player) {
            lib.bts.aiGuard.record(player, 'bts_sk_duanjie');
            const target = event.targets[0];
            if (!target) return;
            // 历史锚点（B-06）：维持引擎拼点仅手牌。源 view_filter（L2246-2254）允许装备区
            // 未装备的牌（如木牛流马内存牌），引擎 chooseToCompare 默认 position="h"（content.js
            // L6502-6503）仅手牌，未移植（成本高、边角）。
            const result = await player.chooseToCompare(target).forResult();
            if (result.cancelled) return;
            // 没赢的角色翻面（源 L2222-2225：from_number<=to_number → from 翻、>= → to 翻；
            // 平局两条件同时成立 → 双方翻。无名杀 chooseToCompare 平局 result.tie=true、bool=false，
            // 故平局须显式双方翻，勿只翻瓦尔特自己）
            if (result.tie) {
                await player.turnOver();
                await target.turnOver();
            } else if (result.bool) {
                await target.turnOver();
            } else {
                await player.turnOver();
            }
            // 有「立即摸牌」则摸1并移除；否则叠1层「断界」层数，翻面时一并摸牌
            if (player.countMark('bts_mk_skill_moment') > 0) {
                lib.bts.api.removeMark(player, 'bts_mk_skill_moment', 1);
                await player.draw(player, 1);
            } else {
                lib.bts.api.addMark(player, 'bts_sk_duanjie', 1);
            }
        },
        group: ['bts_sk_duanjie_ritual'],
        subSkill: {
            ritual: {
                // 源 L2170 为断界结算（翻面后自动摸等同层数的牌，无询问）→ forced。
                audio: 'bts_sk_duanjie',
                trigger: { player: 'turnOverAfter' },
                forced: true,
                filter(event, player) {
                    return player.countMark('bts_sk_duanjie') > 0;
                },
                async content(event, trigger, player) {
                    const n = player.countMark('bts_sk_duanjie');
                    lib.bts.api.removeMark(player, 'bts_sk_duanjie', n);
                    await player.draw(player, n); // 源 L2170：翻面后摸「断界」层数张牌
                },
            },
        },
        ai: {
            // AI 口径：弃 1 杀+拼点（引擎随机抽牌，胜负各半）：没赢者翻面≈失去下个回合，期望≈半轴；
            // 「立即摸牌」直接摸 1（源 L2170）、敌方手牌少时胜率更高；自己手牌少时翻面风险大。（源 animal.lua L2152-2217）
            order(item, player) {
                if (lib.bts.aiGuard.blocked(player, 'bts_sk_duanjie'))
                    return -1;
                let val = 4;
                if (player.countMark('bts_mk_skill_moment') > 0) val += 1; // 立即摸牌：+1 摸牌
                if (
                    game.hasPlayer(
                        (t) =>
                            t.isAlive() &&
                            t !== player &&
                            get.attitude(player, t) < 0 &&
                            t.countCards('h') <= 1,
                    )
                )
                    val += 1; // 敌方牌少难以赢拼点
                if (player.countCards('h') <= 2) val -= 1; // 手牌薄：翻面自己风险大
                return val;
            },
            useful: 2,
            value: 4,
            result: {
                player: 1,
                // 目标受损：拼点负方翻面（五成）≈半次行动损失；牌少者更易输
                target: (player, target) =>
                    target.countCards('h') <= player.countCards('h')
                        ? -1.5
                        : -0.75,
            },
        },
        // 「断界」层数在头像可见（真技能 mark:true 范式，素材文件名即技能 ID）
        mark: true,
        intro: {
            name: '断界',
            content: (storage) =>
                `当前有${storage}层；当你翻面后，摸等量牌，然后清空。`,
        },
        markimage: `${extensionPath}/image/mark/bts_sk_duanjie.png`,
    },
};

export const translate = {
    // 可选皮肤显示名（皮肤N；scripts/migrate.mjs --skins 维护，图经 image/skin 目录扫描发现）。
    'bts_ch_waerte_skin1': '皮肤1',
    'bts_ch_waerte_skin2': '皮肤2',
    'bts_ch_waerte_skin3': '皮肤3',
    'bts_ch_waerte_skin4': '皮肤4',
    'bts_ch_waerte_skin5': '皮肤5',
    'bts_ch_waerte_skin6': '皮肤6',
    'bts_ch_waerte_skin7': '皮肤7',
    'bts_ch_waerte_skin8': '皮肤8',
    bts_ch_waerte: '瓦尔特',
    bts_sk_nidong: '拟似黑洞',
    bts_sk_nidong_ab: '拟洞',
    bts_sk_nidong_info: `${get.poptip('bts_glossary_ultimate_faq')}，出牌阶段，你可以失去4点${get.poptip('bts_glossary_nuqi_faq')}并选择一名其他角色，`
        + `其跳过下个回合，你回复1点${get.poptip('bts_glossary_nuqi_faq')}；若你为${get.poptip('bts_glossary_xingqi_faq')}，你附加1层「${get.poptip('bts_glossary_yishi_shunfa_faq')}」（可叠加）：`
        + `你下次发动${get.poptip('bts_sk_duanjie')}时立即摸一张牌，本次不积累「断界」层数。`,
    bts_sk_niuqu: '扭曲',
    bts_sk_niuqu_info: `锁定技，当你对其他角色造成伤害后，若你与其武将牌朝向不同或你于此阶段内发动过${get.poptip('bts_glossary_ultimate_faq')}，其弃置一张手牌。`,
    bts_sk_duanjie: '断界',
    bts_sk_duanjie_info: `出牌阶段，你可以弃置一张【杀】并与一名角色拼点，没赢的角色翻面。若你拥有「${get.poptip('bts_glossary_yishi_shunfa_faq')}」，移除1层并立即摸一张牌，本次不积累「断界」层数；`
        + `否则你获得1层「断界」。当你翻面后，摸等同「断界」层数的牌，然后移除全部「断界」。`,

    '$bts_sk_nidong1': "这份力量的沉重，你一无所知",
    '$bts_sk_nidong2': "见识一下星辰粉碎的样子吧…生存还是毁灭，你别无选择",
    '$bts_sk_niuqu1': "退下吧",
    '$bts_sk_niuqu2': "留下来吧",
    '$bts_sk_duanjie1': "让身体和头脑都冷静一下吧",
    '$bts_sk_duanjie2': "我不会手下留情",
    '~bts_ch_waerte': "交给…你们了……",
    bts_mk_skip_turn: '跳过回合',
    bts_mk_skip_turn_info: `来源：${get.poptip('bts_sk_nidong')}赋予；你的准备阶段跳过判定、摸牌、出牌和弃牌阶段，然后移除此标记`,
    bts_mk_skill_moment: '立即摸牌',
    bts_mk_skill_moment_info: `来源：${get.poptip('bts_sk_nidong')}（${get.poptip('bts_glossary_xingqi_faq')}时）赋予；你下次发动${get.poptip('bts_sk_duanjie')}时立即摸一张牌，本次不积累「断界」层数`,
};

export const simpleTranslate = {
    bts_sk_nidong_info: `${get.poptip('bts_glossary_ultimate_faq')}；出牌阶段，-4${get.poptip('bts_glossary_nuqi_faq')}令1名其他角色跳过下个回合，+1${get.poptip('bts_glossary_nuqi_faq')}；`
        + `若${get.poptip('bts_glossary_xingqi_faq')}则+1层「${get.poptip('bts_glossary_yishi_shunfa_faq')}」（下次${get.poptip('bts_sk_duanjie')}立即摸1张、不积累层数）`,
    bts_sk_niuqu_info: `锁；你造成伤害后，若与目标朝向不同或本阶段用过${get.poptip('bts_glossary_ultimate_faq')}，其-1手牌`,
    bts_sk_duanjie_info: `出牌阶段，手牌多于1张时可-1杀与1名有手牌的其他角色拼点，没赢者翻面（平局双方翻面）；有「${get.poptip('bts_glossary_yishi_shunfa_faq')}」则-1层并立即摸1张（不积累「断界」层数），否则+1层「断界」；当你翻面后，摸等同「断界」层数的牌并移除全部「断界」`,
};

export const pinyins = {}; // 如果默认的拼音正确，不需要再使用字符串数组定义拼音

export const marks = {
    bts_mk_skill_moment: {
        // 立即摸牌：拟洞（星启）赋予的瞬时计数，下次断界直接摸牌并移除；图标已就位（image/mark/bts_mk_skill_moment.png）
        markKind: 'mark',
        glossaryId: 'bts_glossary_yishi_shunfa_faq',
    },
};

export const buffSkills = {
    bts_mk_skip_turn: {
        markKind: 'mark',
        trigger: { player: 'phaseZhunbeiBegin' },
        forced: true,
        silent: true,
        filter(event, player) {
            return event.player === player && player.countMark('bts_mk_skip_turn') > 0;
        },
        async content(event, trigger, player) {
            lib.bts.api.removeMark(player, 'bts_mk_skip_turn', player.countMark('bts_mk_skip_turn'));
            player.skip('phaseJudge');
            player.skip('phaseDraw');
            player.skip('phaseUse');
            player.skip('phaseDiscard');
            player.skip('phaseJieshu');
            game.log(player, '因【拟洞】跳过了本回合');
        },
    },
};
