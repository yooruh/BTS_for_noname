#!/usr/bin/env node
// 分支清单保留未自动判定的范围。只比较能从实现和文本明确提取的量。
import assert from 'node:assert/strict';
import { relative } from 'node:path';
import { loadAllRoleMods } from './lib/roles.mjs';
import { collectProfiles } from './generate.mjs';
import { skillProfiles } from '../source/generated/skillProfiles.js';

const roles = [...await loadAllRoleMods()].map(([path,mod])=>({ file:relative('.',path).replaceAll('\\','/'),mod }));
const globals = await import('../source/rules/globalrules.js');
const buffs = await import('../source/rules/globalBuffs.js');
const issues = [];
const packs = [globals,buffs,...roles.map(r=>r.mod)];
const glossary = new Map(packs.flatMap(m=>(m.glossary||[]).map(t=>[t.id,t.info])));
const labels = new Set([...glossary.keys(),...packs.flatMap(m=>Object.keys(m.translate||{}))]);
const roleText = [];
for (const {file,mod} of roles) {
    const [owner] = Object.keys(mod.character);
    const hints = [];
    for (const [id,d] of Object.entries({...mod.marks,...mod.skill,...mod.buffSkills})) {
        if ((!d.markKind && !d.mark) || d.markKind==='record') continue;
        const info = glossary.get(d.glossaryId) || d.intro?.content || d.intro?.mark || mod.translate[id+'_info'];
        if (!info) issues.push(file+' 标记缺提示 '+id);
        hints.push({id,glossaryId:d.glossaryId,info:typeof info==='function'?'动态提示':info});
    }
    if (mod.translate.bts_bless_shengge_info?.includes('bts_sk_jinmei'))
        issues.push(file+' 升格提示仍引用尽美');
    const fields = [['intro',mod.intro],...Object.entries(mod.translate),...Object.entries(mod.simpleTranslate||{}),
        ...hints.map(t=>[t.id,t.info])];
    for (const [part,text] of fields) {
        for (const [,key] of String(text).matchAll(/⟨(bts_\w+)⟩/g))
            if (!labels.has(key)) issues.push(file+' '+part+' 引用无效 '+key);
    }
    roleText.push({owner,intro:mod.intro,hints});
}
const source = collectProfiles(roles,globals,issues);
const byRole = new Map(roles.map(r=>[Object.keys(r.mod.character)[0],r]));
const idOf = r=>JSON.stringify([r.role,r.skill,r.timing,r.condition]);
const index = new Map(skillProfiles.map(r=>[idOf(r),r]));
if (index.size !== skillProfiles.length) issues.push('生成索引有重复分支');
const digits = s=>s?.replace(/[一二两三四五六七八九]/g,x=>String('〇一二三四五六七八九'.indexOf(x==='两'?'二':x)));
const parseCost = text=>digits(text)?.match(/(\d+)(?:点)?(?:怒|⟨bts_glossary_nuqi_faq⟩)/)?.[1];
const limits = text=>digits(text)?.match(/出牌阶段限(\d+)次/)?.[1];
const numeric = (fn,method)=>String(fn).replace(/\/\/[^\n]*/g,'').match(new RegExp('\\.'+method+'\\(player,\\s*(\\d+)\\s*\\)'))?.[1];
const probes = {
    bts_sk_rongcha: ['你令其他角色回复','5','+1'],
    bts_sk_fuwu: ['第二轮','获得牌','可'],
    bts_sk_chigui: [/(?:其他角色|他人)被附加/,'异常','诅咒','9'],
};
// 用特征中明确写出的时机核对事件名和监听对象。只合并 group 实际挂载的子技能。
// 不从说明倒推技能定义。复合条件、额外时机和对目标的二次过滤需另行取证。
const timingRules = [
    [/^(?:变身|千叶|卡厄斯兰那)?出牌阶段$/, /出牌阶段(?!开始|结束)/, 'enable.phaseUse'],
    [/^准备阶段(?:开始)?$/, /准备阶段开始/, 'player.phaseZhunbeiBegin'],
    [/^欢愉角色准备阶段$/, /欢愉角色准备阶段/, 'global.phaseZhunbeiBegin'],
    [/^(?:映月)?出牌阶段开始$/, /出牌阶段开始/, 'player.phaseUseBegin'],
    [/^(?:衣匠)?出牌阶段结束$/, /出牌阶段结束/, 'player.phaseUseEnd'],
    [/^(?:自己的|小伊卡)?结束阶段$/, /结束阶段开始/, 'player.phaseJieshuBegin'],
    [/^各回合开始$/, /回合开始/, 'global.phaseBefore'],
    [/^他人回合结束时$/, /其他角色的回合结束|角色的回合结束时，若其不为你/, 'global.phaseAfter'],
    [/^欢愉行动后$/, /执行(?:欢愉行动|⟨bts_glossary_funny_act_faq⟩)后/, 'player.bts_funny_act_after'],
    [/^(?:发动)?终结技后$/, /你发动(?:终结技|⟨bts_glossary_ultimate_faq⟩)后/, 'player.useSkillAfter'],
    [/^他人发动终结技后$/, /其他角色发动.+后/, 'global.useSkillAfter'],
    [/^他人失去体力时$/, /其他角色失去体力时/, 'global.loseHpBegin'],
    [/^将失去体力时$/, /失去的?体力/, 'player.loseHpBegin'],
    [/^(?:自己)?扣减体力后$|^受到伤害或失去体力后$/, /扣减体力后/, 'player.damageEnd','player.loseHpEnd'],
    [/^角色扣血后$/, /角色扣减体力后/, 'global.damageEnd','global.loseHpEnd'],
    [/^(?:(?:自己)?受到伤害|受伤|衣匠受伤)后$/, /受(?:到(?:有来源的)?伤害|伤)后/, 'player.damageEnd'],
    [/^他人受伤后$/, /其他角色受(?:到伤害|伤)后/, 'global.damageEnd'],
    [/^造成伤害后$/, /造成伤害后/, 'source.damageEnd'],
    [/^对他人造成伤害后$/, /对其他角色造成伤害后/, 'source.damageEnd'],
    [/^有护盾的角色受到伤害时$/, /拥有⟨bts_glossary_hudun_faq⟩的角色受到伤害时/, 'global.damageBegin2'],
    [/^受到异常伤害时$/, /受到由异常造成的伤害时/, 'player.damageBegin2'],
    [/^造成伤害前$/, null, 'source.damageBegin1'],
    [/^(?:进入)?濒死时$/, /进入濒死/, 'player.dying'],
    [/^击杀后$/, /杀死.+角色后/, 'source.dieAfter'],
    [/^回复体力后$/, /你回复体力后/, 'player.recoverEnd'],
    [/^回复体力前$/, /你回复体力前/, 'player.recoverBegin'],
    [/^令角色回复体力时$/, /你令.+角色回复体力时/, 'source.recoverBegin'],
    [/^给其他角色回复时$/, /你令.+其他角色回复体力时/, 'source.recoverBefore'],
    [/^他人用杀指定目标后$/, /其他角色使用【杀】指定目标后/, 'global.useCard'],
    [/^他人失去最后一张手牌后$/, /其他角色失去最后一张手牌后/, 'global.loseAfter'],
    [/^诅咒移除后$/, /移除诅咒后/, 'player.removeMark'],
    [/^他人失去属性后$/, /其他角色失去属性后/, 'global.removeMark'],
    [/^他人附加异常后$/, /其他角色附加异常后/, 'global.addMark'],
    [/^角色因伤害失去护盾后$/, /因受到伤害而移除/, 'global.bts_shield_removed'],
    [/^锦囊结算后$/, /锦囊牌结算后/, 'player.useCardAfter'],
    [/^伤害结算后$/, /伤害结算后/, 'global.damageEnd'],
    [/^其他共舞角色造成伤害后$/, /其他角色造成伤害后/, 'global.damageEnd'],
    [/^用杀或弃杀后$/, /使用【杀】或弃置【杀】后/, 'player.useCard','player.discardAfter'],
    [/^小伊卡召唤或离场时$/, /被召唤时.+离场时/, 'player.bts_pet_add','player.bts_pet_remove'],
    [/^晴空乐手登场时$/, /登场时/, 'player.bts_pet_add'],
    [/^晴空乐手离场时$/, /移除后/, 'player.bts_pet_remove'],
    [/^长夜重复召唤时$/, /重复召唤时/, 'player.bts_pet_add'],
    [/^计算距离时$/, /距离/, 'mod.globalTo'],
    [/^计算手牌上限时$/, /手牌上限/, 'mod.maxHandcard'],
    [/^变身波次取消或跳过时$/, null, 'global.phaseCancelled','global.phaseSkipped'],
    [/^弑魂额外回合结束时$/, null, 'global.phaseEnd','global.dieAfter','global.phaseCancelled','global.phaseSkipped'],
    [/^变身波次回合结束时$/, null, 'global.phaseEnd'],
];

