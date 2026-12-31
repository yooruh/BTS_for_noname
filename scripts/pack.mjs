#!/usr/bin/env node

/**
 * 崩铁杀 · 一键打包（pack）——本体 / APK / 电脑安装器，统一出口。
 *
 * ── 无参数默认打印用法；交互菜单需显式 `--interactive` ──────────────────────
 * ── 菜单顺序（--interactive 交互模式）──────────────────────────────────────
 *   [0] 一键默认打包 基础包 → 拓展包（均含崩铁杀、不含基座）→ APK 基础包/兼容版 → 电脑安装器（拓展包）→ 组件包
 *   [1] 本体打包    ①拓展包/②基础包/③更新包 → 是否包含崩铁杀扩展 → 是否包含电脑基座
 *   [2] APK 打包    从「本体打包」目录挑选不含基座的本体包 → 封装为安卓 APK（可选兼容版：内置 WebView 内核）
 *   [3] 安装器打包  从「本体打包」目录挑选任意本体包 → 生成 NSIS 安装向导 exe
 *
 * ── 功能说明 ────────────────────────────────────────────────────────────
 * [1] 本体打包（输出 zip 根＝游戏网页根；含引擎补丁）
 *     · 拓展包 = 官方 8 扩展 + 全部媒体（完整发行内容，无名杀与崩铁杀都能完整游玩）；
 *       基础包 = 只保证崩铁杀完整可玩：崩铁杀扩展 + 卡牌图（image/card）+ 卡牌使用音效
 *                （audio/card）+ 效果结算音效（audio/effect）+ 字体（font）；无角色语音、立绘、
 *                BGM、src、docs 与官方其他扩展（可选保留崩铁杀之外的扩展时才放开）；
 *       更新包 = 只含崩铁杀扩展与游戏程序文件（无 audio/image/font、无官方其他扩展），
 *                供已经装过基础包/拓展包的玩家覆盖更新；必须有崩铁杀。
 *     · 包含崩铁杀 → 先把 `zip` 源同步进构建树 dist/extension/崩铁杀（按 Directory.json 清单逐字节
 *       比对，防包内扩展与项目不一致），再打入包内；并修改默认 config 预设启用
 *       （"extensions": ["崩铁杀"] + 3 个 enable 键；不注入 version，保持“正常首次安装”形态）。
 *     · 包内含本体扩展（拓展包）→ 一并写入默认 config：`extensions` 追加其目录名
 *       （不含 play 包 boss/cardpile/coin），且逐个显式 `extension_<名>_enable: false`
 *       （默认不开启；不可省略——引擎对缺失键会自动改写为开启）。
 *     · 包含电脑基座 → 与基座 zip 合体（游戏内容并入 <基座>/resources/app/；
 *       同名冲突：内容一致去重、不一致本体优先并告警）。
 *     · 官方电脑版自带的卸载器（基座内 `Uninstall noname.exe`）一律剔除：合体包不带，
 *       安装器载荷也不带——电脑端卸载入口只保留安装器自写的 uninst.exe 与「卸载 无名杀」快捷方式。
 *     · 电脑端专属（合体 / 安装器）：基座自带的扩展（应用配置 / 拖拽读取…）随基座安装、
 *       安装器不提供选择框 → 默认启用：`extensions` 登记 + `extension_<名>_enable: true`。
 *       只改电脑端产物；本体包本身不动（APK 不含这些目录，登记了会报加载失败）。
 *     · 电脑端还必须给壳打补丁（`patchDesktopShellExtensionSeed`）：壳在页面脚本之前直接往 IndexedDB 写
 *       `extensions`，值是硬编码的 `BUILTIN_EXTENSIONS`（只有 应用配置/拖拽读取），且只在列表为空时写；
 *       而 lib.config 是「config.json 打底 + IndexedDB 覆盖」——所以只写 config.json 等于白写，
 *       覆盖更新时那条分支还不触发。补丁把「空才写」换成「把本包带的扩展补进列表」（名单打包时按包
 *       硬编码，与应用配置/拖拽读取同一段代码），并逐个用 `extension/<名>/extension.js` 的存在性过滤：
 *       安装器没勾选的组件没有目录 → 不登记，不弹「扩展加载出错」。启用与否仍由 `extension_<名>_enable`
 *       决定：崩铁杀 true（启用）、本体扩展 false（装好但默认不开）。
 * [2] APK 打包
 *     扫描「本体打包」目录中不含电脑基座内容的 zip，任选其一：
 *     · 打包前先把 `zip` 源同步进构建树 dist 扩展（约定：避免打包版本与项目扩展不一致）。
 *     用该本体包整体替换安卓外壳 APK 的 assets/public/ 游戏内容。
 *     · 壳层保留：cordova.js、_pnpm/**，以及【手机版 preload.js】——它由手机版构建管线生成、
 *       提供 SAF 文件系统桥接（entry.js 动态 import('/preload.js') 覆写文件 API）；
 *       与 dist 的桌面版 preload.js 同名，必须强制保留壳版本，丢失会导致手机启动崩溃
 *       （回退到需 noname_inited 的 cordova 文件实现 → path.join(null) 报错）。
 *     · 版本号：把崩铁杀版本写进 APK 清单的 versionCode（主*1e6+次*1e4+修订*1e2+构建）与
 *       versionName（形如 26.11.1.0）。外壳 gradle 里写死的是 1 / "1.0"，不写的话系统认不出升级，
 *       玩家在系统应用信息里也看不出装的是哪版。改的是二进制清单，重签流程不变。
 *     随后 zipalign → java apksigner 重签（禁 v4）→ 校验证书。
 *     · 兼容版（--compat）：额外内置一份 WebView 内核 APK 到 assets/webview/kernel.apk
 *       （store 不压缩），供系统 WebView 低于 Chromium 91 的老设备启动。内核文件由
 *       --webview-apk 指定，或读 dev-config.local.json 的 pack.webviewApk；打包前校验清单
 *       能读出 ≥91 的版本号、且带 lib/<abi>/*.so。产物名在原名后追加 `_兼容版`。
 *       壳层加载逻辑见构建树 WebViewKernel.kt：只在系统内核 <91 时启用，失败自动回退，
 *       非兼容版（assets 无该条目）不产生任何行为。
 *     外壳 APK 缺失时：交互模式询问重建（pnpm run build:android --skip-web-build），
 *     CLI 加 --rebuild 自动重建。
 * [3] 安装器打包（NSIS 向导式安装程序）
 *     扫描「本体打包」目录中任意 zip，任选其一；若无电脑基座自动补基座 →
 *     解包为 NSIS 载荷（按组件分流：core / 崩铁杀 / 卡牌图像 / 音效 / 角色图像 /
 *     角色语音 / 本体扩展）→ 编译出带组件选择的安装 exe。
 *     · 选中「更新包」时自动切更新模式（CLI 也可加 `--update`）：不补基座、不装启动器与快捷方式、
 *       不覆盖 `resources/app/game/config.json`（保留玩家现有扩展名单与设置），只把崩铁杀扩展与
 *       程序文件覆盖进已安装目录；找不到已安装的无名杀就提示先装基础包/拓展包并退出。
 *     · 安装目录默认 = 首个非系统盘固定盘符的 \noname（如 D:\noname）；没有
 *       其他固定盘才退回系统盘（C:\noname）。
 *     · 基座自带的官方卸载器（或旧流程合体包里的遗留）在解包阶段即剔除，不进安装载荷。
 *     · 更新模式：注册表记录的上次安装目录、该目录存在非空、且含启动器/资源/卸载器
 *       任一 → 自动沿用旧目录覆盖更新（保留现有文件不删除）；命令行显式 /D= 优先。
 *     · 可选：桌面快捷方式；六个可选组件默认全选；某组件在包中不存在则不显示。
 *     · 崩铁杀勾选后保留其扩展内全部素材（与本体媒体勾选无关）。
 *     · 压缩分档：音频/图像/字体/打包件（mp3/jpg/png/gif/woff2/pak…）本身已压过，再压几乎
 *       无收益却占载荷八成体积 → 解包时单独成树（`<段>.raw`），安装器用 SetCompress off 直存；
 *       其余（js/html/exe/dll…）走压缩器：默认 zlib（快），--best 换 lzma（更小、慢数倍）。
 *       NSIS 的 /SOLID 会忽略 SetCompress off，因此这里必须用非 solid 模式。
 *     · 编译完成后清理全部临时文件（安装器目录不残留 zip）。
 *
 * ── 用法（AI / 自动化）──────────────────────────────────────────────────
 *   node scripts/pack.mjs default [--rebuild] [--dry-run]        一键默认打包（基础包→拓展包→APK基础/兼容→电脑安装器→组件包）
 *   node scripts/pack.mjs body --variant full|slim|update [--with-bts] [--with-engine] [--base <基座zip>|--with-base] [--dry-run]
 *   node scripts/pack.mjs apk --from <本体包zip> [--compat --webview-apk <内核apk>] [--rebuild] [--dry-run]
 *   node scripts/pack.mjs installer --from <zip> [--update] [--best] [--dry-run]
 *   node scripts/pack.mjs bases                                 列出可用电脑基座包
 *   node scripts/pack.mjs plan                                 输出三类产物计划
 *   node scripts/pack.mjs check [--allow-missing]              打包自检
 *   无参数运行（npm run pack）＝交互式菜单。
 *
 *   通用可选参数：
 *     --out <目录>         构建根目录（默认 <仓库>/_others/build；其下生成 intermediate/、player/、update/）
 *     --build-tree <目录>  无名杀构建树（含 dist/ 与安卓工程；默认读 dev-config.local.json）
 *     --desktop-app <目录> 已打补丁的桌面树 app 根（引擎补丁与官方 config 来源）
 *     --base-dir <目录>    电脑基座 zip 搜索目录（默认读 dev-config.local.json）
 *     --apk-src <文件>     外壳 APK 路径（默认构建树 gradle release 产物）
 *     --webview-apk <文件> 兼容版内置的 WebView 内核 APK（也可在 dev-config 配 pack.webviewApk）
 *     --ks-props <文件>    APK 签名资料 keystore.properties
 *     --dry-run            只检查与统计，不写任何文件
 *
 * ── 输出（默认 _others/build/，命名与分层见 lib/artifacts.mjs）──────────────
 *   intermediate/   {崩铁杀版本}_拓展包[_不含崩铁杀].zip ｜ {崩铁杀版本}_基础包[_不含崩铁杀].zip
 *                   {崩铁杀版本}_更新包.zip ｜ {基座名}_合体_{本体包名}.zip
 *                   （本体包均写入 bts-artifact.json 变体元数据，内部中间产物不上传 Release）
 *   player/{版本}/  {版本}_基础包.ApK ｜ {版本}_基础包_兼容版.ApK
 *                   {版本}_电脑安装器.exe ｜ {版本}_电脑更新器.exe
 *                   {版本}崩铁杀.zip ｜ {版本}_可选内容_{组件id}.zip
 *   update/{版本}/  {版本}-code.zip ｜ components.json ｜ {版本}_component_{组件id}.zip
 *
 * ── 依赖 ────────────────────────────────────────────────────────────────
 *   · 构建树 noname-build：dist（当前应处于「官方 1.11.6 + 崩铁杀扩展」状态）；
 *     APK 打包另需 gradle 外壳产物；安装器不需要构建树（只用本体/基座 zip）。
 *   · 桌面补丁树（引擎补丁与官方 config；断言标记存在）。
 *   · NSIS 3.x（makensis）用于安装器：探测顺序 dev-config.pack.nsisDir →
 *     _others/tools/nsis/** → PATH → 常见安装目录。项目内已就绪：
 *     _others/tools/nsis/nsis-3.11/makensis.exe
 *   · APK 工具：Android SDK build-tools（zipalign + apksigner.jar，经 java 调用）。
 */
import {
    closeSync,
    copyFileSync,
    existsSync,
    linkSync,
    mkdirSync,
    openSync,
    readFileSync,
    readdirSync,
    readSync,
    renameSync,
    rmSync,
    rmdirSync,
    statSync,
    unlinkSync,
    writeFileSync,
    writeSync,
} from 'node:fs';
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PATHS, bodyVariantLabel, stripV } from './lib/shared.mjs';
import { apkVersionCode, patchManifestVersion, readManifestVersion } from './lib/apk-manifest.mjs';
import { getCurrentReleaseVersion } from './lib/release.mjs';
import { pack as PACK_CFG } from './lib/dev-config.mjs';
import { menu, prompt, confirm, closeInteractive, wantsInteractive } from './lib/interactive.mjs';
import {
    ARTIFACT_CATEGORIES,
    ARTIFACT_META_ENTRY,
    OPTIONAL_MANIFEST_ENTRY,
    artifactFileName,
    getDefaultBuildBase,
    isIntermediateArtifactName,
    listArtifactPlan,
    resolveBuildLayout,
} from './lib/artifacts.mjs';
import {
    makeZipWriter,
    openZip,
    readEntryRaw,
    readEntryData,
    isPrecompressed,
    md5Buffer,
} from './lib/zip-writer.mjs';
import {
    assertComponentsManifestConsistency,
    md5File,
    payloadDigest,
} from './lib/components-check.mjs';
import {
    BASE_CORE_PREFIXES,
    isOptionalContentPath,
    normalizeContentPath,
} from '../source/tool/update/resourcePaths.js';

// ─────────────────────────────────────────────────────────────────────────
// 基础：路径 / 参数 / 日志
// ─────────────────────────────────────────────────────────────────────────
const REPO_ROOT = resolve(PATHS.root, '..'); // 崩铁杀仓库根（zip/ 的上一级）
const WORKSPACE_ROOT = resolve(REPO_ROOT, '..', '..'); // 仓库外的工作区根（本机构建树/签名资料的默认父目录）

const { flags, opts, positional } = parseArgv(process.argv.slice(2));
const DRY = flags.has('--dry-run');
const SUB = positional[0] || null;

const OUT_BASE = resolve(opts['--out'] || PACK_CFG.outDir || getDefaultBuildBase());
const btsVersion = getCurrentReleaseVersion();
const LAYOUT = resolveBuildLayout({ outBase: OUT_BASE, version: btsVersion });
const CFG = {
    outBase: OUT_BASE,
    intermediateDir: LAYOUT.intermediateDir,
    playerDir: LAYOUT.playerDir,
    updateDir: LAYOUT.updateDir,
    // 以下别名保持旧调用点可读：本体 zip 与合体包写入 intermediate，APK/安装器写入 player，组件写入 update
    bodyDir: LAYOUT.intermediateDir,
    componentDir: LAYOUT.updateDir,
    apkDir: LAYOUT.playerDir,
    setupDir: LAYOUT.playerDir,
    buildTree: resolve(opts['--build-tree'] || PACK_CFG.nonameBuild || join(WORKSPACE_ROOT, 'noname-build')),
    desktopApp: resolve(opts['--desktop-app'] || PACK_CFG.desktopApp || join(WORKSPACE_ROOT, 'noname', 'resources', 'app')),
    baseDir: opts['--base-dir'] || PACK_CFG.baseDir || '',
    ksProps: resolve(opts['--ks-props'] || PACK_CFG.keystoreProps || join(WORKSPACE_ROOT, 'apk-signing', 'keystore.properties')),
};
CFG.distDir = join(CFG.buildTree, 'dist');
CFG.apkSrc = resolve(opts['--apk-src'] || join(CFG.buildTree, 'apps', 'mobile', 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'));
/** 兼容版内置内核：CLI 优先，其次 dev-config.local.json 的 pack.webviewApk；空串表示未提供 */
CFG.webviewApk = opts['--webview-apk']
    ? resolve(opts['--webview-apk'])
    : PACK_CFG.webviewApk
      ? resolve(PACK_CFG.webviewApk)
      : '';

const say = (m) => console.log(`\x1b[36m[PACK]\x1b[0m ${m}`);
const ok = (m) => console.log(`\x1b[32m[ OK ]\x1b[0m ${m}`);
const warn = (m) => console.log(`\x1b[33m[WARN]\x1b[0m ${m}`);
const fail = (m) => console.error(`\x1b[31m[FAIL]\x1b[0m ${m}`);
const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

const OUTPUTS = [];

function parseArgv(argv) {
    const VALUE_FLAGS = new Set([
        '--variant', '--out', '--base', '--base-dir', '--build-tree', '--desktop-app',
        '--apk-src', '--ks-props', '--from', '--webview-apk', '--only',
    ]);
    const flags = new Set();
    const opts = {};
    const positional = [];
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a.startsWith('--')) {
            if (VALUE_FLAGS.has(a)) opts[a] = argv[++i];
            else flags.add(a);
        } else positional.push(a);
    }
    return { flags, opts, positional };
}

function detectGameVersion() {
    const f = join(CFG.distDir, 'game', 'update.js');
    if (existsSync(f)) {
        const m = readFileSync(f, 'utf-8').match(/version:\s*["']([^"']+)["']/);
        if (m) return m[1];
    }
    const f2 = join(CFG.desktopApp, 'game', 'update.js');
    if (existsSync(f2)) {
        const m = readFileSync(f2, 'utf-8').match(/version:\s*["']([^"']+)["']/);
        if (m) return m[1];
    }
    return null;
}

// ─────────────────────────────────────────────────────────────────────────
// 目录枚举 / config 注入 / 补丁断言
// ─────────────────────────────────────────────────────────────────────────
function walkFiles(rootDir, excludeDirs, excludeFiles) {
    const out = [];
    const rec = (absDir, relDir) => {
        const items = readdirSync(absDir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
        for (const it of items) {
            const rel = relDir ? `${relDir}/${it.name}` : it.name;
            const abs = join(absDir, it.name);
            if (it.isDirectory()) {
                if (excludeDirs.has(rel)) continue;
                out.push({ rel: rel + '/', abs, isDir: true });
                rec(abs, rel);
            } else if (it.isFile()) {
                if (excludeFiles.has(rel)) continue;
                out.push({ rel, abs, isDir: false });
            }
        }
    };
    rec(rootDir, '');
    return out;
}

const BTS_KEYS = ['extension_崩铁杀_enable', 'extension_崩铁杀_characters_enable', 'extension_崩铁杀_cards_enable'];

/**
 * 扫描构建树 dist/extension，列出「本体扩展」目录名（不含崩铁杀）。
 * 仅收集 extension 型：play 包（boss/cardpile/coin，game.import("play")）走玩法注册
 * （lib.config.plays），不属于「已导入的扩展」清单。
 */
function listStockExtensionNames() {
    const root = join(CFG.distDir, 'extension');
    if (!existsSync(root)) return [];
    const out = [];
    for (const it of readdirSync(root, { withFileTypes: true })) {
        if (!it.isDirectory()) continue;
        if (it.name === '崩铁杀' || it.name.startsWith('_') || it.name.startsWith('.')) continue;
        const main = join(root, it.name, 'extension.js');
        if (!existsSync(main)) continue; // 无入口文件，不是扩展目录
        const head = readFileSync(main, 'utf8').slice(0, 8192);
        if (head.includes('game.import("play"') || head.includes("game.import('play'")) continue; // play 包不登记扩展列表
        out.push(it.name);
    }
    return out.sort();
}

// 注意：不注入 extension_崩铁杀_version —— 产物保持“正常首次安装”形态（版本字段由扩展自身逻辑写入，
// 与用户实装/后续以 zip 升级的路径一致）；"不循环"由扩展侧修复逻辑（幂等锁 + 逐键保存）保证。
//
// 预设规则：`extensions` = 崩铁杀（如含）+ 本包内含的全体本体扩展；崩铁杀三键 = true（保持启用预设），
// 本体扩展 `extension_<名>_enable` = false（显式关闭，不能省略——引擎 hasExtension() 对缺失/非布尔值
// 会自动改写为 true）。stockExtensions 由调用方按「本包实际包含哪些扩展」传入（基础包/更新包为空）。
function injectBtsConfig(text, { stockExtensions = [], withBts = true } = {}) {
    const wanted = [...(withBts ? ['崩铁杀'] : []), ...stockExtensions];
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/); // 兼容混合换行输入
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*"extensions":\s*\[.*?\],?\s*$/.test(lines[i])) {
            idx = i;
            break;
        }
    }
    if (idx < 0) throw new Error('config 中未找到 `"extensions": [...]` 行，无法预设扩展');
    const indent = lines[idx].match(/^(\s*)/)[1];
    const changed = [];

    const desiredLine = `${indent}"extensions": ${JSON.stringify(wanted)},`;
    if (lines[idx].trim() !== desiredLine.trim()) {
        lines[idx] = desiredLine;
        changed.push('extensions');
    }

    const missing = [];
    const entries = [
        ...(withBts ? BTS_KEYS.map((k) => [k, true]) : []),
        ...stockExtensions.map((name) => [`extension_${name}_enable`, false]),
    ];
    for (const [key, value] of entries) {
        const pattern = new RegExp(`^\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`);
        if (lines.some((line) => pattern.test(line))) continue;
        missing.push(`${indent}"${key}": ${value},`);
        changed.push(key);
    }
    if (missing.length) lines.splice(idx + 1, 0, ...missing);

    if (!changed.length) return { text, injected: false, already: true };
    const out = lines.join(eol);
    JSON.parse(out); // 语法校验
    return { text: out, injected: true };
}

