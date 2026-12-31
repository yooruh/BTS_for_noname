#!/usr/bin/env node
/**
 * 引擎契约探针：只读检查当前扩展实际依赖的引擎能力是否仍存在（不启动游戏）。
 *
 * 用法（cwd=zip/）：
 *   node scripts/engine-contract.mjs [--app <无名杀 resources/app 目录>]
 *
 * 设计目的：扩展只对「探针」负责，不对引擎版本行号负责。引擎升级后先跑本脚本定位
 * 失效的适配面，再决定更新补丁/适配层；找不到引擎树时输出 SKIP 并以 0 退出，便于跨机使用。
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { auditTriggers } from './lib/trigger-audit.mjs';
import { PATHS } from './lib/shared.mjs';
import { pack as PACK_CFG } from './lib/dev-config.mjs';

const args = process.argv.slice(2);
const appIdx = args.indexOf('--app');
const appPath =
    appIdx >= 0 && args[appIdx + 1]
        ? resolve(args[appIdx + 1])
        : resolve(PACK_CFG.desktopApp || join(PATHS.root, '..', '..', '..', 'noname', 'resources', 'app'));
const engineRoot = join(appPath, 'noname');

const CHECKS = [
    {
        group: '技能增减事件与封锁（D-030 / A19）',
        file: 'library/element/content.js',
        patterns: ['async changeSkills', 'changeSkillsBefore', 'changeSkillsBegin', 'changeSkillsEnd', 'changeSkillsAfter'],
    },
    {
        group: '技能读写与封锁接口',
        file: 'library/element/player.js',
        patterns: [
            'addSkill(',
            'removeSkill(',
            'addSkills(',
            'removeSkills(',
            'changeSkills(',
            'addSkillBlocker(',
            'removeSkillBlocker(',
            'addMark(',
            'removeMark(',
            'useCard(',
        ],
    },
    { group: 'skillBlocker 过滤', file: 'get/is.js', patterns: ['skillBlocker'] },
    {
        group: 'game.promises 文件接口（更新/可选内容依赖）',
        file: 'game/promises.js',
        patterns: [
            'ensureDirectory',
            'writeFile',
            'readFile',
            'readFileAsText',
            'removeFile',
            'checkFile',
            'checkDir',
            'removeDir',
            'getFileList',
            'saveConfig',
        ],
    },
    {
        group: '引擎事件、延时、选将钩子',
        file: 'game/index.js',
        patterns: ['hookmap', 'createEvent', 'delay', 'delayx', 'chooseCharacter', 'loadModeAsync'],
    },
    { group: '按钮预设', file: 'library/element/button.js', patterns: ['buttonPresets'] },
    { group: '等待玩家钩子与直接命中', file: 'library/element/content.js', patterns: ['async waitForPlayer', 'directHit'] },
    { group: 'zip 生成', file: 'get/index.js', patterns: ['zip(callback)'] },
];

if (!existsSync(join(engineRoot, 'library', 'element', 'content.js'))) {
    console.log(`[SKIP] 未找到引擎树：${engineRoot}（用 --app <resources/app> 指定，或忽略）`);
    process.exit(0);
}

auditTriggers(join(PATHS.root, 'source'), engineRoot);
let fail = 0;
for (const check of CHECKS) {
    const full = join(engineRoot, check.file);
    if (!existsSync(full)) {
        console.log(`[FAIL] ${check.group}：缺少文件 ${check.file}`);
        fail++;
        continue;
    }
    const text = readFileSync(full, 'utf8');
    const missing = check.patterns.filter((p) => !text.includes(p));
    if (missing.length) {
        console.log(`[FAIL] ${check.group}（${check.file}）：缺少 ${missing.map((p) => `"${p}"`).join('、')}`);
        fail++;
    } else {
        console.log(`[OK]   ${check.group}（${check.file}，${check.patterns.length} 项）`);
    }
}
if (!existsSync(join(appPath, 'game', 'update.js'))) {
    console.log('[FAIL] 缺少 game/update.js（无法读取引擎版本）');
    fail++;
}
if (fail) {
    console.log(`\n引擎契约探针：${fail} 项失败（引擎可能已升级，需检查适配层与补丁）`);
    process.exitCode = 1;
} else {
    console.log(`\n引擎契约探针通过：${CHECKS.length} 组检查全部满足（${engineRoot}）`);
}