function eventsOf(id, def) {
    const enabled = new Set();
    const add = (scope, values) => {
        for (const value of [values].flat()) if (typeof value === 'string') enabled.add(scope+'.'+value);
    };
    for (const [scope, values] of Object.entries(def.trigger || {})) add(scope, values);
    add('enable', def.enable);
    for (const [key, fn] of Object.entries(def.mod || {})) if (typeof fn === 'function') add('mod', key);
    for (const [key, sub] of Object.entries(def.subSkill || {})) {
        const subId = id+'_'+key;
        if ([def.group].flat().includes(subId)) {
            for (const event of eventsOf(subId, sub)) enabled.add(event);
        }
    }
    return enabled;
}

// 同时对照两种说明，防止修订简述时遗漏完整说明中的主体、前提和顺序。
const compound = {
    bts_sk_jiaren: /受到有来源的伤害后.*若.*可.*对.*用.*杀/,
    bts_sk_yueshou: /使用实体牌.*目标不含你.*包括无目标.*未在场/,
    bts_sk_lvexi: /存活角色不多于2名/,
    bts_sk_zhue: /^其他.*角色受到伤害后/,
    bts_sk_tianhuo: /若其(?:当前)?有手牌.*所选角色|若其(?:当前)?有手牌.*所选目标/,
    bts_sk_fenghao: /先令其附加1层随机.*再.*2层/,
    bts_sk_shiyue: /首次发动后.*你与任意名其他角色.*你与这些角色各执行一个额外回合/,
    bts_sk_zhouli: /未在场.*召唤.*bts_sk_aishi.*bts_glossary_yizhi_faq/,
    bts_sk_yulu: /不少于8枚.*仍存活.*移除全部/,
    bts_sk_xuechou: /达到你的体力上限.*X为你.*祝福前的体力上限.*在场.*至少1枚/,
};

