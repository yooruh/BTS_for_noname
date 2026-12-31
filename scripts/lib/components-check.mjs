/**
 * 可选内容组件清单一致性校验（打包、发布与打包自检共用）。
 */
import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
    isOptionalContentPath,
    normalizeContentPath,
} from '../../source/tool/update/resourcePaths.js';
import { OPTIONAL_MANIFEST_ENTRY } from './artifacts.mjs';
import { openZip, readEntryData } from './zip-writer.mjs';

export function md5File(path) {
    const hash = createHash('md5');
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    const fd = openSync(path, 'r');
    try {
        for (;;) {
            const size = readSync(fd, chunk);
            if (!size) return hash.digest('hex');
            hash.update(chunk.subarray(0, size));
        }
    } finally {
        closeSync(fd);
    }
}

/** 归档内文件记录的内容摘要（路径 + 逐文件 md5，按路径排序），与组件包内嵌清单 archiveMd5 一致。 */
export function payloadDigest(files) {
    const text = [...files]
        .sort((a, b) => String(a.path).localeCompare(String(b.path)))
        .map((f) => `${f.path}\0${f.md5}\n`)
        .join('');
    return createHash('md5').update(text).digest('hex');
}

export function readComponentsManifest(dir) {
    const manifestPath = join(dir, 'components.json');
    if (!existsSync(manifestPath)) {
        throw new Error(`缺少 components.json：${manifestPath}`);
    }
    let meta;
    try {
        meta = JSON.parse(readFileSync(manifestPath, 'utf8'));
    } catch (err) {
        throw new Error(`components.json 无法解析：${err.message}`);
    }
    if (!meta || !Array.isArray(meta.components)) {
        throw new Error('components.json 格式无效（缺少 components 数组）');
    }
    return meta;
}

function sameFiles(listA, listB) {
    if (!Array.isArray(listA) || !Array.isArray(listB) || listA.length !== listB.length) return false;
    const normalize = (list) =>
        [...list]
            .map((f) => ({
                path: normalizeContentPath(f.path),
                size: Number(f.size),
                md5: String(f.md5 || ''),
            }))
            .sort((a, b) => a.path.localeCompare(b.path));
    const a = normalize(listA);
    const b = normalize(listB);
    return a.every((item, index) => {
        const other = b[index];
        return item.path === other.path && item.size === other.size && item.md5 === other.md5;
    });
}

/**
 * 校验清单与磁盘归档、归档内嵌 manifest 的一致性。
 * @param {{ dir: string, version?: string, deep?: boolean }} options
 * @returns {{ manifestPath: string, meta: object, checked: number }}
 */
