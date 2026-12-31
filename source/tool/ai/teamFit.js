// 纯函数，调用方负责筛选合法候选与公开主公。一次匹配指一条可能发生的技能链。
import { skillProfiles } from '../../generated/skillProfiles.js';

const profiles = new Map();
for (const branch of skillProfiles) {
    if (!profiles.has(branch.role)) profiles.set(branch.role, []);
    profiles.get(branch.role).push(branch);
}

const supply = ['补给他人', '交杀', '分配杀'];
const abnormal = [
    '施加麻痹', '施加烧伤', '施加石化', '施加冻结', '施加中毒', '施加恐惧', '施加混乱', '施加负债',
    '施加绽放', '施加鼎阵', '施加醇醉', '施加煞火', '施加败谢', '施加揭露', '施加短见', '施加随机异常',
];
const extraPlay = ['赠回合', '赠出牌'];
const assistance = ['交杀', '分配杀', '有来源获牌', '给盾', '回复队友'];

// 左侧是 A 能造成的变化，右侧是 B 关心的事件或状态。数组内为任选一项。
// 限定时机、数量和对象，不把增加机会说成一定能发动。
const relations = [
    [supply, ['需五手牌', '多手牌', '需七手牌', '凑花色'], '促成', '补足张数或增加凑牌机会。结算时仍要检查数量、花色及其他条件。'],
    [supply, ['跳摸'], '促成', '觉醒前跳过正常摸牌时，仍有其他途径获得手牌。'],
    [supply, ['依缺口摸牌'], '妨碍', '若补牌时仍持有来牌，可摸张数可能减少。按实摸数结算的后续效果也可能变弱。'],
    [['交杀', '分配杀'], ['需要手牌杀'], '促成', '支付或转化时仍须在手中视为杀。'],
    [['全场弃手牌'], ['需五手牌', '多手牌', '双手牌', '需七手牌', '凑花色', '双杀', '拼点'], '妨碍', '强制弃牌会波及同伴，可能拆散所需手牌。'],
    [['全场弃手牌', '破坏手牌'], ['观察敌方空手'], '促成', '让共同敌人失去最后手牌才值得附加绽放，队友自己弃光不计。'],
    [['回合外清手'], ['观察本回合空手'], '促成', '须在开拓者的回合内实际失去最后手牌。'],
    [['全场弃手牌', '破坏手牌', '自清手牌'], ['观察空手'], '促成', '在技能有效范围及时机内确实失去最后手牌时才成立。'],
    [['全场弃手牌', '破坏手牌', '弃杀'], ['观察弃手牌'], '促成', '必须实际弃置他人的手牌或由他人弃置手牌，装备区的牌不计。'],
    [['全场弃手牌'], ['回合外失牌'], '促成', '仅在该角色回合外失牌且到回合结束仍能发动时成立。'],
    [['终结技'], ['观察终结技'], '促成', '实际发动终结技且监听技能有效时才计入。'],
    [['赠怒气'], ['怒气终结技'], '促成', '有怒气终结技时可缩小怒气缺口，其他消耗仍须满足。'],
    [['施加火'], ['需要火'], '促成', '须在共同目标仍有火元素时结算。'],
    [['消耗异常'], ['引爆异常'], '妨碍', '若先清空同一目标的三类异常，摩挲将失去该目标。'],
    [['引爆异常'], ['消耗异常'], '妨碍', '被提前引爆的层数不能再次结算，之后新附加的异常仍可引爆。'],
    [[...assistance, '赠怒气'], ['受援贯通'], '促成', '须由他人提供且自己没有贯通。摸牌或治疗须能追溯来源。'],
    [[...assistance, '赠祝福'], ['受援火种'], '促成', '其他角色给予支援且未达上限时可积累火种，获牌或治疗须有他人来源。'],
    [['给盾'], ['需要盾', '需带盾目标', '观察失盾'], '促成', '护盾可满足持盾条件或提供后续失盾机会，仍须检查持有人和失盾原因。'],
    [['给盾', '回复队友'], ['观察回复给盾'], '促成', '实际获得护盾或回复体力后可积累气氛。'],
    [['赠怒气'], ['需要回怒'], '促成', '登神期间实际回怒可推动终结技。'],
    [['赠致命'], ['需要致命'], '促成', '致命可计入欢愉层数。'],
    [['赠贯通'], ['需要贯通'], '促成', '给即将发动终结技的第三人贯通，可供忙碌追击。'],
    [['授爱诗'], ['爱诗受益'], '促成', '获得爱诗后才能采用对应的强化分支。'],
    [['触发欢愉'], ['欢愉行动'], '促成', '欢愉时刻提供行动机会，实际执行仍看行动技能。'],
    [['欢愉行动'], ['需要欢愉角色'], '促成', '持有欢愉行动技能可满足人数或对象条件。'],
    [['获得笑点'], ['观察笑点'], '促成', '实际获得笑点才会增加分数。'],
    [['施加烧伤'], ['需要烧伤'], '促成', '同一目标须保留烧伤，要求烧伤伤害的分支还要实际结算。'],
    [['施加麻痹'], ['需要麻痹'], '促成', '检查共同目标时麻痹须仍存在。'],
    [['施加中毒'], ['需要中毒'], '促成', '保留中毒可继续叠层。'],
    [['施加诅咒'], ['需要诅咒'], '促成', '指定目标时仍有诅咒才生效。'],
    [[...abnormal, '施加升华'], ['需要异常'], '促成', '须在检查时仍有异常，诅咒不计入异常种类。'],
    [['附元素'], ['需要元素'], '促成', '成功附着后，要在被移除或发生反应前利用。'],
    [['附元素'], ['需要无元素'], '妨碍', '若检查时目标已有属性，无属性分支的额外弃牌会落空。'],
    [['施加暗'], ['需要暗'], '促成', '暗属性仍在时可追加伤害。'],
    [['移除元素'], ['观察失元素'], '促成', '目标实际失去属性才计数。'],
    [['翻面'], ['需要翻面'], '促成', '翻面后与伤害来源朝向相异才有帮助。'],
    [['视为杀'], ['观察用杀'], '促成', '虚拟杀也要真正使用，响应打出的杀不算。'],
    [['直接伤害'], ['反击共舞来源'], '代价', '队友给空手目标造成伤害，若自己正是符合条件的共舞来源，会被大丽花用炎杀。'],
    [['直接伤害'], ['观察爱诗伤害'], '促成', '须先由昔涟授予爱诗，伤害来自获授者本人，且结算后仍存活。'],
    [['直接伤害'], ['观察伤害'], '促成', '对符合条件的目标实际造成伤害才可接续。'],
    [['主动失血', '令他人失血', '直接伤害'], ['观察扣血'], '促成', '实际扣减体力后仍需当事人同意。'],
    [['放大失血'], ['主动失血', '烧血'], '代价', '满足升格等条件时会连同队友的失去体力一起放大。'],
    [supply, ['获牌后弃杀'], '促成', '获得牌本身提供时机，手中还须有可弃的杀。实际弃杀后才能另算机纵。'],
    [supply, ['空手'], '妨碍', '若检查空手时仍留着来牌，便失去空手收益。可以改选目标或先用掉。'],
    [supply, ['手牌最多'], '促成', '缩小与最高者的差距。须在发动时追平最高值，并另有可弃的杀。'],
    [supply, ['双手牌', '拼点'], '促成', '能补足牌数。拼点还要留出另一张合法牌，不能把同一张牌用两次。'],
    [['交杀', '分配杀'], ['弃杀'], '促成', '提供杀。支付时须仍在允许区域、仍为杀且可以弃置。'],
    [['弃杀'], ['观察弃杀'], '促成', '实际弃置才计入，交牌或使用杀不算，离手后还要能识别为杀。'],
    [['出牌弃杀'], ['观察出牌弃杀'], '促成', '在自己的出牌阶段弃杀且进入弃牌堆，能触发泛音。'],
    [[...abnormal, '施加升华', '即时麻痹', '施加诅咒'], ['观察异常诅咒'], '促成', '给接收方以外的角色成功加标记可积累残梦。一次加两层不等于两次事件。'],
    [[...abnormal, '即时麻痹'], ['观察多种异常'], '促成', '同一目标须凑齐两种不同异常。叠同一种或只给诅咒都不够。'],
    [['施加麻痹', '施加烧伤', '施加中毒'], ['引爆异常', '消耗异常'], '促成', '同一目标上的异常须保留到引爆时。'],
    [['施加烧伤'], ['消耗烧伤'], '促成', '给共同目标留下烧伤，可供逐层结算。'],
    [['引爆异常', '消耗异常'], ['消耗烧伤'], '妨碍', '若先引爆共同目标的烧伤，会减少可用层数。能另选目标时可避开。'],
    [['消耗烧伤'], ['引爆异常'], '妨碍', '清空同一目标的烧伤后，若没有麻痹或中毒，它将不再是合法目标。'],
    [['给盾'], ['观察带盾受伤'], '促成', '受伤者在伤害开始时仍有护盾才有机会积累赌注。'],
    [['回复队友'], ['回复前受益'], '促成', '正回复量能触发愈晨，获得体力上限祝福。'],
    [['回复队友'], ['回复前恐惧'], '代价', '若没有恐惧，愈晨还会附加恐惧，其间不能弃牌，可能妨碍虹光。'],
    [['回复队友'], ['已损体力'], '妨碍', '回复可能减少可夺牌人数。至少一人，星启分支不受此限制。'],
    [['代受伤害'], ['自身受伤'], '妨碍', '伤害被完全转走时，获保护者无法凭这一击触发受伤后的技能。'],
    [['代受伤害'], ['自身扣血'], '妨碍', '代受可能阻止这次扣血。直接失去体力仍能触发，不能据此断定保护有害。'],
    [extraPlay, ['积累血仇'], '促成', '进入出牌阶段能积累血仇。无悔本身给一枚，失去体力还会触发血仇，需考虑能否存活。'],
    [extraPlay, ['烧血'], '代价', '若进入出牌阶段，锁定的失去体力和结束阶段也会执行。'],
    [extraPlay, ['自身补牌'], '促成', '若进入出牌阶段且手牌未满，满足技能费用和次数限制时可再补牌。'],
];