const scenarios = {
    't16-evidence': [...Object.keys(probes),'bts_sk_xingqun','bts_sk_jiaren','bts_sk_yueshou'],
    't16-rulings': ['bts_sk_zhouli','bts_sk_shiyue'],
    't14-counter': ['bts_sk_zhitong','bts_sk_qiangkou','bts_sk_mosuo','bts_sk_chanyin','bts_sk_kanxi','bts_sk_zhongshu'],
    't16-costs': ['bts_sk_huoying','bts_sk_luandie','bts_sk_jinmei','bts_sk_xueji','bts_sk_shihun','bts_sk_tiancai'],
};

// 用独立的座次环运行实际 filter。四个位依次代表本阶段血棘、本回合弑魂、天裁和本阶段的星启强化。
function historyMismatch(skill, filter) {
    for (const others of [0,1,3]) for (const hand of [0,1,2,3,6,7]) for (let mask=0;mask<16;mask++) {
        // 环尾再放一名仍存活且没有 undist 的暂离者，不能计入费用或候选。
        const seats = Array.from({length:others+2},(_,i)=>({
            playerid:String(i), getNext:()=>seats[(i+1)%seats.length], isAlive:()=>true, isIn:()=>i<=others, hasSkill:()=>false,
        }));
        const used=[];
        if (mask & 2) used.push({skill:'bts_sk_shihun'});
        if (mask & 4) used.push({skill:'bts_sk_tiancai'});
        const player=Object.assign(seats[0],{
            getStorage:key=>({'bts_mk_fanshi_duel-play':mask&1,'bts_mk_fanshi_draw-play':mask>>3})[key],
            countCards:zone=>zone==='h'?hand:0,
            getHistory:(type,fn)=>type==='useSkill'?used.filter(fn):[],
        });
        const canFollow = [0,8,12].includes(mask);
        const expected = skill==='bts_sk_xueji' ? canFollow && hand>=2
            : skill==='bts_sk_shihun' ? canFollow && others>0 && hand>=others
            : [0,8].includes(mask) && hand<7 && others>0;
        if (!!filter({},player)!==expected) return JSON.stringify({others,hand,mask,expected});
    }
    return null;
}

