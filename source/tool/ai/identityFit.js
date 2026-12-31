// D-038。只看候选和已公开主公的技能。规则表示有机会命中，不预言开局手牌或场上状态。
import { skillProfiles } from '../../generated/skillProfiles.js';
import { explainPair, sampleWeighted } from './teamFit.js';

// 同一个标签有时指向自己或需星启。个别分支用技能 ID 限定，避免把代价当成拆敌牌。
const facts = new Map();
for (const branch of skillProfiles) {
    if (!facts.has(branch.role)) facts.set(branch.role, new Map());
    const map = facts.get(branch.role);
    // 残梦压制异常，浮元与残酷把杀伤害替换为其他效果。
    if (branch.tags.some(tag => ['直接伤害', '视为杀', '视为伤害锦囊', '概率伤害'].includes(tag)) &&
        !branch.tags.includes('封技') && !['bts_sk_fuyuan', 'bts_sk_canku'].includes(branch.skill) &&
        !map.has('可压制伤害')) map.set('可压制伤害', branch);
    for (const key of [branch.skill, ...branch.tags]) if (!map.has(key)) map.set(key, branch);
}

function hit(map, keys) {
    for (const key of keys) if (map.has(key)) return map.get(key);
}
const loss = ['令他人失血', '施加中毒', '流布反噬', '忙盒失血'];
const abnormalDamage = ['即时麻痹', '施加麻痹', '施加烧伤', '引爆异常', '消耗烧伤', '消耗异常'];
const shield = ['需要盾', '自有盾', '给盾', '观察带盾受伤'];
const handCost = ['需五手牌', '多手牌', '双手牌', '需七手牌', '凑花色', '双杀', '拼点',
    '手牌最多', '需要手牌杀', '需要黑杀', '弃杀'];
const handRemoval = ['全场弃手牌', '破坏手牌', '选择弃牌', 'bts_sk_kuangcai', 'bts_sk_hengtiao', 'bts_sk_taoyin',
    'bts_sk_wanglai_beifu', 'bts_sk_canmeng', 'bts_sk_fengying', '施加败谢'];
const control = [...handRemoval, '翻面', '跳过他人回合', '破坏装备', '施加恐惧', '施加石化',
    '施加冻结', '施加麻痹', '施加随机异常', '移除护盾', '调整座次', '施加揭露', '施加混乱', '施加绽放'];
// 升变可把军功授给自己。积累足够标记且已打伤人时可独立追伤。
const damage = ['直接伤害', '概率伤害', '视为伤害锦囊', '赌注反击', '波及火', '追加伤害', '登神反击',
    ...loss, ...abnormalDamage];
// 虚拟杀有些改成弃牌或附异常，有些依赖第三人或对方发动终结技。
function output(map, duel) {
    const direct = hit(map, damage);
    if (direct) return direct;
    if (duel && hit(map, ['bts_sk_reqing', 'bts_sk_manglu'])) return;
    if (!duel && map.has('bts_sk_manglu')) return map.get('bts_sk_manglu');
    if (!duel && map.has('借刀')) return map.get('借刀');
    if (!map.has('bts_sk_fuyuan')) return map.get('视为杀');
}

// 只有依赖给别人分牌、治疗、增益或代受且缺少独立进攻和控制手段的角色才计纯辅助。
const support = ['回复队友', '赠怒气', '补给他人', '分配杀', '赠回合', '赠出牌', '代受伤害', '赠贯通'];

