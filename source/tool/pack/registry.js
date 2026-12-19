// 通用包加载器。
// 职责：动态 import → 校验包名唯一 → 补全技能音频/角色资源 → 首次默认启用 → game.import 注册。
import { lib, game } from '../../../../../noname.js';
import { extensionPath } from '../utils/paths.js';
import { dieAudioUrl, skillAudioUrl } from '../utils/audioPaths.js';

const EXTENSION_NAME = '崩铁杀';
const PACK_TYPES = ['character', 'card'];

/**
 * 已完成配置检查与资源补全、可供后续阶段消费的包条目。
 *
 * @typedef {Object} PackEntry
 * @property {string} modulePath 相对于角色或卡牌目录、不含 `.js` 的入口路径。
 * @property {Object} info 无名杀角色包或卡牌包定义。
 * @property {string|undefined} loadConfig 默认通过，若制定扩展配置项，则根据此配置选择是否加载。
 * @property {string} displayName 包管理菜单显示名。
 * @property {Record<string, string>} resourceNames 角色完整 ID 到资源主名的映射；卡牌包为空对象。
 * @property {boolean} [defaultEnabled=true] 首次加载时是否自动加入用户的已启用包列表。
 */

function normalizePackMeta(packMeta) {
    if (packMeta.registration && packMeta.registration !== 'immediate') {
        throw new Error(
            `不支持的包注册方式：${packMeta.registration}（统一走引擎 game.import）`,
        );
    }
    return {
        resourceNames: {},
        ...packMeta,
    };
}

let directoryManifestPromise = null;

/** 读取随包 Directory.json 作为运行期磁盘清单（不可用时降级为空，不阻塞启动）。 */
function loadDirectoryManifest() {
    if (directoryManifestPromise) return directoryManifestPromise;
    const loader = lib.init?.promises?.json;
    if (typeof loader !== 'function') {
        directoryManifestPromise = Promise.resolve(null);
        return directoryManifestPromise;
    }
    directoryManifestPromise = Promise.resolve()
        .then(() => loader.call(lib.init.promises, `${extensionPath}/Directory.json`))
        .catch((error) => {
            console.warn('[崩铁杀] 未读取到 Directory.json，跳过包清单一致性校验', error);
            return null;
        });
    return directoryManifestPromise;
}

/** 校验包入口清单与随包 Directory.json 一致（缺文件/多余包目录直接报错）。 */
async function verifyPackManifest(modulePaths, type) {
    const directory = await loadDirectoryManifest();
    if (!directory || typeof directory !== 'object') return;
    const typeDir =
        type === 'character'
            ? 'source/character/'
            : 'source/card/';
    const expectedFiles = modulePaths.map(
        (modulePath) => `${typeDir}${modulePath}.js`,
    );
    const missing = expectedFiles.filter((file) => !(file in directory));
    if (missing.length) {
        throw new Error(
            `包清单与随包文件不一致，缺少：${missing.join('、')}（运行 rebuild.mjs --write 更新）`,
        );
    }
    const expectedDirs = new Set(
        modulePaths.map((modulePath) => modulePath.split('/')[0]),
    );
    const dirPattern = new RegExp(
        `^${typeDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^/]+)/index\\.js$`,
    );
    const extraDirs = new Set();
    for (const file of Object.keys(directory)) {
        const match = dirPattern.exec(file);
        if (!match) continue;
        const dir = match[1];
        if (dir.startsWith('_') || dir.startsWith('.')) continue;
        if (!expectedDirs.has(dir)) extraDirs.add(dir);
    }
    if (extraDirs.size) {
        throw new Error(
            `存在未登记的包目录：${[...extraDirs].join('、')}（运行 rebuild.mjs --write 更新清单）`,
        );
    }
}

function shouldLoad(meta) {
    return (
        !meta.loadConfig ||
        Boolean(game.getExtensionConfig(EXTENSION_NAME, meta.loadConfig))
    );
}

function getDisplayName(info, meta) {
    return meta.displayName || info.translate?.[info.name] || info.name;
}