function inspect(row,def,full,brief,defs={}) {
    const errors=[], checks=[], manual=[];
    function check(field,ok,detail) {
        if (ok) checks.push(field);
        else errors.push(field+' '+detail);
    }
    if (full) checks.push('完整说明');
    else if (row.skill==='bts_sk_funny_lock'||def.bts_acquire) manual.push('共用或内部技能说明');
    else errors.push('缺完整说明');
    const timing = timingRules.find(([pattern])=>pattern.test(row.timing));
    if (timing) {
        const [, wording, ...events] = timing;
        const actual = eventsOf(row.skill, def);
        check('监听时机', events.every(e=>actual.has(e)), row.timing+' 需要 '+events.join('、')+'，实际 '+[...actual].join('、'));
        if (wording) check('说明时机', wording.test(full || ''), row.timing+' / '+full);
    }
    // 自动触发与后续可选效果分开。复合技能只看本分支实际挂载的监听者。
    if (row.choice?.startsWith('自动') && (def.trigger || timing) && full) {
        const auto = (skill) => skill.forced === true || skill.silent === true;
        if (timing) {
            const events = timing.slice(2);
            const listeners = [def,...Object.entries(def.subSkill||{})
                .filter(([key])=>[def.group].flat().includes(row.skill+'_'+key)).map(([,skill])=>skill)];
            const handlers = listeners.filter(skill=>skill.trigger && events.some(event=>
                eventsOf('',{trigger:skill.trigger}).has(event)));
            if (handlers.length) check('自动触发', handlers.every(auto), row.timing+' 缺少强制触发');
        } else {
            check('自动触发',auto(def),row.timing+' 主技缺少强制触发');
        }
        if (row.condition?.includes('锁定') && !timing?.slice(2).some(e=>!eventsOf('',{trigger:def.trigger}).has(e))) {
            check('锁定说明',full.includes('锁定技'),full);
        }
    }
    if (row.timing==='造成或受到伤害后' && row.tags.includes('消耗异常')) {
        const mark = Object.values(defs).find(d=>d.markKind==='bless' && d.glossaryId && full?.includes(d.glossaryId));
        const listened = eventsOf('',mark || {});
        check('祝福伤害双方',mark?.forced && listened.has('player.damageEnd') && listened.has('source.damageEnd')
            && glossary.get(mark.glossaryId)?.includes('造成或受到伤害后'),full);
    }
    if (row.tags.includes('授予标记') && row.acquire===row.timing) {
        check('授予标记',def.mark===true && typeof def.util?.eligible==='function' &&
            Object.values(defs).some(d=>String(d.content).includes("addSkills('"+row.skill+"')")),row.acquire);
    }
    if (row.timing==='欢愉行动中' && row.tags.includes('需要升格')) {
        check('欢愉加值',def.bts_funny_value_bonus===1 && [row.effect,full,brief].every(t=>/加一|\+1/.test(t)),full);
    }
    // 手牌转化必须同时满足牌区、张数、来源牌与目标牌。排除注释中的条件。
    const handSha = def.position==='h' && def.selectCard===1 &&
        /get\.name\(card\)\s*===\s*['"]sha['"]/.test(String(def.filterCard).replace(/\/\/[^\n]*/g,''));
    if (row.timing==='乐土期间' && row.tags.includes('需要手牌杀')) {
        check('手牌转化',handSha && def.viewAs?.name==='juedou'
            && /手牌【杀】当【决斗】/.test(full),full);
    }
    if (row.timing==='觉醒后用牌' && row.tags.includes('拆牌')) {
        check('拆牌转化',handSha && def.viewAs?.name==='guohe' && full?.includes('【杀】视为【过河拆桥】'),full);
    }
    if (row.tags.includes('需要黑杀') && row.timing==='用杀时') {
        const fn=String(def.mod?.cardUsable).replace(/\/\/[^\n]*/g,'');
        check('出杀次数', /black[^;]*num\s*\+\s*3/.test(fn) && /red[^;]*num\s*-\s*1/.test(fn)
            && /黑.+\+3.+红.+-1/.test(full) && /黑.+\+3.+红.+-1/.test(brief),full);
    }
    if (row.tags.includes('距离') && row.timing==='长夜在场时') {
        const fn = String(def.mod?.globalTo).replace(/\/\/[^\n]*/g,'');
        check('距离修正',/return -1000/.test(fn) && /return distance\s*\+\s*1/.test(fn) && /距离极近.+距离时?\+1/.test(full),full);
    }
    if (row.skill==='bts_sk_chigui') {
        check('残梦词条方向',glossary.get('bts_glossary_canmeng_faq')?.includes('他人被附加'),row.skill);
    }
    if (!timing && def.trigger) manual.push('监听对象和时机需结合上下文复核');
    if (!brief) manual.push('无独立简述');
    if (def.enable==='phaseUse' && Number.isFinite(def.usable)) {
        check('限次',Number(limits(full))===def.usable,'实现 '+def.usable+'，原文 '+full);
        if (limits(brief)) check('简述限次',Number(limits(brief))===def.usable,brief);
    }
    if (row.choice==='可选' && def.cost && !def.forced) {
        check('可拒绝',!/^锁定技/.test(full)&&!/^锁/.test(brief),'cost 可取消，原文 '+full+' / '+brief);
    }
    if (['bts_sk_xueji','bts_sk_shihun','bts_sk_tiancai'].includes(row.skill)) {
        const mismatch=historyMismatch(row.skill,def.filter);
        check('阶段与回合历史',!mismatch,mismatch);
        const texts=[row.condition,full,brief];
        check('历史说明',texts.every(t=>t?.includes('本回合未发动弑魂') &&
            (row.skill==='bts_sk_xueji'||t.includes('本阶段未发动血棘')) &&
            (row.skill==='bts_sk_tiancai'?t.includes('和天裁'):/未发动天裁.+本阶段因?天裁/.test(t))),texts.join(' / '));
    } else if (def.enable==='phaseUse' && String(def.filter).includes('getHistory')) manual.push('另有回合历史限制');
    const fee = numeric(def.content,'loseAngry');
    const body = fn=>String(fn).replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
    if (['bts_sk_jinmei','bts_sk_gongzheng','bts_sk_chonggao'].includes(row.skill)) {
        check('升格来源',!body(def.content).includes('shengge') &&
            ![full,brief].some(t=>/升格|shengge/.test(t)),row.skill);
    }
    if (row.skill==='bts_sk_huoying') {
        check('动态支付',[def.filter,def.content,def.ai?.order].every((fn,i)=>
            body(fn).includes("Math.min(2,player.countMark('bts_mk_huoying-time'))") &&
            body(fn).includes((i===1?'loseAngry':'getAngry')+'(player,3+n)')) &&
            /3加.+至多加2/.test(row.cost) && [full,brief].every(t=>/3\+X.+至多为?2/.test(t)),row.cost);
        check('后续阶段',eventsOf(row.skill,def).has('player.phaseJieshuBegin') &&
            [full,brief,row.effect].every(t=>t?.includes('结束阶段开始时')),row.effect);
    } else if (row.skill==='bts_sk_luandie') {
        const pay=body(def.content);
        check('动态支付',pay.includes("Math.min(5,target.countMark('bts_abnormal_luandie'))") &&
            pay.includes("removeAbnormal(target,'luandie',x)") && pay.includes('loseAngry(player,5-x)') &&
            [row.cost,full,brief].every(t=>parseCost(t)==='5' && t?.includes('至多5层')),row.cost);
    } else if (row.skill==='bts_sk_jinmei') {
        const pay=body(def.content);
        check('动态支付',numeric(def.filter,'getAngry')==='2' && numeric(def.filterTarget,'getAngry')==='4' &&
            body(def.filterTarget).includes('||canDiscardCards(player,target)') &&
            /letn=2;.+!canDiscardCards\(player,target\)\)n=4;.+loseAngry\(player,n\)/.test(pay) &&
            ['2怒','4怒'].includes(row.cost) && row.condition.startsWith(row.cost) &&
            [full,brief].every(t=>['2','4'].every(n=>new RegExp(n+'点?⟨bts_glossary_nuqi_faq⟩').test(t)) &&
                /均有可弃置?的手牌或装备牌/.test(t)),row.cost);
    } else if (row.tags.includes('怒气终结技')) {
        if (!fee || row.cost==='无') manual.push('动态费用或多分支');
        else {
            check('支付',parseCost(row.cost)===fee,'特征 '+row.cost+'，实现 '+fee);
            check('完整怒气',parseCost(full)===fee,'实现 '+fee+'，原文 '+full);
            if (parseCost(brief)) check('简述怒气',parseCost(brief)===fee,brief);
            const filter = numeric(def.filter,'getAngry'), order = numeric(def.ai?.order,'getAngry');
            if (filter) check('门槛',filter===fee,filter+' / '+fee);
            if (order && order!==fee) manual.push('AI 策略阈值 '+order+'，实际费用 '+fee);
            else if (order) checks.push('AI 门槛');
        }
    }
    const otherOnly = /return\s+target\s*!==?\s*player\b(?!\s*\|\|)/.test(String(def.filterTarget));
    if (otherOnly && typeof def.selectTarget!=='function') check('排除自己',row.target!=='可选自身' && row.target!=='自身',row.target);
    if (def.selectTarget != null && full) {
        const range = digits(full).match(/(至少1|1至\d+|至多\d+|1|任意)名/);
        const [min,max] = Array.isArray(def.selectTarget)?def.selectTarget:[def.selectTarget,def.selectTarget];
        if (range && typeof min==='number' && min>=0 && !/ui\.selected/.test(String(def.filterTarget))) {
            const value=range[1];
            const upper=value==='至少1'||value==='任意'?Infinity:Number(value.split(/至多|至/).at(-1));
            check('目标数',max===upper && (value==='任意'||min===1),'实现 '+min+'~'+max+'，原文 '+full);
        } else manual.push('目标取决于上下文');
    }
    if (row.timing==='其他角色终结技后' && /event\.player\s*!==\s*player/.test(String(def.filter)))
        check('终结技来源',/其他角色|他人/.test(full),full);
    const condition=compound[row.skill];
    if (condition) check('复合条件',condition.test(full)&&condition.test(brief),full+' / '+brief);
    if (row.skill==='bts_sk_zhongshu') {
        check('减伤条件',row.tags.includes('减自身伤害') && row.condition.includes('其他存活同势力角色'),row.condition);
        for (const [kind,text] of [['完整',full],['简述',brief]]) {
            check(kind+'减伤条件',/体力值不大于1且场上有其他存活同势力角色/.test(text),text);
            check(kind+'手牌上限',text?.includes('手牌上限为你的体力上限'),text);
        }
    }
    for (const token of probes[row.skill] || []) {
        const matches = text=>typeof token==='string'?text?.includes(token):token.test(text);
        check('实机对照词 '+token,matches(full)&&matches(brief),full+' / '+brief);
    }
    return {checks,manual,errors};
}

