#!/usr/bin/env node
// 离线对照技能条件与效果。只接受显式传入的角色，不读取牌局或身份列表。
import assert from 'node:assert/strict';
import { collectProfiles } from './generate.mjs';
import { loadAllRoleMods } from './lib/roles.mjs';
import { skillProfiles } from '../source/generated/skillProfiles.js';
import { explainPair, previewTeam, previewDraft, handGateChange, teamWeight, sampleTeam } from '../source/tool/ai/teamFit.js';

import { explainMatchup, pickMatchup } from '../source/tool/ai/identityFit.js';

const modules = await loadAllRoleMods();
const { parseTitle } = await import('../source/tool/ui/title.js');
const roles = new Map();
for (const mod of modules.values()) {
    const id = Object.keys(mod.character)[0];
    roles.set(id, { mod, name: mod.translate[id], path: parseTitle(mod.title)?.pathName });
}

const covered = new Set(skillProfiles.map(row => row.role));
function check() {
    const fixture = skillProfiles.find(r => r.acquire === '初始');
    const { role: owner, skill: key, acquire, ...branch } = fixture;
    function errorsFor(profiles) {
        const errors = [];
        collectProfiles([{ file: owner, mod: {
            character: { [owner]: { skills: [key] } }, skill: { [key]: { bts_profile: profiles } }, translate: {},
        } }], {}, errors);
        return errors.join(' ');
    }
    assert.equal(errorsFor([branch]), '');
    assert.match(errorsFor([]), /缺少 bts_profile/);
    assert.match(errorsFor([branch, branch]), /重复分支/);
    for (const invalid of [{role:'invalid'}, {skill:'invalid'}, {cost:''}, {tags:[]}, {choice:'unknown'}])
        assert.match(errorsFor([{...branch, ...invalid}]), /分支字段/);
    const expected = new Set();
    for (const [role, { mod }] of roles) {
        const parts = mod.intro.split('<br>');
        assert.equal(parts.length, 6, role + ' 玩法及五段说明');
        assert.ok(parts[0].includes(mod.translate[role]) && parts[0].includes('⟨bts_'), role);
        for (const [i, section] of ['主公','忠臣','反贼','内奸','克制'].entries()) {
            const prefix = '<b>' + section + '</b>';
            assert.ok(parts[i+1].startsWith(prefix) && parts[i+1].slice(prefix.length).trim(), role + section);
        }
        const forms = [...Object.values(mod.character), ...Object.values(mod.transformCharacter || {})];
        const granted = Object.keys({ ...mod.skill, ...mod.marks, ...mod.buffSkills })
            .filter(key => /^bts_(?:diy_)?sk_/.test(key) && mod.translate[key + '_info']);
        for (const id of [...forms.flatMap(ch => ch.skills || []), ...granted]) expected.add(role + '/' + id);
    }
    assert.deepEqual(covered, new Set(roles.keys()));
    assert.deepEqual(new Set(skillProfiles.map(x => x.role + '/' + x.skill)), expected);
    const withTag = tag => new Set(skillProfiles.filter(x => x.tags.includes(tag)).map(x => x.skill));
    const ultimates = [...roles.values()].flatMap(({mod}) =>
        Object.entries({...mod.skill, ...mod.marks, ...mod.buffSkills}).filter(([, def]) => def.bts_ultimate));
    assert.deepEqual(withTag('终结技'), new Set(ultimates.map(([id]) => id)));
    assert.deepEqual(withTag('怒气终结技'), new Set(ultimates.filter(([, def]) => def.bts_ultimate_angry !== false).map(([id]) => id)));
    // 军功、乐土在对局中授予。不能由技能定义所在文件推断登场时持有。
    const eligible = roles.get('bts_ch_xilian').mod.AISHI_AFFECTED_SKILLS;
    const innate = new Set([...roles].flatMap(([id,{mod}]) => mod.character[id].skills));
    assert.deepEqual(new Set([...withTag('爱诗受益')].filter(id => innate.has(id))),
        new Set(eligible.filter(id => innate.has(id))));
    const seen = new Set();
    for (const entry of skillProfiles) {
        const { role, skill, timing, condition, effect, tags } = entry;
        const { mod } = roles.get(role) ?? {};
        const local = mod.skill?.[skill] || mod.marks?.[skill] || mod.buffSkills?.[skill];
        const sub = Object.entries(mod.skill || {}).some(([parent, def]) =>
            skill.startsWith(parent + '_') && def.subSkill?.[skill.slice(parent.length + 1)]);
        // 共用欢愉约束由 globalrules 注册，剧本 t07-fit 还会核对运行时技能表。
        assert.ok(local || sub || skill === 'bts_sk_funny_lock', role + ' 缺失技能 ' + skill);
        assert.ok(timing && condition && effect && tags.length && new Set(tags).size === tags.length, skill);
        const key = [role, skill, timing, condition].join('/');
        assert.ok(!seen.has(key), '重复分支 ' + key);
        seen.add(key);
    }

    const pair = (a, b) => explainPair('bts_ch_' + a, 'bts_ch_' + b);
    const edge = (a,b,from,to,kind) => pair(a,b).links.some(link =>
        link.source.skill === 'bts_sk_' + from && link.target?.skill === 'bts_sk_' + to && link.kind === kind);
    assert.ok(edge('hanya','xiluwa','zunxing','hexian','妨碍'));
    assert.ok(edge('xiluwa','hanya','xifu','dianguang','促成'));
    assert.ok(!edge('xiluwa','hanya','zunxing','dianguang','促成'));
    assert.ok(edge('hanya','aisida','zunxing','xingqun','促成'));
    assert.ok(!edge('hanya','misha','xifu','jizong','促成'), '交杀不算弃杀');
    assert.ok(edge('hanya','misha','xifu','fuwu','促成'));
    assert.ok(edge('xingqiri','misha','enci','jizong','促成'));
    assert.ok(skillProfiles.some(x => x.skill === 'bts_sk_enci' && x.tags.includes('致命免付')));
    assert.ok(!pair('huahuo','xingqiri').links.some(x=>x.target?.tags.includes('致命免付')));
    assert.ok(pair('jiaoqiu','nakexia').links.some(x=>x.reason.includes('鼎阵和烧伤')));
    assert.equal(pair('huahuo','wandi').status,'有得有失');
    assert.ok(edge('misha','xiluwa','dianguang','jizong','促成'));
    assert.ok(!edge('haiseyin','xiluwa','dianguang','fanyin','促成'));
    assert.ok(edge('haiseyin','kaituozhe','anxi','fanyin','促成'));
    assert.ok(edge('peila','huangquan','yazhi','chigui','促成'));
    assert.ok(!edge('peila','nakexia','yazhi','jielu','促成'));
    assert.ok(!edge('jiepade','kafuka','zhenshe','mosuo','促成'));
    assert.ok(edge('guinaifen','kafuka','yinghong','mosuo','促成'));
    assert.ok(edge('guinaifen','kafuka','mosuo','kanxi','妨碍'));
    assert.ok(edge('kafuka','guinaifen','kanxi','mosuo','妨碍'));
    assert.equal(pair('natasha','fengjin').status,'有得有失');
    assert.equal(pair('fuxuan','yunli').status,'需防冲突');
    assert.ok(pair('tingyun_wangguiren','shajin').links.some(x => !x.target && x.kind === '代价'));
    assert.equal(pair('tingyun_wangguiren','shajin').status,'未找到关联');
    assert.equal(pair('huahuo','hanya').status,'双向促成');
    assert.ok(edge('huahuo','wandi','youyu','wuhui','代价'));
    assert.equal(pair('hanya','unknown').status,'资料不足');

    assert.ok(edge('kaituozhe','xilian','xingchen','letu','促成'));
    assert.ok(!edge('jizi','xilian','tianzhui','letu','促成'));
    assert.ok(edge('xiadie','xilian','yanxi','letu','促成'));
    assert.ok(!edge('huangquan','daheita','canmeng','shijie','促成'));
    assert.ok(!edge('huangquan','xiadie','canmeng','huangwu','促成'));
    assert.ok(edge('luanpo','kaituozhe','guanche','douzhi','促成'));
    assert.ok(!edge('feixiao','kaituozhe','zaohuang','douzhi','促成'));
    assert.ok(!edge('tingyun_wangguiren','kaituozhe','zhaoshi','douzhi','促成'));
    assert.ok(!edge('wandi','dalihua','dengshen','bonong','促成'));
    assert.ok(!edge('wandi','ruanmei','dengshen','fenxing','促成'));
    assert.ok(edge('jizi','dalihua','tianzhui','bonong','代价'));
    for (const [role, skill] of [['baie','shihun'],['baie','fanshi'],['zhenzhu','jianying'],['tingyun_wangguiren','zhaoshi']]) {
        for (const kind of ['促成','代价']) assert.ok(edge(role,'wandi',skill,'wuhui',kind),skill + kind);
    }
    assert.ok(edge('xilian','wandi','shiyue','xuechou','促成'));
    assert.ok(!pair('xilian','baie').links.some(x => x.source.tags.includes('非爱诗目标')));
    assert.ok(edge('xilian','xiluwa','shiyue','hexian','妨碍'));
    assert.ok(edge('hanya','danheng','zunxing','cunqiang','促成'));
    assert.ok(!edge('aisida','danheng','xingkong','cunqiang','促成'));
    assert.ok(!edge('tingyun','baie','yidao','shenju','促成'));
    assert.ok(edge('tingyun','danheng','yidao','dongtian','促成'));
    assert.ok(edge('yinzhi','qingque','gongzheng','laoyue','妨碍'));
    // 公正令他人回合外失牌。千光能检查这次失牌，负世只检查自己回合的历史。
    assert.ok(edge('yinzhi','yaoguang','gongzheng','qianguang_funny','促成'));
    for (const [lord, helps] of [['bts_ch_yaoguang', true], ['bts_diy_ch_baie_yingxing', false]]) {
        const candidate = 'bts_ch_yinzhi';
        assert.equal(teamWeight(explainPair(candidate, lord).status), helps ? 2 : 1);
        for (const [identity, kind] of [['fan', '强制助主'], ['nei', '配合']]) {
            const match = explainMatchup(candidate, lord, identity);
            assert.equal(match.reasons.some(row => row.kind === kind), helps);
        }
    }
    assert.ok(edge('sangbo','haiseyin','jingxi','haiqu','促成'));
    assert.ok(edge('haiseyin','kafuka','haiqu','mosuo','妨碍'));
    assert.ok(edge('aha','huohua','aha','lianxian_funny','促成'));
    assert.ok(edge('shajin','danheng_tenghuang','jishi','shengde','促成'));
    assert.ok(edge('huohua','ren','feiteng','yubian','代价'));
    assert.ok(edge('hanya','saber','zunxing','luxin','促成'));
    assert.ok(edge('botiou','waerte','riluo','niuqu','促成'));
    assert.deepEqual(['双向促成','单向促成','有得有失','未找到关联','资料不足','需防冲突'].map(teamWeight),
        [3,2,1,1,1,.5]);
    const pool = Object.freeze(['fuxuan','alan','yanqing','shajin'].map(n => 'bts_ch_' + n));
    const draw = roll => sampleTeam(pool,'bts_ch_danheng_tenghuang',roll);
    assert.deepEqual([0,1,3,7].map(n => draw(n/13)),pool);
    assert.deepEqual(pool.map((_,i) => sampleTeam(pool,'unknown',i/4)),pool);
    assert.equal(sampleTeam([],null,0),null);

    const id = n => 'bts_ch_' + n;
    function testMatch(identity, candidate, lord, weight, kinds) {
        const result = explainMatchup(id(candidate),id(lord),identity);
        assert.equal(result.weight,weight,candidate + '/' + lord);
        assert.deepEqual(result.reasons.map(r=>r.kind),kinds,candidate + '/' + lord);
    }
    testMatch('zhu','yunli','alan',9,['自救','反击','出伤']);
    testMatch('zhu','shajin','alan',9,['抗集火','反击','出伤']);
    testMatch('zhu','jiepade','alan',9,['抗集火','自救','反击']);
    testMatch('zhu','dalihua','alan',7,['反击','出伤']);
    testMatch('zhu','bailu','alan',4,['自救','依赖队友']);
    for (const name of ['baie','liuying','agelaiya','lingsha','jialahe','luocha','huohuo','zhenzhu']) {
        const self = explainMatchup(id(name),null,'zhu').reasons.filter(r => r.kind === '自救');
        assert.equal(self.length, ['luocha','huohuo','zhenzhu'].includes(name) ? 0 : 1, name);
    }
    testMatch('fan','feiying','jiepade',8,['出伤','克制']);
    testMatch('fan','jialahe','jingliu',8,['出伤','克制']);
    testMatch('fan','jialahe','huangquan',5,['出伤']);
    testMatch('fan','yinlang','huangquan',1,['强制助主']);
    testMatch('fan','yinzhi','qingque',8,['出伤','克制']);
    testMatch('fan','zhigengniao','jingliu',1,['强制助主']);
    testMatch('fan','zhigengniao','alan',4,[]);
    testMatch('fan','yaoguang','alan',1,['强制助主']);
    testMatch('fan','hanya','aisida',4,[]); // 可以不给牌
    testMatch('fan','luocha','aisida',4,[]); // 轮转和白花都可拒绝
    testMatch('fan','zhenzhu','aisida',4,[]); // 容差只增强真珠给予的回复
    testMatch('fan','shajin','yanqing',5,['出伤','克制','强制助主']);
    testMatch('fan','jiaoqiu','huangquan',2,['出伤','强制助主']);
    testMatch('fan','aha','huohua',2,['出伤','强制助主']);
    testMatch('fan','guinaifen','alan',2,['出伤','输出被克']);
    testMatch('fan','sangbo','alan',8,['出伤','克制']); // 毒是失去体力
    testMatch('fan','huohua','feiying',2,['出伤','输出被克']);
    testMatch('nei','kelvdela','alan',6,['出伤']);
    testMatch('nei','tibao','alan',1,['纯辅助']);
    testMatch('fan','tibao','alan',5,['出伤']);
    testMatch('nei','lingsha','alan',7,['控场']);
    const duel = explainMatchup(id('kafuka'),id('alan'),'nei');
    assert.equal(duel.reasons.find(r=>r.kind==='出伤').source.skill,'bts_sk_chanyin');
    testMatch('nei','moze','yanqing',6,['出伤','控场','输出被克']);
    testMatch('nei','waerte','qingque',7,['控场']);
    testMatch('nei','hanya','aisida',2,['配合','纯辅助']);
    testMatch('nei','fuxuan','yunli',1,['纯辅助']);
    testMatch('nei','shajin','danheng_tenghuang',10,['出伤','控场','配合']);
    testMatch('nei','guinaifen','alan',3,['出伤','输出被克']);
    assert.equal(explainMatchup(pool[0],pool[1],'zhong'),null);
    assert.equal(pickMatchup(pool,'unknown','nei',()=>0),pool[0]);
    assert.equal(pickMatchup(['unknown'],pool[0],'fan',()=>0),'unknown');
    assert.equal(pickMatchup(['unknown',pool[1]],pool[0],'fan',()=>0),'unknown');

    const change = (key, hand, gain, others) =>
        handGateChange(key, { hand, others }, { hand: hand + gain, others }).change;
    assert.equal(change('空手',0,1,[1,2]),'妨碍');
    assert.equal(change('空手',1,1,[1,2]),'不变');
    assert.equal(change('手牌最少',1,1,[2,4]),'不变');
    assert.equal(change('唯一最少',1,1,[2,4]),'妨碍');
    assert.equal(change('手牌最少',1,2,[2,4]),'妨碍');
    assert.equal(change('手牌最多',1,1,[2,2]),'促成');
    assert.equal(change('唯一最多',1,1,[2,2]),'不变');
    assert.equal(change('手牌最多',1,1,[2,3]),'不变');
    assert.equal(handGateChange('手牌最多',{hand:1,others:[3,1]},{hand:2,others:[2,1]}).change,'促成');
    assert.throws(() => change('空手',0,-1,[1]), TypeError);

    const ids = Object.freeze(['bts_ch_xiluwa','unknown','bts_ch_aisida']);
    const draft = { standard:true, mode:'style', identity:'zhong', lord:{id:'bts_ch_hanya',group:'xianzhou'},
        groupOf:id=>roles.get(id)?.mod.character[id].group };
    const rank = context => previewDraft(ids,context).map(r=>r.id);
    assert.deepEqual(rank(draft),[ids[2],ids[1],ids[0]]);
    assert.deepEqual(rank({ ...draft, lord:null }),ids);
    for (const identity of ['zhu','fan','nei']) assert.deepEqual(rank({...draft,identity}),ids);
    for (const mode of ['score','random']) assert.deepEqual(rank({...draft,mode}),ids);
    assert.deepEqual(rank({...draft,standard:false}),ids);
    assert.deepEqual(rank({...draft,groupOf:id=>id===ids[0]?'xianzhou':'other'}),rank(draft));
    const hidden = new Proxy({}, { get() { throw Error('不允许读取暗身份'); } });
    assert.deepEqual(rank({...draft,players:[hidden]}),rank(draft));
    let count = 0;
    for (const role of covered) {
        const candidates = Object.freeze([...covered].filter(id => id !== role));
        const rows = previewTeam(candidates,role);
        assert.deepEqual(rows,previewTeam(candidates,role));
        assert.deepEqual(new Set(rows.map(x => x.id)), new Set(candidates));
        for (const row of rows) {
            count++;
            for (const identity of ['fan','nei']) {
                const { weight, reasons } = explainMatchup(row.id,role,identity);
                assert.ok(Number.isInteger(weight) && weight >= 1 && weight <= (identity === 'fan' ? 8 : 10));
                assert.equal(new Set(reasons.map(r=>r.kind)).size,reasons.length);
                for (const r of reasons) {
                    assert.ok(r.reason);
                    assert.equal(r.source.role,r.kind === '配合' && r.target.role === row.id ? role : row.id);
                    if (r.target) assert.equal(r.target.role,r.source.role === role ? row.id : role);
                }
            }
            const reverse = explainPair(role,row.id);
            assert.equal(row.status,reverse.status);
            assert.equal(row.links.length,reverse.links.length);
            for (const {source,recipient,target} of row.links) {
                assert.equal(source.role === role ? row.id : role, recipient);
                if (target) assert.equal(target.role,recipient);
            }
        }
    }
    console.log('配合分析通过，' + covered.size + '/' + roles.size + ' 名主角色已核对，' + expected.size + ' 项角色技能，' +
        skillProfiles.length + ' 个技能分支，' + count + ' 个有序组合，反贼和内奸各核对一遍，介绍分段完整。');
}