// 每条按候选 → 主公匹配，两端都要找到分支。强制助主单独列举，
// 不能从“队友可配合”、技能对象上的 forced 或主动技之后的锁定效果推断。
const disrupt = [
    [handRemoval, handCost, '拆手牌会干扰主公凑牌或支付手牌。'],
    [['施加恐惧'], ['弃杀', '需任意牌'], '恐惧期间主公无法弃牌支付费用。'],
    [['破坏装备', '施加烧伤'], ['需要距离'], '拆武器或缩短攻击范围会拖延覆盖全场。'],
    [['移除护盾'], shield, '先去盾能破坏主公的持盾收益。'],
    [['封技'], ['自身受伤', '自身扣血', '需要盾', '伤害防止', '减自身伤害', ...shield],
        '残梦结算时技能和盾失效，可绕开主公的防护或反击。'],
    [loss, ['自身受伤', '减自身伤害', '观察失盾', ...shield],
        '失去体力绕过护盾与受伤触发。'],
    [['施加冻结'], ['可压制伤害'], '冻结会压低主公造成的伤害。'],
    [['施加混乱'], ['可压制伤害'], '混乱会使主公造成的伤害无效。'],
    [['引爆异常', '消耗异常', '消耗烧伤'], ['引爆异常', '消耗异常', '消耗烧伤', '需要烧伤'],
        '抢先结算同一目标的异常会削减主公可用的层数。'],
    [['放大失血'], ['主动失血', '烧血'], '取得升格并攒够笑点后，主公主动失血的代价会变大。'],
    [['翻面', '跳过他人回合'], ['终结技', '出牌弃杀', '自身补牌'], '拖延主公的下次行动，使他更晚得到出牌机会。'],
];
const forcedHelp = [
    [['额外回合增伤'], ['自获回合'], '知更鸟背面朝上时，主公在额外回合造成的伤害也会转为致命伤害。'],
    [['异常补盾'], shield, '带盾主公受到异常伤害时，枪口会强制为他补盾。'],
    [['强制欢愉'], ['欢愉行动'], '阿哈的准备阶段会额外触发全场欢愉时刻，主公也有行动机会。'],
    [['全场弃手牌'], ['观察弃手牌', '观察空手', '回合外失牌'], '公正强制全场弃手牌，可能送主公触发机会。'],
    [['锁定附异常', 'bts_sk_chengxu', 'bts_sk_qiongyu', 'bts_sk_jiaren', 'bts_sk_yangyi'],
        ['观察异常诅咒'], '锁定效果给主公以外的角色附加异常或诅咒，会为主公积累残梦。'],
    [['bts_sk_jingwei'], ['需要烧伤', '消耗烧伤', '引爆异常'], '精味会自动附加烧伤，主公也能利用这层烧伤。'],
    [['bts_sk_qiongyu', 'bts_sk_chengxu', 'bts_sk_jiaren', '锁定附异常'],
        ['需要异常', '观察多种异常'], '锁定的异常可供主公检查目标状态。'],
];
const counter = [
    [abnormalDamage, ['bts_sk_zhitong'], '至痛可防麻痹或烧伤的异常伤害，中毒失血仍生效。'],
    [['bts_sk_kuanghuan'], ['防失血'], '韶华可防止狂欢一次造成的四点体力流失。'],
    [['需要黑杀'], ['bts_sk_hujian'], '主公持盾时免疫黑杀，妨碍折翅连杀。'],
    [abnormalDamage, ['bts_sk_shanshuo'],
        '无来源的异常伤害仍会触发闪铄，主公能向所有其他人反击。'],
    [['bts_sk_ciwen', 'bts_sk_jiyu', 'bts_sk_guiren', 'bts_sk_anxi', 'bts_sk_luoxuan', 'bts_sk_geju',
        '波及火', 'bts_sk_yulu', 'bts_sk_quxu', 'bts_sk_ronghe', 'bts_sk_fengwang'],
        ['减自身伤害'], '主公体力不高于一点时，中枢可减免非终结技伤害。'],
    [['施加中毒', '施加麻痹', '施加烧伤', 'bts_sk_dongtian', 'bts_sk_ronghe', 'bts_sk_jiaoyou'],
        ['bts_sk_fangan', 'bts_sk_shengde'], '主公能通过方案或失盾时的生德移除自身异常，削弱持续伤害或追击条件。'],
];

// D-039 主公。各类只取一条证据。自身补牌、无额外支付的固定收益可稳定启动。
// 纯支援且无法独立进攻、控制的角色依赖同伴。不能把单纯授予他人的回复当作自救。
function lordReasons(actor, add) {
    const attack = output(actor, false);
    add('抗集火', 2, hit(actor, ['自有盾', '给盾', '减自身伤害', '伤害防止', '防失血', '减伤', '拉开距离']));
    add('自救', 2, hit(actor, ['濒死自救', '自疗', '低血调高体力']));
    add('反击', 1, hit(actor, ['赌注反击', '登神反击', '受伤追杀', '反伤来源', '反伤关联角色',
        '失血追杀', '失盾追杀', '受杀冻结', '反击共舞来源']));
    add('稳定启动', 1, hit(actor, ['出牌前补牌', '准备摸牌', '准备观牌', '准备攒标记',
        '回合末自获祝福', '囤牌', '用杀回怒']));
    add('出伤', 2, attack);
    if (!output(actor, true) && !hit(actor, control)) add('依赖队友', -2, hit(actor, support));
}

export function explainMatchup(id, lord, identity) {
    if (!['zhu', 'fan', 'nei'].includes(identity)) return null;
    const actor = facts.get(id);
    const target = id !== lord && facts.get(lord);
    if (!actor) return { id, weight: 4, reasons: [] };
    const reasons = [];
    function add(kind, delta, source, other, reason) {
        if (source) reasons.push({ kind, delta, source, target: other, reason: reason || source.effect });
    }
    function match(kind, delta, rules) {
        if (!target) return;
        for (const [left, right, reason] of rules) {
            const source = hit(actor, left), other = hit(target, right);
            if (source && other) return add(kind, delta, source, other, reason);
        }
    }
    function result() {
        const weight = Math.max(1, reasons.reduce((sum, row) => sum + row.delta, 4));
        return { id, weight, reasons };
    }
    if (identity === 'zhu') {
        lordReasons(actor, add);
        return result();
    }
    const duel = identity === 'nei';
    const attack = output(actor, duel);
    add('出伤', duel ? 2 : 1, attack);
    if (duel) {
        const disruptor = hit(actor, control);
        add('控场', 3, disruptor);
        const pair = explainPair(id, lord);
        if (pair.status === '双向促成' || pair.status === '单向促成') {
            const link = pair.links.find(x => x.kind === '促成');
            add('配合', 1, link.source, link.target, link.reason);
        }
        if (!attack && !disruptor) add('纯辅助', -3, hit(actor, support));
    } else if (target) {
        match('克制', 3, disrupt);
        // 千光在主公赢得拼点时强制让他摸牌，无须他持有特定技能。
        if (actor.has('bts_sk_qianguang_funny')) {
            add('强制助主', -3, actor.get('bts_sk_qianguang_funny'));
        } else {
            match('强制助主', -3, forcedHelp);
        }
    }
    match('输出被克', -3, counter);
    return result();
}

export function pickMatchup(candidates, lord, identity, random) {
    const rows = candidates.map(id => explainMatchup(id, lord, identity)).filter(Boolean);
    if (!rows.length) return null;
    return sampleWeighted(rows.map(row => row.id), rows.map(row => row.weight), random());
}