// 给出两个局面在技能检查时的手牌数。只比较这一条门槛，不能据此断定技能可用。
// others 是同一时刻所有其他角色的手牌数，须包含给牌者转交后的实际数量。
export function handGateChange(gate, before, after) {
    function meets({ hand, others }) {
        if (!Array.isArray(others) || ![hand, ...others].every(n => Number.isSafeInteger(n) && n >= 0))
            throw new TypeError('手牌数必须是非负整数');
        switch (gate) {
            case '空手': return hand === 0;
            case '手牌最少': return others.every(n => hand <= n);
            case '手牌最多': return others.every(n => hand >= n);
            case '唯一最少': return others.every(n => hand < n);
            case '唯一最多': return others.every(n => hand > n);
            default: throw new Error('未知手牌条件 ' + gate);
        }
    }
    const met = meets(before), next = meets(after);
    return { met, next, change: met === next ? '不变' : next ? '促成' : '妨碍' };
}

// 每个分支预先筛出适用的规则，避免在每次抽取时遍历整张关系表。
const outgoing = new Map(skillProfiles.map(source => [
    source, relations.filter(([effects]) => effects.some(tag => source.tags.includes(tag))),
]));

function links(from, to) {
    const matches = [];
    const canReceivePoem = from.some(x => x.tags.includes('爱诗受益'));
    for (const source of from) {
        // 即使 B 没有依赖手牌的技能，流布的受赠者也可能额外失牌、失去体力。
        if (source.tags.includes('流布反噬')) {
            matches.push({
                source, target: null, recipient: to[0].role, kind: '代价',
                reason: '若本回合受伤时还持有展示牌，受赠者既会失牌又会失去体力。',
            });
        }
        if (source.tags.includes('非爱诗目标') && to.some(x => x.tags.includes('爱诗受益'))) continue;
        for (const target of to) {
            for (const [effects, conditions, kind, reason] of outgoing.get(source)) {
                if (!conditions.some(tag => target.tags.includes(tag))) continue;
                // 残梦伤害在解除封锁前结算，普通伤害监听器此时不能发动。
                if (source.tags.includes('封技') && effects.includes('直接伤害')) continue;
                // 忆灵合体沿用本人的伤害来源，换形后仍能保留授予的爱诗。
                if (target.tags.includes('观察爱诗伤害') && !canReceivePoem) continue;
                const combo = target.tags.includes('观察多种异常') && source.tags.includes('同时提供两种异常')
                    ? '鼎阵和烧伤若均成功附加，本次就能凑齐。' : '';
                const quantity = target.tags.includes('双杀') && source.tags.includes('交杀')
                    ? '一张只够支付一半，还要另一张合法的杀。' : '';
                matches.push({ source, target, recipient: target.role, kind, reason: reason + combo + quantity });
            }
        }
    }
    return matches;
}