/**
 * 扫描 zip 内 `extension/<名>/extension.js`，返回 extension 型扩展名（基座自带的「应用配置 / 拖拽读取」等）。
 * prefix = 到 `resources/app/` 为止的路径前缀（含结尾斜杠）。
 * 排除崩铁杀（由本体包决定是否随包）与 play 包（game.import("play")）。
 */
function listBaseExtensionNames(z, prefix) {
    const pre = `${prefix}extension/`;
    const found = new Set();
    for (const e of z.entries) {
        if (e.isDir || !e.name.startsWith(pre)) continue;
        const segs = e.name.slice(pre.length).split('/');
        if (segs.length !== 2 || segs[1] !== 'extension.js') continue;
        found.add(segs[0]);
    }
    const out = [];
    for (const name of [...found].sort()) {
        if (name === '崩铁杀' || name.startsWith('_') || name.startsWith('.')) continue;
        const entry = z.entries.find((e) => e.name === `${pre}${name}/extension.js`);
        if (!entry) continue;
        const head = readEntryData(z, entry).toString('utf8').slice(0, 8192);
        if (head.includes('game.import("play"') || head.includes("game.import('play'")) continue;
        out.push(name);
    }
    return out;
}

/**
 * 电脑端 config 预设（合体包 / 安装器共用）：
 *
 * 1. 基座自带扩展（应用配置 / 拖拽读取…）登记进 `extensions` 并置 `extension_<名>_enable: true`
 *    —— 它们随基座安装、安装器不提供选择框，必须默认启用。
 * 2. `extensionsOverride`（安装器专用）：config 的 `extensions` 只留基座自带扩展。运行时真正生效的名单
 *    由壳补丁（patchDesktopShellExtensionSeed）按实际安装的目录写进 IndexedDB，config 这边保持干净，
 *    避免「列了但没装」被引擎当成扩展去加载。
 *
 * 返回值带上最终名单（`extensions`），供壳补丁生成硬编码预置。
 * 只动上述键，其余配置原样保留。
 */
function presetDesktopConfig(text, { baseExtensions = [], extensionsOverride = null } = {}) {
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*"extensions":\s*\[.*?\],?\s*$/.test(lines[i])) {
            idx = i;
            break;
        }
    }
    if (idx < 0) throw new Error('config 中未找到 `"extensions": [...]` 行，无法预设电脑端扩展');
    const indent = lines[idx].match(/^(\s*)/)[1];
    const parsed = lines[idx].match(/^\s*"extensions":\s*(\[.*?\])\s*,?\s*$/);
    let list;
    try {
        list = JSON.parse(parsed[1]);
    } catch {
        throw new Error(`config 的 extensions 行无法解析：${lines[idx].trim()}`);
    }
    const changed = [];

    const next = extensionsOverride ? [...extensionsOverride] : [...list];
    if (!extensionsOverride) {
        for (const name of baseExtensions) if (!next.includes(name)) next.push(name);
    }
    if (JSON.stringify(next) !== JSON.stringify(list)) {
        lines[idx] = `${indent}"extensions": ${JSON.stringify(next)},`;
        changed.push('extensions');
    }

    const missing = [];
    for (const name of baseExtensions) {
        const key = `extension_${name}_enable`;
        const pattern = new RegExp(`^\\s*"${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:`);
        const at = lines.findIndex((line) => pattern.test(line));
        if (at < 0) {
            missing.push(`${indent}"${key}": true,`);
            changed.push(key);
        } else if (/:\s*false\b/.test(lines[at])) {
            lines[at] = lines[at].replace(/:\s*false\b/, ': true');
            changed.push(key);
        }
    }

    if (missing.length) lines.splice(idx + 1, 0, ...missing);
    if (!changed.length) return { text, changed, extensions: next };
    const out = lines.join(eol);
    JSON.parse(out); // 语法校验
    return { text: out, changed, extensions: next };
}

/** 读 config 文本里的 `"extensions": [...]` 名单（解析失败返回空数组） */
function readConfigExtensions(text) {
    const line = text.split(/\r?\n/).find((l) => /^\s*"extensions":\s*\[.*?\],?\s*$/.test(l));
    if (!line) return [];
    const m = line.match(/^\s*"extensions":\s*(\[.*?\])\s*,?\s*$/);
    try {
        const list = JSON.parse(m[1]);
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

/** 去重合并（保持顺序：先 base 后 extra） */
function mergeExtensionNames(base, extra) {
    const out = [];
    for (const name of [...(base || []), ...(extra || [])]) {
        if (typeof name === 'string' && name && !out.includes(name)) out.push(name);
    }
    return out;
}

// 将 zip 源（扩展内容）同步到构建树 dist 扩展：dist 里的崩铁杀是“塞入物”，官方构建不会更新它，
// 不同步就会出现“包里带着旧版扩展”的事故。范围 = Directory.json 清单；逐字节比对，只补/更新，不删除。
function syncBtsExtensionToDist({ dryRun }) {
    const extDir = join(CFG.distDir, 'extension', '崩铁杀');
    const manifestPath = join(PATHS.root, 'Directory.json');
    if (!existsSync(manifestPath)) throw new Error('缺少 zip/Directory.json');
    if (!existsSync(extDir)) throw new Error(`构建树缺少扩展目录：${extDir}`);
    const manifest = Object.keys(JSON.parse(readFileSync(manifestPath, 'utf8'))).sort();
    let changed = 0, added = 0, same = 0;
    const dirtyTops = new Map();
    for (const rel of manifest) {
        const src = join(PATHS.root, rel);
        const dst = join(extDir, rel);
        if (!existsSync(src)) continue;
        const srcBuf = readFileSync(src);
        if (existsSync(dst) && readFileSync(dst).equals(srcBuf)) {
            same++;
            continue;
        }
        const dstExists = existsSync(dst);
        if (!dryRun) {
            mkdirSync(dirname(dst), { recursive: true });
            writeFileSync(dst, srcBuf);
        }
        if (dstExists) changed++; else added++;
        const top = rel.includes('/') ? rel.slice(0, rel.indexOf('/')) : '(根)';
        dirtyTops.set(top, (dirtyTops.get(top) || 0) + 1);
    }
    const detail = [...dirtyTops].map(([k, v]) => `${k}:${v}`).join('、');
    if (changed + added > 0) {
        (dryRun ? say : warn)(`扩展源 → dist 同步（${dryRun ? 'dry-run 预计' : '已写入'}）：更新 ${changed}、新增 ${added} 个文件${detail ? '（' + detail + '）' : ''}`);
    } else {
        say(`扩展源 → dist：一致（${same} 个文件，无需同步）`);
    }
}

/**
 * 终结技演出动画：素材只在仓库外（`_others/anim-build`），仅拓展包注入 dist/extension/崩铁杀/anim。
 * 基础包/更新包不含该目录；每次打包先把 dist 里的 anim 清掉，避免上一次拓展包的残留混进其他档位。
 */
function syncBtsAnimToDist({ variant, dryRun }) {
    const extAnim = join(CFG.distDir, 'extension', '崩铁杀', 'anim');
    const srcDir = resolve(PACK_CFG.animDir || join(REPO_ROOT, '_others', 'anim-build'));
    if (variant !== 'full') {
        if (existsSync(extAnim)) {
            if (!dryRun) rmSync(extAnim, { recursive: true, force: true });
            say(`动画素材：${variant} 档不含 anim/（已${dryRun ? '计划' : ''}移除 dist 内残留）`);
        }
        return;
    }
    if (!existsSync(srcDir)) {
        warn(`未找到动画素材目录 ${srcDir}，本次拓展包不含 anim/（先跑 _others/迁移工具/anim-encode.mjs）`);
        return;
    }
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.mp4') || f.endsWith('.png') || f === 'manifest.json');
    if (!files.length) {
        warn(`动画素材目录为空：${srcDir}`);
        return;
    }
    let total = 0;
    if (!dryRun) mkdirSync(extAnim, { recursive: true });
    for (const f of files) {
        const from = join(srcDir, f);
        total += statSync(from).size;
        if (!dryRun) copyFileSync(from, join(extAnim, f));
    }
    say(`动画素材 → dist/extension/崩铁杀/anim：${files.length} 个文件，${(total / 1048576).toFixed(1)} MB${dryRun ? '（dry-run 未写入）' : ''}`);
}

function md5HexBuffer(buf) {
    return md5Buffer(buf);
}

/** 取资源路径白名单（resourcePaths.js）中某顶层目录的基础核心子目录名。 */
function coreSubdirs(top) {
    const prefix = `${top}/`;
    return BASE_CORE_PREFIXES.filter((p) => p.startsWith(prefix))
        .map((p) => p.slice(prefix.length).replace(/\/$/, ''))
        .filter(Boolean);
}

/** 可选内容文件路径 → 内嵌清单允许写入的目录前缀。 */
function allowedPathPrefixFor(rel) {
    const path = normalizeContentPath(rel);
    if (path.startsWith('extension/崩铁杀/anim/')) return 'extension/崩铁杀/anim/';
    if (path.startsWith('extension/')) {
        const parts = path.split('/');
        return `${parts[0]}/${parts[1]}/`;
    }
    const parts = path.split('/');
    return `${parts[0]}/${parts[1] || ''}/`.replace(/\/+/g, '/');
}

/**
 * 可选内容组件（裁定 D-025）：基础包默认；拓展包相对基础包的额外内容按功能分类打成组件包 + 清单。
 * 用户按功能勾选组件，组件 id、名称和说明使用功能语义而不是文件目录名；单功能内容超过切块上限时按文件序分卷。
 * src/docs 留在拓展包兜底，不进可选清单。路径一律相对无名杀游戏根目录。
 */
const OPTIONAL_COMPONENT_CHUNK_BYTES = 150 * 1048576;

// 官方其他扩展的稳定组件 id；未登记的新扩展按目录名哈希生成，避免中文 id 进入归档文件名
const STOCK_EXTENSION_COMPONENT_IDS = {
    '3D精选': 'stock-ext-3d',
    '杀海拾遗': 'stock-ext-shahai',
    '欢乐卡牌': 'stock-ext-huanle',
    '玩点论杀': 'stock-ext-wandian',
    '英雄杀': 'stock-ext-yingxiongsha',
};

// 多个媒体目录可映射到同一个功能组件（文件保留各自原路径，聚合后再按切块上限分卷）
const MODE_ART_COMPONENT = {
    id: 'noname-mode-art',
    name: '模式专属素材',
    description: '各游戏模式的专属卡图、界面素材、战法图标、指向线特效与 Flappy Bird 小游戏素材',
};

// 无名杀本体媒体目录 → 面向玩家的功能组件（名称、说明与分卷后名称前缀）
const MEDIA_FUNCTION_COMPONENTS = {
    'image/character': {
        id: 'noname-character-art',
        name: '角色立绘与皮肤',
        description: '无名杀本体角色的头像、立绘与皮肤图片',
    },
    'image/emotion': {
        id: 'noname-emotion',
        name: '联机交流表情包',
        description: '联机交流中使用的角色互动表情',
    },
    'image/flappybird': MODE_ART_COMPONENT,
    'image/mode': MODE_ART_COMPONENT,
    'image/pointer': MODE_ART_COMPONENT,
    'image/zhanfa': MODE_ART_COMPONENT,
    'audio/skill': {
        id: 'noname-skill-voice',
        name: '技能语音',
        description: '无名杀本体角色的技能语音',
    },
    'audio/die': {
        id: 'noname-die-voice',
        name: '阵亡语音',
        description: '无名杀本体角色的阵亡语音',
    },
    'audio/background': {
        id: 'noname-bgm',
        name: '背景音乐',
        description: '对局与界面背景音乐',
    },
    'audio/voice': {
        id: 'noname-common-voice',
        name: '通用语音',
        description: '男声与女声的通用语音',
    },
};

function stripHtmlText(text) {
    return String(text || '')
        .replace(/<[^>]*>/g, '')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
}

function readStockExtensionInfo(baseDir, fallbackName) {
    const infoPath = join(baseDir, 'info.json');
    if (!existsSync(infoPath)) return { name: fallbackName, intro: '' };
    try {
        const info = JSON.parse(readFileSync(infoPath, 'utf8'));
        const name =
            info && typeof info.name === 'string' && info.name.trim()
                ? info.name.trim()
                : fallbackName;
        return { name, intro: stripHtmlText(info?.intro) };
    } catch {
        return { name: fallbackName, intro: '' };
    }
}

function collectOptionalComponentSpecs() {
    const btsVer = getCurrentReleaseVersion();
    const specs = [];
    const animSrc = resolve(PACK_CFG.animDir || join(REPO_ROOT, '_others', 'anim-build'));
    if (existsSync(animSrc)) {
        const names = readdirSync(animSrc).filter(
            (f) => /\.(mp4|png|webp)$/i.test(f) || f === 'manifest.json',
        );
        if (names.length) {
            specs.push({
                id: 'bts-anim',
                name: '终结技演出素材',
                description: '崩铁杀终结技动画与配套素材（装入 extension/崩铁杀/anim/）。',
                version: btsVer,
                files: names.map((f) => {
                    const abs = join(animSrc, f);
                    return { rel: `extension/崩铁杀/anim/${f}`, abs, size: statSync(abs).size };
                }),
            });
        }
    }
    if (existsSync(CFG.distDir)) {
        // 官方其他扩展：每个扩展是独立玩法，单独成一个可选组件
        for (const name of listStockExtensionNames()) {
            const base = join(CFG.distDir, 'extension', name);
            if (!existsSync(base)) continue;
            const files = [];
            for (const item of walkFiles(base, new Set(), new Set())) {
                if (item.isDir) continue;
                files.push({
                    rel: `extension/${name}/${item.rel}`,
                    abs: item.abs,
                    size: statSync(item.abs).size,
                });
            }
            if (!files.length) continue;
            const info = readStockExtensionInfo(base, name);
            const id =
                STOCK_EXTENSION_COMPONENT_IDS[name] ||
                `stock-ext-${createHash('md5').update(name).digest('hex').slice(0, 8)}`;
            const intro = info.intro
                ? `：${info.intro.slice(0, 80)}${info.intro.length > 80 ? '…' : ''}`
                : '';
            specs.push({
                id,
                name: `官方扩展：${info.name}`,
                description: `无名杀官方扩展「${info.name}」${intro}（装入 extension/${name}/）。`,
                version: btsVer,
                files,
            });
        }
        // 本体媒体按功能命名与归组（多个目录可合并为同一功能）；单功能超过切块上限时按文件序分卷，名称保留功能名并标注分卷号。
        const mediaFunctions = new Map();
        const addMediaGroups = (top, keepTopDirs) => {
            const dir = join(CFG.distDir, top);
            if (!existsSync(dir)) return;
            const groups = new Map();
            for (const item of walkFiles(dir, new Set(), new Set())) {
                if (item.isDir) continue;
                const parts = item.rel.split('/');
                const sub = parts[0];
                if (keepTopDirs.includes(sub)) continue;
                const key = `${top}/${sub}`;
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push({
                    rel: `${top}/${item.rel}`,
                    abs: item.abs,
                    size: statSync(item.abs).size,
                });
            }
            for (const [key, files] of groups) {
                const mapped = MEDIA_FUNCTION_COMPONENTS[key];
                const info = mapped || {
                    id: `noname-media-${key.replace(/\//g, '-').replace(/[^\w-]/g, '_')}`,
                    name: `无名杀素材：${key}`,
                    description: `基础包未包含的 ${key} 目录内容`,
                };
                if (!mediaFunctions.has(info.id)) {
                    mediaFunctions.set(info.id, { info, keys: new Set(), files: [] });
                }
                const entry = mediaFunctions.get(info.id);
                entry.keys.add(key);
                entry.files.push(...files);
            }
        };
        addMediaGroups('image', coreSubdirs('image'));
        addMediaGroups('audio', coreSubdirs('audio'));
        for (const { info, keys, files } of mediaFunctions.values()) {
            const chunks = [];
            let current = [];
            let currentSize = 0;
            for (const file of files) {
                if (current.length && currentSize + file.size > OPTIONAL_COMPONENT_CHUNK_BYTES) {
                    chunks.push(current);
                    current = [];
                    currentSize = 0;
                }
                current.push(file);
                currentSize += file.size;
            }
            if (current.length) chunks.push(current);
            const installPaths = [...keys].sort().join('、');
            chunks.forEach((chunk, index) => {
                const part = chunks.length > 1 ? `-p${index + 1}` : '';
                const suffix = chunks.length > 1 ? `（${index + 1}/${chunks.length}）` : '';
                const splitNote =
                    chunks.length > 1
                        ? `；内容较大，按文件顺序分为 ${chunks.length} 个分卷，需全部安装后完整生效`
                        : '';
                specs.push({
                    id: `${info.id}${part}`,
                    name: `${info.name}${suffix}`,
                    description: `${info.description}${splitNote}（装入 ${installPaths}/）。`,
                    version: btsVer,
                    files: chunk,
                });
            });
        }
    }
    return specs;
}

function linkOrCopy(from, to) {
    if (existsSync(to)) rmSync(to, { force: true });
    mkdirSync(dirname(to), { recursive: true });
    try {
        linkSync(from, to);
    } catch {
        copyFileSync(from, to);
    }
}

function syncOfflinePacksFromManifest(manifest) {
    mkdirSync(CFG.playerDir, { recursive: true });
    const out = [];
    for (const component of manifest.components || []) {
        const src = join(CFG.componentDir, component.archive);
        if (!existsSync(src)) continue;
        const fileName = artifactFileName('optional-offline-pack', {
            version: manifest.extensionVersion,
            componentId: component.id,
        });
        const dst = join(CFG.playerDir, fileName);
        linkOrCopy(src, dst);
        out.push(dst);
    }
    return out;
}

async function runComponentsBuild({ only = [], dryRun = false } = {}) {
    const btsVer = getCurrentReleaseVersion();
    const gameVer = (() => {
        try {
            return detectGameVersion();
        } catch {
            return null;
        }
    })();
    let specs = collectOptionalComponentSpecs();
    if (only.length) {
        const wanted = new Set(only);
        const unknown = only.filter((id) => !specs.some((s) => s.id === id));
        if (unknown.length) {
            throw new Error(
                `未知组件 id：${unknown.join('、')}（可用：${specs.map((s) => s.id).join('|') || '无'}）`,
            );
        }
        specs = specs.filter((s) => wanted.has(s.id));
    }
    if (!specs.length) {
        warn('没有可打包的可选组件（缺少动画素材目录或构建树 dist）');
        return;
    }
    const summary = specs
        .map((s) => `${s.id}（${s.files.length} 文件 / ${mb(s.files.reduce((n, f) => n + f.size, 0))}）`)
        .join('、');
    say(`可选内容组件（崩铁杀 ${btsVer}）：${summary}`);
    if (dryRun) {
        for (const spec of specs) {
            say(`[dry-run] 将输出：${join(CFG.updateDir, artifactFileName('component-zip', { version: btsVer, componentId: spec.id }))}`);
            say(`[dry-run] 离线包：${join(CFG.playerDir, artifactFileName('optional-offline-pack', { version: btsVer, componentId: spec.id }))}`);
        }
        say(`[dry-run] 将输出：${join(CFG.updateDir, artifactFileName('components-manifest', { version: btsVer }))}`);
        return;
    }
    mkdirSync(CFG.componentDir, { recursive: true });
    const manifestPath = join(CFG.componentDir, artifactFileName('components-manifest', { version: btsVer }));
    let carriedComponents = [];
    if (only.length) {
        try {
            const prev = JSON.parse(readFileSync(manifestPath, 'utf8'));
            if (prev && prev.extensionVersion === btsVer && Array.isArray(prev.components)) {
                const builtIds = new Set(specs.map((s) => s.id));
                carriedComponents = prev.components
                    .filter(
                        (c) =>
                            c &&
                            c.id &&
                            !builtIds.has(c.id) &&
                            c.archive &&
                            existsSync(join(CFG.componentDir, c.archive)),
                    )
                    .map((c) => ({
                        ...c,
                        // 旧清单条目缺少或不准确时按归档实际文件补齐，保证发布校验可通过
                        archiveSize: statSync(join(CFG.componentDir, c.archive)).size,
                    }));
            } else if (prev && prev.extensionVersion && prev.extensionVersion !== btsVer) {
                warn(
                    `已有 components.json 版本 ${prev.extensionVersion} 与当前 ${btsVer} 不一致，` +
                        '本次 --only 仅写入所建组件（不保留旧版本组件）。',
                );
            }
        } catch {
            /* 无旧清单或无法解析：仅写本次组件 */
        }
    }
    const manifestComponents = [];
    for (const spec of specs) {
        const archive = artifactFileName('component-zip', { version: btsVer, componentId: spec.id });
        const outPath = join(CFG.componentDir, archive);
        const zw = makeZipWriter(outPath, {
            onProgress: (n, off) => say(`  … ${spec.id} ${n} 条（${mb(off)}）`),
        });
        const fileRecords = [];
        let total = 0;
        try {
            for (const f of spec.files) {
                const rel = normalizeContentPath(f.rel);
                if (!isOptionalContentPath(rel)) {
                    throw new Error(`组件 ${spec.id} 包含非可选内容路径：${f.rel}`);
                }
                const buf = readFileSync(f.abs);
                const { md5 } = zw.addBuffer(rel, buf);
                fileRecords.push({ path: rel, size: buf.length, md5 });
                total += buf.length;
            }
            const allowedPaths = [...new Set(fileRecords.map((r) => allowedPathPrefixFor(r.path)))].sort();
            const embedded = {
                schema: 1,
                packageFormatVersion: 1,
                packageType: 'optional-content',
                extension: '崩铁杀',
                extensionVersion: btsVer,
                contentVersion: btsVer,
                componentVersion: spec.version || btsVer,
                minBaseVersion: btsVer,
                compatible: { extensionVersion: btsVer, minBaseVersion: btsVer },
                component: {
                    id: spec.id,
                    name: spec.name,
                    description: spec.description,
                    version: spec.version || btsVer,
                },
                allowedPaths,
                size: total,
                fileCount: fileRecords.length,
                files: fileRecords,
                archiveMd5: payloadDigest(fileRecords),
            };
            zw.addBuffer(OPTIONAL_MANIFEST_ENTRY, Buffer.from(JSON.stringify(embedded, null, 2), 'utf8'));
            const st = zw.finish();
            const archiveMd5 = md5File(outPath);
            manifestComponents.push({
                id: spec.id,
                name: spec.name,
                description: spec.description,
                version: spec.version,
                minBaseVersion: btsVer,
                manifestEntry: OPTIONAL_MANIFEST_ENTRY,
                allowedPaths,
                size: total,              // 解压后文件字节总和（安装占用与空间估计）
                archiveSize: st.bytes,    // 归档 zip 实际字节数（下载、Range 续传与完整性校验）
                fileCount: fileRecords.length,
                archive,
                archiveMd5,
                files: fileRecords,
            });
            ok(
                `组件 ${spec.id}：${outPath}（${st.count} 条 / ${mb(st.bytes)} / md5 ${archiveMd5.slice(0, 8)}…）`,
            );
        } catch (err) {
            zw.abort();
            throw err;
        }
    }
    const allComponents = [...carriedComponents, ...manifestComponents].sort((a, b) =>
        String(a.id).localeCompare(String(b.id)),
    );
    const manifest = {
        schema: 2,
        extension: '崩铁杀',
        extensionVersion: btsVer,
        gameVersion: gameVer || undefined,
        generatedAt: new Date().toISOString(),
        components: allComponents,
    };
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    // 生成后立即核对清单与磁盘归档、内嵌 manifest 一致，避免把不一致的清单留给发布脚本。
    const check = assertComponentsManifestConsistency({ dir: CFG.componentDir, version: btsVer });
    ok(`组件清单：${manifestPath}（${check.checked} 个组件，清单与磁盘一致）`);
    const offlinePacks = syncOfflinePacksFromManifest(manifest);
    if (offlinePacks.length) {
        ok(`可选内容离线包：${offlinePacks.length} 个 → ${CFG.playerDir}`);
    }
    OUTPUTS.push(...manifestComponents.map((c) => join(CFG.componentDir, c.archive)), manifestPath);
}

function assertPatchedDesktopTree() {
    const idbPath = join(CFG.desktopApp, 'noname', 'game', 'index.js');
    const guardPath = join(CFG.desktopApp, 'noname', 'ui', 'create', 'menu', 'pages', 'exetensionMenu.js');
    const cfgPath = join(CFG.desktopApp, 'game', 'config.json');
    for (const p of [idbPath, guardPath, cfgPath]) {
        if (!existsSync(p)) throw new Error(`缺少桌面树文件：${p}（用 --desktop-app 指定）`);
    }
    if (!readFileSync(idbPath, 'utf8').includes('IndexedDB 操作失败')) throw new Error('桌面树 game/index.js 未含 IDB 补丁（先运行 engine-idb-patch.mjs）');
    if (!readFileSync(guardPath, 'utf8').includes('文件读取失败（可能为存储权限或内存不足）')) throw new Error('桌面树 exetensionMenu.js 未含导入守卫补丁');
    if (readFileSync(cfgPath, 'utf8').includes('崩铁杀')) throw new Error('桌面树 config.json 意外含「崩铁杀」');
    return { idbPath, guardPath, cfgPath };
}

// ─────────────────────────────────────────────────────────────────────────
// APK 工具：签名 / 对齐
// ─────────────────────────────────────────────────────────────────────────
function findBuildTool(exe) {
    const bases = [];
    if (process.env.ANDROID_HOME) bases.push(join(process.env.ANDROID_HOME, 'build-tools'));
    if (process.env.ANDROID_SDK_ROOT) bases.push(join(process.env.ANDROID_SDK_ROOT, 'build-tools'));
    if (process.env.LOCALAPPDATA) bases.push(join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'build-tools'));
    for (const base of bases) {
        if (!existsSync(base)) continue;
        const dirs = readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(base, d.name)).sort();
        for (let i = dirs.length - 1; i >= 0; i--) {
            const cand = join(dirs[i], exe);
            if (existsSync(cand)) return cand;
        }
    }
    return null;
}

