import assert from 'node:assert/strict';
import { scanRole } from './ratchet.mjs';

// 与 --ratchet 共用检测入口，只在内存中构造反例，不污染角色包。
export function checkRatchetCases(matchingBrace) {
    const wind = 'bts/roles/huangjinyi/fengjin.js';
    const worth = 'export function qingkongWorth(player, target) {}';
    const skill = "const skill = { bts_sk_local: { util: {} } };";
    const terms = 't.isAlive() && t !== player && get.attitude(player, t) < 0';
    const pay = extra => `const skill = { bts_sk_test: {
        enable: 'phaseUse', filterCard() { return true; }, ${extra}
        async content(event, trigger, player) { await player.discard(event.cards); }
    } };`;
    const cases = [
        [worth, [], wind],
        [worth + '\n' + worth, ['worth'], wind],
        [worth, ['worth'], wind.replace('bts/', 'diy/')],
        ['const healWorth = () => 0;', ['worth']],
        ['const ops = { async newWorth() {} };', ['worth']],
        ['export function pickTarget(player) { return player; }', []],
        ['const ops = { newWorth: p => p.hp };', ['worth']],
        ['const ops = { newWorth: async function() {} };', ['worth']],
        ['lib.skill?.bts_sk_other.util.go()', ['util']],
        ["lib.skill['bts_sk_other']['util'].go()", ['util']],
        ["export const marks = { bts_mk_here: { util: {} } }; lib.skill['bts_mk_here'].util.go()", []],
        [skill.replace('util: {}', 'subSkill: { test: { util: {} } }') + 'lib.skill.bts_sk_local_test.util.run()', []],
        [skill + "lib.skill['bts_sk_local'].util.run()", []],
        [skill + "lib.skill['bts_sk_other'].util.run()", ['util']],
        ['const translate = { bts_sk_other: {} }; lib.skill.bts_sk_other?.util.run()', ['util']],
        ['// lib.skill.bts_sk_other.util\nconst msg = "function newWorth() {}";', []],
        ['// audit-ratchet: skip\nfunction rareWorth() {}', ['worth:skip']],
        ['const msg = "audit-ratchet: skip";\nfunction rareWorth() {}', ['worth']],
        ...['hasPlayer', 'countPlayer', 'filterPlayer', 'players.filter', 'players.some'].map(
            method => [`game.${method}((t) => ${terms},)`, ['enemy']],
        ),
        ['game.hasPlayer(t => t !== player && /* 阵营 */ get.attitude(player,t)<0 && t.isAlive())', ['enemy']],
        [`game.filterPlayer(t => (${terms}))`, ['enemy']],
        [`game.hasPlayer(t => { return ${terms}; })`, ['enemy']],
        [`game.players.filter(t => (${terms}) && t.canUse(card, player))`, []],
        [`game.players.every(t => ${terms})`, []],
        [`game.hasPlayer(t => ${terms} && t.hp < 2)`, []],
        [`game.hasPlayer(t => ${terms}, true)`, []],
        [`game.players.filter(t => ${terms.replace('isAlive', 'isIn')})`, []],
        [`game.hasPlayer(t => ${terms.replace('!== player', '!== owner')})`, []],
        [`game.hasPlayer(t => ${terms.replace('< 0', '> 0')})`, []],
        [pay(''), ['payment']],
        [pay('').replace('await player.discard(event.cards)', 'const cards = event.cards || [], n = cards.length; await player.discard(cards)'), ['payment']],
        [pay('').replace('await player.discard(event.cards)', 'const cards = event.cards.slice(); await player.discard(cards)'), []],
        [pay('subSkill: { next: { discard: false } },'), ['payment']],
        [pay('subSkill: { next: { enable: "phaseUse" } },').replace("enable: 'phaseUse',", ''), []],
        [pay('discard: false,'), []],
        [pay('lose: false,'), []],
        [pay('viewAs: { name: "sha" },'), []],
        [pay('').replace("enable: 'phaseUse'", "trigger: { player: 'phaseBegin' }"), []],
    ];
    for (const [source, expected, rel] of cases) {
        const results = scanRole(source, rel, matchingBrace);
        assert.deepEqual(results.map(x => x.rule + (x.skipped ? ':skip' : '')), expected, source);
    }
    return cases.length;
}
