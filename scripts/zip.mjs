#!/usr/bin/env node

/**
 * 崩铁杀发布包工具：生成扩展导入包（默认）或在线更新数据包（--code）。
 *
 * 命名、目录分层和发布标记读取 lib/artifacts.mjs；ZIP 写入统一使用 lib/zip-writer.mjs。
 */
import { createHash } from 'node:crypto';
import {
    closeSync,
    existsSync,
    mkdirSync,
    openSync,
    readFileSync,
    readSync,
    renameSync,
    rmSync,
    statSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    artifactFileName,
    artifactReleaseName,
    getDefaultBuildBase,
    resolveBuildLayout,
} from './lib/artifacts.mjs';
import { openZip, makeZipWriter } from './lib/zip-writer.mjs';
import {
    getCurrentReleaseVersion,
    patchVersionJsonArtifact,
    readReleaseManifest,
} from './lib/release.mjs';
import { isValidVersion, log, releaseTag, stripV } from './lib/shared.mjs';
import { menu, prompt, closeInteractive, wantsInteractive } from './lib/interactive.mjs';
import { normalizeCrlfTextFiles, walkDir } from './rebuild.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SELF_PATH = fileURLToPath(import.meta.url);
const DEFAULT_BUILD_BASE = getDefaultBuildBase();
const ZIP_BRANCH = 'zips';

function md5File(path) {
    const hash = createHash('md5');
    const fd = openSync(path, 'r');
    const buf = Buffer.alloc(1024 * 1024);
    try {
        let pos = 0;
        for (;;) {
            const n = readSync(fd, buf, 0, buf.length, pos);
            if (n <= 0) break;
            hash.update(buf.subarray(0, n));
            pos += n;
        }
    } finally {
        closeSync(fd);
    }
    return hash.digest('hex');
}

export function getPackageFiles({ codeOnly = false } = {}) {
    const manifest = walkDir(ROOT, ROOT);
    normalizeCrlfTextFiles();
    return Object.keys(manifest)
        .filter(
            (name) =>
                !codeOnly ||
                (!name.startsWith('image/') && !name.startsWith('audio/')),
        )
        .sort()
        .map((name) => {
            const absolutePath = resolve(ROOT, name);
            const stat = statSync(absolutePath);
            return { name, absolutePath, size: stat.size, mtime: stat.mtime };
        });
}

function resolveArtifactTarget({ codeOnly, explicitVersion, outputDirectory }) {
    const version = explicitVersion
        ? stripV(explicitVersion)
        : getCurrentReleaseVersion(readReleaseManifest());
    const layout = resolveBuildLayout({
        outBase: outputDirectory || DEFAULT_BUILD_BASE,
        version,
    });
    const filename = codeOnly
        ? artifactFileName('update-data-zip', { version })
        : artifactFileName('extension-import-zip', { version });
    const outputPath = join(codeOnly ? layout.updateDir : layout.playerDir, filename);
    return { version, layout, filename, outputPath };
}

export function zipProject({
    codeOnly = false,
    checkOnly = false,
    dryRun = false,
    outputDirectory = null,
    explicitVersion = null,
    forceReleaseVersion = false,
    silent = false,
} = {}) {
    void forceReleaseVersion;
    const { version, layout, filename, outputPath } = resolveArtifactTarget({
        codeOnly,
        explicitVersion,
        outputDirectory,
    });
    const source = explicitVersion ? '命令行指定' : '发布清单';
    const files = getPackageFiles({ codeOnly });
    const totalSize = files.reduce((sum, file) => sum + file.size, 0);

    if (dryRun) {
        return {
            file: filename,
            outputPath,
            version,
            source,
            files,
            totalSize,
            changed: false,
            layout,
        };
    }
    if (checkOnly) {
        if (!existsSync(outputPath)) {
            return {
                file: filename,
                outputPath,
                version,
                source,
                files,
                totalSize,
                changed: true,
                reason: '发布包不存在',
                layout,
            };
        }
        const expected = new Map(files.map((file) => [file.name, file.size]));
        const z = openZip(outputPath);
        let actual;
        try {
            actual = z.entries.filter((e) => !e.isDir);
        } finally {
            z.close();
        }
        const changed =
            actual.length !== expected.size ||
            actual.some((file) => expected.get(file.name) !== file.usize);
        return {
            file: filename,
            outputPath,
            version,
            source,
            files,
            totalSize,
            changed,
            layout,
        };
    }

    mkdirSync(dirname(outputPath), { recursive: true });
    const tmpPath = `${outputPath}.tmp`;
    const zw = makeZipWriter(tmpPath);
    try {
        for (const file of files) zw.addFile(file.name, file.absolutePath);
        zw.finish();
    } catch (err) {
        zw.abort();
        rmSync(tmpPath, { force: true });
        throw err;
    }
    const zipSize = statSync(tmpPath).size;
    const md5 = md5File(tmpPath);
    const unchanged =
        existsSync(outputPath) &&
        statSync(outputPath).size === zipSize &&
        md5File(outputPath) === md5;
    if (unchanged) rmSync(tmpPath, { force: true });
    else renameSync(tmpPath, outputPath);

    const meta = {
        filename,
        size: zipSize,
        md5,
        tag: releaseTag(version),
    };
    if (codeOnly) {
        patchVersionJsonArtifact(version, 'code', { ...meta, branch: ZIP_BRANCH });
    } else {
        patchVersionJsonArtifact(version, 'package', {
            ...meta,
            assetName: artifactReleaseName('extension-import-zip', { version }),
        });
    }
    const result = {
        file: filename,
        outputPath,
        version,
        source,
        files,
        totalSize,
        zipSize,
        md5,
        changed: !unchanged,
        layout,
    };
    if (!silent) {
        log.ok(
            `${filename}：${files.length} 个文件，${(zipSize / 1024 / 1024).toFixed(2)} MB${unchanged ? '（内容未变）' : ''}`,
        );
    }
    return result;
}

