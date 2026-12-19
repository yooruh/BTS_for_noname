// 可选内容路径白名单（纯函数，无引擎依赖）。
// 打包脚本（pack.mjs / 自检）与运行层（在线下载、离线导入、安装器状态）共用本文件，
// 保证「基础核心路径不得出现在可选内容清单」与「extension/崩铁杀/anim/ 例外」只有一处定义。

/** 基础核心资源目录：随基础包/安装器写入，不属于可选内容。 */
export const BASE_CORE_PREFIXES = [
    'image/card/',
    'image/background/',
    'image/splash/',
    'audio/card/',
    'audio/effect/',
    'font/',
];

/** 扩展代码根（anim/ 之外都属于基础核心路径）。 */
export const EXTENSION_CODE_PREFIX = 'extension/崩铁杀/';
/** 唯一归入可选内容的扩展子路径。 */
export const EXTENSION_OPTIONAL_ANIM_PREFIX = 'extension/崩铁杀/anim/';

export function normalizeContentPath(path) {
    if (typeof path !== 'string') return '';
    let value = path.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    while (value.startsWith('/')) value = value.slice(1);
    return value;
}

export function hasUnsafePath(path) {
    if (typeof path !== 'string' || !path) return true;
    if (path.includes('\\') || path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return true;
    const parts = path.split('/');
    return parts.some((part) => !part || part === '.' || part === '..');
}

/** 是否为可写入的可选内容路径。 */
export function isOptionalContentPath(path) {
    const value = normalizeContentPath(path);
    if (!value || hasUnsafePath(value)) return false;
    if (value.startsWith(EXTENSION_OPTIONAL_ANIM_PREFIX)) return true;
    if (value.startsWith(EXTENSION_CODE_PREFIX)) return false;
    if (value.startsWith('extension/')) {
        const rest = value.slice('extension/'.length);
        return rest.includes('/');
    }
    if (value.startsWith('image/')) {
        return !BASE_CORE_PREFIXES.some((prefix) => value.startsWith(prefix));
    }
    if (value.startsWith('audio/')) {
        return !BASE_CORE_PREFIXES.some((prefix) => value.startsWith(prefix));
    }
    return false;
}

/** 是否为基础核心路径（与可选内容路径互斥，其它未托管路径两者皆非）。 */
export function isBaseCorePath(path) {
    const value = normalizeContentPath(path);
    if (!value || hasUnsafePath(value)) return false;
    if (value.startsWith(EXTENSION_OPTIONAL_ANIM_PREFIX)) return false;
    if (value.startsWith(EXTENSION_CODE_PREFIX)) return true;
    return BASE_CORE_PREFIXES.some((prefix) => value.startsWith(prefix));
}

/** 可选内容自顶向下的受管目录（供旧版残留扫描与卸载范围使用）。 */
export function listOptionalRoots() {
    return [
        'extension/崩铁杀/anim/',
        'image/character/',
        'image/emotion/',
        'image/mode/',
        'image/pointer/',
        'image/zhanfa/',
        'image/flappybird/',
        'audio/skill/',
        'audio/die/',
        'audio/background/',
        'audio/voice/',
    ];
}