function readKsProps() {
    if (!existsSync(CFG.ksProps)) throw new Error(`签名资料不存在：${CFG.ksProps}`);
    const props = {};
    for (const line of readFileSync(CFG.ksProps, 'utf-8').split(/\r?\n/)) {
        const t = line.trim();
        if (!t || t.startsWith('#')) continue;
        const i = t.indexOf('=');
        if (i > 0) props[t.slice(0, i).trim()] = t.slice(i + 1).trim();
    }
    const ksFile = resolve(join(CFG.ksProps, '..'), props.storeFile || '');
    return { ksFile, alias: props.keyAlias, type: props.storeType || 'pkcs12', pass: props.storePassword || '', keyPass: props.keyPassword || '' };
}

// 注意：Node 20.12+/22 在 Windows 上禁止直接 spawn .bat（EINVAL）——
// apksigner.bat 本质是 `java -jar lib/apksigner.jar`，这里直接调 jar，跨机更稳。
function findApksignerJar() {
    const bat = findBuildTool('apksigner.bat');
    if (!bat) return null;
    const jar = join(bat, '..', 'lib', 'apksigner.jar');
    return existsSync(jar) ? jar : null;
}

function runApksigner(args, extraEnv) {
    const jar = findApksignerJar();
    if (!jar) throw new Error('未找到 apksigner.jar（需要 Android SDK build-tools）');
    return execFileSync('java', ['-jar', jar, ...args], { env: { ...process.env, ...(extraEnv || {}) } });
}

function signApk(apkPath) {
    const ks = readKsProps();
    if (!existsSync(ks.ksFile) || !ks.alias) throw new Error(`签名资料不完整：${CFG.ksProps}`);
    runApksigner(['sign', '--v4-signing-enabled', 'false', '--ks', ks.ksFile, '--ks-type', ks.type, '--ks-key-alias', ks.alias, '--ks-pass', 'env:PACK_KS_PASS', '--key-pass', 'env:PACK_KEY_PASS', apkPath], { PACK_KS_PASS: ks.pass, PACK_KEY_PASS: ks.keyPass });
}

function verifyApk(apkPath) {
    const out = runApksigner(['verify', '--print-certs', apkPath]).toString();
    const certLine = out.split(/\r?\n/).find((l) => l.includes('SHA-256 digest'));
    return certLine ? certLine.trim() : '(无证书行)';
}

// ─────────────────────────────────────────────────────────────────────────
// 打包目录扫描：zip 分类（本体 / 合体 / 其他）
// ─────────────────────────────────────────────────────────────────────────
function readArtifactMeta(z) {
    const candidates = z.entries.filter(
        (e) => !e.isDir && (e.name === ARTIFACT_META_ENTRY || /^[^/]+\/bts-artifact\.json$/.test(e.name)),
    );
    for (const entry of candidates) {
        try {
            const meta = JSON.parse(readEntryData(z, entry).toString('utf8'));
            if (meta && typeof meta === 'object') return meta;
        } catch {
            /* 忽略损坏的元数据，走结构兜底 */
        }
    }
    return null;
}

function classifyZip(path) {
    const z = openZip(path);
    try {
        let rootIndex = false;
        let wrappedIndex = false;
        let btsExtension = false;
        const segs = new Set();
        for (const e of z.entries) {
            if (e.isDir) continue;
            segs.add(e.name.split('/')[0]);
            if (e.name === 'index.html') rootIndex = true;
            if (e.name.startsWith('extension/崩铁杀/')) btsExtension = true;
            if (/^[^/]+\/resources\/app\/index\.html$/.test(e.name)) wrappedIndex = true;
        }
        const meta = readArtifactMeta(z);
        if (meta && meta.kind === 'body') {
            return {
                kind: 'body',
                wrapper: '',
                variant: meta.variant || null,
                withBts: meta.withBts !== false,
                withEngine: !!meta.withEngine,
                version: meta.version || null,
                engineFree: meta.variant === 'update' && !meta.withEngine,
            };
        }
        if (meta && meta.kind === 'merged') {
            const wrapper = meta.wrapper || (segs.size === 1 ? [...segs][0] : '');
            return { kind: 'merged', wrapper, version: meta.version || null };
        }
        // 旧包无元数据：只按结构识别，不再按文件名反推变体。
        if (rootIndex) return { kind: 'body', wrapper: '', variant: null, engineFree: false, version: null };
        if (btsExtension) return { kind: 'body', wrapper: '', variant: null, engineFree: true, version: null };
        if (segs.size === 1 && wrappedIndex) return { kind: 'merged', wrapper: [...segs][0], version: null };
        return { kind: 'other', wrapper: '', variant: null, version: null };
    } finally {
        z.close();
    }
}