function usage() {
    console.log(`用法:
  node scripts/zip.mjs [--code] [--dry-run] [--check] [-o <构建根目录>]
  node scripts/zip.mjs --version <版本号>
  node scripts/zip.mjs --interactive         交互菜单（人类调试用；AI 勿用）

无参数时默认预览（等价 --dry-run，不写入）；带参数则按参数执行。
默认生成扩展导入包 {版本}崩铁杀.zip（_others/build/player/{版本}/）；
--code 生成在线更新数据包 {版本}-code.zip（_others/build/update/{版本}/，不含 image/ 与 audio/）。
-o 指定的目录是构建根（其下生成 intermediate/、player/、update/）。`);
}

function resolveOutputArg(args) {
    const index = Math.max(args.indexOf('-o'), args.indexOf('--out'));
    return index >= 0 && args[index + 1] ? resolve(process.cwd(), args[index + 1]) : null;
}

function runAndReport(opts, args) {
    const result = zipProject(opts);
    if (args.includes('--dry-run')) {
        log.info(
            `${result.file}：${result.files.length} 个文件，${(result.totalSize / 1024 / 1024).toFixed(2)} MB；` +
                `输出 ${result.outputPath}；预览模式未写入`,
        );
    } else if (args.includes('--check')) {
        if (result.changed) {
            log.error(
                `${result.file} 与当前预期文件集不一致：${result.reason || '文件清单或尺寸不符'}（${result.outputPath}）`,
            );
            process.exitCode = 1;
        } else log.ok(`${result.file} 校验通过`);
    }
    return result;
}

async function runInteractive() {
    let outputDirectory = null;
    try {
        for (;;) {
            const choice = await menu('请选择打包方式:', [
                { label: '生成扩展导入包（{版本}崩铁杀.zip，不含引擎）', value: 'full' },
                { label: '生成在线更新数据包（{版本}-code.zip，不含 image/、audio/）', value: 'code' },
                { label: '校验发布包与当前文件集是否一致', value: 'check' },
                { label: '预览打包内容（dry-run，不写入）', value: 'dry' },
                { label: '生成指定版本（--version <版本号>）', value: 'version' },
                { label: `指定构建根目录（当前 ${outputDirectory || DEFAULT_BUILD_BASE}）`, value: 'out' },
            ]);
            if (!choice) {
                log.warn('已取消');
                return;
            }
            if (choice.value === 'out') {
                const d = await prompt('构建根目录（绝对路径，回车取消）: ');
                if (d) outputDirectory = resolve(process.cwd(), d);
                continue;
            }
            if (choice.value === 'version') {
                const v = await prompt('请输入版本号（如 26.8.7.0）: ', { required: true });
                if (!isValidVersion(v)) throw new Error(`无效版本号：${v}`);
                const repo = zipProject({
                    codeOnly: false,
                    outputDirectory,
                    explicitVersion: v,
                });
                log.ok(`已生成 ${repo.file}`);
                return;
            }
            const opts = {
                codeOnly: choice.value === 'code',
                checkOnly: choice.value === 'check',
                dryRun: choice.value === 'dry',
                outputDirectory,
                explicitVersion: null,
                forceReleaseVersion: choice.value === 'check',
            };
            const reportArgs =
                choice.value === 'dry'
                    ? ['--dry-run']
                    : choice.value === 'check'
                      ? ['--check']
                      : [];
            runAndReport(opts, reportArgs);
            return;
        }
    } finally {
        closeInteractive();
    }
}

function main() {
    const args = process.argv.slice(2);
    if (args.includes('--help') || args.includes('-h')) return usage();
    const interactive = wantsInteractive(args);
    if (interactive) {
        runInteractive().catch((error) => {
            log.error(error instanceof Error ? error.message : String(error));
            process.exitCode = 1;
        });
        return;
    }
    const hasAnyFlag = args.some((a) =>
        ['-o', '--out', '--version', '--code', '--check', '--dry-run', '-d'].includes(a),
    );
    if (!hasAnyFlag) {
        log.info('未指定打包参数：默认预览（--dry-run，不写入）；交互模式请加 --interactive');
        args.push('--dry-run');
    }
    const versionIndex = args.indexOf('--version');
    const versionValue =
        versionIndex >= 0 &&
        args[versionIndex + 1] &&
        !args[versionIndex + 1].startsWith('-')
            ? args[versionIndex + 1]
            : null;
    if (versionValue && !isValidVersion(versionValue))
        throw new Error(`无效版本号：${versionValue}`);
    try {
        runAndReport(
            {
                codeOnly: args.includes('--code'),
                checkOnly: args.includes('--check'),
                dryRun: args.includes('--dry-run') || args.includes('-d'),
                outputDirectory: resolveOutputArg(args),
                explicitVersion: versionValue,
                forceReleaseVersion: versionIndex >= 0 && !versionValue,
            },
            args,
        );
    } catch (error) {
        log.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    }
}

if (process.argv[1] && resolve(process.argv[1]) === SELF_PATH) main();
