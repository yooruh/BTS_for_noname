import { lib, game, _status } from '../../../../../noname.js';
import { extensionFilesPath, extensionPath } from '../utils/paths.js';
import { getFileList } from '../utils/fileSystem.js';

// 配置备份/恢复只读写本扩展登记的配置键（A18 原生优先）：
// ① 写入统一走引擎 game.promises.saveConfig / game.saveConfig，不直接改 lib.config/DB/localStorage；
// ② 用户备份与 JSON 文件恢复只接受扩展键（extension_崩铁杀_* 白名单），其他配置跳过；
// ③ 随包推荐预设（style/nncfg/*.nncfg）是显式全局设置通道，仅 loadAndApplyConfig 使用，
//    同样逐键走 saveConfig（base_mode_config_<mode> 解析为 saveConfig(base, value, mode)）。
const EXTENSION_NAME = '崩铁杀';
const EXTENSION_PREFIX = `extension_${EXTENSION_NAME}_`;
const EXTENSION_KEY_SUFFIXES = new Set([
    'version',
    'enable',
    'firstTime',
    'changelog',
    'characters_enable',
    'cards_enable',
    'bts_nodeintro_wide',
    'bts_cardsInfo',
    'bts_ultimateAnim',
    'bts_showAngry',
    'bts_bgm_control',
    'bts_ai_character_mode',
    'bts_god_condition',
    'bts_uiTheme',
    'bts_uiOpacity',
]);
const PACK_KEY_PATTERN = /(?:^|_)(?:character|card)_pack$/;
const SAVE_TIMEOUT_MS = 5000;

function isExtensionConfigKey(key) {
    if (typeof key !== 'string' || !key.startsWith(EXTENSION_PREFIX))
        return false;
    const suffix = key.slice(EXTENSION_PREFIX.length);
    return EXTENSION_KEY_SUFFIXES.has(suffix) || PACK_KEY_PATTERN.test(suffix);
}

function parseModeConfigKey(key) {
    const match = /^(.+)_mode_config_(.+)$/.exec(key);
    return match ? { base: match[1], mode: match[2] } : null;
}

function withTimeout(promise, ms, message) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

async function saveConfigKey(key, value, mode) {
    if (_status?.reloading) throw new Error('游戏即将重启，无法写入配置');
    const promises = game.promises;
    let write;
    if (promises && typeof promises.saveConfig === 'function') {
        write =
            mode === undefined
                ? promises.saveConfig(key, value)
                : promises.saveConfig(key, value, mode);
    } else if (typeof game.saveConfig === 'function') {
        write = new Promise((resolve, reject) => {
            try {
                if (mode === undefined) {
                    game.saveConfig(key, value, false, resolve);
                } else {
                    game.saveConfig(key, value, mode, resolve);
                }
            } catch (error) {
                reject(error);
            }
        });
    } else {
        throw new Error('引擎未提供配置保存接口');
    }
    await withTimeout(
        Promise.resolve(write),
        SAVE_TIMEOUT_MS,
        `保存配置 ${key} 超时`,
    );
}

function extractConfigPayload(configData) {
    if (!configData || typeof configData !== 'object' || Array.isArray(configData))
        throw new Error('配置文件格式错误');
    const { config } = configData;
    // 旧备份 { config, data } 与新备份 { format, config } 都取 config；直接键值映射按原样处理。
    if (config && typeof config === 'object' && !Array.isArray(config))
        return config;
    return configData;
}