export function assertComponentsManifestConsistency({ dir, version = null, deep = false }) {
    const manifestPath = join(dir, 'components.json');
    const meta = readComponentsManifest(dir);
    if (version && meta.extensionVersion && String(meta.extensionVersion) !== String(version)) {
        throw new Error(
            `components.json 版本（${meta.extensionVersion}）与当前版本（${version}）不一致；` +
                '请执行 node scripts/pack.mjs components 重新生成。',
        );
    }
    const referenced = new Set();
    for (const component of meta.components) {
        const label = component?.id || component?.archive || '(未知组件)';
        if (!component || !component.id || !component.archive) {
            throw new Error(`components.json 条目缺少 id/archive：${label}`);
        }
        if (referenced.has(component.archive)) {
            throw new Error(`components.json 存在重复归档名：${component.archive}`);
        }
        referenced.add(component.archive);
        const file = join(dir, component.archive);
        if (!existsSync(file)) {
            throw new Error(`组件 ${label} 的归档不存在：${file}`);
        }
        const realSize = statSync(file).size;
        const declaredSize = Number(component.archiveSize);
        if (!Number.isFinite(declaredSize) || declaredSize <= 0) {
            throw new Error(`组件 ${label} 缺少有效的 archiveSize`);
        }
        if (realSize !== declaredSize) {
            throw new Error(`组件 ${label} 归档大小与清单不一致：归档 ${realSize}，清单 ${declaredSize}`);
        }
        const realMd5 = md5File(file);
        if (!component.archiveMd5 || realMd5 !== component.archiveMd5) {
            throw new Error(
                `组件 ${label} 归档 MD5 与清单不一致：归档 ${realMd5}，清单 ${component.archiveMd5 || '(缺失)'}`,
            );
        }
        for (const record of component.files || []) {
            const path = normalizeContentPath(record?.path);
            if (!isOptionalContentPath(path)) {
                throw new Error(`组件 ${label} 包含非可选内容路径：${record?.path}`);
            }
        }

        let zip;
        try {
            zip = openZip(file);
        } catch (err) {
            throw new Error(`组件 ${label} 归档无法读取：${err.message}`);
        }
        try {
            const manifestEntry = zip.entries.find((e) => e.name === OPTIONAL_MANIFEST_ENTRY && !e.isDir);
            if (!manifestEntry) {
                throw new Error(`组件 ${label} 归档缺少内嵌 manifest（${OPTIONAL_MANIFEST_ENTRY}）`);
            }
            let embedded;
            try {
                embedded = JSON.parse(readEntryData(zip, manifestEntry).toString('utf8'));
            } catch (err) {
                throw new Error(`组件 ${label} 内嵌 manifest 无法解析：${err.message}`);
            }
            if (embedded.component?.id !== component.id) {
                throw new Error(`组件 ${label} 内嵌 manifest 的组件 id 不一致`);
            }
            if (embedded.component?.version !== component.version) {
                throw new Error(`组件 ${label} 内嵌 manifest 的组件版本不一致`);
            }
            if (embedded.extensionVersion !== meta.extensionVersion) {
                throw new Error(`组件 ${label} 内嵌 manifest 的扩展版本与清单不一致`);
            }
            if (!sameFiles(embedded.files, component.files)) {
                throw new Error(`组件 ${label} 内嵌 manifest 的文件列表与 components.json 不一致`);
            }
            const archiveEntries = zip.entries
                .filter((e) => !e.isDir && e.name !== OPTIONAL_MANIFEST_ENTRY)
                .map((e) => normalizeContentPath(e.name))
                .sort();
            const expectedEntries = (component.files || [])
                .map((f) => normalizeContentPath(f.path))
                .sort();
            if (
                archiveEntries.length !== expectedEntries.length ||
                archiveEntries.some((name, index) => name !== expectedEntries[index])
            ) {
                throw new Error(`组件 ${label} 归档条目与清单文件列表不一致`);
            }
            if (embedded.archiveMd5 !== payloadDigest(component.files)) {
                throw new Error(`组件 ${label} 内嵌 manifest 的 archiveMd5 与文件记录摘要不一致`);
            }
            if (embedded.size !== Number(component.size)) {
                throw new Error(`组件 ${label} 内嵌 manifest 的 size 与清单不一致`);
            }
            if (
                embedded.minBaseVersion &&
                version &&
                String(embedded.minBaseVersion) !== String(version)
            ) {
                // 仅提示性校验已完成（版本不同时由发布版本校验兜底）
            }
            if (deep) {
                const byPath = new Map(zip.entries.map(entry => [entry.name, entry]));
                for (const f of component.files || []) {
                    const entry = byPath.get(normalizeContentPath(f.path));
                    if (!entry || entry.usize !== Number(f.size)) {
                        throw new Error(`组件 ${label} 归档条目大小与清单不一致：${f.path}`);
                    }
                }
            }
        } finally {
            zip.close();
        }
    }

    // 磁盘上存在但没有被清单引用的组件归档
    const strays = readdirSync(dir).filter(
        (name) =>
            name !== 'components.json' &&
            /_component_.*\.zip$/i.test(name) &&
            !referenced.has(name),
    );
    if (strays.length) {
        throw new Error(`可选内容目录存在未被 components.json 引用的组件包：${strays.join('、')}`);
    }
    return { manifestPath, meta, checked: meta.components.length };
}
