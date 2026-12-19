#!/usr/bin/env node
/**
 * 文档引用与索引审计（只读；默认报告，--strict 失败）。
 *
 * 用法（zip/ 目录运行）：
 *   node scripts/docs-audit.mjs [--strict] [--json]
 *
 * 检查现行文档（文档/*.md、根 AGENTS.md、工具目录说明；文档归档/ 不扫描）：
 *   1. `npm run <script>` 是否存在于 zip/package.json 的 `scripts` 段；若命中 `AIscript` 段
 *      （AI 专用、npm 不识别）则单列为 npm-ai-script 并给出直调命令；
 *   2. `node scripts/...mjs` / `node _others/debug/...mjs` 脚本路径是否存在（按 zip/ 与仓库根双基准解析）；
 *   3. 反引号内的 zip/、_others/、文档/、群友投稿/ 路径是否存在（`_tmp_*` 运行时临时路径除外）；
 *   4. Markdown 链接指向的 .md 是否存在；
 *   5. 文档/README.md 索引是否覆盖全部现行文档，域名、用途、权威、关键词是否合法且不重复；
 *   6. 索引「维护」列登记的生成器是否存在，该文档页首是否有对应的 `> 生成器：` 标识；
 *   7. 《文档》+ 章节号的引用，目标文档是否真有该章节（跳过的历史记录除外）。
 *
 * 不扫描 文档归档/（历史快照，允许过时）。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '..');
const WORKSPACE = resolve(ROOT, '..');
const STRICT = process.argv.includes('--strict');
const JSON_ONLY = process.argv.includes('--json');

const DOC_DIR = join(WORKSPACE, '文档');
const INDEX_FILE = join(DOC_DIR, 'README.md');
const INDEX_COLUMNS = ['文档键', '路径', '域', '用途', '权威', '触发关键词', '维护'];
const PURPOSE_TYPES = new Set(['导航', '规范', '操作参考', '任务流程', '生成清单', '历史记录']);
const AUTHORITIES = new Set(['A', 'B', 'C']);
const DOMAIN_RE = /^T[1-8]$/;
const GENERATOR_MARK = '> 生成器：';
const CN_NUM = '〇一二三四五六七八九十';
const CN_TO_AR = { 〇: '0', 一: '1', 二: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9', 十: '10' };
const SECTION_REF_RE =
    /《([^》\n]{1,40})》\s*((?:§[0-9〇一二三四五六七八九十]+(?:\.[0-9]+)*|[A-Z]\d{0,3}(?:\s*篇)?)(?:\s*[、，,和及与或]\s*(?:§[0-9〇一二三四五六七八九十]+(?:\.[0-9]+)*|[A-Z]\d{0,3}(?:\s*篇)?))*)/g;

const DOC_FILES = [
    ...readdirSync(DOC_DIR)
        .filter((name) => name.endsWith('.md') && statSync(join(DOC_DIR, name)).isFile())
        .map((name) => join(DOC_DIR, name)),
    join(WORKSPACE, 'AGENTS.md'),
    join(WORKSPACE, '_others', 'smoke', 'README.md'),
    join(WORKSPACE, '_others', 'debug', 'TOOLS.md'),
    join(WORKSPACE, '_others', 'debug', 'helper-ext', 'README.md'),
].filter((file) => existsSync(file));

const packageJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const scripts = packageJson.scripts || {};
const aiScripts = packageJson.AIscript || {};
const warnings = [];
// 历史记录与生成专项保留当时结论和旧文档名，不作为现行引用检查对象。
const SKIP_FILES = new Set([
    '文档/迁移工作记录.md',
    '文档/手机端启动问题排查报告.md',
    '文档/太阳神音频差异对照.md',
    '文档/文档变动历史.md',
]);
const ALLOWED_MISSING_SCRIPTS = new Set(['build:android', 'playtest:auto']);
// 占位/示例路径（不是真实文件）。
const SKIP_PATH_RE = /(?:^|\/)(?:xxx|\.\.\.|probe_client\.js|sgsv2_src|太阳神三国杀V2|v1\.11\.6_)/;
// 运行时临时路径：`_tmp_*` 由 dev.mjs（overlay 热修树）、playtest/dev（临时脚本）按需创建，
// 干净工作区里本就不存在。文档可以引用它们，不算失效引用（命名约定见 _others/debug/TOOLS.md）。
// `_others/debug/data/` 是调试运行产物（playtest.jsonl、persist.json 等）：playtest clean 后按需重建，
// 同样不作为失效引用判定。
const RUNTIME_PATH_RE = /(?:^|\/)_tmp_[^/]+(?:\/|$)|(?:^|\/)_others\/debug\/data\//;

function relOf(file) {
    return relative(WORKSPACE, file).replace(/\\/g, '/');
}

function lineOf(text, index) {
    return text.slice(0, index).split(/\r?\n/).length;
}

function add(file, index, kind, detail) {
    addAt(file, lineOf(readFileSync(file, 'utf8'), index), kind, detail);
}

function addAt(file, line, kind, detail) {
    warnings.push({ file: relOf(file), line, kind, detail });
}

function checkPath(file, index, raw, kind) {
    const value = raw
        .trim()
        .replace(/[，。；：、）】》"'`]+$/g, '')
        .replace(/:\d+(?:-\d+)?$/, ''); // 行号锚（zip/extension.js:14）
    if (!value || value.includes(' ')) return;
    if (/[*<>{}?|…]/.test(value)) return; // 通配/占位/命令片段
    if (SKIP_PATH_RE.test(value)) return;
    if (RUNTIME_PATH_RE.test(value)) return;
    if (/^[a-z]+:\/\//i.test(value)) return;
    const candidates = [resolve(WORKSPACE, value)];
    if (!value.endsWith('.md')) candidates.push(resolve(WORKSPACE, `${value}.md`));
    if (candidates.some((candidate) => existsSync(candidate))) return;
    add(file, index, kind, `路径不存在：${value}`);
}

for (const file of DOC_FILES) {
    const rel = relative(WORKSPACE, file).replace(/\\/g, '/');
    if (SKIP_FILES.has(rel)) continue;
    const text = readFileSync(file, 'utf8');

    for (const match of text.matchAll(/npm run ([a-zA-Z0-9:_-]+)/g)) {
        const name = match[1];
        if (ALLOWED_MISSING_SCRIPTS.has(name) || name.includes('xxx')) continue;
        if (Object.hasOwn(scripts, name)) continue;
        if (Object.hasOwn(aiScripts, name)) {
            add(
                file,
                match.index || 0,
                'npm-ai-script',
                `「${name}」在 package.json 的 AIscript 段（AI 专用），npm 只读 scripts → 改用 \`${aiScripts[name]}\``,
            );
            continue;
        }
        add(file, match.index || 0, 'npm-script', `package.json 缺少脚本：${name}`);
    }

    for (const match of text.matchAll(/node\s+([^\s`]+\.(?:mjs|js))/g)) {
        const value = match[1];
        if (/[<>]/.test(value) || value.includes('_tmp_kimi_fanout') || value.includes('xxx')) continue;
        const candidates = [
            value.startsWith('scripts/') ? resolve(ROOT, value) : resolve(WORKSPACE, value),
            resolve(ROOT, value), // 以 zip/ 为基准（`node ../_others/smoke/run-all.mjs` 之类）
            resolve(WORKSPACE, '_others', 'smoke', value),
            resolve(WORKSPACE, '_others', 'debug', value),
        ];
        if (!candidates.some((candidate) => existsSync(candidate))) {
            add(file, match.index || 0, 'script-path', `脚本不存在：${value}`);
        }
    }

    for (const match of text.matchAll(/`([^`\n]+)`/g)) {
        const span = match[1];
        if (span.includes('_tmp_kimi_fanout')) continue;
        for (const pathMatch of span.matchAll(/(?:zip|_others|文档|文档归档|群友投稿)\/[^\s`'"]+/g)) {
            checkPath(file, (match.index || 0) + (pathMatch.index || 0), pathMatch[0], 'path');
        }
    }

    for (const match of text.matchAll(/\]\(([^)]+\.md)\)/g)) {
        const value = match[1].trim();
        if (/^[a-z]+:\/\//i.test(value)) continue;
        const candidate = value.startsWith('/')
            ? resolve(WORKSPACE, value.slice(1))
            : resolve(dirname(file), value);
        if (!existsSync(candidate)) {
            add(file, match.index || 0, 'link', `文档链接不存在：${value}`);
        }
    }
}

// ── 索引契约（文档/README.md 中七列表格）──────────────────────────────────
function stripCell(cell) {
    return cell.replace(/`/g, '').trim();
}

function parseIndex(text) {
    const rows = [];
    let line = 0;
    for (const raw of text.split(/\r?\n/)) {
        line += 1;
        const trimmed = raw.trim();
        if (!trimmed.startsWith('|')) continue;
        const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map(stripCell);
        if (cells.length !== INDEX_COLUMNS.length) continue;
        if (!cells[1].endsWith('.md')) continue;
        rows.push({
            line,
            key: cells[0],
            path: cells[1],
            domain: cells[2],
            purpose: cells[3],
            authority: cells[4],
            keywords: cells[5],
            maintain: cells[6],
        });
    }
    return rows;
}

const indexText = existsSync(INDEX_FILE) ? readFileSync(INDEX_FILE, 'utf8') : '';
const indexRows = parseIndex(indexText);

if (!indexRows.length) {
    addAt(INDEX_FILE, 1, 'index', '索引未解析到七列表格行');
} else {
    const indexed = new Set(indexRows.map((row) => row.path));
    for (const doc of DOC_FILES.filter((file) => dirname(file) === DOC_DIR)) {
        const rel = relOf(doc);
        if (!indexed.has(rel)) addAt(INDEX_FILE, 1, 'index-missing', `索引缺少现行文档：${rel}`);
    }

    const keywordOwner = new Map();
    const seenKeys = new Set();
    for (const row of indexRows) {
        if (!row.key) addAt(INDEX_FILE, row.line, 'index', '文档键为空');
        if (seenKeys.has(row.key)) addAt(INDEX_FILE, row.line, 'index', `文档键重复：${row.key}`);
        seenKeys.add(row.key);
        if (!DOMAIN_RE.test(row.domain)) addAt(INDEX_FILE, row.line, 'index', `域应为 T1–T8：${row.key}`);
        if (!PURPOSE_TYPES.has(row.purpose)) addAt(INDEX_FILE, row.line, 'index', `用途不合法：${row.key} → ${row.purpose}`);
        if (!AUTHORITIES.has(row.authority)) addAt(INDEX_FILE, row.line, 'index', `权威应为 A/B/C：${row.key}`);

        const tokens = row.keywords.split(/[、，,]/).map((token) => token.trim()).filter(Boolean);
        if (!tokens.length) addAt(INDEX_FILE, row.line, 'index-keyword', `触发关键词为空：${row.key}`);
        for (const token of tokens) {
            const norm = token.toLowerCase();
            const owner = keywordOwner.get(norm);
            if (owner && owner !== row.key) {
                addAt(INDEX_FILE, row.line, 'index-keyword', `关键词「${token}」已在 ${owner} 登记`);
            } else {
                keywordOwner.set(norm, row.key);
            }
        }

        if (row.maintain === '手写') continue;
        const candidates = [resolve(WORKSPACE, row.maintain), resolve(ROOT, row.maintain)];
        if (!candidates.some((candidate) => existsSync(candidate))) {
            addAt(INDEX_FILE, row.line, 'generator', `生成器不存在：${row.maintain}（${row.key}）`);
            continue;
        }
        const docPath = resolve(WORKSPACE, row.path);
        if (!existsSync(docPath)) continue; // 路径缺失已在别处报告
        const docText = readFileSync(docPath, 'utf8');
        const markAt = docText.indexOf(GENERATOR_MARK);
        if (!docText.includes(`${GENERATOR_MARK}${row.maintain}`)) {
            addAt(
                docPath,
                markAt < 0 ? 1 : lineOf(docText, markAt),
                'generator',
                markAt < 0
                    ? `缺少生成器标识（索引登记 ${row.maintain}）`
                    : `生成器标识与索引不一致（索引登记 ${row.maintain}）`,
            );
        }
    }
}

// ── 章节号引用：《文档》§x / A13 / A 篇 ─────────────────────────────────
function collectSectionIds(text) {
    const ids = new Set();
    for (const match of text.matchAll(/^#{1,4}\s+(.+)$/gm)) {
        const head = match[1].trim();
        let hit;
        if ((hit = head.match(new RegExp(`^([${CN_NUM}]+)、`)))) ids.add(hit[1]);
        if ((hit = head.match(/^(\d+(?:\.\d+)*)[.、：:\s]/))) ids.add(hit[1]);
        if ((hit = head.match(/^([A-Z])(\d{1,3})?[.、：:\s]/))) ids.add(hit[1] + (hit[2] ?? ''));
        if ((hit = head.match(/^[上下]篇\s*([A-Z])/))) ids.add(`${hit[1]} 篇`);
    }
    for (const id of [...ids]) {
        if (CN_TO_AR[id]) ids.add(CN_TO_AR[id]);
        const back = Object.entries(CN_TO_AR).find(([, ar]) => ar === id);
        if (back) ids.add(back[0]);
    }
    return ids;
}

const sectionTargets = new Map();
for (const file of DOC_FILES) {
    const text = readFileSync(file, 'utf8');
    const targets = { file, ids: collectSectionIds(text) };
    for (const name of [basename(file, '.md'), (text.match(/^#\s+(.+)$/m) || [])[1]?.trim()]) {
        if (name) sectionTargets.set(name, targets);
    }
}

for (const file of DOC_FILES) {
    if (SKIP_FILES.has(relOf(file))) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(SECTION_REF_RE)) {
        const name = match[1].replace(/^.*\//, '').replace(/\.md$/, '').trim();
        const target = sectionTargets.get(name);
        if (!target) continue; // 非现行文档，交由路径检查处理
        for (const raw of match[2].split(/[、，,和及与或]/)) {
            const spec = raw.trim();
            if (!spec) continue;
            const id = spec.replace(/^§/, '').replace(/\s*篇$/, ' 篇');
            if (!target.ids.has(id)) {
                add(file, match.index || 0, 'section', `《${name}》${spec} 在目标文档中不存在`);
            }
        }
    }
}

// ── 8. 《裁定台账》条目校验：编号、状态、取代链、落地键与试行条件 ─────────
const RULING_LEDGER = join(DOC_DIR, '裁定台账.md');
if (existsSync(RULING_LEDGER)) {
    const ledgerText = readFileSync(RULING_LEDGER, 'utf8');
    const ledgerLines = ledgerText.split(/\r?\n/);
    const sourceText = (() => {
        const parts = [];
        const walk = (dir) => {
            if (!existsSync(dir)) return;
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                const p = join(dir, entry.name);
                if (entry.isDirectory()) walk(p);
                else if (entry.name.endsWith('.js') || entry.name.endsWith('.json')) {
                    parts.push(readFileSync(p, 'utf8'));
                }
            }
        };
        walk(join(ROOT, 'source'));
        return parts.join('\n');
    })();
    const statusRe = /^(生效|试行|已被 D-\d{3} 取代)$/;
    const pendingWordRe = /(待确认|待定夺|待裁定|待定)(?!期|时|向)/;
    const rows = new Map();
    const rowLines = new Map();
    ledgerLines.forEach((line, index) => {
        const idMatch = line.match(/^\|\s*(D-\d{3})\s*\|/);
        if (!idMatch) return;
        const id = idMatch[1];
        const cells = line.split('|').slice(1, -1).map((c) => c.trim());
        const lineNo = index + 1;
        if (rows.has(id)) addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账编号重复：${id}`);
        if (cells.length !== 7) {
            addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 应为 7 列，实际 ${cells.length} 列`);
            if (!rows.has(id)) {
                rows.set(id, { line: lineNo, status: '', malformed: true });
                rowLines.set(id, lineNo);
            }
            return;
        }
        const [, topic, status, conclusion, landing, review, evidence] = cells;
        rows.set(id, { line: lineNo, topic, status, conclusion, landing, review, evidence });
        rowLines.set(id, lineNo);
        if (!statusRe.test(status)) {
            addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 状态非法：${status}`);
        }
        if (!topic || !conclusion || !landing || !evidence) {
            addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 必填列存在空值`);
        }
        if (status === '试行') {
            if (!review || review === '—') {
                addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 为试行但缺少复核条件`);
            }
        } else if (status === '生效' && review && review !== '—') {
            addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 非试行条目复核条件应为「—」`);
        }
        if ((status === '生效' || status === '试行') && (pendingWordRe.test(conclusion) || pendingWordRe.test(review))) {
            addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 仍含待定措辞，应先完成裁定或标为试行并写复核条件`);
        }
        for (const token of landing.match(/\bbts_[a-z0-9_]+\b/g) || []) {
            if (!sourceText.includes(token)) {
                addAt(RULING_LEDGER, lineNo, 'ruling', `裁定台账 ${id} 落地位置引用的键不存在：${token}`);
            }
        }
    });
    const ids = [...rows.keys()].sort();
    if (!ids.length) addAt(RULING_LEDGER, 1, 'ruling', '裁定台账没有 D-xxx 条目');
    ids.forEach((id, index) => {
        const expected = `D-${String(index + 1).padStart(3, '0')}`;
        if (id !== expected) {
            addAt(RULING_LEDGER, rowLines.get(id), 'ruling', `裁定台账编号不连续：期望 ${expected}，实际 ${id}`);
        }
    });
    const chainState = new Map();
    const checkChain = (id, trail = []) => {
        if (chainState.get(id) === 'ok') return true;
        if (chainState.get(id) === 'visiting') {
            addAt(RULING_LEDGER, rowLines.get(id), 'ruling', `裁定台账取代链成环：${[...trail, id].join(' → ')}`);
            chainState.set(id, 'error');
            return false;
        }
        const row = rows.get(id);
        if (!row) return false;
        const targetMatch = String(row.status || '').match(/^已被 (D-\d{3}) 取代$/);
        if (!targetMatch) {
            chainState.set(id, 'ok');
            return true;
        }
        const target = targetMatch[1];
        if (!rows.has(target)) {
            addAt(RULING_LEDGER, row.line, 'ruling', `裁定台账 ${id} 的取代目标不存在：${target}`);
            return false;
        }
        if (target === id) {
            addAt(RULING_LEDGER, row.line, 'ruling', `裁定台账 ${id} 不能取代自身`);
            return false;
        }
        chainState.set(id, 'visiting');
        const ok = checkChain(target, [...trail, id]);
        chainState.set(id, ok ? 'ok' : 'error');
        return ok;
    };
    for (const id of ids) checkChain(id);
}

if (JSON_ONLY) {
    console.log(JSON.stringify({ tool: 'bts-docs-audit', files: DOC_FILES.length, warnings }, null, 2));
} else {
    if (warnings.length) {
        for (const warning of warnings) {
            console.log(`[WARN docs:${warning.kind}] ${warning.file}:${warning.line} — ${warning.detail}`);
        }
        console.log(`\ndocs-audit：${warnings.length} 处待修（默认报告；加 --strict 作为失败闸门）。`);
    } else {
        console.log(`[OK] docs-audit：${DOC_FILES.length} 份现行文档未发现失效引用。`);
    }
}

if (STRICT && warnings.length) process.exitCode = 1;
