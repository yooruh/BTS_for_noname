#!/usr/bin/env node

/**
 * 版本提交脚本 —— 按《任务卡》H「版本提交标准指令」依次执行：
 *   1. 确认当前分支为 ai/work、工作区干净；有未提交改动时按步骤 3 提交到 ai/work；
 *   2. 检查是否已执行 build（build --dry-run 同步状态 + version.json 与代码包大小/MD5）；
 *   3. 合入 main：switch main → merge --squash ai/work → commit -m "v{版本}"；
 *   4. 回到 ai/work 并合并 main：switch ai/work → merge -s ours main；
 *   5. 核对 diff 为空、main 是 ai/work 的祖先、工作区干净。
 *
 * 只做上述本地提交、切换与合并，不执行 push/fetch 和任何 remote 操作，
 * 不修改 git 配置，不创建版本分支或 tag。
 *
 * 用法（zip/ 目录运行）：
 *   node scripts/commit-version.mjs --dry-run              预检（不写盘、不切换分支）
 *   node scripts/commit-version.mjs                        执行标准指令全部步骤
 *   node scripts/commit-version.mjs -m "<提交说明>" --verify "<校验档位与结果>"
 *                                                          工作区有改动时先提交到 ai/work
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { log, PATHS, stripV } from './lib/shared.mjs';
import { getLatestRelease, readReleaseManifest } from './lib/release.mjs';
import {
    artifactFileName,
    resolveBuildLayout,
} from './lib/artifacts.mjs';
import { closeInteractive, prompt } from './lib/interactive.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const WORKSPACE = resolve(ROOT, '..');
const WORK_BRANCH = 'ai/work';
const MAIN_BRANCH = 'main';

function displayPath(filePath) {
    return relative(WORKSPACE, filePath).replace(/\\/g, '/');
}

function printUsage() {
    console.log(`用法:
  node scripts/commit-version.mjs --dry-run              预检（不写盘、不切换分支）
  node scripts/commit-version.mjs                        执行「版本提交标准指令」全部步骤
  node scripts/commit-version.mjs -m "<提交说明>" --verify "<校验档位与结果>"
                                                         工作区有改动时先提交到 ai/work
  node scripts/commit-version.mjs --help                 显示用法`);
}

/** 执行命令并返回 {status, stdout, stderr}；allowFail 时不抛错。 */
function run(cmd, args, { allowFail = false } = {}) {
    const result = spawnSync(cmd, args, {
        encoding: 'utf-8',
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    const output = {
        status: result.status,
        stdout: (result.stdout || '').trim(),
        stderr: (result.stderr || '').trim(),
    };
    if (!allowFail && result.status !== 0) {
        const detail = [output.stderr, output.stdout].filter(Boolean).join('\n') || '（无输出）';
        throw new Error(`命令执行失败: ${cmd} ${args.join(' ')}\n${detail}`);
    }
    return output;
}

function git(args, { allowFail = false } = {}) {
    return run('git', args, { allowFail });
}

function stripAnsi(text) {
    return text.replace(/\x1b\[[0-9;]*m/g, '');
}

function md5OfFile(filePath) {
    const hash = createHash('md5');
    hash.update(readFileSync(filePath));
    return hash.digest('hex');
}

function parseArgs(argv) {
    const opts = { dryRun: false, help: false, message: '', verify: '' };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--dry-run' || arg === '-d' || arg === '--check') opts.dryRun = true;
        else if (arg === '--help' || arg === '-h') opts.help = true;
        else if (arg === '--message' || arg === '-m') opts.message = (argv[++i] || '').trim();
        else if (arg.startsWith('--message=')) opts.message = arg.slice('--message='.length).trim();
        else if (arg === '--verify') opts.verify = (argv[++i] || '').trim();
        else if (arg.startsWith('--verify=')) opts.verify = arg.slice('--verify='.length).trim();
        else throw new Error(`未知参数：${arg}`);
    }
    return opts;
}

function splitGitStatus(porcelain) {
    return porcelain
        .split(/\r?\n/)
        .map((line) => line.trimEnd())
        .filter(Boolean);
}

/** 步骤 1：当前分支为 ai/work；返回未提交改动列表。 */
function checkBranchAndState() {
    const branchResult = git(['branch', '--show-current'], { allowFail: true });
    if (branchResult.status !== 0) {
        throw new Error(`git 仓库不可用：${branchResult.stderr || branchResult.stdout}`);
    }
    const branch = branchResult.stdout;
    if (branch !== WORK_BRANCH) {
        throw new Error(`当前分支为 ${branch || '（未知）'}，不是 ${WORK_BRANCH}，已停止`);
    }
    const status = git(['status', '--porcelain']).stdout;
    return splitGitStatus(status);
}

function normalizeVerifyLine(verify) {
    return /^verify[:：]/i.test(verify) ? verify : `Verify: ${verify}`;
}

async function resolveDirtyCommit(dirty, opts) {
    if (!dirty.length) return null;
    if (opts.message && opts.verify) {
        return { message: opts.message, verify: normalizeVerifyLine(opts.verify) };
    }
    if (opts.dryRun) return null;
    if (!opts.message && process.stdin.isTTY) {
        log.warn(`工作区有 ${dirty.length} 处未提交改动，按步骤 3 先提交到 ${WORK_BRANCH}：`);
        for (const line of dirty) log.info(line);
        const message = await prompt('请输入提交说明（<类型>(<范围>): <摘要>）: ', { required: true });
        if (!message) throw new Error('未提供提交说明，已停止');
        const verify = await prompt('请输入校验档位与结果: ', { required: true });
        if (!verify) throw new Error('未提供校验结果，已停止');
        return { message, verify: normalizeVerifyLine(verify) };
    }
    throw new Error(
        `工作区有 ${dirty.length} 处未提交改动，请先按步骤 3 提交到 ${WORK_BRANCH}，` +
            '或使用 `-m "<提交说明>" --verify "<校验档位与结果>"` 由脚本提交：\n' +
            dirty.map((line) => `  ${line}`).join('\n'),
    );
}

function commitDirtyWorktree({ message, verify }) {
    git(['add', '-A']);
    const staged = git(['diff', '--cached', '--quiet'], { allowFail: true });
    if (staged.status === 0) return;
    git(['commit', '-m', message, '-m', verify]);
    log.ok(`已提交到 ${WORK_BRANCH}：${message}`);
}

/** 步骤 2：检查是否已执行 build。返回 {version, codeZip}。 */
function checkBuildReady() {
    const blockers = [];
    const result = run(process.execPath, ['scripts/build.mjs', '--dry-run'], { allowFail: true });
    const output = stripAnsi(`${result.stdout}\n${result.stderr}`);
    if (result.status !== 0) {
        blockers.push(`node scripts/build.mjs --dry-run 执行失败：\n${output.trim()}`);
    } else if (!output.includes('所有发布产物均已同步')) {
        blockers.push('build --dry-run 未输出「所有发布产物均已同步」');
    } else if (output.includes('将同步')) {
        blockers.push('build --dry-run 存在待同步条目（输出含「将同步」）');
    }

    let version = '';
    let versionJsonEntry = null;
    let codeZip = '';
    try {
        const manifest = readReleaseManifest();
        version = stripV(getLatestRelease(manifest).version);
    } catch (error) {
        blockers.push(`读取 release/releases.json 失败：${error.message}`);
    }

    if (version) {
        try {
            const versionJson = JSON.parse(readFileSync(PATHS.versionJson, 'utf8'));
            versionJsonEntry = versionJson.versions?.[0] || null;
            if (!versionJsonEntry || stripV(versionJsonEntry.extensionVersion) !== version) {
                blockers.push(
                    `version.json 首个版本条目 extensionVersion（${versionJsonEntry?.extensionVersion ?? '缺失'}）` +
                        `与 release/releases.json 最新版本（${version}）不一致`,
                );
            }
        } catch (error) {
            blockers.push(`读取 version.json 失败：${error.message}`);
        }

        const layout = resolveBuildLayout({ version });
        codeZip = resolve(layout.updateDir, artifactFileName('update-data-zip', { version }));
        if (!existsSync(codeZip)) {
            blockers.push(`代码包不存在：${displayPath(codeZip)}`);
        } else {
            const zipMeta = versionJsonEntry?.zip;
            const actualSize = statSync(codeZip).size;
            if (!zipMeta) {
                blockers.push(`version.json 条目缺少 zip 元数据`);
            } else {
                if (Number(zipMeta.size) !== actualSize) {
                    blockers.push(
                        `代码包大小不一致：实际 ${actualSize}，version.json 记录 ${zipMeta.size}`,
                    );
                }
                const actualMd5 = md5OfFile(codeZip);
                if (String(zipMeta.md5 || '').toLowerCase() !== actualMd5) {
                    blockers.push(
                        `代码包 MD5 不一致：实际 ${actualMd5}，version.json 记录 ${zipMeta.md5}`,
                    );
                }
            }
        }
    }

    return { version, codeZip, blockers };
}

function verifyMerged(version) {
    const blockers = [];
    const diff = git(['diff', '--quiet', MAIN_BRANCH, WORK_BRANCH], { allowFail: true });
    if (diff.status !== 0) blockers.push(`git diff ${MAIN_BRANCH} ${WORK_BRANCH} 不为空`);
    const ancestor = git(['merge-base', '--is-ancestor', MAIN_BRANCH, WORK_BRANCH], {
        allowFail: true,
    });
    if (ancestor.status !== 0) blockers.push(`${MAIN_BRANCH} 不是 ${WORK_BRANCH} 的祖先`);
    const status = git(['status', '--porcelain']).stdout;
    if (status) blockers.push(`工作区不干净：\n${status}`);

    const branch = git(['branch', '--show-current'], { allowFail: true }).stdout;
    if (branch !== WORK_BRANCH) blockers.push(`当前分支为 ${branch || '（未知）'}，不是 ${WORK_BRANCH}`);

    log.info(`版本 ${version} 核对：`);
    for (const line of git(['log', '--oneline', '-4'], { allowFail: true }).stdout.split(/\r?\n/)) {
        if (line) log.info(`  ${line}`);
    }
    return blockers;
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) return printUsage();

    // 步骤 1：确认分支与工作区
    const dirty = checkBranchAndState();
    let dirtyBlocker = false;
    log.ok(`当前分支：${WORK_BRANCH}`);
    if (dirty.length) {
        const plan = await resolveDirtyCommit(dirty, opts);
        if (opts.dryRun) {
            if (plan) {
                log.info(`工作区有 ${dirty.length} 处未提交改动；正式执行时将提交到 ${WORK_BRANCH}：`);
                log.info(`  ${plan.message}`);
                log.info(`  ${plan.verify}`);
            } else {
                dirtyBlocker = true;
                log.warn(
                    `工作区有 ${dirty.length} 处未提交改动，缺少提交说明：` +
                        '正式执行需先手动提交，或传 `-m "<提交说明>" --verify "<校验档位与结果>"`',
                );
                for (const line of dirty) log.info(`  ${line}`);
            }
        } else {
            commitDirtyWorktree(plan);
        }
    } else {
        log.ok('工作区干净');
    }

    // 步骤 2：检查是否已执行 build
    const { version, codeZip, blockers } = checkBuildReady();
    if (blockers.length) {
        log.error('未满足 build 检查，已停止（不切换或提交 main）：');
        for (const message of blockers) log.error(`  ${message}`);
        log.info('补齐后先运行 `npm run build`（zip/ 目录）再重新执行本脚本。');
        process.exitCode = 1;
        return;
    }
    log.ok(`build 检查通过：版本 ${version}，代码包 ${displayPath(codeZip)}`);
    if (opts.dryRun) {
        if (dirtyBlocker) {
            log.error('预检未通过：工作区改动缺少提交说明');
            process.exitCode = 1;
        } else if (dirty.length) {
            log.info(
                `预检通过；正式执行时将先提交工作区改动并合入 ${MAIN_BRANCH}（干跑未写盘、未切换分支）`,
            );
        } else {
            log.info(`预检通过；正式执行时将把 ${WORK_BRANCH} 作为 v${version} 合入 ${MAIN_BRANCH}`);
        }
        return;
    }

    // 步骤 3：合入 main（版本提交只写版本号）
    if (git(['show-ref', '--verify', '--quiet', `refs/heads/${MAIN_BRANCH}`], { allowFail: true }).status !== 0) {
        throw new Error(`本地分支 ${MAIN_BRANCH} 不存在，已停止`);
    }
    git(['switch', MAIN_BRANCH]);
    const squash = git(['merge', '--squash', WORK_BRANCH], { allowFail: true });
    if (squash.status !== 0) {
        log.error(`git merge --squash ${WORK_BRANCH} 失败：\n${squash.stderr || squash.stdout}`);
        git(['merge', '--abort'], { allowFail: true });
        git(['switch', WORK_BRANCH], { allowFail: true });
        throw new Error(`合入 ${MAIN_BRANCH} 失败，已切回 ${WORK_BRANCH}`);
    }
    if (git(['diff', '--cached', '--quiet'], { allowFail: true }).status === 0) {
        git(['switch', WORK_BRANCH], { allowFail: true });
        throw new Error(`${WORK_BRANCH} 相对 ${MAIN_BRANCH} 没有内容变化，未产生版本提交`);
    }
    const versionCommit = git(['commit', '-m', `v${version}`], { allowFail: true });
    if (versionCommit.status !== 0) {
        log.error(
            `main 版本提交失败：\n${versionCommit.stderr || versionCommit.stdout}\n` +
                `已暂存的改动保留在当前分支 ${MAIN_BRANCH}，处理后请切回 ${WORK_BRANCH} 并重新执行`,
        );
        process.exitCode = 1;
        return;
    }
    log.ok(`已在 ${MAIN_BRANCH} 生成版本提交：v${version}`);

    // 步骤 4：回到 ai/work 合并 main（保留 ai/work 提交记录）
    git(['switch', WORK_BRANCH]);
    git(['merge', '-s', 'ours', MAIN_BRANCH, '-m', `merge: 合并 ${MAIN_BRANCH} 的 v${version} 版本提交`]);
    log.ok(`已在 ${WORK_BRANCH} 合并 ${MAIN_BRANCH} 的版本提交`);

    // 步骤 5：核对最终状态
    const finalBlockers = verifyMerged(version);
    if (finalBlockers.length) {
        log.error('版本提交后核对未通过：');
        for (const message of finalBlockers) log.error(`  ${message}`);
        process.exitCode = 1;
        return;
    }
    log.ok(`版本提交完成：v${version}，${MAIN_BRANCH} 为 ${WORK_BRANCH} 的祖先且两分支树内容一致`);
}

main()
    .catch((error) => {
        log.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    })
    .finally(() => {
        closeInteractive();
    });