// 检查器本身用故意写错的费用、目标数和次数回归，测试数据不进入技能定义。
const fixture={choice:'可选',cost:'3怒',tags:['怒气终结技'],target:'其他角色'};
const sample={enable:'phaseUse',usable:1,selectTarget:1,content:'api.loseAngry(player, 3)'};
const good='出牌阶段限一次，失去3点怒气并选择一名其他角色。';
assert.deepEqual(inspect(fixture,sample,good).errors,[]);
for(const [a,b] of [['3点','2点'],['限一次','限两次'],['一名','至少一名']])
    assert.ok(inspect(fixture,sample,good.replace(a,b)).errors.length);
const phase = {skill:'fixture', timing:'准备阶段', tags:[]};
const phaseText = '准备阶段开始时，摸一张牌。';
const sub = {trigger:{player:'phaseZhunbeiBegin'}};
const grouped = {group:['fixture_start'],subSkill:{start:sub}};
assert.deepEqual(inspect(phase,grouped,phaseText).errors,[]);
assert.ok(inspect(phase,{...grouped,group:[]},phaseText).errors.length);
assert.ok(inspect(phase,{trigger:{global:'phaseZhunbeiBegin'}},phaseText).errors.length);
assert.ok(inspect(phase,grouped,'结束阶段开始时，摸一张牌。').errors.length);
const autoRow = {...phase,choice:'自动',condition:'锁定'};
assert.deepEqual(inspect(autoRow,{...sub,forced:true},'锁定技，'+phaseText).errors,[]);
assert.ok(inspect(autoRow,sub,'锁定技，'+phaseText).errors.length);
assert.ok(inspect(autoRow,{...sub,forced:true},phaseText).errors.length);
const active = {skill:'fixture',timing:'出牌阶段',tags:[]};
assert.ok(inspect(active,{enable:'phaseUse'},'结束阶段开始时，摸一张牌。').errors.length);
assert.ok(historyMismatch('bts_sk_xueji',()=>true));
assert.ok(historyMismatch('bts_sk_tiancai',()=>false));
const report=[];
for (const row of source) {
    const { file,mod }=byRole.get(row.role);
    const defs={...mod.skill,...mod.marks,...mod.buffSkills};
    const parent=Object.keys(defs).find(k=>row.skill.startsWith(k+'_') && defs[k].subSkill?.[row.skill.slice(k.length+1)]);
    const def=defs[row.skill] || globals[row.skill] || defs[parent]?.subSkill?.[row.skill.slice(parent.length+1)];
    const key=row.skill+'_info';
    const full=mod.translate[key], brief=mod.simpleTranslate?.[key];
    const result=inspect(row,def,full,brief,defs);
    if (compound[row.skill]) {
        // 分别模拟完整版和简述遗漏条件，确认另一份正确说明不会掩盖错误。
        for (const [a,b] of [['出牌阶段',brief],[full,'出牌阶段']]) {
            assert.ok(inspect(row,def,a,b,defs).errors.some(e=>e.startsWith('复合条件')),row.skill);
        }
    }
    // 已核过的动态费用故意写错上限或档位时，必须归到对应检查项。
    if (result.checks.includes('动态支付')) {
        const wrong=brief.replace(/至多[25]|-4/, '99');
        assert.ok(inspect(row,def,full,wrong,defs).errors.some(e=>e.startsWith('动态支付')),row.skill);
    }
    const branch=idOf(row);
    const current=index.get(branch);
    if (JSON.stringify(current)!==JSON.stringify(row)) result.errors.push('生成索引缺失或过期');
    index.delete(branch);
    const forms=Object.entries({...mod.character,...mod.transformCharacter}).filter(([,v])=>v.skills.includes(row.skill)).map(([k])=>k);
    if ((row.acquire==='初始')!==forms.includes(row.role)) result.errors.push('初始形态不符');
    const marks=roleText.find(t=>t.owner===row.role).hints
        .filter(t=>[full,brief].some(s=>s?.includes(t.id)||(t.glossaryId&&s?.includes(t.glossaryId))))
        .map(t=>t.id);
    for (const problem of result.errors) issues.push(file+' '+branch+' '+problem);
    report.push({file:globals[row.skill]?'source/rules/globalrules.js':file,branch,forms,acquire:row.acquire,
        full,brief,profile:row,ai:!!(def.ai||def.check||def.cost),intro:mod.intro?.includes(row.skill),
        marks, registeredEvents:[...eventsOf(row.skill,def)],
        probe:row.skill==='bts_sk_aha' && row.timing==='准备阶段开始' ? 't16-evidence'
            : Object.keys(scenarios).find(k=>scenarios[k].includes(row.skill))||null,...result});
}
for (const key of index.keys()) issues.push('多余分支 '+key);
const count=f=>report.filter(f).length;
const stats={roles:roles.length,branches:report.length,issues:issues.length,
    hints:roleText.reduce((sum,r)=>sum+r.hints.length,0),
    compared:count(r=>!r.errors.length && r.checks.some(c=>c!=='完整说明')),
    automatic:count(r=>r.checks.includes('自动触发')),locked:count(r=>r.checks.includes('锁定说明')),
    timings:count(r=>r.checks.includes('监听时机')),timingTexts:count(r=>r.checks.includes('说明时机')),
    costs:count(r=>r.checks.includes('支付')),targets:count(r=>r.checks.includes('目标数')),
    history:count(r=>r.checks.includes('阶段与回合历史')),dynamicCosts:count(r=>r.checks.includes('动态支付')),
    limits:count(r=>r.checks.includes('限次')),probes:count(r=>r.probe),
    structuralOnly:count(r=>!r.errors.length && !r.checks.some(c=>c!=='完整说明'))};
if (process.argv.includes('--json')) console.log(JSON.stringify({stats,issues,report,roleText},null,2));
else {
    console.log('技能分支核对',stats);
    for (const issue of issues) console.error(issue);
}
if (issues.length) process.exitCode=1;
