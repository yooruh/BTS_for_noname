// 静态候选清单。只认引擎派发点和扩展注册表，不用监听声明反证事件存在。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

function read(file) {
    return readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, s => s.replace(/[^\n]/g, ' '));
}

function declarations(text, native, custom) {
    const rows = [];
    for (const match of text.matchAll(/\btrigger\s*:\s*\{([^}]*)\}/g)) {
        const line = text.slice(0, match.index).split('\n').length;
        for (const field of match[1].matchAll(/\b(?:player|source|target|global)\s*:\s*(\[[^\]]*\]|[^,]+)/g)) {
            for (const value of field[1].replace(/^\[|\]$/g, '').split(',')) {
                const expr = value.trim();
                if (!expr) continue;
                const name = /^(['"])(\w+)\1$/.exec(expr)?.[2];
                const kind = !name ? 'dynamic' : custom.has(name) ? 'custom' : native.has(name) ? 'native' : 'unknown';
                rows.push({ line, name: name || expr, kind });
            }
        }
    }
    return rows;
}

export function auditTriggers(source, engine) {
    const registry = read(join(source, 'rules/index.js')).match(/const CUSTOM_EVENTS\s*=\s*\[([^\]]*)\]/);
    assert(registry, '未找到 CUSTOM_EVENTS 声明');
    const custom = new Set([...registry[1].matchAll(/['"](\w+)['"]/g)].map(m => m[1]));
    const native = new Set();
    const eventFile = join(engine, 'library/element/gameEvent.js');
    const lifecycle = existsSync(eventFile) ? read(eventFile) : '';
    const content = read(join(engine, 'library/element/content.js'));
    const bare = /emptyEvent\s*\([^)]*\)\s*\{\s*await event\.trigger\(event\.name\)/.test(content);
    if (bare && /event\._triggerTo\s*=[\s\S]*?createEvent\(name, false\)[\s\S]*?setContent\("emptyEvent"\)/.test(content)) {
        for (const m of content.matchAll(/\._triggerTo\(["'](\w+)["']/g)) native.add(m[1]);
    }
    const suffixes = [...lifecycle.matchAll(/\btrigger\((?:this\.name\s*\+\s*)?["'](\w+)["']/g)]
        .map(m => m[1]).filter(s => /^(Before|Begin|End|After|Omitted|Skipped|Cancelled)$/.test(s));
    for (const file of [
        'game/index.js', 'library/element/content.js', 'library/element/player.js',
        'library/element/gameEvent.js', 'library/index.js', '../mode/identity.js',
    ]) {
        if (!existsSync(join(engine, file))) continue;
        const code = read(join(engine, file));
        // cancel/skip 由引擎显式派发；即便禁用自动生命周期的 phase 也有这两种事件。
        for (const m of code.matchAll(/\.createEvent\(\s*['"](\w+)['"]\s*,\s*false\b/g)) {
            for (const suffix of ['Cancelled','Skipped']) if (suffixes.includes(suffix)) native.add(m[1] + suffix);
        }
        if (bare) {
            for (const m of code.matchAll(/const (\w+) = game\.createEvent\(["'](\w+)["'], false[^;]*;([^{}]*?)\1\.setContent\(["']emptyEvent["']\)/g))
                native.add(m[2]);
        }
        for (const m of code.matchAll(/\.trigger\(\s*['"](\w+)['"]\s*\)/g)) native.add(m[1]);
        for (const m of code.matchAll(/\.createEvent\(\s*['"](\w+)['"]\s*(?:\)|,\s*true\b)/g)) {
            for (const suffix of suffixes) native.add(m[1] + suffix);
        }
    }
    // 固定正反样例检查分类器自身；引擎是否保留派发点另由契约探针检查。
    const sample = "trigger: { player: ['phaseUseAfter', 'phaseUseAftre'], global: 'bts_pet_add', source: 'damage' + stage }";
    assert.deepEqual(declarations(sample, new Set(['phaseUseAfter']), new Set(['bts_pet_add'])).map(x => x.kind),
        ['native', 'unknown', 'custom', 'dynamic']);
    console.log('[OK]   事件分类样例：原生、自定义、拼写错误、动态拼接');
    const counts = { native: 0, custom: 0, unknown: 0, dynamic: 0 };
    for (const file of readdirSync(source, { recursive: true }).filter(f => f.endsWith('.js'))) {
        for (const row of declarations(read(join(source, file)), native, custom)) {
            counts[row.kind]++;
            if (row.kind === 'unknown' || row.kind === 'dynamic')
                console.log('[待核对 ' + row.kind + '] ' + file + ':' + row.line + ' ' + row.name);
        }
    }
    console.log('触发事件（信息型，按引用次数）', counts);
}
