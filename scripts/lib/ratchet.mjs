// 仅识别角色模块中可静态判定的直接写法。路径含包名，避免另一包同名角色误获豁免。
// 依次依赖诅咒层数、生息与桃、致命祝福、离场保护及蓄力友伤。
const specialWorth = new Map([
    ['bts/roles/huangjinyi/fengjin.js', 'qingkongWorth'],
    ['bts/roles/xinghelieshou/liuying.js', 'tianhuoLoseHpWorth'],
    ['bts/roles/yijie/yuanbanlin.js', 'moshuWorth'],
    ['diy/roles/huangjinyi/baie_yingxing.js', 'lichangWorth'],
]);

// 保留行号和字符偏移。静态属性名和 phaseUse 字面量参与匹配，示例文本不参与。
function mask(source, exemptions) {
    const literals = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`/g;
    return source.replace(literals, (part, pos) => {
        if (part.startsWith('/')) {
            const marker = part.search(/audit-ratchet\s*:\s*skip\b/);
            if (marker >= 0) exemptions.add(source.slice(0, pos + marker).split('\n').length);
        } else if (/^.[\w$-]+.$/.test(part)) {
            return part;
        }
        return part.replace(/[^\n]/g, ' ');
    });
}

function* skillEntries(code, start, matchingBrace, prefix = '') {
    const end = matchingBrace(code, start - 1);
    const keys = /['"]?([\w$-]+)['"]?\s*:\s*\{/g;
    keys.lastIndex = start;
    let key;
    while ((key = keys.exec(code)) && key.index < end) {
        const close = matchingBrace(code, keys.lastIndex - 1);
        if (close < 0 || close > end) break;
        const id = prefix + key[1];
        const body = code.slice(keys.lastIndex, close);
        yield { id, start: keys.lastIndex, body };
        const nested = /\bsubSkill\s*:\s*\{/.exec(body);
        if (nested) {
            const subStart = keys.lastIndex + nested.index + nested[0].length;
            yield* skillEntries(code, subStart, matchingBrace, id + '_');
        }
        keys.lastIndex = close + 1;
    }
}

function* skillBlocks(code, matchingBrace) {
    for (const table of code.matchAll(/\bconst\s+(?:skill|buffSkills|marks)\s*=\s*\{/g)) {
        yield* skillEntries(code, table.index + table[0].length, matchingBrace);
    }
}

// 只读技能自身的字段，子技能的 enable、触发技的 cost 和 viewAs 不算主动技支付。
function duplicatePayment(body, matchingBrace) {
    if (!/player\.discard\(/.test(body)) return -1;
    let header = '', content = -1, end = -1;
    for (let i = 0; i < body.length; i++) {
        if (body[i] !== '{') {
            header += body[i];
            continue;
        }
        const close = matchingBrace(body, i);
        if (close < 0) return -1;
        if (/\bcontent\s*\([^)]*\)\s*$/.test(header)) {
            content = i;
            end = close;
        }
        header += '{}';
        i = close;
    }
    if (content < 0 || !/\benable\s*:\s*['"]phaseUse['"]/.test(header) ||
        !/\bfilterCard\s*[:(]/.test(header) ||
        /\b(?:lose|discard)\s*:\s*false|\bviewAs\s*[:(]/.test(header)) return -1;
    // 只跟踪直接引用支付牌数组的常量，不把筛选出的牌或复制的数组算作别名。
    const code = body.slice(content, end);
    const aliases = new Set(['event.cards']);
    for (const hit of code.matchAll(/\bconst\s+([\w$]+)\s*=\s*event\.cards\s*(?:(?:\|\||\?\?)\s*\[\s*\]\s*)?(?=[,;])|\bplayer\.discard\(\s*(event\.cards|[\w$]+)\s*\)/g)) {
        if (hit[1]) aliases.add(hit[1]);
        else if (aliases.has(hit[2])) return content + hit.index;
    }
    return -1;
}

export function scanRole(source, rel, matchingBrace) {
    const exemptions = new Set();
    const code = mask(source, exemptions);
    const issues = [];
    function report(rule, pos, message) {
        const line = code.slice(0, pos).split('\n').length;
        const skipped = exemptions.has(line) || exemptions.has(line - 1);
        issues.push({ rule, line, message, skipped });
    }

    let allowed = specialWorth.get(rel);
    const worth = /\b(?:function\s+([\w$]+Worth)\s*\(|(?:const|let|var)\s+([\w$]+Worth)\s*=|([\w$]+Worth)\s*(?:\([^()]*\)\s*\{|:\s*(?:async\s+)?(?:function\b|(?:\([^()]*\)|[\w$]+)\s*=>)))/g;
    for (const m of code.matchAll(worth)) {
        const name = m[1] || m[2] || m[3];
        if (name === allowed) allowed = null;
        else report('worth', m.index, '新增/重复估值函数 ' + name + '，请复用 aiHelpers');
    }

    const local = new Set();
    for (const skill of skillBlocks(code, matchingBrace)) {
        local.add(skill.id);
        const dup = duplicatePayment(skill.body, matchingBrace);
        if (dup >= 0) report('payment', skill.start + dup, skill.id + ' 已由 useSkill 弃牌，勿再次弃置 event.cards');
    }
    // 静态点号、方括号、可选链均属于直接访问。动态技能 id 留给人工复核。
    const util = /\blib\.skill\s*(?:\??\.\s*([\w$]+)|(?:\?\.)?\[\s*['"`]([\w$-]+)['"`]\s*\])\s*(?:\??\.\s*util\b|(?:\?\.)?\[\s*['"`]util['"`]\s*\])/g;
    for (const m of code.matchAll(util)) {
        const id = m[1] || m[2];
        if (!local.has(id)) report('util', m.index, '跨文件访问 ' + id + '.util，请改用显式接口');
    }

    // 只识别恰好三个合取条件。every 是全称判断，限定目标、额外参数等一律保留。
    const loop = /\bgame\.(hasPlayer|countPlayer|filterPlayer|players\.(?:filter|some))\s*\(/g;
    for (const m of code.matchAll(loop)) {
        const start = m.index + m[0].length;
        const end = matchingBrace(code, start - 1, '(', ')');
        if (end < 0) continue;
        const callback = code.slice(start, end).trim().replace(/,$/, '').trim();
        const arrow = /^(?:\(\s*([\w$]+)\s*\)|([\w$]+))\s*=>\s*([\s\S]+)$/.exec(callback);
        if (!arrow) continue;
        const t = arrow[1] || arrow[2];
        const block = /^\{\s*return[ \t]+([^;{}]+);?\s*\}$/.exec(arrow[3]);
        const expr = (block ? block[1] : arrow[3]).replace(/\s/g, '');
        const terms = (expr.startsWith('(') && expr.endsWith(')') ? expr.slice(1, -1) : expr).split('&&');
        if (terms.length !== 3 || !terms.includes(t + '.isAlive()') ||
            !terms.includes(t + '!==player') || !terms.includes('get.attitude(player,' + t + ')<0')) continue;
        const method = ['hasPlayer', 'players.some'].includes(m[1]) ? 'hasEnemy' : 'enemiesOf';
        const args = m[1].startsWith('players.') ? 'player, true' : 'player';
        const suffix = m[1] === 'countPlayer' ? '.length' : '';
        report('enemy', m.index, '手写敌方遍历，请复用 lib.bts.aiHelpers.' + method + '(' + args + ')' + suffix);
    }
    return issues;
}