function resolveRole(input) {
    const found = [...roles].filter(([id,r]) => [id,id.replace(/^bts_ch_/,''),r.name].includes(input));
    if (found.length !== 1) throw new Error('请指定唯一的角色 ID，无法识别 ' + input);
    return found[0][0];
}
function label(id) {
    const role = roles.get(id);
    return role.name + '（' + (role.path || '命途未知') + '）';
}
function describe(branch) {
    const mod = roles.get(branch.role).mod;
    return mod.translate[branch.role] + '「' + (mod.translate[branch.skill + '_ab'] || mod.translate[branch.skill] || branch.skill) +
        '」' + branch.timing + '，' + branch.condition + '，' + branch.effect;
}

const [command,...args] = process.argv.slice(2);
if (command === 'check') check();
else if (command === 'list') {
    for (const [id] of roles) console.log(id, label(id), covered.has(id) ? '已核对' : '待核对');
} else if (command === 'show' && args.length === 1) {
    const id = resolveRole(args[0]);
    console.log(label(id));
    for (const row of skillProfiles.filter(x => x.role === id))
        console.log(describe(row) + '。' + row.tags.join('、'));
} else if (command === 'matchup' && (args[0] === 'zhu' ? args.length >= 2 :
    ['fan','nei'].includes(args[0]) && args.length >= 3)) {
    const candidates = args.slice(1).map(resolveRole);
    const lord = args[0] === 'zhu' ? null : candidates.shift();
    if (lord) console.log('公开主公为' + label(lord) + '，' + (args[0] === 'fan' ? '反贼' : '内奸') + '基础权重 4，最低 1。');
    for (const candidate of candidates) {
        const row = explainMatchup(candidate, lord, args[0]);
        if (!row) throw Error('候选与主公须为不同的已收录角色');
        console.log(label(candidate), '权重', row.weight);
        for (const { kind, delta, source, target, reason } of row.reasons) {
            const prefix = '  ' + kind + (delta > 0 ? ' +' : ' ') + delta + '  ';
            console.log(prefix + describe(source) + (target ? ' → ' + describe(target) + '。' + reason : '。'));
        }
    }
} else if (command === 'preview' && args.length > 1) {
    const [partner,...candidates] = args.map(resolveRole);
    console.log('假设队友为' + label(partner) + '。显示 D-037 配合倍率，全部候选均参与。');
    for (const row of previewTeam(candidates,partner)) {
        console.log('\n' + label(row.id), row.status, teamWeight(row.status) + ' 倍');
        const lines = new Map();
        for (const item of row.links) {
            const prefix = '  [' + item.kind + '] ' + describe(item.source) + ' → ' +
                (item.target ? describe(item.target) : label(item.recipient));
            lines.set(prefix, (lines.get(prefix) || '') + item.reason);
        }
        for (const [prefix, reason] of lines) console.log(prefix + '。' + reason);
    }
} else {
    console.error('用法  node scripts/team-fit.mjs check | list | show <角色> | preview <队友> <候选> ... | matchup zhu <候选> ... | matchup fan|nei <主公> <候选> ...');
    process.exitCode = 1;
}
