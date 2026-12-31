#!/usr/bin/env node

/**
 * 崩铁杀 开发↔安装目录同步脚本。
 * 以源目录 Directory.json 为唯一同步依据：只同步清单列出的文件，逐字节比对
 *（Buffer.equals）决定是否复制；清单外一律不同步。
 *
 * 用法:
 *   node scripts/sync.mjs install         dev → 已安装目录（本机配置 installed）
 *   node scripts/sync.mjs export          已安装[0] → dev + 已安装[1]
 *   node scripts/sync.mjs mirror          zip/source → 冒烟镜像 source
 *   node scripts/sync.mjs <cmd> --dry-run 仅预览将更新的文件
 *   node scripts/sync.mjs --interactive   交互菜单（人类调试用；AI 勿用）
 */

import {
    existsSync,
    mkdirSync,
    readFileSync,
    readdirSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { join, resolve, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { log } from './lib/shared.mjs';
import { menu, closeInteractive, wantsInteractive } from './lib/interactive.mjs';
import { devRoot, installed, pack as packConfig } from './lib/dev-config.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SELF_PATH = fileURLToPath(import.meta.url);

/** 读取源目录的 Directory.json，返回文件相对路径（正斜杠）列表；缺失/解析失败返回 null */
function readManifest(srcRoot) {
    const manifestPath = join(srcRoot, 'Directory.json');
    if (!existsSync(manifestPath)) return null;
    try {
        return Object.keys(
            JSON.parse(readFileSync(manifestPath, 'utf-8')),
        ).sort();
    } catch {
        return null;
    }
}

/** 同步单个清单文件：有差异才写；返回 'changed' | 'same' | 'missing' */
function syncManifestFile(src, dest, dryRun) {
    if (!existsSync(src)) return 'missing';
    const srcBuf = readFileSync(src);
    const same = existsSync(dest) && readFileSync(dest).equals(srcBuf);
    if (same) return 'same';
    if (!dryRun) {
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, srcBuf);
    }
    return 'changed';
}

/**
 * 按 Directory.json 清单同步 srcRoot → destRoot：只同步清单中存在的文件。
 * 结果按顶层段聚合，返回 {file, changed, fileCount, missingCount}[]。
 */
function syncByManifest(srcRoot, destRoot, manifest, dryRun) {
    const buckets = new Map(); // 顶层段 -> {changed, total, missing}
    for (const relPath of manifest) {
        const top = relPath.includes('/')
            ? relPath.slice(0, relPath.indexOf('/'))
            : relPath;
        const bucket = buckets.get(top) || { changed: 0, total: 0, missing: 0 };
        const result = syncManifestFile(
            join(srcRoot, relPath),
            join(destRoot, relPath),
            dryRun,
        );
        bucket.total++;
        if (result === 'changed') bucket.changed++;
        else if (result === 'missing') bucket.missing++;
        buckets.set(top, bucket);
    }
    return [...buckets.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([top, { changed, total, missing }]) => ({
            file: top,
            changed: changed > 0,
            fileCount: total,
            missingCount: missing,
        }));
}

/** 打印单个目标的同步结果 */
function reportResults(dest, results, dryRun) {
    for (const r of results) {
        const verb = dryRun ? '将更新' : '已更新';
        const missing =
            r.missingCount > 0
                ? `（另有 ${r.missingCount} 个清单文件源缺失）`
                : '';
        if (r.changed)
            log.ok(`  ${r.file} — ${verb} ${r.fileCount} 个文件${missing}`);
        else if (r.missingCount > 0)
            log.warn(`  ${r.file} — 清单中 ${r.missingCount} 个文件源缺失`);
        else log.info(`  ${r.file} — 已同步（${r.fileCount} 个文件未变化）`);
    }
}

/** 用同一源清单同步一组目标目录 */
function syncToTargets(srcRoot, dests, dryRun) {
    const manifest = readManifest(srcRoot);
    if (!manifest) {
        log.warn(
            `未找到 ${join(srcRoot, 'Directory.json')}，请先运行 node scripts/rebuild.mjs`,
        );
        return [];
    }
    const all = [];
    for (const dest of dests) {
        if (!existsSync(dest)) {
            log.warn(`目标目录不存在，跳过: ${dest}`);
            continue;
        }
        log.info(`同步到: ${dest}`);
        const results = syncByManifest(srcRoot, dest, manifest, dryRun);
        reportResults(dest, results, dryRun);
        all.push({ dest, results });
    }
    return all;
}

/**
 * 演出动画素材注入：`anim/` 不进 Directory.json（不进 Git、不参与在线更新），
 * 只在拓展包档位分发。本机开发时把它注入每个安装目录的 `anim/`，才能直接看到终结技动画。
 * 源目录取 `dev-config.local.json` 的 `pack.animDir`，默认仓库外 `_others/anim-build`。
 * 只复制不删除；export 不回收该目录。
 */
function syncAnimToTargets(dests, dryRun) {
    const srcDir = resolve(packConfig.animDir || resolve(devRoot, '..', '_others', 'anim-build'));
    if (!existsSync(srcDir)) {
        log.info(`未找到动画素材目录（${srcDir}），跳过 anim/ 注入`);
        return;
    }
    const files = walkTree(srcDir, srcDir).filter((rel) => {
        const ext = extname(rel).toLowerCase();
        return ext === '.mp4' || ext === '.webp' || ext === '.png' || rel === 'manifest.json';
    });
    if (files.length === 0) {
        log.info('动画素材目录为空，跳过 anim/ 注入');
        return;
    }
    const verb = dryRun ? '将更新' : '已更新';
    for (const dest of dests) {
        if (!existsSync(dest)) continue;
        let changed = 0;
        let same = 0;
        let bytes = 0;
        for (const rel of files) {
            const src = join(srcDir, rel);
            const target = join(dest, 'anim', rel);
            const buf = readFileSync(src);
            if (existsSync(target) && readFileSync(target).equals(buf)) {
                same++;
                continue;
            }
            if (!dryRun) {
                mkdirSync(dirname(target), { recursive: true });
                writeFileSync(target, buf);
            }
            changed++;
            bytes += buf.length;
        }
        log.ok(
            `  anim — ${verb} ${changed} 个文件` +
                `${same ? `（${same} 个未变化）` : ''}` +
                `${changed ? `，${(bytes / 1024 / 1024).toFixed(1)} MB` : ''}`,
        );
    }
}

/**
 * install：dev → 已安装目录（清单文件 + 演出动画素材）
 * @returns {Array<{dest:string, results:object[]}>}
 */
export function syncInstall({ dryRun = false } = {}) {
    if (installed.length === 0) {
        log.warn(
            '未配置本机安装路径：请创建 scripts/lib/dev-config.local.json（参照 dev-config.local.example.json）',
        );
        return [];
    }
    const result = syncToTargets(devRoot, installed, dryRun);
    syncAnimToTargets(installed, dryRun);
    return result;
}

/**
 * export：已安装[0] → dev + 已安装[1]
 * @returns {Array<{dest:string, results:object[]}>}
 */
export function syncExport({ dryRun = false } = {}) {
    if (installed.length === 0) {
        log.warn(
            '未配置本机安装路径：请创建 scripts/lib/dev-config.local.json（参照 dev-config.local.example.json）',
        );
        return [];
    }
    const source = installed[0];
    if (!existsSync(source)) {
        throw new Error(`未找到导出源: ${source}`);
    }
    return syncToTargets(source, [devRoot, installed[1]], dryRun);
}

const SMOKE_MIRROR_SOURCE = resolve(
    __dirname,
    '..',
    '..',
    '_others',
    'smoke',
    'app',
    'extension',
    '崩铁杀',
    'source',
);

function walkTree(dir, base, out = []) {
    for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        const rel = relative(base, full).replace(/\\/g, '/');
        if (statSync(full).isDirectory()) walkTree(full, base, out);
        else out.push(rel);
    }
    return out;
}