function scanZipDir(kinds) {
    if (!existsSync(CFG.bodyDir)) return [];
    const out = [];
    for (const f of readdirSync(CFG.bodyDir, { withFileTypes: true })) {
        if (!f.isFile() || !/\.zip$/i.test(f.name)) continue;
        const p = join(CFG.bodyDir, f.name);
        try {
            const c = classifyZip(p);
            if (kinds.includes(c.kind)) out.push({ path: p, name: f.name, stem: f.name.replace(/\.zip$/i, ''), size: statSync(p).size, ...c });
        } catch (err) {
            warn(`跳过无法解析的 zip：${f.name}（${err.message}）`);
        }
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

function resolveFrom(value) {
    if (!value) return null;
    const p = existsSync(value) ? resolve(value) : resolve(join(CFG.bodyDir, value));
    return existsSync(p) ? p : null;
}

// ─────────────────────────────────────────────────────────────────────────
// 电脑基座：候选 / 默认挑选 / 合体
// ─────────────────────────────────────────────────────────────────────────
function listBaseCandidates() {
    if (!CFG.baseDir || !existsSync(CFG.baseDir)) return [];
    return readdirSync(CFG.baseDir, { withFileTypes: true })
        .filter((d) => d.isFile() && /基座.*\.zip$/i.test(d.name))
        .map((d) => join(CFG.baseDir, d.name))
        .sort();
}

function pickDefaultBase() {
    const score = (p) => {
        const name = basename(p);
        const m = name.match(/(\d+(?:\.\d+)*)/);
        return { light: /轻量/.test(name) ? 0 : 1, ver: m ? m[1].split('.').map(Number) : [0] };
    };
    const sorted = listBaseCandidates().slice().sort((a, b) => {
        const sa = score(a);
        const sb = score(b);
        if (sa.light !== sb.light) return sb.light - sa.light;
        for (let i = 0; i < Math.max(sa.ver.length, sb.ver.length); i++) {
            const d = (sb.ver[i] || 0) - (sa.ver[i] || 0);
            if (d) return d;
        }
        return a.localeCompare(b);
    });
    return sorted[0] || null;
}

function wrapperOf(entries) {
    if (!entries.length) return '';
    const segs = new Set(entries.map((e) => e.name.split('/')[0]));
    return segs.size === 1 ? [...segs][0] : '';
}

/** 去掉 wrapper 前缀，得到安装根相对路径（无 wrapper 时原样返回） */
function relInWrapper(name, wrapper) {
    return wrapper && name.startsWith(wrapper + '/') ? name.slice(wrapper.length + 1) : name;
}

/**
 * 官方电脑版的卸载器（基座内 `Uninstall noname.exe`）：电脑端产物一律剔除。
 * 卸载入口只保留安装器自写的 `uninst.exe` 与「卸载 无名杀」快捷方式；官方卸载器绑的是官方安装记录
 * 与官方目录，落到我们自选目录后运行只会报错或误删。
 * 只认安装根层的 exe（wrapper 内深度 1），不误伤 resources/app/node_modules 里的同名文件。
 */
const OFFICIAL_UNINSTALLER_RE = /^(?:uninstall|uninst)(?:[ ._-].*)?\.exe$|^卸载.*\.exe$/i;

function isOfficialUninstaller(rel) {
    return typeof rel === 'string' && !rel.includes('/') && OFFICIAL_UNINSTALLER_RE.test(rel);
}

/**
 * 桌面壳 preload 补丁：扩展预置名单硬编码（与应用配置 / 拖拽读取 同一段代码）。
 *
 * 壳在页面脚本之前往 IndexedDB 的 config 库写 `extensions`，值是硬编码的 `BUILTIN_EXTENSIONS`，
 * 且只在「列表为空」时写。所以：
 *  · 只有壳里写死的扩展会加载，`game/config.json` 的名单被 IndexedDB 覆盖；
 *  · 覆盖更新时库非空，名单根本不会重写。
 * 本补丁把那段「空才写」换成「把本包带的扩展补进列表」（已有条目不动），名单由打包时按包生成；
 * 逐个用 `fs.existsSync(<app>/extension/<名>/extension.js)` 过滤——安装器没勾选的组件没有目录，
 * 不登记，避免启动时弹「扩展加载出错」。壳里拿不到 fs 或找不到 app 根目录时不过滤（宁可多登记），
 * 免得筛没整个名单。
 *
 * 启用与否仍由 `extension_<名>_enable` 决定（config.json 预设）：崩铁杀 true → 启用，
 * 本体扩展 false → 装好不开，应用配置 / 拖拽读取 true → 启用。
 *
 * 只认 `resources/app/app/preload.js`（1.76 基座）与 `resources/app/app/menu.js`（1.75 基座）。
 */
const SHELL_SEED_RE = /(if\s*\(\s*!Array\.isArray\(\s*extensions\s*\)[^)]*\)\s*\{\s*(\w+)\.put\([\s\S]*?,\s*(['"])extensions\3\s*\)\s*;?\s*\})/;
const SHELL_SEED_MARK = '崩铁杀补丁：扩展预置名单';
const SHELL_PATCH_FILE_RE = /(^|\/)app\/(?:preload|menu)\.js$/;

function isDesktopShellFile(destRel) {
    return typeof destRel === 'string' && destRel.startsWith('resources/') && SHELL_PATCH_FILE_RE.test(destRel);
}

function patchDesktopShellExtensionSeed(text, presetNames) {
    if (!Array.isArray(presetNames) || !presetNames.length) return { text, patched: false, already: false, reason: 'empty' };
    if (text.includes(SHELL_SEED_MARK)) return { text, patched: false, already: true };
    const m = SHELL_SEED_RE.exec(text);
    if (!m) return { text, patched: false, already: false };
    const store = m[2];
    const q = m[3];
    const added = `
    /* ${SHELL_SEED_MARK}（打包时生成；按 extension/ 目录过滤后合并进 IndexedDB） */
    var __btsPreset = ${JSON.stringify(presetNames)};
    var __btsFs = null;
    var __btsRoot = null;
    try {
      if (typeof window.require === 'function') __btsFs = window.require('fs');
    } catch (e) {
      __btsFs = null;
    }
    if (__btsFs) {
      var __btsRoots = [];
      try { if (window.__dirname) __btsRoots.push(String(window.__dirname)); } catch (e) { /* ignore */ }
      try { if (window.process && window.process.resourcesPath) __btsRoots.push(String(window.process.resourcesPath) + '/app'); } catch (e) { /* ignore */ }
      try { if (window.process && window.process.cwd) __btsRoots.push(String(window.process.cwd()) + '/resources/app'); } catch (e) { /* ignore */ }
      for (var __btsR = 0; __btsR < __btsRoots.length; __btsR++) {
        try {
          if (__btsFs.existsSync(__btsRoots[__btsR] + '/extension')) { __btsRoot = __btsRoots[__btsR]; break; }
        } catch (e) { /* ignore */ }
      }
    }
    var __btsFound = __btsPreset.filter(function (name) {
      if (!__btsRoot) return true;
      try { return __btsFs.existsSync(__btsRoot + '/extension/' + name + '/extension.js'); } catch (e) { return true; }
    });
    var __btsList = Array.isArray(extensions) ? extensions.slice() : [];
    for (var __btsI = 0; __btsI < __btsFound.length; __btsI++) {
      if (__btsList.indexOf(__btsFound[__btsI]) < 0) __btsList.push(__btsFound[__btsI]);
    }
    if (!Array.isArray(extensions) || __btsList.length !== extensions.length) ${store}.put(__btsList, ${q}extensions${q});`;
    const at = m.index + m[0].length;
    return { text: text.slice(0, at) + added + text.slice(at), patched: true };
}

async function runBaseMerge({ bodyZip, baseZip, dryRun }) {
    if (!existsSync(bodyZip)) throw new Error(`本体包不存在：${bodyZip}`);
    if (!existsSync(baseZip)) throw new Error(`基座包不存在：${baseZip}`);
    const baseStem = basename(baseZip).replace(/\.zip$/i, '');
    const bodyStem = basename(bodyZip).replace(/\.zip$/i, '');
    const out = join(CFG.intermediateDir, artifactFileName('desktop-merged', { baseStem, bodyStem }));

    const bz = openZip(baseZip);
    const gz = openZip(bodyZip);
    try {
        const bodyMeta = readArtifactMeta(gz) || {};
        const wrapper = wrapperOf(bz.entries);
        const prefix = wrapper ? `${wrapper}/resources/app/` : 'resources/app/';
        const cfgTarget = `${prefix}game/config.json`;
        // 电脑端预设：基座自带扩展默认启用；壳里硬编码的预置名单 = 基座扩展 + 本包带的扩展
        const baseExts = listBaseExtensionNames(bz, prefix);
        let cfgOverride = null;
        let shellPreset = baseExts;
        const baseCfgEntry = gz.entries.find((e) => e.name === 'game/config.json' && !e.isDir);
        if (!baseCfgEntry) {
            warn('本体包缺少 game/config.json，无法写入电脑端扩展预设（扩展可能不会被加载）');
        } else {
            const cfgText = readEntryData(gz, baseCfgEntry).toString('utf8');
            const res = presetDesktopConfig(cfgText, { baseExtensions: baseExts });
            if (res.changed.length) cfgOverride = Buffer.from(res.text, 'utf8');
            shellPreset = mergeExtensionNames(baseExts, res.extensions);
            say(`电脑端预设：${shellPreset.join('、') || '（无）'}（基座自带默认启用；壳预置名单按实际目录过滤）${res.changed.length ? '' : '（config 已是此状态）'}`);
        }
        // 官方卸载器不进合体包（安装器自带 uninst.exe）
        const officialUninstallers = bz.entries.filter((e) => !e.isDir && isOfficialUninstaller(relInWrapper(e.name, wrapper))).map((e) => relInWrapper(e.name, wrapper));
        const baseByName = new Map(bz.entries.map((e) => [e.name, e]));
        const skipBaseNames = new Set();
        const addGame = [];
        const conflicts = [];
        let skipDup = 0;
        let skipDirs = 0;
        for (const ge of gz.entries) {
            if (ge.name === ARTIFACT_META_ENTRY) continue;
            const target = prefix + ge.name;
            const be = baseByName.get(target);
            if (!be) {
                addGame.push({ ge, target });
                continue;
            }
            if (ge.isDir) {
                skipDirs++;
                continue;
            }
            // config 永不按「内容相同」去重：合体后要写入基座扩展的默认启用状态
            if (target !== cfgTarget && be.crc === ge.crc && be.usize === ge.usize && be.method === ge.method) {
                skipDup++;
                continue;
            }
            conflicts.push(target);
            skipBaseNames.add(target);
            addGame.push({ ge, target });
        }
        say(`基座：${basename(baseZip)}（${bz.count} 条；wrapper=${wrapper || '(无)'}）`);
        say(`本体：${basename(bodyZip)}（${gz.count} 条）`);
        say(`合并计划：新增 ${addGame.filter((x) => !x.ge.isDir).length} 文件 / ${addGame.filter((x) => x.ge.isDir).length} 目录；与基座完全相同去重 ${skipDup}；目录合并跳过 ${skipDirs}；内容冲突 ${conflicts.length}（本体优先）`);
        for (const c of conflicts.slice(0, 20)) warn(`冲突（本体覆盖基座）：${c}`);
        if (conflicts.length > 20) warn(`… 另有 ${conflicts.length - 20} 个冲突未列出`);
        if (officialUninstallers.length) say(`剔除官方卸载器：${officialUninstallers.join('、')}（卸载入口由安装器的 uninst.exe 提供）`);
        if (dryRun) {
            say(`[dry-run] 将输出：${out}`);
            return null;
        }
        mkdirSync(CFG.intermediateDir, { recursive: true });
        const zw = makeZipWriter(out, { onProgress: (n, off) => say(`  … ${n} 条（${mb(off)}）`) });
        try {
            for (const be of bz.entries) {
                if (skipBaseNames.has(be.name)) continue;
                const beRel = relInWrapper(be.name, wrapper);
                if (!be.isDir && (isOfficialUninstaller(beRel) || relInWrapper(be.name, wrapper) === ARTIFACT_META_ENTRY)) continue;
                if (!be.isDir && isDesktopShellFile(beRel)) {
                    const res = patchDesktopShellExtensionSeed(readEntryData(bz, be).toString('utf8'), shellPreset);
                    if (res.patched) {
                        zw.addBuffer(be.name, Buffer.from(res.text, 'utf8'));
                        say(`桌面壳补丁：${beRel}（写死预置名单 ${shellPreset.length} 项，按目录过滤）`);
                        continue;
                    }
                    if (!res.already) warn(`桌面壳文件未匹配到扩展预置代码，${beRel} 未打补丁（基座版本可能已变）`);
                }
                zw.addRaw(be.nameRaw, be, readEntryRaw(bz, be));
            }
            for (const { ge, target } of addGame) {
                if (ge.isDir) {
                    zw.addDir(target);
                    continue;
                }
                if (cfgOverride && target === cfgTarget) {
                    zw.addBuffer(target, cfgOverride);
                    continue;
                }
                zw.addRaw(Buffer.from(target, 'utf8'), ge, readEntryRaw(gz, ge));
            }
            const metaName = `${wrapper ? `${wrapper}/` : ''}${ARTIFACT_META_ENTRY}`;
            const mergedMeta = {
                schema: 1,
                kind: 'merged',
                version: bodyMeta.version || btsVersion,
                variant: bodyMeta.variant || null,
                withBts: bodyMeta.withBts !== false,
                withEngine: !!bodyMeta.withEngine,
                base: baseStem,
                body: bodyStem,
                wrapper,
            };
            zw.addBuffer(metaName, Buffer.from(JSON.stringify(mergedMeta, null, 2), 'utf8'), { store: true });
            const st = zw.finish();
            ok(`输出：${out}（${st.count} 条 / ${mb(st.bytes)}）`);
        } catch (err) {
            zw.abort();
            throw err;
        }
        const v = openZip(out);
        try {
            const cfgEntry = v.entries.find((e) => e.name === `${prefix}game/config.json`);
            const cfgBts = cfgEntry ? readEntryData(v, cfgEntry).toString('utf8').includes('崩铁杀') : false;
            const hasExt = v.entries.some((e) => e.name.startsWith(`${prefix}extension/崩铁杀/`));
            const hasIndex = v.entries.some((e) => e.name === `${prefix}index.html`);
            const hasOfficialUninstaller = v.entries.some((e) => !e.isDir && isOfficialUninstaller(relInWrapper(e.name, wrapper)));
            const hasShellPatch = v.entries.some((e) => !e.isDir && isDesktopShellFile(relInWrapper(e.name, wrapper)) && readEntryData(v, e).toString('utf8').includes(SHELL_SEED_MARK));
            ok(`复核：entry=${v.count}  index.html=${hasIndex ? '✓' : '✗'}  崩铁杀扩展=${hasExt ? '✓' : '—'}  config预设崩铁杀=${cfgBts ? '✓' : '—'}  官方卸载器=${hasOfficialUninstaller ? '✗ 仍在包内' : '已剔除'}  壳预置名单=${hasShellPatch ? '✓' : '—'}`);
            if (hasOfficialUninstaller) warn('合体包仍含官方卸载器，请检查剔除逻辑');
            if (hasExt && !cfgBts) warn('含崩铁杀扩展但 config 未见预设（旧流程产物？）');
        } finally {
            v.close();
        }
        OUTPUTS.push(out);
        return out;
    } finally {
        bz.close();
        gz.close();
    }
}

// ─────────────────────────────────────────────────────────────────────────
// [1] 本体打包
// ─────────────────────────────────────────────────────────────────────────
/**
 * 各变体的内容裁剪规则。
 * - 拓展包：除 preload.js 外全收（不含崩铁杀时剔掉扩展目录）。
 * - 基础包：只保证崩铁杀完整可玩——卡牌图、卡牌使用音效、效果结算音效、字体；其余媒体与
 *   官方其他扩展全剔（角色语音、立绘、BGM、src、docs 都不带）。
 * - 更新包：默认**只打包崩铁杀扩展**（连引擎都不带，体积最小，只换扩展）；`--with-engine` 时
 *   额外带上引擎程序文件（本体有修复时用）。素材与官方其他扩展始终不带——素材留在玩家已装好的
 *   私有目录/安装目录里，引擎由整包安装时缓存在私有目录（手机壳 BundledContent.syncBundledEngine）。
 */
function bodyExcludes(variant, withBts, withEngine = false) {
    const excludeDirs = new Set();
    const excludeFiles = new Set(['preload.js']);
    const subdirsOf = (rel) => {
        const root = join(CFG.distDir, rel);
        if (!existsSync(root)) return [];
        return readdirSync(root, { withFileTypes: true })
            .filter((d) => d.isDirectory())
            .map((d) => d.name);
    };
    const keepOnly = (rel, keep) => {
        for (const name of subdirsOf(rel)) if (!keep.includes(name)) excludeDirs.add(`${rel}/${name}`);
    };
    const dropStockExtensions = () => {
        if (!withBts) {
            excludeDirs.add('extension');
            return;
        }
        for (const name of listStockExtensionNames()) excludeDirs.add(`extension/${name}`);
    };

    if (variant === 'full') {
        if (!withBts) excludeDirs.add('extension/崩铁杀');
        return { excludeDirs, excludeFiles, note: '官方扩展 + 全部媒体' };
    }
    if (variant === 'slim') {
        keepOnly('audio', coreSubdirs('audio'));
        // 背景图与启动画面是「界面和选将看得到」的观感素材，崩铁杀玩家也一直在用，因此留在基础包里；
        // 其余 image 子目录（角色立绘、表情、模式、指针、阵法、flappybird）与 anim 归可选内容
        keepOnly('image', coreSubdirs('image'));
        excludeDirs.add('src');
        excludeDirs.add('docs');
        excludeDirs.add('extension/崩铁杀/anim');
        dropStockExtensions();
        return {
            excludeDirs,
            excludeFiles,
            note: '卡牌图 + 背景/启动画面 + 卡牌/结算音效 + 字体（无角色立绘、语音、BGM、src、docs；anim 归可选内容）',
        };
    }
    if (!withEngine) {
        // 只留崩铁杀扩展：引擎也不带。装到没装过整包的手机上会显示「先装基础包」引导页。
        return {
            excludeDirs,
            excludeFiles,
            allowPrefix: withBts ? 'extension/崩铁杀' : '',
            note: '仅崩铁杀扩展（无引擎、无本体素材、无官方扩展）',
        };
    }
    for (const d of ['audio', 'image', 'font']) excludeDirs.add(d);
    dropStockExtensions();
    return { excludeDirs, excludeFiles, note: '崩铁杀扩展 + 引擎程序文件（无本体素材、无官方扩展）' };
}

async function runBodyBuild({ variant, withBts, withEngine = false, dryRun }) {
    // 检测无名杀版本仅作构建树健全性检查（dist/game/update.js 缺失说明构建树不完整）
    const gameVer = detectGameVersion();
    if (!gameVer) throw new Error('无法从 dist 检测游戏版本（缺少 game/update.js）');
    // 产物命名改用崩铁杀自身版本（release/releases.json 最新发布，如 26.11.1.0），便于按版本区分
    const btsVer = getCurrentReleaseVersion();
    const suffix = bodyVariantLabel(variant);
    if (variant === 'update' && !withBts) throw new Error('更新包只含崩铁杀，必须加 --with-bts（不带崩铁杀的更新包没有意义）');
    // 更新包默认不带引擎：没有引擎文件要覆盖，也不需要桌面补丁树与 config 预设
    const engineFree = variant === 'update' && !withEngine;
    const bodyArtifactId = variant === 'full' ? 'body-full' : variant === 'slim' ? 'body-slim' : 'body-update';
    const out = join(CFG.intermediateDir, artifactFileName(bodyArtifactId, { version: btsVer, withBts }));
    let idbPath = null;
    let guardPath = null;
    let cfgText = null;
    if (!engineFree) {
        const patched = assertPatchedDesktopTree();
        idbPath = patched.idbPath;
        guardPath = patched.guardPath;
        cfgText = readFileSync(patched.cfgPath, 'utf8');
    }
    if (withBts) {
        syncBtsExtensionToDist({ dryRun });
        syncBtsAnimToDist({ variant, dryRun });
    }
    if (!engineFree) {
        // 本体扩展预设：仅本包实际包含时写入（基础包/更新包只含崩铁杀 → 空；拓展包 → 全体 extension 型）
        const stockExtensions = variant === 'full' ? listStockExtensionNames() : [];
        const presetNames = [...(withBts ? ['崩铁杀'] : []), ...stockExtensions];
        if (presetNames.length) {
            const injected = injectBtsConfig(cfgText, { stockExtensions, withBts });
            cfgText = injected.text;
            say(
                `config 预设扩展：${presetNames.join('、')}` +
                    `${stockExtensions.length ? '（本体扩展默认不开启）' : ''}` +
                    `${injected.injected ? '' : '（与现状一致）'}`,
            );
        }
    }

    const { excludeDirs, excludeFiles, allowPrefix, note } = bodyExcludes(variant, withBts, withEngine);
    if (!existsSync(CFG.distDir)) throw new Error(`构建产物不存在：${CFG.distDir}（先在构建树执行 pnpm build）`);
    const walk = walkFiles(CFG.distDir, excludeDirs, excludeFiles).filter(
        (x) => !allowPrefix || x.rel === allowPrefix || x.rel.startsWith(`${allowPrefix}/`),
    );
    const fileCount = walk.filter((x) => !x.isDir).length;
    const scope = allowPrefix ? `只收 ${allowPrefix}/` : `排除 ${[...excludeDirs].join('、') || '（无）'} 与 preload.js`;
    const tail = engineFree ? '；不含引擎，首装会提示先装基础包（电脑安装器）' : withBts ? '；含崩铁杀扩展并预设启用' : '';
    say(`本体[${suffix}]（崩铁杀 ${btsVer}）：${note}；打包 ${fileCount} 个文件（${scope}）${tail}`);
    if (dryRun) {
        say(`[dry-run] 将输出：${out}`);
        return null;
    }
    mkdirSync(CFG.intermediateDir, { recursive: true });
    const zw = makeZipWriter(out, { onProgress: (n, off) => say(`  … ${n} 条（${mb(off)}）`) });
    try {
        const bodyMeta = {
            schema: 1,
            kind: 'body',
            variant,
            withBts: !!withBts,
            withEngine: variant === 'update' ? !!withEngine : false,
            engineFree,
            version: btsVer,
            gameVersion: gameVer,
            note,
        };
        zw.addBuffer(ARTIFACT_META_ENTRY, Buffer.from(JSON.stringify(bodyMeta, null, 2), 'utf8'), { store: true });
        for (const item of walk) {
            if (item.isDir) {
                zw.addDir(item.rel);
                continue;
            }
            if (item.rel === 'game/config.json') {
                zw.addBuffer(item.rel, Buffer.from(cfgText, 'utf8'));
                continue;
            }
            if (item.rel === 'noname/game/index.js') {
                zw.addBuffer(item.rel, readFileSync(idbPath));
                continue;
            }
            if (item.rel === 'noname/ui/create/menu/pages/exetensionMenu.js') {
                zw.addBuffer(item.rel, readFileSync(guardPath));
                continue;
            }
            zw.addBuffer(item.rel, readFileSync(item.abs));
        }
        const st = zw.finish();
        ok(`输出：${out}（${st.count} 条 / ${mb(st.bytes)}）`);
    } catch (err) {
        zw.abort();
        throw err;
    }
    OUTPUTS.push(out);
    return out;
}

// ─────────────────────────────────────────────────────────────────────────
// [2] APK 打包：用本体包替换外壳 APK 的游戏内容
// ─────────────────────────────────────────────────────────────────────────
function runGradleRebuild() {
    const mobile = join(CFG.buildTree, 'apps', 'mobile');
    say('重建安卓外壳（pnpm run build:android -- --skip-web-build）…');
    execSync('pnpm run build:android -- --skip-web-build', { cwd: mobile, stdio: 'inherit' });
    if (!existsSync(CFG.apkSrc)) throw new Error(`重建后仍未找到外壳 APK：${CFG.apkSrc}`);
}

const WEBVIEW_KERNEL_ASSET = 'assets/webview/kernel.apk';
/** 引擎要求：模块化 Service Worker（JIT）从 Chromium 91 起支持，低于此版本会白屏 */
const WEBVIEW_MIN_MAJOR = 91;

/** WebView 内核版本号（如 120.0.6099.230）→ 主版本 */
function kernelMajor(versionName) {
    const m = String(versionName || '').match(/^(\d+)/);
    return m ? Number(m[1]) : null;
}

/**
 * 校验兼容版内置内核：必须是能解析的 zip/APK，清单能读出 ≥91 的 versionName，且带 ABI 原生库。
 * 只做静态检查——真正能否加载由壳层 WebViewKernel 在设备上决定（失败回退系统内核）。
 */
function inspectWebViewKernel(file) {
    if (!existsSync(file)) {
        throw new Error(
            `兼容版需要 WebView 内核 APK，但文件不存在：${file}\n` +
            '用 --webview-apk <文件> 指定，或在 scripts/lib/dev-config.local.json 配置 pack.webviewApk',
        );
    }
    let z;
    try {
        z = openZip(file);
    } catch {
        throw new Error(`WebView 内核不是有效的 APK（zip 结构）：${file}`);
    }
    try {
        const manifestEntry = z.entries.find((e) => e.name === 'AndroidManifest.xml');
        if (!manifestEntry) throw new Error(`WebView 内核缺少 AndroidManifest.xml：${file}`);
        const info = readManifestVersion(readEntryData(z, manifestEntry));
        if (info.error) throw new Error(`WebView 内核清单解析失败：${info.error}`);
        const major = kernelMajor(info.versionName);
        if (major == null) throw new Error(`WebView 内核 versionName 无法解析：${info.versionName ?? '（空）'}`);
        if (major < WEBVIEW_MIN_MAJOR) {
            throw new Error(`WebView 内核版本过低：${info.versionName}（需要 Chromium ≥${WEBVIEW_MIN_MAJOR}）`);
        }
        const abis = [
            ...new Set(
                z.entries
                    .map((e) => (e.name.match(/^lib\/([^/]+)\/./) || [])[1])
                    .filter(Boolean),
            ),
        ];
        if (!abis.length) {
            throw new Error('WebView 内核不含 lib/<abi>/*.so（可能是依赖 TrichromeLibrary 的拆分包，不能单独内置）');
        }
        if (!abis.includes('arm64-v8a')) {
            warn(`WebView 内核不含 arm64-v8a（现有 ABI：${abis.join('、')}），绝大多数手机无法使用`);
        }
        return { path: file, size: statSync(file).size, versionName: info.versionName, versionCode: info.versionCode, abis };
    } finally {
        z.close();
    }
}

async function runApkFromBody({ bodyZip, dryRun, interactive, compat = false, webviewApk = null }) {
    const info = classifyZip(bodyZip);
    if (info.kind !== 'body') {
        const what = info.kind === 'merged' ? '含电脑基座的合体包' : '未知格式';
        throw new Error(`APK 打包需要基础包本体，但 ${basename(bodyZip)} 判定为：${what}`);
    }
    if (info.variant !== 'slim') {
        throw new Error(
            `Android 只发布基础包 APK：${basename(bodyZip)} 的变体为 ${info.variant || '未知（缺少变体元数据，请重新打包）'}；` +
                '请用基础包本体（body --variant slim）生成，不再生成拓展包 APK 与更新包 APK。',
        );
    }
    if (!info.withBts) throw new Error('基础包 APK 必须包含崩铁杀扩展（请使用 --with-bts 的 基础包本体）');
    // 兼容版：额外内置 WebView 内核。内核只装进本产物，普通包不受影响。
    let kernel = null;
    if (compat) {
        const kernelPath = webviewApk || CFG.webviewApk;
        if (!kernelPath) {
            throw new Error(
                '打包兼容版需要 WebView 内核 APK：加 --webview-apk <文件>，或在 scripts/lib/dev-config.local.json 配置 pack.webviewApk',
            );
        }
        kernel = inspectWebViewKernel(resolve(kernelPath));
    } else if (webviewApk || opts['--webview-apk']) {
        warn('已指定 --webview-apk 但未加 --compat，内核不会打进 APK');
    }
    // 约定：APK 打包前先把 zip 源同步进构建树 dist 扩展（防包内扩展与项目不一致；
    // 同时保证壳层保留的对照基准 dist 与项目一致，重建外壳时也吃到最新扩展）
    syncBtsExtensionToDist({ dryRun });
    if (!existsSync(CFG.apkSrc)) {
        if (interactive && !dryRun) {
            const yes = await confirm(`未找到安卓外壳 APK：\n  ${CFG.apkSrc}\n是否现在重建？（需要几分钟）`, { defaultYes: true });
            if (yes) runGradleRebuild();
        }
        if (!existsSync(CFG.apkSrc)) {
            throw new Error(`外壳 APK 不存在：${CFG.apkSrc}\n请先重建：cd noname-build/apps/mobile && pnpm run build:android -- --skip-web-build（或加 --rebuild）`);
        }
    }
    // 版本号取本体包元数据记录的崩铁杀版本，保证产物与包内扩展同一版本口径。
    const btsVer = stripV(info.version || getCurrentReleaseVersion());
    const out = join(CFG.playerDir, artifactFileName('android-base-apk', { version: btsVer, compat }));
    const versionCode = apkVersionCode(btsVer);
    if (versionCode == null) warn(`崩铁杀版本无法解析为安卓 versionCode：${btsVer}（保留外壳原值）`);

    // 壳层独有文件 = APK assets/public 内、但构建树 dist 中不存在的文件（如 cordova.js、_pnpm/** 等）；
    // 并强制保留 preload.js —— 手机版 SAF 桥接：entry.js 动态 import('/preload.js') 成功时用它覆写
    // 文件 API（game.checkFile 等）；失败则回退到需 noname_inited 的 cordova 实现而启动崩溃。
    // 它与 dist 的桌面版 preload.js 同名，不强制保留会被误判丢弃（本体包按桌面约定排除 preload.js）。
    // bootstrap.html 是壳层引导页（「没装本体/只装了更新包」时由 MainActivity 直接读它），
    // 必须始终取外壳自身那份：更新包不含引擎时 payload 里也没有它，缺了会直接崩在 onInterceptRequest。
    const SHELL_ALWAYS_KEEP = new Set(['preload.js', 'bootstrap.html']);
    const distSet = new Set(walkFiles(CFG.distDir, new Set(), new Set()).filter((x) => !x.isDir).map((x) => x.rel));
    const extras = [];
    {
        const az = openZip(CFG.apkSrc);
        try {
            for (const e of az.entries) {
                if (!e.name.startsWith('assets/public/') || e.isDir) continue;
                const rel = e.name.slice('assets/public/'.length);
                if (SHELL_ALWAYS_KEEP.has(rel) || !distSet.has(rel)) extras.push({ rel, e });
            }
        } finally {
            az.close();
        }
    }

    // 本体包状态
    const bz0 = openZip(bodyZip);
    let bodyHasBts = false;
    let bodyCfgBts = false;
    try {
        bodyHasBts = bz0.entries.some((e) => e.name.startsWith('extension/崩铁杀/'));
        const ce = bz0.entries.find((e) => e.name === 'game/config.json');
        if (ce) bodyCfgBts = readEntryData(bz0, ce).toString('utf8').includes('崩铁杀');
    } finally {
        bz0.close();
    }
    if (bodyHasBts && !bodyCfgBts && !info.engineFree) warn('本体包含崩铁杀扩展但 config 未见预设（旧流程产物？）');

    say(`外壳：${basename(CFG.apkSrc)} ｜ 本体：${basename(bodyZip)}（含崩铁杀=${bodyHasBts ? '是' : '否'}）`);
    say(`APK 版本：versionName=${btsVer}  versionCode=${versionCode ?? '（保留外壳原值）'}`);
    say(`壳层保留文件 ${extras.length} 个${extras.length ? `（如：${extras.slice(0, 6).map((x) => x.rel).join('、')}${extras.length > 6 ? ' …' : ''}）` : ''}`);
    if (kernel) {
        say(`兼容版内核：${basename(kernel.path)}（${kernel.versionName}，${mb(kernel.size)}，ABI ${kernel.abis.join('、')}）`);
    }
    if (dryRun) {
        say(`[dry-run] 将输出：${out}`);
        return null;
    }
    mkdirSync(CFG.apkDir, { recursive: true });
    const tmp = out + '.tmp';
    const zw = makeZipWriter(tmp, { onProgress: (n, off) => say(`  … ${n} 条（${mb(off)}）`) });
    try {
        // 外壳（除 assets/public 外全部保留）；清单顺手写入崩铁杀版本号（见文件头 [2] 版本号）
        const az2 = openZip(CFG.apkSrc);
        try {
            for (const e of az2.entries) {
                if (e.name.startsWith('assets/public/')) continue;
                // 内核条目只由本脚本按 compat 决定是否写入；外壳里若残留旧内核一律剔掉
                if (e.name === WEBVIEW_KERNEL_ASSET) continue;
                if (e.name === 'AndroidManifest.xml') {
                    const res = patchManifestVersion(readEntryData(az2, e), { versionCode, versionName: btsVer });
                    for (const n of res.notes) warn(`APK 清单：${n}`);
                    zw.addBuffer(e.name, res.buffer);
                    say(`APK 清单：写入 ${res.changed.join('、') || '（无需改动）'}`);
                    continue;
                }
                zw.addRaw(e.nameRaw, e, readEntryRaw(az2, e));
            }
        } finally {
            az2.close();
        }
        // 本体 → assets/public/
        const bz2 = openZip(bodyZip);
        try {
            for (const e of bz2.entries) {
                // 壳层保留文件一律用外壳那份，避免同名条目写两遍（zip 重复项会让 AssetManager 读错）
                if (SHELL_ALWAYS_KEEP.has(e.name)) continue;
                if (e.name === ARTIFACT_META_ENTRY) continue; // 变体元数据不进玩家 APK
                if (e.isDir) {
                    zw.addDir(`assets/public/${e.name}`);
                    continue;
                }
                zw.addRaw(Buffer.from(`assets/public/${e.name}`, 'utf8'), e, readEntryRaw(bz2, e));
            }
        } finally {
            bz2.close();
        }
        // 壳层保留文件
        const az3 = openZip(CFG.apkSrc);
        try {
            for (const x of extras) {
                zw.addRaw(Buffer.from(`assets/public/${x.rel}`, 'utf8'), x.e, readEntryRaw(az3, x.e));
            }
        } finally {
            az3.close();
        }
        // 兼容版内置内核：store 直存，避免对已压缩的 APK 再做一次 deflate
        if (kernel) {
            zw.addBuffer(WEBVIEW_KERNEL_ASSET, readFileSync(kernel.path), { store: true });
        }
        const st = zw.finish();
        say(`重写完成：${st.count} 条 / ${mb(st.bytes)}`);
    } catch (err) {
        zw.abort();
        rmSync(tmp, { force: true });
        throw err;
    }
    const zipalign = findBuildTool('zipalign.exe');
    if (!zipalign) throw new Error('未找到 zipalign（需要 Android SDK build-tools）');
    const aligned = out + '.aligned';
    execFileSync(zipalign, ['-f', '-p', '4', tmp, aligned]);
    rmSync(tmp);
    signApk(aligned);
    rmSync(out, { force: true });
    renameSync(aligned, out);

    // 校验
    const v = openZip(out);
    let cfgMatched = false;
    let hasIndex = false;
    let hasPreload = false;
    let mediaFiles = 0;
    let extFiles = 0;
    let kernelEntry = null;
    let manifest = { error: '缺少 AndroidManifest.xml' };
    try {
        for (const e of v.entries) {
            if (e.name === 'assets/public/index.html') hasIndex = true;
            if (e.name === 'assets/public/preload.js') hasPreload = true;
            if (e.name === WEBVIEW_KERNEL_ASSET) kernelEntry = e;
            if (e.name === 'assets/public/game/config.json') cfgMatched = readEntryData(v, e).toString('utf8').includes('崩铁杀') === bodyCfgBts;
            if (e.name.startsWith('assets/public/audio/') || e.name.startsWith('assets/public/image/')) mediaFiles++;
            if (e.name.startsWith('assets/public/extension/')) extFiles++;
            if (e.name === 'AndroidManifest.xml') manifest = readManifestVersion(readEntryData(v, e));
        }
    } finally {
        v.close();
    }
    const cert = verifyApk(out);
    ok(`APK 输出：${out}（${mb(statSync(out).size)}）`);
    const indexStatus = hasIndex ? '✓' : '✗';
    const cfgStatus = cfgMatched ? '✓' : '✗';
    ok(`校验：index.html=${indexStatus}  preload.js=${hasPreload ? '✓' : '✗（移动端启动必需）'}  config与本体一致=${cfgStatus}  媒体文件=${mediaFiles}  扩展文件=${extFiles}`);
    const missingRequired = [];
    if (!hasPreload) missingRequired.push('preload.js');
    if (!hasIndex) missingRequired.push('index.html');
    if (!cfgMatched) missingRequired.push('game/config.json（与本体预设不一致或缺失）');
    if (missingRequired.length) {
        throw new Error(`APK 校验失败：缺少或未通过 ${missingRequired.join('、')}（产物：${out}）`);
    }
    const versionOk = manifest.versionCode === versionCode && manifest.versionName === btsVer;
    (versionOk ? ok : warn)(
        `版本号复核：versionCode=${manifest.versionCode ?? manifest.error}  versionName=${manifest.versionName ?? '—'}（期望 ${versionCode} / ${btsVer}）`,
    );
    ok(`签名验证：${cert}`);
    if (compat) {
        if (!kernelEntry) throw new Error(`兼容版缺少内置内核条目：${WEBVIEW_KERNEL_ASSET}`);
        if (kernelEntry.usize !== kernel.size) {
            throw new Error(`内置内核大小不符：包内 ${kernelEntry.usize} / 源文件 ${kernel.size}`);
        }
        ok(`内置内核复核：${kernel.versionName}（${mb(kernelEntry.usize)}，ABI ${kernel.abis.join('、')}）✓`);
    }
    OUTPUTS.push(out);
    return out;
}

// ─────────────────────────────────────────────────────────────────────────
// [3] 安装器打包（NSIS）
// ─────────────────────────────────────────────────────────────────────────
function findMakensis() {
    const candidates = [];
    if (PACK_CFG.nsisDir) candidates.push(join(PACK_CFG.nsisDir, 'makensis.exe'), PACK_CFG.nsisDir);
    const toolsDir = join(REPO_ROOT, '_others', 'tools', 'nsis');
    if (existsSync(toolsDir)) {
        for (const sub of readdirSync(toolsDir, { withFileTypes: true })) {
            if (sub.isDirectory()) candidates.push(join(toolsDir, sub.name, 'makensis.exe'));
        }
        candidates.push(join(toolsDir, 'makensis.exe'));
    }
    for (const d of (process.env.PATH || '').split(';').filter(Boolean)) candidates.push(join(d, 'makensis.exe'));
    candidates.push(
        'C:\\Program Files (x86)\\NSIS\\makensis.exe',
        'C:\\Program Files\\NSIS\\makensis.exe',
    );
    for (const c of candidates) {
        try {
            if (existsSync(c) && statSync(c).isFile()) return c;
        } catch {
            /* ignore */
        }
    }
    return null;
}

/** 安装器组件定义（顺序即安装器组件页顺序） */
const COMPONENTS = [
    { key: 'opt_bts', id: 'SecBts', label: '崩铁杀', desc: '安装崩铁杀扩展（含全部专属素材），并自动在游戏中预设启用' },
    { key: 'opt_anim', id: 'SecAnim', label: '崩铁杀终结技演出素材', desc: '终结技动画素材（extension/崩铁杀/anim）' },
    { key: 'opt_cardimg', id: 'SecCardimg', label: '无名杀本体卡牌图像', desc: '卡牌图片（image/card）' },
    { key: 'opt_sfx', id: 'SecSfx', label: '无名杀本体音效', desc: '游戏音效与卡牌音效（audio/effect + audio/card）' },
    { key: 'opt_chimg', id: 'SecChimg', label: '无名杀本体角色图像', desc: '武将图片（image/character）' },
    { key: 'opt_emotion', id: 'SecEmotion', label: '联机交流表情包', desc: '联机交流中使用的角色互动表情（image/emotion）' },
    { key: 'opt_modeart', id: 'SecModeart', label: '模式专属素材', desc: '模式、指向线、战法图标与 Flappy Bird 素材' },
    { key: 'opt_voice', id: 'SecVoice', label: '无名杀本体角色语音', desc: '技能配音与阵亡配音（audio/skill + audio/die + audio/voice）' },
    { key: 'opt_bgm', id: 'SecBgm', label: '背景音乐', desc: '对局与界面背景音乐（audio/background）' },
    { key: 'opt_ext', id: 'SecExt', label: '无名杀本体扩展', desc: 'extension/ 内官方扩展（不含崩铁杀）' },
];

/** 游戏内容（wrapper 相对路径）→ 组件；其余一律 core */
function routeGameRel(p) {
    if (!p.startsWith('resources/app/')) return 'core';
    const r = p.slice('resources/app/'.length);
    if (r === 'extension/崩铁杀/anim' || r.startsWith('extension/崩铁杀/anim/')) return 'opt_anim';
    if (r === 'extension/崩铁杀' || r.startsWith('extension/崩铁杀/')) return 'opt_bts';
    if (r.startsWith('extension/')) return 'opt_ext';
    if (r.startsWith('image/card/')) return 'opt_cardimg';
    if (r.startsWith('audio/effect/') || r.startsWith('audio/card/')) return 'opt_sfx';
    if (r.startsWith('image/character/')) return 'opt_chimg';
    if (r.startsWith('image/emotion/')) return 'opt_emotion';
    if (
        r.startsWith('image/flappybird/') ||
        r.startsWith('image/mode/') ||
        r.startsWith('image/pointer/') ||
        r.startsWith('image/zhanfa/')
    )
        return 'opt_modeart';
    if (r.startsWith('audio/skill/') || r.startsWith('audio/die/') || r.startsWith('audio/voice/')) return 'opt_voice';
    if (r.startsWith('audio/background/')) return 'opt_bgm';
    return 'core';
}

/**
 * 已压缩格式（isPrecompressed 来自 lib/zip-writer.mjs）直存：解包时写入 `<段>.raw` 树，
 * 安装器对该树用 SetCompress off 直存。
 */
const RAW_TREE_SUFFIX = '.raw';

/** 全部基座候选的 wrapper 相对路径集合（用于判分合体包里的「基座部分」） */
function buildBaseRefSet() {
    const set = new Set();
    for (const p of listBaseCandidates()) {
        try {
            const z = openZip(p);
            try {
                const w = wrapperOf(z.entries);
                if (!w) continue;
                for (const e of z.entries) if (!e.isDir && e.name.startsWith(w + '/')) set.add(e.name.slice(w.length + 1));
            } finally {
                z.close();
            }
        } catch {
            /* 忽略无法解析的基座 */
        }
    }
    return set;
}

function bumpCount(map, key, bytes) {
    const s = map.get(key) || { files: 0, bytes: 0 };
    s.files++;
    s.bytes += bytes;
    map.set(key, s);
}

function mergeCounts(target, src) {
    for (const [k, s] of src) {
        const t = target.get(k) || { files: 0, bytes: 0 };
        t.files += s.files;
        t.bytes += s.bytes;
        target.set(k, t);
    }
}

/**
 * 更新模式跳过的文件：`game/config.json` 打底的是扩展名单与默认设置，更新包只换扩展与程序文件，
 * 不动玩家现有配置（更新模式本就要求已有安装，config.json 一定在）。
 */
const UPDATE_SKIP_RELS = new Set(['resources/app/game/config.json']);

/** 计划/统计：仅扫中央目录，不写盘。返回 { counts, hasLauncher, baseZip } */
function planInstallerPayload({ info, zipPath, baseZip, updateOnly = false }) {
    const counts = new Map();
    if (baseZip) {
        const z = openZip(baseZip);
        try {
            const bw = wrapperOf(z.entries);
            for (const e of z.entries) {
                if (e.isDir || isOfficialUninstaller(relInWrapper(e.name, bw))) continue;
                bumpCount(counts, 'core', e.usize);
            }
        } finally {
            z.close();
        }
    }
    const baseRef = info.kind === 'merged' ? buildBaseRefSet() : null;
    const z = openZip(zipPath);
    try {
        for (const e of z.entries) {
            if (e.isDir) continue;
            if (info.kind === 'merged') {
                if (!info.wrapper || !e.name.startsWith(info.wrapper + '/')) continue;
                const dest = e.name.slice(info.wrapper.length + 1);
                if (isOfficialUninstaller(dest)) continue;
                if (updateOnly && UPDATE_SKIP_RELS.has(dest)) continue;
                bumpCount(counts, updateOnly ? 'core' : baseRef.has(dest) ? 'core' : routeGameRel(dest), e.usize);
            } else {
                const dest = 'resources/app/' + e.name;
                if (updateOnly && UPDATE_SKIP_RELS.has(dest)) continue;
                bumpCount(counts, updateOnly ? 'core' : routeGameRel(dest), e.usize);
            }
        }
    } finally {
        z.close();
    }
    let hasLauncher = false;
    if (baseZip) {
        const z = openZip(baseZip);
        try {
            const w = wrapperOf(z.entries);
            hasLauncher = z.entries.some((e) => e.name === `${w}/noname.exe`);
        } finally {
            z.close();
        }
    }
    return { counts, hasLauncher };
}

/**
 * 解包：mapEntry(name, isDir) → { section, destRel } | null；文件按 section 分流写入 payloadRoot。
 * 已压缩格式落到 `<section>.raw`（安装器对这两棵树用不同压缩档），统计仍按逻辑段累计。
 * shellPreset = 桌面壳要硬编码的扩展预置名单（见 patchDesktopShellExtensionSeed）。
 */
function extractZipToPayload({
    zipPath,
    payloadRoot,
    mapEntry,
    shellPreset,
    stateGroups = null,
    componentIdByPath = null,
}) {
    const counts = new Map();
    const madeDirs = new Set();
    const z = openZip(zipPath);
    let n = 0;
    try {
        for (const e of z.entries) {
            const m = mapEntry(e.name, e.isDir);
            if (!m || e.isDir) continue;
            // 官方卸载器（基座 `Uninstall noname.exe`，或旧流程合体包遗留）不进安装载荷
            if (isOfficialUninstaller(m.destRel)) {
                say(`剔除官方卸载器：${m.destRel}`);
                continue;
            }
            if (m.destRel.includes('..')) {
                warn(`跳过可疑路径：${e.name}`);
                continue;
            }
            const tree = isPrecompressed(m.destRel) ? m.section + RAW_TREE_SUFFIX : m.section;
            const destAbs = join(payloadRoot, tree, m.destRel);
            const dir = dirname(destAbs);
            if (!madeDirs.has(dir)) {
                mkdirSync(dir, { recursive: true });
                madeDirs.add(dir);
            }
            let data = readEntryData(z, e);
            // 桌面壳 preload：写入硬编码预置名单（见 patchDesktopShellExtensionSeed）
            if (isDesktopShellFile(m.destRel)) {
                const res = patchDesktopShellExtensionSeed(data.toString('utf8'), shellPreset);
                if (res.patched) {
                    data = Buffer.from(res.text, 'utf8');
                    say(`桌面壳补丁：${m.destRel}（写死预置名单 ${shellPreset.length} 项，按目录过滤）`);
                } else if (!res.already && !res.reason) {
                    warn(`桌面壳文件未匹配到扩展预置代码，${m.destRel} 未打补丁（基座版本可能已变）`);
                }
            }
            writeFileSync(destAbs, data);
            if (stateGroups) {
                const rel = normalizeContentPath(m.destRel);
                if (rel.startsWith('resources/app/')) {
                    const gameRel = rel.slice('resources/app/'.length);
                    if (isOptionalContentPath(gameRel)) {
                        const componentId =
                            componentIdByPath?.get(gameRel) || installerOptionalComponentId(gameRel);
                        if (!stateGroups.has(m.section)) stateGroups.set(m.section, new Map());
                        const sectionMap = stateGroups.get(m.section);
                        if (!sectionMap.has(componentId)) sectionMap.set(componentId, []);
                        sectionMap.get(componentId).push({
                            path: gameRel,
                            size: data.length,
                            md5: md5HexBuffer(data),
                        });
                    }
                }
            }
            bumpCount(counts, m.section, e.usize);
            n++;
            if (n % 2500 === 0) say(`  … 已解包 ${n} 个文件`);
        }
    } finally {
        z.close();
    }
    return counts;
}

function generateNsi({ tmpRoot, payloadRoot, exePath, displayName, ver, present, hasLauncher, compressor, totalBytes, updateOnly = false }) {
    const viParts = ver.split('.').map((x) => String(Number(x) || 0));
    while (viParts.length < 4) viParts.push('0');
    const vi = viParts.slice(0, 4).join('.');
    const lit = (s) => '"' + String(s).split('$').join('$$') + '"'; // 仅用于外部数据（路径/名称）
    const L = [];
    L.push(`; ${updateOnly ? '无名杀更新包' : '无名杀安装器'}脚本（由 pack.mjs 自动生成，请勿手改）`);
    L.push('Unicode true');
    L.push('!include "MUI2.nsh"');
    L.push('!include "FileFunc.nsh"');
    L.push('!include "LogicLib.nsh"');
    // 不用 /SOLID：solid 模式会忽略 SetCompress off，已压缩媒体就白压一遍（见 isPrecompressed）
    L.push(`SetCompressor ${compressor}`);
    L.push(`Name ${lit(displayName)}`);
    L.push(`OutFile ${lit(exePath)}`);
    L.push('RequestExecutionLevel user');
    L.push('InstallDir "C:\\__noname_install_unset__"'); // 哨兵：.onInit 据此判断是否显式传了 /D=
    L.push('ShowInstDetails show');
    L.push('ShowUninstDetails show');
    L.push(`VIProductVersion "${vi}"`);
    L.push('VIAddVersionKey /LANG=2052 "ProductName" "无名杀"');
    L.push(`VIAddVersionKey /LANG=2052 "FileDescription" ${lit(displayName + (updateOnly ? ' 更新包' : ' 安装程序'))}`);
    L.push(`VIAddVersionKey /LANG=2052 "FileVersion" ${lit(ver)}`);
    L.push(`VIAddVersionKey /LANG=2052 "ProductVersion" ${lit(ver)}`);
    L.push('VIAddVersionKey /LANG=2052 "LegalCopyright" "GPL-3.0 · 崩铁杀（无名杀扩展）"');
    L.push('!define MUI_ABORTWARNING');
    if (hasLauncher && !updateOnly) {
        L.push('!define MUI_FINISHPAGE_RUN "$INSTDIR\\noname.exe"');
        L.push('!define MUI_FINISHPAGE_RUN_TEXT "运行：无名杀"');
        L.push('!define MUI_FINISHPAGE_RUN_NOTCHECKED');
    }
    L.push('!insertmacro MUI_PAGE_WELCOME');
    L.push('!define MUI_PAGE_CUSTOMFUNCTION_PRE UpdateSkipDirPage'); // 更新模式跳过目录页
    L.push('!insertmacro MUI_PAGE_DIRECTORY');
    if (!updateOnly) L.push('!insertmacro MUI_PAGE_COMPONENTS'); // 更新包只有一段载荷，不需要组件页
    L.push('!insertmacro MUI_PAGE_INSTFILES');
    L.push('!insertmacro MUI_PAGE_FINISH');
    if (!updateOnly) {
        L.push('!insertmacro MUI_UNPAGE_CONFIRM');
        L.push('!insertmacro MUI_UNPAGE_INSTFILES');
    }
    L.push('!insertmacro MUI_LANGUAGE "SimpChinese"');
    L.push('');
    L.push('Var UpdateMode ; 1=更新模式（沿用旧目录覆盖）');
    L.push('');
    L.push('Function .onInit');
    L.push('  StrCpy $UpdateMode "0"');
    L.push('  ; 命令行显式 /D=目录（$INSTDIR 非哨兵值）优先，直接沿用');
    L.push('  ${If} $INSTDIR != "C:\\__noname_install_unset__"');
    if (updateOnly) L.push('    StrCpy $UpdateMode "1"');
    L.push('    Goto init_done');
    L.push('  ${EndIf}');
    L.push('  ; ——— 更新检测：注册表记录 + 旧目录存在非空 + 确认为无名杀目录 → 自动覆盖更新 ———');
    L.push('  StrCpy $R1 ""');
    L.push('  ReadRegStr $R0 HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "InstallLocation"');
    L.push('  ${If} $R0 == ""');
    L.push('    ReadRegStr $R0 HKCU "Software\\无名杀" "InstallDir"');
    L.push('  ${EndIf}');
    L.push('  ${If} $R0 != ""');
    L.push('    StrCpy $R1 $R0');
    L.push('  ${EndIf}');
    L.push('  ${If} $R1 != ""');
    L.push('    StrCpy $R2 "0"');
    L.push('    FindFirst $R3 $R4 "$R1\\*.*" ; 目录存在且非空（跳过 . 与 ..）');
    L.push('    FindLoopPL:');
    L.push('      StrCmp $R4 "" FindDonePL');
    L.push('      StrCmp $R4 "." FindNextPL');
    L.push('      StrCmp $R4 ".." FindNextPL');
    L.push('      StrCpy $R2 "1"');
    L.push('      Goto FindDonePL');
    L.push('    FindNextPL:');
    L.push('      FindNext $R3 $R4');
    L.push('      Goto FindLoopPL');
    L.push('    FindDonePL:');
    L.push('    FindClose $R3');
    L.push('    StrCpy $R5 "0" ; 确认为无名杀安装目录（启动器 / 资源 / 卸载器 任一存在）');
    L.push('    ${If} $R2 == "1"');
    L.push('      IfFileExists "$R1\\noname.exe" 0 +2');
    L.push('        StrCpy $R5 "1"');
    L.push('      IfFileExists "$R1\\resources\\app\\index.html" 0 +2');
    L.push('        StrCpy $R5 "1"');
    L.push('      IfFileExists "$R1\\uninst.exe" 0 +2');
    L.push('        StrCpy $R5 "1"');
    L.push('    ${EndIf}');
    L.push('    ${If} $R5 == "1"');
    L.push('      StrCpy $INSTDIR $R1');
    L.push('      StrCpy $UpdateMode "1"');
    L.push('    ${EndIf}');
    L.push('  ${EndIf}');
    if (updateOnly) {
        // 更新包：只能覆盖在已安装的游戏上——找不到就说明玩家第一次装错了文件
        L.push('  ${If} $UpdateMode != "1"');
        L.push('    MessageBox MB_OK|MB_ICONSTOP "未检测到已安装的无名杀。$\\r$\\n$\\r$\\n这是崩铁杀的更新器，只能覆盖在已安装的游戏上使用。$\\r$\\n请先下载基础包（电脑安装器）安装并启动一次，再运行更新器。"');
        L.push('    Quit');
        L.push('  ${EndIf}');
        L.push('  IfSilent update_ready');
        L.push('  MessageBox MB_OKCANCEL|MB_ICONINFORMATION "检测到已安装的无名杀：$\\r$\\n$INSTDIR$\\r$\\n$\\r$\\n将在此目录覆盖更新：只替换崩铁杀扩展与游戏程序文件，保留存档、个人设置与已装好的本体素材。$\\r$\\n请先退出正在运行的无名杀。$\\r$\\n$\\r$\\n继续？" IDOK update_ready');
        L.push('  Quit');
        L.push('  update_ready:');
    } else {
        L.push('  ${If} $UpdateMode == "1"');
        L.push('    IfSilent update_ready');
        L.push('    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "检测到已安装的无名杀：$\\r$\\n$INSTDIR$\\r$\\n$\\r$\\n将在此目录上覆盖更新（保留现有文件，不删除旧内容）。$\\r$\\n请先退出正在运行的无名杀；如需更换安装目录，请先卸载旧版本。$\\r$\\n$\\r$\\n继续？" IDOK update_ready');
        L.push('    Quit');
        L.push('    update_ready:');
        L.push('  ${Else}');
        L.push('    ; ——— 全新安装：默认首个非系统盘固定盘 \\noname ———');
        L.push('    StrCpy $R0 ""');
        L.push('    StrCpy $R6 "$WINDIR" 1 ; 系统盘符（如 C）');
        L.push('    ${GetDrives} "HDD" "FindFixedDrive"');
        L.push('    ${If} $R0 == ""');
        L.push('      StrCpy $R0 "$WINDIR" 2 ; 无其他固定盘 → 系统盘');
        L.push('    ${EndIf}');
        L.push('    StrCpy $INSTDIR "$R0\\noname"');
        L.push('  ${EndIf}');
    }
    L.push('  init_done:');
    L.push('FunctionEnd');
    L.push('');
    L.push('Function UpdateSkipDirPage');
    L.push('  ${If} $UpdateMode == "1"');
    L.push('    Abort ; 更新模式：自动沿用旧目录，跳过目录选择页');
    L.push('  ${EndIf}');
    L.push('FunctionEnd');
    L.push('');
    if (!updateOnly) {
        // 更新包沿用注册表里的安装目录，不需要按盘符挑默认路径
        L.push('Function FindFixedDrive');
        L.push('  ; $9 = 盘符（如 D:\\）；GetDrives 回调必须 Push 一个值：空串继续 / StopGetDrives 结束');
        L.push('  ${If} $R0 == ""');
        L.push('    StrCpy $R7 "$9" 1');
        L.push('    ${If} $R7 != "$R6"');
        L.push('      StrCpy $R0 $9 -1 ; 去掉尾部反斜杠，得到 D: 形态');
        L.push('      Push "StopGetDrives"');
        L.push('      Return');
        L.push('    ${EndIf}');
        L.push('  ${EndIf}');
        L.push('  Push ""');
        L.push('FunctionEnd');
        L.push('');
    }
    L.push('; 更新=覆写模式：同名文件直接覆盖，不删除旧目录中的其他文件');
    L.push('SetOverwrite on');
    L.push('');
    // 每段两棵树：`<段>.raw` 直存（已压缩媒体，SetCompress off），`<段>` 走压缩器。
    // 两棵树相对布局一致，缺哪棵就跳过（某段可能只有一类文件）。
    const emitPayloadTree = (sectionKey) => {
        for (const [tree, compress] of [[sectionKey + RAW_TREE_SUFFIX, false], [sectionKey, true]]) {
            const dir = join(payloadRoot, tree);
            if (!existsSync(dir)) continue;
            L.push(`  SetCompress ${compress ? 'auto' : 'off'}`);
            L.push('  File /r ' + lit(dir + '\\*.*'));
        }
    };
    L.push(`Section "${updateOnly ? '崩铁杀更新（必需）' : '无名杀本体（必需）'}" SecCore`);
    L.push('  SectionIn RO');
    L.push('  SetOutPath "$INSTDIR"');
    emitPayloadTree('core');
    L.push('SectionEnd');
    for (const c of present) {
        L.push('');
        L.push(`Section ${lit(`${c.label}（${mb(c.bytes)}）`)} ${c.id}`);
        L.push('  SetOutPath "$INSTDIR"');
        emitPayloadTree(c.key);
        L.push('SectionEnd');
    }
    if (hasLauncher && !updateOnly) {
        L.push('');
        L.push('Section "桌面快捷方式" SecDesk');
        L.push('  CreateShortCut "$DESKTOP\\无名杀.lnk" "$INSTDIR\\noname.exe"');
        L.push('SectionEnd');
    }
    L.push('');
    L.push('Section -post');
    // 记录基础包/安装器版本，运行层据此判断导入包要求的最低基础包版本。
    L.push('  CreateDirectory "$INSTDIR\\resources\\app\\files\\bts"');
    L.push('  FileOpen $0 "$INSTDIR\\resources\\app\\files\\bts\\base-version.txt" w');
    L.push(`  FileWrite $0 "${ver}"`);
    L.push('  FileClose $0');
    if (hasLauncher && !updateOnly) {
        L.push('  CreateDirectory "$SMPROGRAMS\\无名杀"');
        L.push('  CreateShortCut "$SMPROGRAMS\\无名杀\\无名杀.lnk" "$INSTDIR\\noname.exe"');
    }
    if (!updateOnly) {
        // 更新包不重写卸载器与快捷方式：卸载入口沿用已装好的那份
        L.push('  WriteUninstaller "$INSTDIR\\uninst.exe"');
        L.push('  CreateShortCut "$SMPROGRAMS\\无名杀\\卸载 无名杀.lnk" "$INSTDIR\\uninst.exe"');
    }
    L.push('  WriteRegStr HKCU "Software\\无名杀" "InstallDir" "$INSTDIR"');
    if (!updateOnly) {
        L.push(`  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "DisplayName" ${lit(displayName)}`);
        if (hasLauncher) L.push('  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "DisplayIcon" "$INSTDIR\\noname.exe"');
        L.push('  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "UninstallString" "$INSTDIR\\uninst.exe"');
        L.push('  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "Publisher" "崩铁杀（无名杀扩展）"');
    }
    L.push('  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "InstallLocation" "$INSTDIR"');
    L.push(`  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "DisplayVersion" ${lit(ver)}`);
    // 已装体积由完整安装写入；更新包只覆盖一部分文件，不重算
    if (!updateOnly) {
        L.push(`  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀" "EstimatedSize" ${Math.max(1, Math.round(totalBytes / 1024))}`);
    }
    L.push('SectionEnd');
    if (!updateOnly) {
        L.push('');
        L.push('Section "Uninstall"');
        L.push('  Delete "$DESKTOP\\无名杀.lnk"');
        L.push('  Delete "$SMPROGRAMS\\无名杀\\无名杀.lnk"');
        L.push('  Delete "$SMPROGRAMS\\无名杀\\卸载 无名杀.lnk"');
        L.push('  RMDir "$SMPROGRAMS\\无名杀"');
        L.push('  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\无名杀"');
        L.push('  DeleteRegKey HKCU "Software\\无名杀"');
        L.push('  RMDir /r "$INSTDIR"');
        L.push('SectionEnd');
        L.push('');
        L.push('!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN');
        for (const c of present) L.push(`  !insertmacro MUI_DESCRIPTION_TEXT \${${c.id}} ${lit(c.desc)}`);
        if (hasLauncher) L.push('  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesk} "在桌面创建 无名杀 的快捷方式"');
        L.push('!insertmacro MUI_FUNCTION_DESCRIPTION_END');
    }
    const nsiPath = join(tmpRoot, 'setup.nsi');
    writeFileSync(nsiPath, '\ufeff' + L.join('\r\n'), 'utf8');
    return nsiPath;
}

/** 可选内容路径 → 与在线组件一致的组件 id（安装器状态片段用）。 */
function installerOptionalComponentId(rel) {
    const p = normalizeContentPath(rel);
    if (p.startsWith('extension/崩铁杀/anim/')) return 'bts-anim';
    if (p.startsWith('extension/')) {
        const name = p.split('/')[1] || '';
        return (
            STOCK_EXTENSION_COMPONENT_IDS[name] ||
            `stock-ext-${createHash('md5').update(name).digest('hex').slice(0, 8)}`
        );
    }
    if (p.startsWith('image/character/')) return 'noname-character-art';
    if (p.startsWith('image/emotion/')) return 'noname-emotion';
    if (
        p.startsWith('image/flappybird/') ||
        p.startsWith('image/mode/') ||
        p.startsWith('image/pointer/') ||
        p.startsWith('image/zhanfa/')
    )
        return 'noname-mode-art';
    if (p.startsWith('audio/skill/')) return 'noname-skill-voice';
    if (p.startsWith('audio/die/')) return 'noname-die-voice';
    if (p.startsWith('audio/background/')) return 'noname-bgm';
    if (p.startsWith('audio/voice/')) return 'noname-common-voice';
    const parts = p.split('/');
    return `noname-media-${`${parts[0]}-${parts[1] || ''}`.replace(/[^\w-]/g, '_')}`;
}

const INSTALLER_COMPONENT_NAMES = {
    'bts-anim': '终结技演出素材',
    'noname-character-art': '角色立绘与皮肤',
    'noname-emotion': '联机交流表情包',
    'noname-mode-art': '模式专属素材',
    'noname-skill-voice': '技能语音',
    'noname-die-voice': '阵亡语音',
    'noname-bgm': '背景音乐',
    'noname-common-voice': '通用语音',
};

/** 把安装器载荷里实际携带的可选内容文件写成 per-section 状态片段，运行时合并进统一资源状态。 */
function writeInstallerStateSnippets({ payloadRoot, stateGroups, version, componentInfoById = null }) {
    let written = 0;
    const INSTALLER_STATE_DIR = ['resources', 'app', 'files', 'bts', 'installer-content'];
    const indexNames = [];
    for (const [section, groups] of stateGroups.entries()) {
        for (const [componentId, files] of groups.entries()) {
            const safeId = String(componentId).replace(/[^\w.-]/g, '_');
            const dir = join(payloadRoot, section, ...INSTALLER_STATE_DIR);
            mkdirSync(dir, { recursive: true });
            const specInfo = componentInfoById?.get(componentId);
            const record = {
                id: componentId,
                name: specInfo?.name || INSTALLER_COMPONENT_NAMES[componentId] || componentId,
                version: specInfo?.version || version,
                archive: 'installer',
                installedAt: new Date().toISOString(),
                source: 'installer',
                files,
            };
            const fileName = `${safeId}.json`;
            writeFileSync(join(dir, fileName), JSON.stringify(record, null, 2), 'utf8');
            indexNames.push(fileName);
            written++;
        }
    }
    // core 段始终安装：写索引列出可能存在的状态片段，运行层据此逐个读取，
    // 未勾选的可选组件没有对应片段文件时直接跳过（无需遍历目录）。
    const coreIndexDir = join(payloadRoot, 'core', ...INSTALLER_STATE_DIR);
    mkdirSync(coreIndexDir, { recursive: true });
    writeFileSync(
        join(coreIndexDir, 'index.json'),
        JSON.stringify([...new Set(indexNames)].sort(), null, 2),
        'utf8',
    );
    return written;
}

async function runInstallerBuild({ zipPath, baseZip, dryRun, compressor, updateOnly = false }) {
    const info = classifyZip(zipPath);
    if (!['body', 'merged'].includes(info.kind)) throw new Error(`无法识别的本体包：${basename(zipPath)}（既无根 index.html，也非单层 wrapper 合体包）`);
    if (info.kind === 'merged' && baseZip) warn('所选为已合体包，--base 将被忽略');
    if (updateOnly && info.kind === 'merged') throw new Error('更新包必须是不含电脑基座的本体包（合体包已带基座，无法只更新扩展）');
    // 更新模式不补基座：只把包内程序文件与扩展覆盖到已安装目录
    let base = updateOnly ? null : info.kind === 'body' ? baseZip || pickDefaultBase() : null;
    if (!updateOnly && info.kind === 'body') {
        if (!base || !existsSync(base)) throw new Error(`需要电脑基座但未找到可用基座（目录：${CFG.baseDir || '(未配置)'}），可用 --base 指定`);
    }
    if (updateOnly && baseZip) warn('更新模式下 --base 不适用，已忽略');
    if (info.kind === 'body' && info.variant === 'update' && !updateOnly) {
        throw new Error('所选为更新包本体，请使用更新器模式（--update 或交互菜单自动识别）');
    }
    if (updateOnly && info.kind === 'body' && info.variant && info.variant !== 'update' && !flags.has('--update')) {
        throw new Error(`更新器需要更新包输入，但 ${basename(zipPath)} 是${bodyVariantLabel(info.variant)}`);
    }
    const stem = basename(zipPath).replace(/\.zip$/i, '');
    const ver = stripV(info.version || (stem.match(/^v?(\d+\.\d+(?:\.\d+)*)/) || [])[1] || detectGameVersion() || '0.0');
    const exeOut = join(CFG.setupDir, artifactFileName(updateOnly ? 'windows-updater' : 'windows-installer', { version: ver }));
    const variantLabel = info.variant ? bodyVariantLabel(info.variant) : '电脑安装';
    const displayName = `无名杀 ${ver}（${variantLabel}）`;

    const { counts, hasLauncher } = planInstallerPayload({ info, zipPath, baseZip: base, updateOnly });
    const totalBytes = [...counts.values()].reduce((sum, s) => sum + s.bytes, 0);
    const present = COMPONENTS.filter((c) => counts.has(c.key)).map((c) => ({ ...c, ...counts.get(c.key) }));
    const core = counts.get('core') || { files: 0, bytes: 0 };

    say(`${updateOnly ? '更新器' : '安装器'}计划：${displayName}`);
    say(`  载体包：${basename(zipPath)}（${info.kind === 'merged' ? '含电脑基座' : '不含基座'}）${base ? ` ｜ 补基座：${basename(base)}` : ''}${updateOnly ? ' ｜ 更新模式：覆盖到已安装目录，跳过 game/config.json' : ''}`);
    say(`  核心：${core.files} 文件（${mb(core.bytes)})；总解包 ${mb(totalBytes)}`);
    for (const c of present) say(`  组件[${c.label}]：${c.files} 文件（${mb(c.bytes)}）`);
    const missing = COMPONENTS.filter((c) => !counts.has(c.key)).map((c) => c.label);
    if (!updateOnly && missing.length) say(`  包中不存在（不显示）：${missing.join('、')}`);
    if (!updateOnly && !hasLauncher) warn('基座中未找到 noname.exe，安装器将不创建快捷方式/启动项');
    if (updateOnly) say('  未检测到已安装的无名杀时，更新器会提示先装基础包（电脑安装器）并退出');

    // 桌面壳要硬编码的预置名单 = 基座自带扩展 + 本包带的扩展；安装器按组件勾选安装，
    // 运行时由壳逐个用目录存在性过滤（没勾选的组件没有目录 → 不登记）
    const baseExtSource = base || (info.kind === 'merged' ? zipPath : null);
    let baseExts = [];
    if (baseExtSource) {
        const z0 = openZip(baseExtSource);
        try {
            const w0 = wrapperOf(z0.entries);
            if (w0) baseExts = listBaseExtensionNames(z0, `${w0}/resources/app/`);
        } finally {
            z0.close();
        }
    }
    let packExts = [];
    {
        const z0 = openZip(zipPath);
        try {
            const cfgName = info.kind === 'merged' ? `${info.wrapper}/resources/app/game/config.json` : 'game/config.json';
            const cfgEntry0 = z0.entries.find((e) => e.name === cfgName && !e.isDir);
            if (cfgEntry0) packExts = readConfigExtensions(readEntryData(z0, cfgEntry0).toString('utf8'));
        } finally {
            z0.close();
        }
    }
    const shellPreset = mergeExtensionNames(baseExts, packExts);
    say(`  桌面壳预置名单：${shellPreset.join('、') || '（无）'}（写死在壳里，按实际安装目录过滤）`);

    if (dryRun) {
        say(`[dry-run] 将输出：${exeOut}`);
        return null;
    }

    const nsis = findMakensis();
    if (!nsis) {
        throw new Error('未找到 NSIS makensis.exe。\n· 可放置到 _others/tools/nsis/<版本>/makensis.exe\n· 或在 dev-config.local.json 的 pack.nsisDir 指定\n· 或安装 NSIS 后重试（本项目已含 _others/tools/nsis/nsis-3.11）');
    }
    mkdirSync(CFG.setupDir, { recursive: true });
    const tmpRoot = join(CFG.intermediateDir, '.tmp_installer', stem);
    rmSync(tmpRoot, { recursive: true, force: true });
    const payloadRoot = join(tmpRoot, 'payload');
    mkdirSync(payloadRoot, { recursive: true });
    const t0 = Date.now();
    try {
        const stats = new Map();
        const stateGroups = new Map();
        // 可选内容组件清单与安装器选包共用同一份内容计划：按文件路径映射到精确组件 id（含分卷 pN）。
        const componentIdByPath = new Map();
        const componentInfoById = new Map();
        if (!updateOnly) {
            try {
                for (const spec of collectOptionalComponentSpecs()) {
                    componentInfoById.set(spec.id, { name: spec.name, version: spec.version });
                    for (const f of spec.files || []) {
                        componentIdByPath.set(normalizeContentPath(f.rel), spec.id);
                    }
                }
            } catch {
                /* 缺少构建树/动画素材目录时退回按路径推导组件 id */
            }
        }
        if (base) {
            say(`解包基座 → payload：${basename(base)}`);
            const w = (() => {
                const z = openZip(base);
                try {
                    return wrapperOf(z.entries);
                } finally {
                    z.close();
                }
            })();
            if (!w) throw new Error(`基座缺少单一顶层目录结构：${base}`);
            const c = extractZipToPayload({
                zipPath: base,
                payloadRoot,
                shellPreset,
                stateGroups,
                componentIdByPath,
                mapEntry: (name) => {
                    if (name === `${w}/${ARTIFACT_META_ENTRY}`) return null;
                    return name.startsWith(w + '/') ? { section: 'core', destRel: name.slice(w.length + 1) } : null;
                },
            });
            mergeCounts(stats, c);
        }
        say(`解包本体 → payload：${basename(zipPath)}`);
        if (info.kind === 'merged') {
            const baseRef = buildBaseRefSet();
            const c = extractZipToPayload({
                zipPath,
                payloadRoot,
                shellPreset,
                stateGroups,
                componentIdByPath,
                mapEntry: (name) => {
                    if (!name.startsWith(info.wrapper + '/')) return null;
                    const dest = name.slice(info.wrapper.length + 1);
                    if (dest === ARTIFACT_META_ENTRY) return null;
                    return { section: baseRef.has(dest) ? 'core' : routeGameRel(dest), destRel: dest };
                },
            });
            mergeCounts(stats, c);
        } else if (updateOnly) {
            // 更新模式：整包进 core 一段，跳过 game/config.json（保留玩家现有扩展名单与设置）
            let skippedCfg = false;
            const c = extractZipToPayload({
                zipPath,
                payloadRoot,
                stateGroups,
                componentIdByPath,
                mapEntry: (name) => {
                    if (name === ARTIFACT_META_ENTRY) return null;
                    const dest = 'resources/app/' + name;
                    if (UPDATE_SKIP_RELS.has(dest)) {
                        skippedCfg = true;
                        return null;
                    }
                    return { section: 'core', destRel: dest };
                },
            });
            mergeCounts(stats, c);
            if (skippedCfg) say('  已跳过 resources/app/game/config.json（保留玩家现有配置）');
        } else {
            const c = extractZipToPayload({
                zipPath,
                payloadRoot,
                stateGroups,
                componentIdByPath,
                mapEntry: (name) => {
                    if (name === ARTIFACT_META_ENTRY) return null;
                    return { section: routeGameRel('resources/app/' + name), destRel: 'resources/app/' + name };
                },
            });
            mergeCounts(stats, c);
        }
        // 电脑端默认启用基座自带扩展（应用配置 / 拖拽读取…）：payload 里的 config.json 已为本体最终版
        if (baseExtSource) {
            // 解包按组件分目录（core/opt_*），路径必须带上 config.json 所属的分段
            const cfgSection = routeGameRel('resources/app/game/config.json');
            const cfgPath = join(payloadRoot, cfgSection, 'resources', 'app', 'game', 'config.json');
            if (!existsSync(cfgPath)) {
                warn(`payload 缺少 ${cfgSection}/resources/app/game/config.json，无法写入电脑端扩展预设（扩展可能不会被加载）`);
            } else {
                // extensions 只留基座自带扩展：运行时生效的名单由壳里硬编码的预置按目录写入
                const res = presetDesktopConfig(readFileSync(cfgPath, 'utf8'), { baseExtensions: baseExts, extensionsOverride: baseExts });
                if (res.changed.length) writeFileSync(cfgPath, res.text, 'utf8');
                say(
                    `电脑端预设：基座自带扩展（${baseExts.join('、') || '无'}）默认启用；扩展名单由壳预置（${shellPreset.length} 项）按目录写入` +
                        `${res.changed.length ? '' : '（config 已是此状态）'}`,
                );
            }
        }
        const snippetCount = writeInstallerStateSnippets({
            payloadRoot,
            stateGroups,
            version: ver,
            componentInfoById,
        });
        if (snippetCount) say(`安装器可选内容状态片段：${snippetCount} 个组件（运行时合并为来源=安装时附带）`);
        const extractSecs = ((Date.now() - t0) / 1000).toFixed(1);
        say(`解包完成（${extractSecs} 秒），生成 NSIS 脚本并编译…`);
        const nsiPath = generateNsi({
            tmpRoot,
            payloadRoot,
            exePath: exeOut,
            displayName,
            ver,
            present,
            hasLauncher,
            compressor,
            totalBytes,
            updateOnly,
        });
        const t1 = Date.now();
        let makensisOut = '';
        try {
            makensisOut = execFileSync(nsis, ['/V2', nsiPath], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
        } catch (err) {
            const lines = String((err && (err.stdout || err.stderr)) || err.message).split(/\r?\n/);
            throw new Error(`makensis 编译失败：\n  ${lines.slice(-12).join('\n  ')}`);
        }
        const compileSecs = ((Date.now() - t1) / 1000).toFixed(1);
        const warnLines = makensisOut.split(/\r?\n/).filter((l) => /warning/i.test(l)).slice(0, 8);
        for (const w2 of warnLines) warn(`makensis: ${w2.trim()}`);
        if (!existsSync(exeOut)) throw new Error(`makensis 完成但未生成：${exeOut}`);
        ok(`${updateOnly ? '更新器' : '安装器'}输出：${exeOut}（${mb(statSync(exeOut).size)}；编译 ${compileSecs} 秒，压缩=${compressor}（已压缩媒体直存））`);
        OUTPUTS.push(exeOut);
        return exeOut;
    } finally {
        // 先常规递归删除；若被外部 safe-delete 拦截或抛错，再逐文件删除并自底向上移除空目录
        try { rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* 下方兜底清理 */ }
        const pruneDir = (dir) => {
            if (!existsSync(dir)) return;
            for (const name of readdirSync(dir)) {
                const p = join(dir, name);
                try {
                    if (statSync(p).isDirectory()) pruneDir(p);
                    else unlinkSync(p);
                } catch { /* 并发清理或已删除 */ }
            }
            try { rmdirSync(dir); } catch { /* 非空或已删除 */ }
        };
        try { pruneDir(tmpRoot); } catch { /* 尽力清理，不覆盖构建结果 */ }
        try { rmdirSync(join(CFG.intermediateDir, '.tmp_installer')); } catch { /* 仍有其它任务载荷 */ }
        if (existsSync(tmpRoot)) warn('临时载荷目录仍有残留（可能被进程占用）：' + tmpRoot);
        else say('临时载荷已清理（安装器目录无 zip 残留）');
    }
}

// ─────────────────────────────────────────────────────────────────────────
// 交互菜单
// ─────────────────────────────────────────────────────────────────────────
async function interactiveBody() {
    const v = await menu('本体打包\n请选择类型', [
        { label: '① 拓展包：官方扩展 + 全部媒体（无名杀与崩铁杀都能完整游玩）', value: 'full' },
        { label: '② 基础包：只保证崩铁杀完整可玩（卡牌图 + 卡牌/结算音效 + 字体）', value: 'slim' },
        { label: '③ 更新包：只含崩铁杀扩展（默认连引擎都不带，给装过整包的人覆盖更新）', value: 'update' },
    ]);
    if (!v) return;
    const withBts =
        v.value === 'update'
            ? true
            : await confirm('是否包含崩铁杀扩展？（将打入扩展并预设启用）', { defaultYes: false });
    const withEngine =
        v.value === 'update' ? await confirm('是否带引擎程序文件？（本体有修复时才需要；默认不带）', { defaultYes: false }) : false;
    const withBase = v.value === 'update' ? false : await confirm('是否包含电脑基座？', { defaultYes: false });
    let baseZip = null;
    if (withBase) {
        const cands = listBaseCandidates();
        if (cands.length) {
            const dflt = pickDefaultBase();
            const pick = await menu(
                '请选择电脑基座包（直接回车＝默认项）',
                [
                    ...cands.map((p) => ({ label: `${basename(p)}（${mb(statSync(p).size)}）${p === dflt ? '（默认）' : ''}`, value: p })),
                    { label: '手动输入路径…', value: '__manual__' },
                ],
                { defaultIndex: Math.max(0, cands.indexOf(dflt)) },
            );
            if (!pick) return;
            baseZip = pick.value === '__manual__' ? await prompt('请输入电脑基座 zip 完整路径: ', { required: true }) : pick.value;
        } else {
            baseZip = await prompt('未找到电脑基座包，请输入完整路径: ', { required: true });
        }
        if (!baseZip || !existsSync(baseZip)) {
            warn('基座路径无效，已跳过合体步骤');
            baseZip = null;
        }
    }
    const bodyZip = await runBodyBuild({ variant: v.value, withBts, withEngine, dryRun: false });
    if (baseZip && bodyZip) await runBaseMerge({ bodyZip, baseZip, dryRun: false });
}

async function interactiveApk() {
    const allCands = scanZipDir(['body']);
    const cands = allCands.filter((c) => c.variant === 'slim');
    if (!cands.length) {
        warn(`「本体打包」目录没有可用基础包本体：${CFG.bodyDir}\nAndroid 只发布基础包 APK；请先执行 [1] 本体打包 → 基础包`);
        return;
    }
    if (allCands.length > cands.length) {
        warn('已过滤非基础包本体（Android 只发布基础包 APK，不再生成拓展包/更新包 APK）');
    }
    const pick = await menu(
        'APK 打包\n请选择基础包本体（不含电脑基座）',
        cands.map((c) => ({ label: `${c.name}（${mb(c.size)}）`, value: c.path })),
    );
    if (!pick) return;
    const compat = await confirm('是否打包兼容版（额外内置 WebView 内核，产物名加 _兼容版）？');
    let webviewApk = null;
    if (compat) {
        const def = CFG.webviewApk;
        const input = await prompt(
            `WebView 内核 APK 路径${def ? `（回车使用 ${def}）` : ''}: `,
            { required: !def },
        );
        webviewApk = input || def || null;
        if (!webviewApk) {
            warn('未提供内核 APK，已取消兼容版');
            return;
        }
    }
    await runApkFromBody({ bodyZip: pick.value, dryRun: false, interactive: true, compat, webviewApk });
}

async function interactiveInstaller() {
    const cands = scanZipDir(['body', 'merged']);
    if (!cands.length) {
        warn(`「本体打包」目录没有可用包：${CFG.bodyDir}\n请先执行 [1] 本体打包`);
        return;
    }
    const pick = await menu(
        '安装器打包\n请选择本体包（无基座将自动补；选更新包则生成电脑更新器）',
        cands.map((c) => ({ label: `${c.name}（${mb(c.size)}）${c.kind === 'merged' ? '（含电脑基座）' : ''}`, value: c.path })),
    );
    if (!pick) return;
    const chosen = cands.find((c) => c.path === pick.value);
    const updateOnly = chosen?.variant === 'update';
    await runInstallerBuild({ zipPath: pick.value, baseZip: null, dryRun: false, compressor: 'zlib', updateOnly });
}

async function interactiveFlow() {
    const kind = await menu('崩铁杀 · 一键打包\n请选择打包类型', [
        { label: '0. 一键默认打包（基础包 → 拓展包 → APK 基础包/兼容版 → 电脑安装器 → 组件包）', value: 'default' },
        { label: '1. 本体打包（电脑 / 网页 / 后续 APK 与安装器的原料）', value: 'body' },
        { label: '2. APK 打包（安卓；从本体打包目录选包封装）', value: 'apk' },
        { label: '3. 安装器打包（Windows 安装向导 exe）', value: 'installer' },
        { label: '4. 组件打包（可选内容组件包 + components.json）', value: 'components' },
    ]);
    if (!kind) return;
    if (kind.value === 'default') await runDefaultPack();
    else if (kind.value === 'body') await interactiveBody();
    else if (kind.value === 'apk') await interactiveApk();
    else if (kind.value === 'installer') await interactiveInstaller();
    else if (kind.value === 'components') await runComponentsBuild({ dryRun: false });
}

/**
 * 一键默认打包：基础包（含崩铁杀、不含基座）→ 拓展包（含崩铁杀、不含基座）
 * → APK 基础包 → APK 兼容版 → 电脑安装器（基于拓展包，自动补电脑基座）→ 组件包。
 */
async function runDefaultPack() {
    say('一键默认打包：基础包 → 拓展包 → APK 基础包 → APK 兼容版 → 电脑安装器（拓展包）→ 组件包');
    if (!existsSync(CFG.distDir)) throw new Error(`构建产物不存在：${CFG.distDir}（先在构建树执行 pnpm build）`);
    if (!CFG.webviewApk) {
        throw new Error(
            '一键默认打包包含 APK 兼容版，需要 WebView 内核 APK：加 --webview-apk <文件>，或在 scripts/lib/dev-config.local.json 配置 pack.webviewApk',
        );
    }
    inspectWebViewKernel(resolve(CFG.webviewApk));
    if (!existsSync(CFG.apkSrc) && !flags.has('--rebuild')) {
        throw new Error(
            `外壳 APK 不存在：${CFG.apkSrc}\n请先重建：cd noname-build/apps/mobile && pnpm run build:android -- --skip-web-build（或加 --rebuild）`,
        );
    }
    const baseZip = pickDefaultBase();
    if (!baseZip) {
        throw new Error(`电脑安装器需要电脑基座，但未找到可用基座（目录：${CFG.baseDir || '(未配置)'}）`);
    }
    if (!findMakensis()) {
        throw new Error('未找到 NSIS 编译工具 makensis.exe（探测 dev-config.pack.nsisDir、_others/tools/nsis、PATH 与常见目录）');
    }

    const slimZip = await runBodyBuild({ variant: 'slim', withBts: true, withEngine: false, dryRun: DRY });
    const fullZip = await runBodyBuild({ variant: 'full', withBts: true, withEngine: false, dryRun: DRY });

    if (DRY) {
        const ver = btsVersion;
        if (flags.has('--rebuild')) say('[dry-run] 将执行 pnpm run build:android -- --skip-web-build');
        say(`[dry-run] 将输出 APK 基础包：${join(CFG.playerDir, artifactFileName('android-base-apk', { version: ver, compat: false }))}`);
        say(`[dry-run] 将输出 APK 兼容版：${join(CFG.playerDir, artifactFileName('android-base-apk', { version: ver, compat: true }))}`);
        say(`[dry-run] 将输出电脑安装器：${join(CFG.setupDir, artifactFileName('windows-installer', { version: ver }))}（基于拓展包 + 基座 ${basename(baseZip)}）`);
        await runComponentsBuild({ dryRun: true });
        return;
    }

    if (flags.has('--rebuild')) runGradleRebuild();
    await runApkFromBody({ bodyZip: slimZip, dryRun: false, interactive: false, compat: false, webviewApk: null });
    await runApkFromBody({ bodyZip: slimZip, dryRun: false, interactive: false, compat: true, webviewApk: CFG.webviewApk });
    await runInstallerBuild({ zipPath: fullZip, baseZip: null, dryRun: false, compressor: 'zlib', updateOnly: false });
    await runComponentsBuild({ dryRun: false });
    ok('一键默认打包完成');
}

// ─────────────────────────────────────────────────────────────────────────
// 主入口
// ─────────────────────────────────────────────────────────────────────────
function printArtifactPlan() {
    const specs = collectOptionalComponentSpecs();
    const componentIds = specs.map((s) => s.id);
    const rows = listArtifactPlan(btsVersion, { componentIds });
    const labels = {
        [ARTIFACT_CATEGORIES.PLAYER]: '玩家可见产物',
        [ARTIFACT_CATEGORIES.MACHINE]: '机器消费资产',
        [ARTIFACT_CATEGORIES.INTERMEDIATE]: '内部中间产物',
    };
    say(`产物计划（崩铁杀 ${btsVersion}；构建根 ${OUT_BASE}）`);
    for (const category of [
        ARTIFACT_CATEGORIES.PLAYER,
        ARTIFACT_CATEGORIES.MACHINE,
        ARTIFACT_CATEGORIES.INTERMEDIATE,
    ]) {
        console.log(`\n${labels[category]}（${category}）：`);
        for (const row of rows.filter((r) => r.category === category)) {
            console.log(
                `  ${row.fileName}  [${row.dir}]${row.releaseUpload ? '  Release' : ''}  ← ${row.consumers.join('、')}`,
            );
        }
    }
}

function escapeRegExp(text) {
    return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 打包自检：核对本版本产物清单、Release 白名单、中间产物未混入，
 * 以及运行时能读取 components.json 与在线更新数据包结构。
 */
function runPackCheck({ allowMissing = false } = {}) {
    const layout = LAYOUT;
    const errors = [];
    const notes = [];
    const requireFile = (path, label) => {
        if (existsSync(path)) return true;
        const message = `缺少${label}：${path}`;
        if (allowMissing) notes.push(message);
        else errors.push(message);
        return false;
    };

    // 1) 中间产物目录不得混入玩家/机器产物
    if (existsSync(layout.intermediateDir)) {
        for (const entry of readdirSync(layout.intermediateDir, { withFileTypes: true })) {
            if (!entry.isFile()) continue;
            const name = entry.name;
            const allowed =
                name.startsWith('.') ||
                isIntermediateArtifactName(name) ||
                /_合体_.*\.zip$/i.test(name);
            if (!allowed) {
                errors.push(`中间产物目录混入非中间文件：${name}`);
                continue;
            }
            const full = join(layout.intermediateDir, name);
            if (/\.zip$/i.test(name)) {
                try {
                    const info = classifyZip(full);
                    if (!['body', 'merged'].includes(info.kind)) {
                        errors.push(`中间产物无法识别为 body/merged：${name}`);
                    } else if (info.kind === 'body' && !info.variant) {
                        errors.push(`本体包缺少变体元数据：${name}（请重新打包）`);
                    }
                } catch (err) {
                    errors.push(`中间产物无法解析：${name}（${err.message}）`);
                }
            }
        }
    } else if (!allowMissing) {
        errors.push(`缺少中间产物目录：${layout.intermediateDir}`);
    }

    // 2) 机器资产目录：components.json 与组件归档一致性、在线更新数据包结构
    let componentIds = [];
    const manifestPath = join(layout.updateDir, artifactFileName('components-manifest', { version: btsVersion }));
    if (existsSync(manifestPath)) {
        try {
            const check = assertComponentsManifestConsistency({ dir: layout.updateDir, version: btsVersion });
            componentIds = (check.meta.components || []).map((c) => c.id).filter(Boolean);
            notes.push(`components.json 与磁盘归档一致（${check.checked} 个组件）`);
        } catch (err) {
            errors.push(`可选内容清单校验失败：${err.message}`);
        }
    } else {
        requireFile(manifestPath, '可选内容组件清单');
    }

    const updateDir = layout.updateDir;
    if (existsSync(updateDir)) {
        const allowedNames = new Set([
            artifactFileName('components-manifest', { version: btsVersion }),
            artifactFileName('update-data-zip', { version: btsVersion }),
        ]);
        for (const id of componentIds) {
            allowedNames.add(artifactFileName('component-zip', { version: btsVersion, componentId: id }));
        }
        for (const entry of readdirSync(updateDir, { withFileTypes: true })) {
            if (entry.isFile() && !allowedNames.has(entry.name) && !entry.name.startsWith('.')) {
                errors.push(`机器资产目录出现多余文件：${entry.name}`);
            }
        }
    } else {
        requireFile(updateDir, '机器资产目录');
    }

    const updateZip = join(layout.updateDir, artifactFileName('update-data-zip', { version: btsVersion }));
    if (requireFile(updateZip, '在线更新数据包')) {
        try {
            const z = openZip(updateZip);
            try {
                const names = new Set(z.entries.filter((e) => !e.isDir).map((e) => e.name));
                for (const required of ['extension.js', 'Directory.json', 'source/content.js', 'source/rules/index.js']) {
                    if (!names.has(required)) errors.push(`在线更新数据包缺少 ${required}`);
                }
                const forbidden = [...names].filter(
                    (name) => name.startsWith('image/') || name.startsWith('audio/'),
                );
                if (forbidden.length) {
                    errors.push(`在线更新数据包不应包含媒体：${forbidden.slice(0, 5).join('、')}`);
                }
                const extEntry = z.entries.find((e) => e.name === 'extension.js' && !e.isDir);
                if (extEntry) {
                    const text = readEntryData(z, extEntry).toString('utf8');
                    if (!text.includes(`"${btsVersion}"`)) {
                        errors.push(`在线更新数据包 extension.js 版本与当前版本 ${btsVersion} 不一致`);
                    }
                }
            } finally {
                z.close();
            }
            notes.push('在线更新数据包结构可读取');
        } catch (err) {
            errors.push(`在线更新数据包无法读取：${err.message}`);
        }
    }

    // 3) 玩家产物目录：Release 白名单之外不得混入中间产物
    const playerDir = layout.playerDir;
    const expectedPlayer = [
        artifactFileName('android-base-apk', { version: btsVersion, compat: false }),
        artifactFileName('windows-installer', { version: btsVersion }),
        artifactFileName('windows-updater', { version: btsVersion }),
        artifactFileName('extension-import-zip', { version: btsVersion }),
        ...componentIds.map((id) => artifactFileName('optional-offline-pack', { version: btsVersion, componentId: id })),
    ];
    const apkRegex = new RegExp(
        `^${escapeRegExp(btsVersion)}_基础包(?:_兼容版)?\\.ApK$`,
    );
    const offlineRegex = new RegExp(`^${escapeRegExp(btsVersion)}_可选内容_.+\\.zip$`);
    if (existsSync(playerDir)) {
        for (const entry of readdirSync(playerDir, { withFileTypes: true })) {
            if (!entry.isFile() || entry.name.startsWith('.')) continue;
            const valid =
                entry.name === artifactFileName('windows-installer', { version: btsVersion }) ||
                entry.name === artifactFileName('windows-updater', { version: btsVersion }) ||
                entry.name === artifactFileName('extension-import-zip', { version: btsVersion }) ||
                apkRegex.test(entry.name) ||
                offlineRegex.test(entry.name);
            if (!valid || isIntermediateArtifactName(entry.name)) {
                errors.push(`玩家产物目录出现非白名单/中间文件：${entry.name}`);
            }
        }
    } else {
        requireFile(playerDir, '玩家产物目录');
    }
    for (const name of expectedPlayer) {
        requireFile(join(playerDir, name), '玩家产物');
    }

    const importZip = join(playerDir, artifactFileName('extension-import-zip', { version: btsVersion }));
    if (existsSync(importZip)) {
        try {
            const z = openZip(importZip);
            try {
                const names = new Set(z.entries.filter((e) => !e.isDir).map((e) => e.name));
                if (!names.has('extension.js')) errors.push('扩展导入包缺少 extension.js');
                if (!names.has('source/content.js')) errors.push('扩展导入包缺少 source/content.js');
                if (!names.has('Directory.json')) errors.push('扩展导入包缺少 Directory.json');
                if (names.has('index.html') || names.has('noname.js')) {
                    errors.push('扩展导入包不应包含无名杀引擎文件');
                }
            } finally {
                z.close();
            }
            notes.push('扩展导入包结构可读取');
        } catch (err) {
            errors.push(`扩展导入包无法读取：${err.message}`);
        }
    }

    // Release 白名单：仅注册表标记 releaseUpload 的产物可发布，且不得含中间产物
    const releaseRows = listArtifactPlan(btsVersion, { componentIds }).filter((r) => r.releaseUpload);
    const releaseNames = new Set(releaseRows.map((r) => r.fileName));
    for (const name of releaseNames) {
        if (isIntermediateArtifactName(name)) errors.push(`Release 白名单混入中间产物：${name}`);
    }
    notes.push(`Release 白名单：${[...releaseNames].join('、')}`);

    if (notes.length) {
        for (const note of notes) say(`检查：${note}`);
    }
    if (errors.length) {
        for (const err of errors) fail(err);
        throw new Error(`打包自检未通过：${errors.length} 项`);
    }
    ok(`打包自检通过（${btsVersion}：${expectedPlayer.length} 个玩家产物、${componentIds.length} 个组件）`);
}

function printUsage() {
    console.log(`崩铁杀 · 一键打包（本体 / APK / 安装器 / 组件）
用法：
  node scripts/pack.mjs                                       打印用法（非交互）
  node scripts/pack.mjs --interactive                         交互菜单（人类调试用）
  node scripts/pack.mjs default [--rebuild] [--dry-run]       一键默认打包：基础包 → 拓展包（均含崩铁杀、不含基座）
        → APK 基础包 → APK 兼容版 → 电脑安装器（基于拓展包）→ 组件包
  node scripts/pack.mjs body --variant full|slim|update [--with-bts] [--with-engine] [--base <基座zip>|--with-base] [--dry-run]
        ① full=拓展包中间产物 / slim=基础包中间产物 / update=更新包中间产物（默认只收 extension/崩铁杀）；
        --with-bts 含崩铁杀（扩展+预设）；--with-engine 更新包额外带引擎程序文件（默认不带）；
        --base 指定基座合体；--with-base 自动挑默认基座合体
  node scripts/pack.mjs apk --from <基础包本体zip> [--compat --webview-apk <内核apk>] [--rebuild] [--dry-run]
        将基础包本体封装为安卓基础包 APK（Android 只发布基础包 APK，不再生成拓展包/更新包 APK）
        --compat 额外内置 WebView 内核（产物名加 _兼容版）；内核需 Chromium ≥91、带 lib/<abi>/*.so
  node scripts/pack.mjs installer --from <本体包zip> [--update] [--best] [--dry-run]
        生成 NSIS 安装向导；--update 或更新包本体自动生成「电脑更新器」
        （默认 zlib：快；--best 换 lzma：更小、慢数倍。已压缩媒体两档都直存）
  node scripts/pack.mjs components [--only <id,id>] [--dry-run]
        按功能分类生成可选内容组件包（内嵌 manifest）、components.json 与可选内容离线包
  node scripts/pack.mjs plan                                  输出三类产物计划（不写盘）
  node scripts/pack.mjs check [--allow-missing]               打包自检：产物清单、Release 白名单、中间产物隔离
  node scripts/pack.mjs bases                                 列出可用电脑基座包
可选：--out/--build-tree/--desktop-app/--base-dir/--apk-src/--webview-apk/--ks-props 覆盖路径（见文件头注释）。
目录分层：<构建根>/intermediate/（中间产物）、player/{版本}/（玩家产物）、update/{版本}/（机器资产）。
默认构建根：<仓库>/_others/build。`);
}

async function main() {
    if (flags.has('--help') || flags.has('-h')) {
        printUsage();
        return;
    }
    if (!SUB) {
        if (wantsInteractive(process.argv.slice(2))) await interactiveFlow();
        else printUsage();
        return;
    }
    if (SUB === 'bases') {
        const cands = listBaseCandidates();
        if (!cands.length) {
            warn(`未找到电脑基座包（目录：${CFG.baseDir || '(未配置)'}）`);
            return;
        }
        say('可用电脑基座包（默认 = 首个）：');
        const dflt = pickDefaultBase();
        for (const p of cands) console.log(`  ${p}（${mb(statSync(p).size)}）${p === dflt ? '  ← 默认' : ''}`);
        return;
    }
    if (SUB === 'default') {
        await runDefaultPack();
        return;
    }
    if (SUB === 'body') {
        const variant = opts['--variant'] || 'full';
        if (!['full', 'slim', 'update'].includes(variant)) throw new Error(`未知 --variant：${variant}（full|slim|update）`);
        const withBts = flags.has('--with-bts') || variant === 'update';
        const withEngine = flags.has('--with-engine');
        if (withEngine && variant !== 'update') warn('--with-engine 只对更新包生效，已忽略');
        let baseZip = opts['--base'] ? resolve(opts['--base']) : null;
        if (flags.has('--with-base') && !baseZip) {
            baseZip = pickDefaultBase();
            if (!baseZip) throw new Error('未找到可用电脑基座包（--base-dir 或 dev-config 未配置）');
        }
        if (baseZip && !existsSync(baseZip)) throw new Error(`基座包不存在：${baseZip}`);
        const bodyZip = await runBodyBuild({ variant, withBts, withEngine, dryRun: DRY });
        if (baseZip) {
            if (DRY) say(`[dry-run] 将合体：${basename(baseZip)} + ${bodyZip || '(drystub)'}`);
            else await runBaseMerge({ bodyZip, baseZip, dryRun: false });
        }
        return;
    }
    if (SUB === 'apk') {
        if (flags.has('--rebuild')) {
            if (DRY) say('[dry-run] 将执行 pnpm run build:android -- --skip-web-build');
            else runGradleRebuild();
        }
        const from = resolveFrom(opts['--from']);
        if (!from) {
            const cands = scanZipDir(['body']);
            say('可用本体包（--from 传入名称或路径）：');
            for (const c of cands) console.log(`  ${c.name}（${mb(c.size)}）`);
            if (!cands.length) warn(`（目录为空：${CFG.bodyDir}；先执行 node scripts/pack.mjs body …）`);
            throw new Error('缺少 --from <本体包zip>');
        }
        await runApkFromBody({
            bodyZip: from,
            dryRun: DRY,
            interactive: false,
            compat: flags.has('--compat'),
            webviewApk: opts['--webview-apk'] || null,
        });
        return;
    }
    if (SUB === 'components') {
        const only = String(opts['--only'] || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        await runComponentsBuild({ only, dryRun: DRY });
        return;
    }
    if (SUB === 'installer') {
        const from = resolveFrom(opts['--from']);
        if (!from) {
            const cands = scanZipDir(['body', 'merged']);
            say('可用包（--from 传入名称或路径）：');
            for (const c of cands) console.log(`  ${c.name}（${mb(c.size)}）${c.kind === 'merged' ? '（含电脑基座）' : ''}`);
            if (!cands.length) warn(`（目录为空：${CFG.bodyDir}；先执行 node scripts/pack.mjs body …）`);
            throw new Error('缺少 --from <zip>');
        }
        const baseZip = opts['--base'] ? resolve(opts['--base']) : null;
        if (baseZip && !existsSync(baseZip)) throw new Error(`基座包不存在：${baseZip}`);
        // 更新包按包内变体元数据自动切更新模式；也允许显式 --update
        const info = classifyZip(from);
        const updateOnly = flags.has('--update') || info.variant === 'update';
        await runInstallerBuild({ zipPath: from, baseZip, dryRun: DRY, compressor: flags.has('--best') ? 'lzma' : 'zlib', updateOnly });
        return;
    }
    if (SUB === 'plan') {
        printArtifactPlan();
        return;
    }
    if (SUB === 'check') {
        runPackCheck({ allowMissing: flags.has('--allow-missing') });
        return;
    }
    throw new Error(`未知子命令：${SUB}（可用：default | body | apk | installer | components | plan | check | bases）`);
}

main()
    .then(() => {
        if (OUTPUTS.length) {
            console.log('');
            say('本次输出：');
            for (const p of OUTPUTS) console.log(`  ${p}`);
        }
    })
    .catch((err) => {
        fail(err && err.message ? err.message : String(err));
        process.exitCode = 1;
    })
    .finally(() => {
        closeInteractive();
    });