// 引擎 game.playAudio 对非 blob:/data:/ext:/db: 路径一律前置 'audio/'；数字 audio 又会被
// 装包改写为 ext:<扩展名>:<N>（落扩展根、无 audio/skill 子目录）。故在引擎介入前把数字
// audio 包装成 ext:<扩展名>/audio/skill:<N>（ext: 分支不再叠 audio/）原样透传；拼装收敛在
// audioPaths.js，本文件不手拼 "ext:崩铁杀/audio/…"。图片/img/skinPath 走 get.image/
// parseResourceAddress，可直接用 extensionPath。幂等：仅包装数字 audio，字符串与 false 不动。
function fillSkillAudio(info) {
    for (const skill of Object.values(info.skill || {})) {
        if (typeof skill.audio === 'number') {
            skill.audio = skillAudioUrl(skill.audio);
        }
    }
}

function fillCharacterResources(info, resourceNames) {
    for (const [characterId, character] of Object.entries(
        info.character || {},
    )) {
        const resourceName = resourceNames?.[characterId];
        if (!resourceName) {
            throw new Error(
                `角色包 ${info.name} 未提供 ${characterId} 的资源名`,
            );
        }
        character.img ??= `${extensionPath}/image/character/${resourceName}.png`;
        character.skinPath ??= `${extensionPath}/image/skin/${resourceName}/`;
        character.dieAudios ??= [];
        const dieAudio = dieAudioUrl(resourceName);
        if (!character.dieAudios.includes(dieAudio))
            character.dieAudios.push(dieAudio);
    }
}

function enablePack(type, info, meta) {
    if (meta.defaultEnabled === false) return;
    const configKey = `${info.name}_${type}_pack`;
    if (game.getExtensionConfig(EXTENSION_NAME, configKey)) return;

    const enabledPacks =
        type === 'character' ? lib.config.characters : lib.config.cards;
    enabledPacks.add(info.name);
    game.saveConfig(
        type === 'character' ? 'characters' : 'cards',
        enabledPacks,
    );
    game.saveExtensionConfig(EXTENSION_NAME, configKey, true);
}

/**
 * 导入并准备一组角色包或卡牌包，返回唯一的包注册表。
 *
 * 加载流程分为四步：
 * 1. 动态导入入口模块，并验证 `info.name` 与包名唯一性；
 * 2. 根据 `packMeta.loadConfig` 排除本次不应准备的包；
 * 3. 补全技能音频、角色资源、菜单翻译及首次默认启用状态；
 * 4. 按 `registration` 立即调用 `game.import`，或把已准备条目留给 content 阶段注册。
 *
 * @param {string[]} modulePaths 相对于 `source/character` 或 `source/card`、不含 `.js` 的入口路径。
 * @param {'character'|'card'} [type='character'] 包类型；角色包为默认类型。
 * @returns {Promise<Record<string, PackEntry>>} 以 `info.name` 为键的已准备包注册表。
 */
export async function loadPackRegistry(modulePaths, type = 'character') {
    if (!PACK_TYPES.includes(type)) throw new Error(`不支持的包类型：${type}`);
    await verifyPackManifest(modulePaths, type);

    const registry = {};
    const discoveredNames = new Set();
    const baseDir = type === 'character' ? '../../character' : '../../card';

    for (const modulePath of modulePaths) {
        const module = await import(`${baseDir}/${modulePath}.js`);
        const { info, packMeta = {} } = module;
        if (!info?.name)
            throw new Error(`${baseDir}/${modulePath}.js 未导出有效的 info`);
        if (discoveredNames.has(info.name)) {
            throw new Error(
                `重复的${type === 'character' ? '角色' : '卡牌'}包名称：${info.name}`,
            );
        }
        discoveredNames.add(info.name);

        const meta = normalizePackMeta(packMeta);
        if (!shouldLoad(meta)) continue;

        const entry = {
            displayName: getDisplayName(info, meta),
            modulePath,
            info,
            ...meta,
        };
        registry[info.name] = entry;
        lib.translate[`${info.name}_${type}_config`] = entry.displayName;

        fillSkillAudio(info);
        if (type === 'character')
            fillCharacterResources(info, meta.resourceNames);

        enablePack(type, info, entry);
        // 统一走引擎标准导入流程（precontent 阶段 game.import 存入 lib.imported，由引擎
        // init/loading 统一注册角色/卡牌/技能/翻译与模式门控），不手写装载语义。
        game.import(type, () => info);
    }
    return registry;
}