/**
 * mirror：zip/source ↔ 冒烟镜像 source 逐字节同步（双源码树约定，改动须两树一致）。
 * 以 zip/source 为准整体复制到镜像树（非清单式），并报告镜像侧孤儿文件。
 * @returns {{changed: number, missing: number, stale: string[], fileCount: number}}
 */
export function syncMirror({ dryRun = false } = {}) {
    const srcRoot = join(devRoot, 'source');
    const files = walkTree(srcRoot, srcRoot);
    const destRoot = SMOKE_MIRROR_SOURCE;
    let changed = 0;
    const stale = [];
    for (const rel of files) {
        const src = join(srcRoot, rel);
        const dest = join(destRoot, rel);
        const srcBuf = readFileSync(src);
        const same = existsSync(dest) && readFileSync(dest).equals(srcBuf);
        if (same) continue;
        changed++;
        if (!dryRun) {
            mkdirSync(dirname(dest), { recursive: true });
            writeFileSync(dest, srcBuf);
        }
    }
    if (existsSync(destRoot)) {
        const mirrorFiles = new Set(walkTree(destRoot, destRoot));
        for (const rel of mirrorFiles) if (!files.includes(rel)) stale.push(rel);
    }
    log.info(
        dryRun
            ? `镜像（预览）：${changed} 个文件待同步`
            : `镜像已同步：${changed} 个文件`,
    );
    if (stale.length)
        log.warn(`镜像侧孤儿文件 ${stale.length} 个（不在 zip/source）：\n- ${stale.join('\n- ')}`);
    else log.ok('镜像侧无孤儿文件');
    return { changed, stale, fileCount: files.length };
}

