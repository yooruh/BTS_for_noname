// 扩展路径工具：extensionPath 基于 getCurrentFileLocation(import.meta.url) 做段解析，
// 适配任意安装目录、供动态 import/CSS 加载。
// extensionFilesPath 指向 noname 安装目录下的 files/bts，供配置备份/恢复使用。
import { lib } from '../../../../../noname.js';

const SOURCE_SEGMENTS = ['source', 'tool', 'utils', 'paths.js'];

/**
 * 从当前模块路径推导扩展路径（不依赖字符串切片角标）。
 * - extensionPath：去掉固定尾部 source/tool/utils/paths.js 后的前缀；
 * - extensionFilesPath：最后一个 `extension` 路径段之前的前缀 + files/bts。
 * 兼容相对路径、http(s)/file/smoke/bts 伪 URL。尾部结构不匹配时抛错，不再静默产出错值。
 */
export function deriveExtensionPaths(raw) {
    if (typeof raw !== 'string' || !raw)
        throw new Error(`无效的扩展模块路径：${String(raw)}`);
    const normalized = raw.split('?')[0].split('#')[0].replace(/\\/g, '/');
    const parts = normalized.split('/');
    const suffix = parts.slice(-SOURCE_SEGMENTS.length);
    if (
        suffix.length !== SOURCE_SEGMENTS.length ||
        suffix.some((part, index) => part !== SOURCE_SEGMENTS[index])
    ) {
        throw new Error(`扩展模块路径结构不符合预期：${raw}`);
    }
    const extensionPath = parts.slice(0, -SOURCE_SEGMENTS.length).join('/');

    // 按路径段定位最后一个名为 extension 的段，取其原文前缀（保留 scheme:// 等形态）。
    let cursor = 0;
    let lastStart = -1;
    for (let index = 0; index < parts.length; index++) {
        const part = parts[index];
        const start = cursor;
        if (part === 'extension') lastStart = start;
        cursor = start + part.length + 1;
    }
    if (lastStart < 0) {
        throw new Error(`扩展模块路径缺少 extension 目录段：${raw}`);
    }
    let prefix = normalized.slice(0, lastStart);
    if (prefix && !prefix.endsWith('/')) prefix += '/';
    const extensionFilesPath = `${prefix}files/bts`;
    return { extensionPath, extensionFilesPath };
}

const currentFilePath = lib.init.getCurrentFileLocation(import.meta.url);
const derived = deriveExtensionPaths(currentFilePath);
export const extensionPath = derived.extensionPath;
export const extensionFilesPath = derived.extensionFilesPath;