/** 处理配置的加载、备份、恢复等操作；公开接口: getAvailableConfigFiles 等（见 return） */
const ConfigService = (() => {
    const _getCurrentConfigData = () => {
        const config = {};
        for (const key of Object.keys(lib.config || {})) {
            if (!isExtensionConfigKey(key)) continue;
            config[key] = lib.config[key];
        }
        return {
            format: 2,
            extension: EXTENSION_NAME,
            version:
                game.getExtensionConfig?.(EXTENSION_NAME, 'version') ??
                lib.extensionPack?.[EXTENSION_NAME]?.version ??
                null,
            createdAt: new Date().toISOString(),
            config,
        };
    };

    return {
        async getAvailableConfigFiles() {
            const backupDir = extensionFilesPath;
            let fileList = [];

            try {
                const [, files] = await getFileList(backupDir);
                fileList = files || [];
            } catch (error) {
                console.warn('读取文件列表失败:', error);
                fileList = [];
            }

            const configFiles = fileList
                .filter(f => f && typeof f === 'string' && (f.endsWith('.nncfg') || f.endsWith('.json')))
                .sort((a, b) => b.localeCompare(a));

            const items = configFiles.map(f => {
                const match = f.match(/^bts_([^_]+)_(.+)\.(nncfg|json)$/);
                let displayName;
                let type = '';

                if (match) {
                    type = match[1];
                    const timestamp = match[2];
                    const formattedTime = timestamp.replace(/_(\d{2})-(\d{2})-(\d{2})$/, ' $1:$2:$3');

                    const typeMap = {
                        backup: '备份于',
                        fixed: '修改于',
                        editing: '编辑中'
                    };
                    displayName = `${typeMap[type] || type + '于'} ${formattedTime}`;
                } else {
                    displayName = f.replace(/\.(nncfg|json)$/, '');
                }

                return {
                    value: f,
                    text: displayName,
                    type: type,
                    fullPath: `${backupDir}/${f}`
                };
            });

            return { files: configFiles, items, backupDir };
        },

        async decodeBackupToJson(backupFilePath) {
            try {
                const encodedData = await game.promises.readFileAsText(backupFilePath);
                if (!encodedData) {
                    throw new Error('备份文件为空');
                }

                const decodedData = lib.init.decode(encodedData);
                if (!decodedData) {
                    throw new Error('备份文件解码失败，可能已损坏');
                }

                const timestamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '-');
                const dir = backupFilePath.substring(0, backupFilePath.lastIndexOf('/'));
                const jsonFileName = `bts_editing_${timestamp}.json`;

                await game.promises.writeFile(decodedData, dir, jsonFileName);

                return `${dir}/${jsonFileName}`;
            } catch (error) {
                throw new Error(`解码备份文件失败：${error.message}`);
            }
        },

        async encodeJsonToNewConfig(jsonFilePath) {
            try {
                const jsonContent = await game.promises.readFileAsText(jsonFilePath);
                if (!jsonContent) {
                    throw new Error('JSON文件为空或无法读取');
                }

                try {
                    JSON.parse(jsonContent);
                } catch (jsonError) {
                    throw new Error(`JSON格式错误：${jsonError.message}`);
                }

                const encodedData = lib.init.encode(jsonContent);
                if (!encodedData) {
                    throw new Error('JSON文件编码失败');
                }

                const timestamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '-');
                const newFileName = `bts_fixed_${timestamp}.nncfg`;
                const dir = jsonFilePath.substring(0, jsonFilePath.lastIndexOf('/'));

                await game.promises.writeFile(encodedData, dir, newFileName);

                return `${dir}/${newFileName}`;
            } catch (error) {
                throw new Error(`编码JSON文件失败：${error.message}`);
            }
        },

        async loadAndApplyConfig(filename) {
            if (
                !filename ||
                typeof filename !== 'string' ||
                filename.includes('/') ||
                filename.includes('\\') ||
                filename.includes('..')
            ) {
                throw new Error('配置文件名称无效');
            }
            const filePath = `${extensionPath}/style/nncfg/${filename}`;

            try {
                await game.promises.checkFile(filePath);
            } catch (error) {
                throw new Error(`配置文件不存在：${filename}`);
            }

            const encodedData = await game.promises.readFileAsText(filePath);
            if (!encodedData || encodedData.trim() === '') {
                throw new Error('配置文件为空或无法读取');
            }

            const decodedData = lib.init.decode(encodedData);
            if (!decodedData) {
                throw new Error('配置文件解码失败，可能已损坏');
            }

            try {
                const configData = JSON.parse(decodedData);
                if (!configData || typeof configData !== 'object') {
                    throw new Error('配置文件格式错误');
                }
                return await this.applyConfigData(configData, { scope: 'preset' });
            } catch (parseError) {
                throw new Error(`配置文件解析失败：${parseError.message}`);
            }
        },

        async backupCurrentConfig() {
            const backupDir = extensionFilesPath;

            try {
                await game.promises.ensureDirectory([backupDir]);
            } catch (error) {
                throw new Error(`创建备份目录失败：${error.message}`);
            }

            const timestamp = new Date().toLocaleString('sv-SE').replace(' ', '_').replace(/:/g, '-');
            const backupName = `bts_backup_${timestamp}.nncfg`;
            const configData = _getCurrentConfigData();
            const content = lib.init.encode(JSON.stringify(configData, null, 2));

            try {
                await game.promises.writeFile(content, backupDir, backupName);
                return backupName;
            } catch (error) {
                throw new Error(`保存备份文件失败：${error.message}`);
            }
        },

        async applyFromBackupFile(filePath) {
            try {
                const encodedData = await game.promises.readFileAsText(filePath);
                if (!encodedData) {
                    throw new Error('备份文件为空');
                }

                const decodedData = lib.init.decode(encodedData);
                if (!decodedData) {
                    throw new Error('备份文件解码失败，可能已损坏');
                }

                const configData = JSON.parse(decodedData);
                return await this.applyConfigData(configData, { scope: 'extension' });
            } catch (error) {
                throw new Error(`恢复备份失败：${error.message}`);
            }
        },

        async applyConfigData(configData, options = {}) {
            const scope = options.scope === 'preset' ? 'preset' : 'extension';
            const payload = extractConfigPayload(configData);
            const applied = [];
            const skipped = [];
            for (const [key, value] of Object.entries(payload)) {
                if (typeof key !== 'string') continue;
                if (value === undefined) {
                    skipped.push(key);
                    continue;
                }
                if (scope === 'extension') {
                    if (!isExtensionConfigKey(key)) {
                        skipped.push(key);
                        continue;
                    }
                    await saveConfigKey(key, value);
                    applied.push(key);
                    continue;
                }
                // 随包预设：显式全局设置通道；模式配置拆成 saveConfig(base, value, mode)。
                const modeKey = parseModeConfigKey(key);
                if (modeKey) {
                    await saveConfigKey(modeKey.base, value, modeKey.mode);
                } else {
                    await saveConfigKey(key, value);
                }
                applied.push(key);
            }
            if (skipped.length) {
                console.info(
                    `[崩铁杀] 配置应用：应用 ${applied.length} 项，跳过 ${skipped.length} 项（非本扩展配置或无效值）`,
                );
            }
            return { applied, skipped };
        }
    };
})();

export const configService = ConfigService;