export function explainPair(a, b) {
    const left = profiles.get(a), right = profiles.get(b);
    if (!left || !right || a === b) return { status: '资料不足', links: [] };
    const forward = links(left, right), reverse = links(right, left);
    const both = [...forward, ...reverse];
    // 单方固有的代价要展示，但不能据此把每个队友都判为冲突。
    const related = both.filter(x => x.target);
    const helps = related.some(x => x.kind === '促成');
    const risk = related.some(x => x.kind !== '促成');
    let status = '未找到关联';
    if (risk) status = helps ? '有得有失' : '需防冲突';
    else if (helps) status = forward.some(x => x.target) && reverse.some(x => x.target) ? '双向促成' : '单向促成';
    return { status, links: both };
}

// D-039：按 D-037 的倍率对全部合法候选抽一次。证据不足与得失并存均按原权重。
export function teamWeight(status) {
    switch (status) {
        case '双向促成': return 3;
        case '单向促成': return 2;
        case '需防冲突': return 0.5;
        default: return 1;
    }
}

export function sampleTeam(candidates, partner, roll) {
    const weights = candidates.map(id => teamWeight(explainPair(id, partner).status));
    return sampleWeighted(candidates, weights, roll);
}

export function sampleWeighted(candidates, weights, roll) {
    const point = roll * weights.reduce((sum, n) => sum + n, 0);
    let end = 0;
    for (let i = 0; i < candidates.length; i++) {
        end += weights[i];
        if (point < end) return candidates[i];
    }
    return candidates.at(-1) ?? null;
}

// 仅作人工复核的展示顺序。没有证据的候选保留原位，同组不凭命中条数破同分。
export function previewTeam(candidates, partner) {
    const rows = candidates.map(id => ({ id, ...explainPair(id, partner) }));
    const order = ['双向促成', '单向促成', '有得有失', '需防冲突'];
    const known = rows.filter(row => order.includes(row.status));
    known.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
    let index = 0;
    return rows.map(row => order.includes(row.status) ? known[index++] : row);
}

// 只接收选将人自己的身份和当时已公开的主公快照。隐藏席位不属于这个接口。
export function previewDraft(candidates, { mode, identity, lord, standard }) {
    if (!standard || mode !== 'style' || identity !== 'zhong' || !lord?.id)
        return previewTeam(candidates, null);
    return previewTeam(candidates, lord.id);
}