function printUsage() {
    console.log(`用法:
  node scripts/sync.mjs install         dev → 已安装目录
  node scripts/sync.mjs export          已安装[0] → dev + 已安装[1]
  node scripts/sync.mjs mirror          zip/source → 冒烟镜像 source（双源码树同步）
  node scripts/sync.mjs <cmd> --dry-run 仅预览将更新的文件
  node scripts/sync.mjs --interactive   交互菜单（人类调试用；AI 勿用）`);
}

async function runInteractive() {
    try {
        const choice = await menu('请选择同步方向:', [
            { label: 'install — dev → 已安装目录', value: 'install' },
            { label: 'export — 已安装[0] → dev + 已安装[1]', value: 'export' },
            { label: 'mirror — zip/source → 冒烟镜像 source', value: 'mirror' },
        ]);
        if (!choice) {
            log.warn('已取消');
            return;
        }
        if (choice.value === 'install') syncInstall({ dryRun: false });
        else if (choice.value === 'export') syncExport({ dryRun: false });
        else syncMirror({ dryRun: false });
    } finally {
        closeInteractive();
    }
}

async function main() {
    const args = process.argv.slice(2);
    const cmd = args[0];
    const dryRun = args.includes('--dry-run') || args.includes('-d');
    try {
        if (wantsInteractive(args)) {
            await runInteractive();
            return;
        }
        if (!cmd) {
            printUsage();
            return;
        }
        const invalid = args.slice(1).find(arg => !['--dry-run', '-d', '--interactive'].includes(arg));
        if (invalid !== undefined) throw Error('不支持参数 ' + invalid + '。预览请使用 --dry-run 或 -d。');
        if (cmd === 'install') {
            syncInstall({ dryRun });
        } else if (cmd === 'export') {
            syncExport({ dryRun });
        } else if (cmd === 'mirror') {
            syncMirror({ dryRun });
        } else {
            printUsage();
            process.exit(1);
        }
        if (dryRun)
            console.log('\n\x1b[33m（预览模式，未写入任何文件）\x1b[0m');
    } catch (error) {
        log.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF_PATH) {
    main().catch((error) => {
        log.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    });
}
