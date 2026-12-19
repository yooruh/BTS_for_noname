// 可选内容管理（裁定 D-025 / D-032 / D-033）：读取 components.json，按需下载/校验/安装/卸载组件包，
// 并支持离线内容包导入、统一资源状态来源记录与旧版保留迁移。
// 组件包由 zip/scripts/pack.mjs components 生成，作为 GitHub Release 资产上传（清单与组件同一 release 标签）。
import { lib, game, get } from '../../../../../noname.js';
import { UPDATE_CONFIG as CONFIG } from './config.js';
import { TokenManager, GitAdapter } from './repository.js';
import { extensionFilesPath, extensionPath } from '../utils/paths.js';
import {
    DownloadTask,
    SmartDownloader,
    DownloadCancelToken,
    CANCEL_MESSAGE,
    createCancelError,
    isCancelError,
    normalizeCancelHandle,
} from './downloader.js';
import { md5Hex } from './md5.js';
import { updateLogger } from './logger.js';
import { dialogManager } from '../ui/dialogManager.js';
import {
    hasUnsafePath,
    isOptionalContentPath,
    listOptionalRoots,
    normalizeContentPath,
} from './resourcePaths.js';
import { getFileList } from '../utils/fileSystem.js';

const TEMP_DIR = `${extensionPath}/_temp_optional`;
const STATE_FILE = 'optional-content.json';
const STATE_PATH = `${extensionFilesPath}/${STATE_FILE}`;
const INSTALLER_STATE_DIR = `${extensionFilesPath}/installer-content`;
const BASE_VERSION_FILE = `${extensionFilesPath}/base-version.txt`;
const OPTIONAL_MANIFEST_ENTRY = 'bts-manifest.json';

const SOURCE_LABELS = {
    installer: '安装时附带',
    online: '在线更新',
    import: '外部导入',
    legacy: '旧版保留',
};

export function compareVersions(left, right) {
    const parse = (value) => {
        const text = String(value ?? '').trim().replace(/^v/i, '');
        if (!/^\d+(?:\.\d+)*$/.test(text)) return null;
        return text.split('.').map(Number);
    };
    const a = parse(left);
    const b = parse(right);
    if (!a || !b) return null;
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
        const diff = (a[index] || 0) - (b[index] || 0);
        if (diff !== 0) return diff < 0 ? -1 : 1;
    }
    return 0;
}

function decodeUtf8(bytes) {
    return new TextDecoder().decode(bytes);
}

function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
}

function releaseTag(version) {
    return `v${String(version || '').replace(/^v/, '')}-code-zip`;
}

export class OptionalContentManager {
    constructor() {
        this.repo = new GitAdapter(CONFIG.urls.github);
        this.tokens = new TokenManager();
        this.downloader = new SmartDownloader(this.repo, this.tokens);
        this._installerSnippetsConsumed = false;
        this._legacyChecked = false;
    }

    getVersion() {
        const fromGame =
            (typeof game.getExtensionConfig === 'function' && game.getExtensionConfig('崩铁杀', 'version')) ||
            (lib.config && lib.config['extension_崩铁杀_version']) ||
            '';
        return String(fromGame).replace(/^v/, '');
    }

    /** 当前基础包/安装器版本：优先读取安装器/壳层写入的标记，缺失时退回扩展版本。 */
    async getBaseVersion() {
        try {
            const text = await game.promises.readFileAsText(BASE_VERSION_FILE);
            const value = String(text || '').trim();
            if (value) return value.replace(/^v/i, '');
        } catch {
            /* 未写入标记时退回扩展版本 */
        }
        return this.getVersion();
    }

    getManifestURLs() {
        const version = this.getVersion();
        const tag = version ? releaseTag(version) : '';
        return [
            tag ? `https://github.com/${this.repo.owner}/${this.repo.repo}/releases/download/${tag}/components.json` : null,
            this.repo.getURL('components.json'),
            this.repo.getMirrorURL('components.json'),
            this.repo.getFallbackURL('components.json'),
        ].filter(Boolean);
    }

    getComponentURLs(meta) {
        if (Array.isArray(meta.urls) && meta.urls.length) return meta.urls.slice();
        const archive = meta.archive;
        if (!archive) return [];
        const version = this.getVersion();
        const tag = version ? releaseTag(version) : '';
        const urls = [];
        if (tag) {
            urls.push(
                `https://github.com/${this.repo.owner}/${this.repo.repo}/releases/download/${tag}/${encodeURIComponent(archive)}`,
            );
        }
        urls.push(this.repo.getURL(`components/${encodeURIComponent(archive)}`));
        return [...new Set(urls.filter(Boolean))];
    }

    async showLoading(title, message, options = {}) {
        const controller = await dialogManager.loading(title, message, {
            width: 'min(460px, 92vw)',
            ...options,
        });
        return {
            updateText: (text) => {
                try {
                    controller.updateText(text);
                } catch {
                    /* ignore */
                }
            },
            close: () => {
                try {
                    controller.close();
                } catch {
                    /* ignore */
                }
            },
        };
    }

    async cleanTempFile(path) {
        try {
            if ((await game.promises.checkFile(path)) === 1) await game.promises.removeFile(path);
        } catch {
            /* ignore */
        }
    }

    async removeTempDir(path) {
        try {
            if ((await game.promises.checkDir(path)) === 1) await game.promises.removeDir(path);
        } catch {
            /* ignore */
        }
    }

    async loadState() {
        let state = null;
        try {
            const text = await game.promises.readFileAsText(STATE_PATH);
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed === 'object' && parsed.installed && typeof parsed.installed === 'object') {
                state = parsed;
            }
        } catch {
            /* 首次使用无状态文件 */
        }
        if (!state) state = { schema: 2, installed: {} };
        state.schema = 2;
        state.installed = state.installed || {};
        for (const record of Object.values(state.installed)) {
            if (record && typeof record === 'object' && !record.source) record.source = 'online';
        }
        if (!this._installerSnippetsConsumed) {
            this._installerSnippetsConsumed = true;
            try {
                await this.consumeInstallerSnippets(state);
            } catch {
                /* 片段不可读时不影响现有状态 */
            }
        }
        return state;
    }

    async saveState(state) {
        await game.promises.ensureDirectory(extensionFilesPath);
        await game.promises.writeFile(JSON.stringify(state, null, 2), extensionFilesPath, STATE_FILE);
    }

    /** 合并 Windows 安装器附带可选内容的状态片段（来源记为安装时附带），处理后删除片段避免重复合并。 */
    async consumeInstallerSnippets(state) {
        const indexPath = `${INSTALLER_STATE_DIR}/index.json`;
        let files = [];
        try {
            const text = await game.promises.readFileAsText(indexPath);
            const parsed = JSON.parse(text);
            files = Array.isArray(parsed)
                ? parsed.filter((name) => typeof name === 'string' && /^[\w.-]+\.json$/.test(name))
                : [];
        } catch {
            return false;
        }
        if (!files.length) {
            try {
                await game.promises.removeFile(indexPath);
            } catch {
                /* ignore */
            }
            return false;
        }
        let changed = false;
        for (const file of files) {
            const path = `${INSTALLER_STATE_DIR}/${file}`;
            try {
                if ((await game.promises.checkFile(path)) !== 1) continue;
                const text = await game.promises.readFileAsText(path);
                const record = JSON.parse(text);
                if (record && record.id && Array.isArray(record.files)) {
                    const existing = state.installed[record.id];
                    const existingInstaller = !existing || existing.source === 'installer';
                    const newer =
                        !existing ||
                        (compareVersions(record.version, existing.version) ?? 0) >= 0;
                    if (existingInstaller && newer) {
                        state.installed[record.id] = {
                            ...record,
                            source: 'installer',
                            files: record.files.map((f) => ({
                                path: normalizeContentPath(f.path),
                                size: f.size,
                                md5: f.md5,
                            })),
                        };
                        changed = true;
                    }
                }
            } catch {
                /* 单个片段损坏时跳过 */
            } finally {
                try {
                    if ((await game.promises.checkFile(path)) === 1) await game.promises.removeFile(path);
                } catch {
                    /* 片段文件可能已被清理 */
                }
            }
        }
        try {
            if ((await game.promises.checkFile(indexPath)) === 1) await game.promises.removeFile(indexPath);
        } catch {
            /* ignore */
        }
        if (changed) await this.saveState(state);
        return changed;
    }

    /**
     * 旧版残留处理：把旧版本保留在可选内容路径下、尚未登记的私有目录文件登记为来源=`legacy`。
     * 只处理受管可选内容目录，不触碰玩家数据与未托管文件；已登记文件保持不变。
     */
    async migrateLegacyResources() {
        const state = await this.loadState();
        if (state.legacyScanned) return { changed: false, added: 0 };
        const registered = new Set();
        for (const record of Object.values(state.installed || {})) {
            for (const f of record?.files || []) {
                const p = normalizeContentPath(f?.path);
                if (p) registered.add(p);
            }
        }
        const listRecursive = async (dir, prefix, out) => {
            let listed;
            try {
                listed = await getFileList(dir);
            } catch {
                return;
            }
            const folders = Array.isArray(listed?.[0]) ? listed[0] : [];
            const files = Array.isArray(listed?.[1]) ? listed[1] : [];
            for (const file of files) out.push(prefix ? `${prefix}/${file}` : file);
            for (const folder of folders) {
                const nextDir = `${dir}/${folder}`;
                const nextPrefix = prefix ? `${prefix}/${folder}` : folder;
                await listRecursive(nextDir, nextPrefix, out);
            }
        };
        const roots = listOptionalRoots();
        const groups = new Map();
        const addRoot = async (root) => {
            const out = [];
            const cleanRoot = normalizeContentPath(root).replace(/\/+$/, '');
            await listRecursive(cleanRoot, cleanRoot, out);
            for (const rel of out) {
                if (!isOptionalContentPath(rel) || registered.has(rel)) continue;
                let data;
                try {
                    data = await game.promises.readFile(rel);
                } catch {
                    continue;
                }
                const id = `legacy-${root.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}`;
                if (!groups.has(id)) {
                    groups.set(id, {
                        id,
                        name: `旧版保留：${root}`,
                        version: this.getVersion() || 'legacy',
                        archive: 'legacy',
                        installedAt: new Date().toISOString(),
                        source: 'legacy',
                        files: [],
                    });
                }
                groups.get(id).files.push({
                    path: rel,
                    size: data?.byteLength ?? data?.length ?? 0,
                    md5: md5Hex(data),
                });
            }
        };
        for (const root of roots) await addRoot(root);
        // 官方扩展目录（extension/<名>/）也属于可选内容，排除崩铁杀与隐藏目录。
        try {
            const [extFolders] = await getFileList('extension');
            for (const name of Array.isArray(extFolders) ? extFolders : []) {
                if (!name || name === '崩铁杀' || name.startsWith('.') || name.startsWith('_')) continue;
                await addRoot(`extension/${name}`);
            }
        } catch {
            /* 无 extension 目录或无权限时跳过 */
        }
        let added = 0;
        for (const [id, record] of groups.entries()) {
            if (record.files.length) {
                state.installed[id] = record;
                added += record.files.length;
            }
        }
        state.legacyScanned = true;
        await this.saveState(state);
        this._legacyChecked = true;
        return { changed: added > 0, added };
    }

    async fetchManifest() {
        await game.promises.ensureDirectory(TEMP_DIR);
        const temp = `${TEMP_DIR}/components.json`;
        try {
            const task = new DownloadTask({
                remote: 'components.json',
                temp,
                kind: 'file',
                urls: this.getManifestURLs(),
                md5: null,
            });
            const result = await this.downloader.download(task, null, null);
            if (!result.success) throw new Error(result.error || '清单下载失败');
            const text = await game.promises.readFileAsText(temp);
            const manifest = JSON.parse(text);
            if (!manifest || !Array.isArray(manifest.components)) {
                throw new Error('清单格式无效（缺少 components 数组）');
            }
            return manifest;
        } finally {
            await this.cleanTempFile(temp);
        }
    }

    isAllowedPath(path) {
        return isOptionalContentPath(path);
    }

    /** 组件 manifest 声明的允许写入前缀（缺省时只按全局可选内容白名单）。 */
    isAllowedByComponent(component, path) {
        const clean = normalizeContentPath(path);
        if (!this.isAllowedPath(clean)) return false;
        const prefixes = component?.allowedPaths;
        if (!Array.isArray(prefixes) || !prefixes.length) return true;
        return prefixes.some((prefix) => {
            const p = normalizeContentPath(prefix);
            return p && clean.startsWith(p);
        });
    }

    async backupFile(sourcePath, backupRoot, records) {
        if ((await game.promises.checkFile(sourcePath)) !== 1) return;
        const old = await game.promises.readFile(sourcePath);
        const slash = sourcePath.lastIndexOf('/');
        const dir = slash >= 0 ? sourcePath.slice(0, slash) : '';
        const fileName = sourcePath.slice(slash + 1);
        const backupDir = dir ? `${backupRoot}/${dir}` : backupRoot;
        await game.promises.ensureDirectory(backupDir);
        await game.promises.writeFile(old, backupDir, fileName);
        records.push({ path: sourcePath, backupDir, fileName });
    }

    async installComponent(component, manifest, options = {}) {
        const compId = component.id;
        const safeId = String(compId || 'component').replace(/[^\w.-]/g, '_');
        const source = options.source || 'online';
        const mode = options.mode === 'keep-new' ? 'keep-new' : 'overwrite';
        const archiveBuffer = options.archiveBuffer ? new Uint8Array(options.archiveBuffer) : null;
        // 下载临时文件与续传元数据固定按组件 id 命名（位于 _temp_optional）；归属由 resumeIdentity 校验，
        // 版本或归档 MD5 变化时 downloader 会丢弃旧部分文件，避免复用过期缓存。
        const temp = `${TEMP_DIR}/${safeId}.part`;
        const resumeMetaPath = `${TEMP_DIR}/${safeId}.resume.json`;
        const backupRoot = `${TEMP_DIR}/backup-${compId}-${Date.now()}`;
        const backups = [];
        const newlyWritten = [];
        let succeeded = false;
        let keepPartial = false;
        let loading = null;
        let removeAbortListener = () => { };
        const cancelToken = normalizeCancelHandle(options.cancelToken || null) || new DownloadCancelToken();
        loading = await this.showLoading(
            archiveBuffer ? '导入可选内容' : '安装可选内容',
            archiveBuffer ? `准备校验 ${component.name}…` : `准备下载 ${component.name}…`,
            {
                onCancel: () => {
                    cancelToken.cancel();
                },
                cancellingMessage: `正在取消下载 ${component.name}…`,
            },
        );
        removeAbortListener = cancelToken.onAbort(() => {
            loading?.updateText(`正在取消下载 ${component.name}…`);
        });
        try {
            if (cancelToken.aborted) {
                const error = createCancelError();
                error.resumable = false;
                throw error;
            }
            let buf;
            if (archiveBuffer) {
                loading.updateText(`正在校验并安装 ${component.name}…`);
                buf = archiveBuffer;
            } else {
                await game.promises.ensureDirectory(TEMP_DIR);
                const urls = this.getComponentURLs(component);
                if (!urls.length) throw new Error('清单未提供有效的组件下载地址');
                const task = new DownloadTask({
                    remote: component.archive || compId,
                    temp,
                    kind: 'file',
                    urls,
                    md5: component.archiveMd5 || null,
                    // 归档实际字节数用于 Range 续传范围校验与完整性判断；旧清单缺少 archiveSize 时按未知处理，
                    // 由服务器 Content-Range/Content-Length 与归档 MD5 兜底，不能用解压后的 component.size 代替。
                    size: Number(component.archiveSize) || 0,
                    resume: true,
                    resumeMetaPath,
                    resumeIdentity: {
                        version: component.version || manifest.extensionVersion || '',
                        archive: component.archive || '',
                    },
                });
                const result = await this.downloader.download(
                    task,
                    (received, total) => {
                        if (cancelToken.aborted) return;
                        const stateLabel = task.rangeIgnored
                            ? '（已回退整包重下）'
                            : task.resumeOffset > 0
                                ? '（续传）'
                                : '';
                        loading.updateText(
                            `正在下载 ${component.name}${stateLabel}：${formatBytes(received)}${total ? ` / ${formatBytes(total)}` : ''}`,
                        );
                    },
                    null,
                    { cancelToken, resume: true },
                );
                if (result.cancelled) {
                    const error = createCancelError();
                    error.resumable = !!result.resumable;
                    throw error;
                }
                if (!result.success) throw new Error(result.error || '下载失败');
                // 下载完成到写入前再次检查取消；此时整包已落盘，取消会按普通失败清理，不保留续传缓存
                if (cancelToken.aborted) {
                    const error = createCancelError();
                    error.resumable = false;
                    throw error;
                }
                if (result.redownloaded) {
                    loading.updateText(`续传未完成，已重新下载 ${component.name}`);
                }
                loading.updateText(`正在校验并安装 ${component.name}…`);
                buf = await game.promises.readFile(temp);
            }
            const state = await this.loadState();
            const prevRecord = state.installed[compId] || null;
            const zip = await get.promises.zip();
            try {
                // CRC 由逐文件 md5（清单声明）与包 md5 共同兜底；避免 checkCRC32 再次全量解压大包。
                zip.load(buf);
            } catch (e) {
                throw new Error(`组件包损坏：${e.message}`);
            }

            const expectedFiles = new Map();
            for (const f of component.files || []) {
                if (f && f.path) expectedFiles.set(normalizeContentPath(f.path), f);
            }

            const records = [];
            for (const name of Object.keys(zip.files)) {
                if (!name || name.endsWith('/')) continue;
                const clean = normalizeContentPath(String(name).replace(/^\/+/, ''));
                if (clean === OPTIONAL_MANIFEST_ENTRY) continue; // 内嵌清单不安装到游戏目录
                if (cancelToken.aborted) {
                    const error = createCancelError();
                    error.resumable = false;
                    throw error;
                }
                if (!this.isAllowedByComponent(component, clean)) {
                    throw new Error(`组件包含不允许的路径：${clean}`);
                }
                if (expectedFiles.size && !expectedFiles.has(clean)) {
                    throw new Error(`组件包含清单未声明的文件：${clean}`);
                }
                const entry = zip.files[name];
                const data = entry.asUint8Array();
                const md5 = md5Hex(data);
                const expected = expectedFiles.get(clean);
                if (expected && expected.md5 && expected.md5 !== md5) {
                    throw new Error(`文件校验失败：${clean}`);
                }
                const slash = clean.lastIndexOf('/');
                const dir = slash >= 0 ? clean.slice(0, slash) : '';
                const fileName = clean.slice(slash + 1);
                const existed = (await game.promises.checkFile(clean)) === 1;
                // 导入旧版时默认保留新版：只安装缺失文件，不覆盖已有文件（也不备份/清理旧文件）。
                if (mode === 'keep-new' && existed) continue;
                await this.backupFile(clean, backupRoot, backups);
                await game.promises.ensureDirectory(dir);
                const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
                await game.promises.writeFile(ab, dir, fileName);
                if (!existed) newlyWritten.push(clean);
                records.push({ path: clean, size: data.byteLength, md5 });
            }

            loading.updateText(`正在复验 ${component.name}…`);
            for (const rec of records) {
                const local = await game.promises.readFile(rec.path);
                if (md5Hex(local) !== rec.md5) throw new Error(`写入后复验失败：${rec.path}`);
            }

            // 更新/重装：清理旧版本中存在、新版本已不再包含的文件（仅限本组件记录且路径合法）。
            if (mode !== 'keep-new') {
                const newPaths = new Set(records.map((r) => r.path));
                const oldFiles = Array.isArray(prevRecord?.files) ? prevRecord.files : [];
                for (const old of oldFiles) {
                    const oldPath = old && typeof old.path === 'string' ? normalizeContentPath(old.path) : '';
                    if (!oldPath || newPaths.has(oldPath) || !this.isAllowedPath(oldPath)) continue;
                    if ((await game.promises.checkFile(oldPath)) !== 1) continue;
                    await this.backupFile(oldPath, backupRoot, backups);
                    await game.promises.removeFile(oldPath);
                }
            }

            if (cancelToken.aborted) {
                const error = createCancelError();
                error.resumable = false;
                throw error;
            }
            const prevVersion = prevRecord?.version || '';
            const componentVersion = component.version || manifest.extensionVersion || '';
            if (mode === 'keep-new' && prevRecord) {
                const mergedFiles = [...(prevRecord.files || [])];
                const seen = new Set(mergedFiles.map((f) => normalizeContentPath(f?.path)));
                for (const rec of records) {
                    if (!seen.has(rec.path)) {
                        mergedFiles.push(rec);
                        seen.add(rec.path);
                    }
                }
                const keepPrevVersion =
                    (compareVersions(prevVersion, componentVersion) ?? 0) >= 0;
                state.installed[compId] = {
                    ...prevRecord,
                    version: keepPrevVersion ? prevVersion : componentVersion,
                    installedAt: new Date().toISOString(),
                    source: prevRecord.source || source,
                    files: mergedFiles,
                };
            } else if (!(mode === 'keep-new' && !prevRecord && records.length === 0)) {
                state.installed[compId] = {
                    id: compId,
                    name: component.name || compId,
                    version: componentVersion,
                    archive: component.archive || '',
                    installedAt: new Date().toISOString(),
                    source,
                    files: records,
                };
            }
            await this.saveState(state);
            succeeded = true;
            loading.close();
            // 已通过在线/导入更新，删除可能残留的安装器状态片段，避免下次启动重复合并。
            try {
                const snippetPath = `${INSTALLER_STATE_DIR}/${safeId}.json`;
                if ((await game.promises.checkFile(snippetPath)) === 1) await game.promises.removeFile(snippetPath);
            } catch {
                /* 无片段或不可删时忽略 */
            }
            if (!options.silentSuccess) {
                const message =
                    mode === 'keep-new' && records.length === 0
                        ? `${component.name} 已保留新版，没有需要补充的缺失文件。`
                        : `${component.name} 已安装（${records.length} 个文件，来源：${SOURCE_LABELS[source] || source}）。`;
                await dialogManager.alert('可选内容', message);
            }
            return { ok: true, records: records.length, source };
        } catch (error) {
            loading.close();
            // 回滚：恢复被覆盖/被清理的旧文件，删除本次新建的文件；状态文件只在成功后写入。
            for (const b of backups) {
                try {
                    const data = await game.promises.readFile(`${b.backupDir}/${b.fileName}`);
                    const slash = b.path.lastIndexOf('/');
                    const targetDir = slash >= 0 ? b.path.slice(0, slash) : '';
                    await game.promises.ensureDirectory(targetDir);
                    await game.promises.writeFile(data, targetDir, b.fileName);
                } catch {
                    /* 单个回滚失败继续处理其余文件 */
                }
            }
            for (const rel of newlyWritten) {
                try {
                    if ((await game.promises.checkFile(rel)) === 1) await game.promises.removeFile(rel);
                } catch {
                    /* ignore */
                }
            }
            if (isCancelError(error)) {
                // 未进入写入/备份阶段的下载取消才允许保留部分文件续传
                const resumable = error.resumable === true && backups.length === 0 && newlyWritten.length === 0;
                keepPartial = resumable;
                updateLogger.info(
                    '可选内容',
                    `${component.name} 下载已取消${resumable ? '，已保留部分文件待续传' : ''}`,
                );
                return { ok: false, cancelled: true, resumable, error: CANCEL_MESSAGE };
            }
            const message = error && error.message ? error.message : String(error);
            if (!options.silentError) {
                await dialogManager.alert('安装可选内容失败', `${component.name} 安装失败：${message}`);
            }
            return { ok: false, error: message };
        } finally {
            removeAbortListener();
            if (!keepPartial) {
                await this.cleanTempFile(temp);
                await this.cleanTempFile(resumeMetaPath);
            }
            if (!succeeded || backups.length) await this.removeTempDir(backupRoot);
        }
    }

    /** 解析可选内容归档内嵌 manifest；基础核心路径与缺失字段直接拒绝。 */
    parseArchiveManifest(zip, rawBytes) {
        const entry = zip.files[OPTIONAL_MANIFEST_ENTRY] || zip.files['bts-manifest.json'];
        if (!entry) {
            throw new Error(`内容包缺少内嵌 manifest（${OPTIONAL_MANIFEST_ENTRY}），请使用新版可选内容包。`);
        }
        let manifest;
        try {
            manifest = JSON.parse(decodeUtf8(entry.asUint8Array()));
        } catch (e) {
            throw new Error(`内容包 manifest 无法解析：${e.message}`);
        }
        if (!manifest || typeof manifest !== 'object') throw new Error('内容包 manifest 格式无效');
        if (manifest.packageFormatVersion == null && manifest.schema == null) {
            throw new Error('内容包 manifest 缺少包格式版本');
        }
        if (manifest.packageType && manifest.packageType !== 'optional-content') {
            throw new Error(`内容包 manifest 类型不支持：${manifest.packageType}`);
        }
        if (!manifest.component || !manifest.component.id) throw new Error('内容包 manifest 缺少组件信息');
        if (
            !manifest.component.version &&
            !manifest.componentVersion
        ) {
            throw new Error('内容包 manifest 缺少组件版本');
        }
        if (!Array.isArray(manifest.files) || !manifest.files.length) throw new Error('内容包 manifest 缺少文件列表');
        if (!Array.isArray(manifest.allowedPaths)) throw new Error('内容包 manifest 缺少允许写入路径白名单');
        if (!manifest.compatible || typeof manifest.compatible !== 'object') {
            throw new Error('内容包 manifest 缺少兼容版本信息');
        }
        if (!manifest.archiveMd5) throw new Error('内容包 manifest 缺少归档 MD5');
        const extensionVersion = String(manifest.extensionVersion || manifest.contentVersion || '').replace(/^v/i, '');
        if (!extensionVersion) throw new Error('内容包 manifest 缺少内容包版本');
        const componentVersion = String(
            manifest.component.version || manifest.componentVersion || extensionVersion,
        ).replace(/^v/i, '');
        const files = [];
        let total = 0;
        for (const f of manifest.files) {
            const path = normalizeContentPath(f?.path);
            if (!path || !this.isAllowedPath(path)) {
                throw new Error(`内容包包含基础核心或不允许写入的路径：${f?.path || '（空）'}`);
            }
            const md5 = String(f?.md5 || '');
            if (!md5) throw new Error(`内容包文件缺少 MD5：${path}`);
            if (!Number.isFinite(Number(f?.size))) throw new Error(`内容包文件缺少体积：${path}`);
            const size = Number(f.size);
            files.push({ path, size, md5 });
            total += size;
        }
        if (!Number.isFinite(Number(manifest.size)) || Number(manifest.size) !== total) {
            throw new Error('内容包 manifest 的总体积与文件列表不一致');
        }
        const allowedPaths = manifest.allowedPaths
            .map((p) => normalizeContentPath(p))
            .filter(Boolean);
        for (const prefix of allowedPaths) {
            const body = prefix.replace(/\/+$/, '');
            if (!body || hasUnsafePath(body) || !this.isAllowedPath(`${body}/__probe__`)) {
                throw new Error(`内容包允许路径包含非法前缀：${prefix}`);
            }
        }
        const digest = md5Hex(
            new TextEncoder().encode(
                [...files]
                    .sort((a, b) => a.path.localeCompare(b.path))
                    .map((f) => `${f.path}\0${f.md5}\n`)
                    .join(''),
            ),
        );
        const rawMd5 = md5Hex(rawBytes);
        if (manifest.archiveMd5 !== digest && manifest.archiveMd5 !== rawMd5) {
            throw new Error('内容包 manifest 的 archiveMd5 校验失败');
        }
        const minBaseVersion = String(
            manifest.minBaseVersion || manifest.compatible?.minBaseVersion || '',
        ).replace(/^v/i, '');
        if (!minBaseVersion) throw new Error('内容包 manifest 缺少最低基础包版本');
        const component = {
            id: String(manifest.component.id),
            name: String(manifest.component.name || manifest.component.id),
            description: String(manifest.component.description || ''),
            version: componentVersion,
            archive: String(manifest.component.archive || 'offline-package.zip'),
            size: Number(manifest.size) || total,
            fileCount: files.length,
            files,
            allowedPaths,
            minBaseVersion,
        };
        return { manifest, component };
    }

    async inspectOfflinePackage(buffer) {
        const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
        const zip = await get.promises.zip();
        try {
            zip.load(bytes);
        } catch (e) {
            throw new Error(`内容包损坏：${e.message}`);
        }
        const { manifest, component } = this.parseArchiveManifest(zip, bytes);
        const state = await this.loadState();
        const extVersion = this.getVersion();
        const baseVersion = await this.getBaseVersion();
        const minBaseVersion = component.minBaseVersion;
        const minBaseCmp =
            minBaseVersion && baseVersion ? compareVersions(minBaseVersion, baseVersion) : null;
        const blocked = minBaseCmp !== null && minBaseCmp > 0;
        const older = [];
        const extCmp = compareVersions(manifest.extensionVersion, extVersion);
        if (extCmp !== null && extCmp < 0) {
            older.push(`内容包版本 ${manifest.extensionVersion} 低于当前扩展版本 ${extVersion}`);
        }
        const installed = state.installed[component.id];
        if (installed) {
            const cmp = compareVersions(component.version, installed.version);
            if (cmp !== null && cmp < 0) {
                older.push(`组件版本 ${component.version} 低于已安装版本 ${installed.version}`);
            }
        }
        const conflicts = this.findInstallConflicts([component], state);
        return {
            manifest,
            component,
            blocked,
            minBaseVersion,
            baseVersion,
            extensionVersion: manifest.extensionVersion,
            older: older.length > 0,
            olderReasons: older,
            conflicts,
            installedVersion: installed?.version || null,
        };
    }

    /**
     * 导入离线内容包（与在线组件同格式、内嵌 manifest）。
     * 版本规则：低于当前扩展/已安装组件版本时默认保留新版只安装缺失文件，用户明确选择后覆盖；
     * 要求的最低基础包版本高于当前版本时拒绝；核心路径在解析阶段拒绝。
     */
    async importOfflinePackage(input, options = {}) {
        let bytes;
        try {
            if (input instanceof Uint8Array) bytes = input;
            else if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
            else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
            else if (input && typeof input.arrayBuffer === 'function') bytes = new Uint8Array(await input.arrayBuffer());
            else throw new Error('无效的内容包数据');
        } catch (e) {
            const message = e?.message || String(e);
            if (!options.silentError) await dialogManager.alert('导入可选内容失败', message);
            return { ok: false, error: message };
        }
        let info;
        try {
            info = await this.inspectOfflinePackage(bytes);
        } catch (e) {
            const message = e?.message || String(e);
            if (!options.silentError) await dialogManager.alert('导入可选内容失败', message);
            return { ok: false, error: message };
        }
        if (info.blocked) {
            const message = `该内容包要求基础包版本 ≥ ${info.minBaseVersion}，当前基础包版本为 ${info.baseVersion || '未知'}。请先更新基础包（APK 或电脑安装器）后再导入。`;
            if (!options.silentError) await dialogManager.alert('无法导入可选内容', message);
            return { ok: false, blocked: true, error: message, info };
        }

        const { component } = info;
        const lines = [
            `内容包：${component.name}（v${component.version}）`,
            `包版本：${info.extensionVersion}；文件 ${component.fileCount} 个，约 ${formatBytes(component.size)}`,
        ];
        if (info.older) {
            lines.push(
                '',
                '注意：',
                ...info.olderReasons.map((reason) => `· ${reason}`),
                '默认选项为保留新版、只安装缺失文件；选择「用旧版覆盖」会用旧版内容覆盖新版（可回滚）。',
            );
        }
        if (info.conflicts.length) {
            lines.push('', `注意：${info.conflicts.length} 个目标路径已被其他已安装组件占用：`);
            for (const c of info.conflicts.slice(0, 5)) lines.push(`· ${c.path}（原属 ${c.owner}）`);
            if (info.conflicts.length > 5) lines.push(`…其余 ${info.conflicts.length - 5} 个路径请留意`);
        }

        let decision = options.decision || null;
        if (!decision) {
            if (info.older) {
                decision = await dialogManager.createBaseDialog({
                    title: '导入旧版可选内容',
                    message: lines.join('\n'),
                    dialogOptions: { width: 'min(560px, 92vw)' },
                    buttons: [
                        {
                            text: '保留新版（只安装缺失文件）',
                            isPrimary: true,
                            result: 'keep',
                        },
                        { text: '用旧版覆盖', result: 'overwrite' },
                        { text: '取消', isCancel: true, result: null },
                    ],
                });
            } else {
                decision = (await dialogManager.confirm(
                    '确认导入可选内容',
                    lines.join('\n'),
                    info.conflicts.length ? '覆盖并导入' : '导入',
                    '取消',
                ))
                    ? 'overwrite'
                    : null;
            }
        }
        if (!decision || decision === 'cancel') return { ok: false, cancelled: true, info };

        const mode = info.older && decision === 'keep' ? 'keep-new' : 'overwrite';
        const outcome = await this.installComponent(component, info.manifest, {
            archiveBuffer: bytes,
            source: 'import',
            mode,
            silentSuccess: true,
            silentError: options.silentError,
        });
        if (outcome && outcome.ok) {
            if (!options.silentSuccess) {
                await dialogManager.alert(
                    '可选内容',
                    mode === 'keep-new'
                        ? `${component.name} 已导入（保留新版，仅补充缺失文件）。`
                        : `${component.name} 已导入并安装（来源：外部导入）。`,
                );
            }
            return {
                ...outcome,
                action: mode === 'keep-new' ? 'keep-new' : 'overwrite',
                componentId: component.id,
                version: component.version,
            };
        }
        return outcome;
    }

    /** 选择本地离线内容包文件（供可选内容面板的「导入离线包」入口使用）。 */
    async pickOfflinePackageFile() {
        let inputEl = null;
        const file = await dialogManager.createBaseDialog({
            title: '导入可选内容离线包',
            message:
                '选择从群文件或离线来源获取的可选内容 zip（与在线组件同格式，内嵌 manifest）。\n' +
                '导入只允许写入可选内容路径，不会覆盖扩展代码、引擎和壳层文件。',
            dialogOptions: { width: 'min(560px, 92vw)' },
            buildContent: (dialog) => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.zip,application/zip';
                input.dataset.role = 'optional-import-file';
                input.style.margin = '8px 0';
                dialog.appendChild(input);
                inputEl = input;
            },
            buttons: [
                {
                    text: '下一步',
                    isPrimary: true,
                    result: () => ({ file: inputEl?.files?.[0] || null }),
                },
                { text: '取消', isCancel: true, result: null },
            ],
        });
        return file?.file || null;
    }

    async uninstallComponent(component) {
        const state = await this.loadState();
        const record = state.installed[component.id];
        if (!record) {
            await dialogManager.alert('可选内容', `${component.name} 尚未安装。`);
            return;
        }
        const files = Array.isArray(record.files) ? record.files : [];
        for (const f of files) {
            const p = f && typeof f.path === 'string' ? f.path : '';
            if (!this.isAllowedPath(p)) {
                await dialogManager.alert('卸载失败', `状态文件包含不允许的路径：${p || '（空）'}`);
                return;
            }
        }
        const confirmed = await dialogManager.confirm(
            '卸载可选内容',
            `确定卸载「${component.name || component.id}」吗？\n将删除其已安装的 ${files.length} 个文件（不会清理其它文件）。`,
            '卸载',
            '取消',
        );
        if (!confirmed) return;
        const loading = await this.showLoading('卸载可选内容', `正在卸载 ${component.name}…`);
        try {
            for (const f of files) {
                try {
                    if ((await game.promises.checkFile(f.path)) === 1) {
                        await game.promises.removeFile(f.path);
                    }
                } catch {
                    /* 文件已不存在时忽略 */
                }
            }
            delete state.installed[component.id];
            await this.saveState(state);
            // 删除安装器状态片段，避免下次启动把刚卸载的组件重新合并回来。
            try {
                const safeId = String(component.id || '').replace(/[^\w.-]/g, '_');
                const snippetPath = `${INSTALLER_STATE_DIR}/${safeId}.json`;
                if ((await game.promises.checkFile(snippetPath)) === 1) await game.promises.removeFile(snippetPath);
            } catch {
                /* 无片段时忽略 */
            }
            loading.close();
            await dialogManager.alert('可选内容', `${component.name} 已卸载。`);
        } catch (error) {
            loading.close();
            await dialogManager.alert('卸载失败', error && error.message ? error.message : String(error));
        }
    }

    async estimateStorageSpace() {
        try {
            if (
                typeof navigator !== 'undefined' &&
                navigator.storage &&
                typeof navigator.storage.estimate === 'function'
            ) {
                const info = await navigator.storage.estimate();
                const quota = Number(info?.quota);
                const usage = Number(info?.usage);
                if (Number.isFinite(quota) && Number.isFinite(usage)) {
                    return { quota, usage, free: Math.max(0, quota - usage) };
                }
            }
        } catch {
            /* 浏览器/桌面壳不支持存储估计时静默跳过 */
        }
        return null;
    }

    findInstallConflicts(targets, state) {
        const targetPaths = new Map();
        for (const component of targets) {
            for (const f of component.files || []) {
                const path = f && typeof f.path === 'string' ? f.path : '';
                if (path) targetPaths.set(path, component.id);
            }
        }
        if (!targetPaths.size) return [];
        const targetIds = new Set(targets.map((c) => c.id));
        const conflicts = [];
        for (const [id, record] of Object.entries(state.installed || {})) {
            if (targetIds.has(id)) continue; // 同组件重装/更新由自身备份覆盖逻辑处理
            for (const f of record?.files || []) {
                const path = f && typeof f.path === 'string' ? f.path : '';
                if (!path || !targetPaths.has(path)) continue;
                conflicts.push({ path, owner: record.name || id });
            }
        }
        return conflicts;
    }

    async refreshManifest() {
        const loading = await this.showLoading('可选内容', '正在获取可选内容清单…');
        try {
            const manifest = await this.fetchManifest();
            loading.close();
            return manifest;
        } catch (error) {
            loading.close();
            await dialogManager.alert(
                '可选内容',
                `获取可选内容清单失败：${error && error.message ? error.message : String(error)}\n\n` +
                    '请确认版本已发布组件清单，或稍后重试。',
            );
            return null;
        }
    }

    async showUI() {
        try {
            await this.migrateLegacyResources();
        } catch {
            /* 旧版扫描失败不阻塞面板 */
        }
        let manifest = await this.refreshManifest();
        if (!manifest) return;

        while (true) {
            const components = manifest.components || [];
            if (!components.length) {
                await dialogManager.alert('可选内容', '当前清单没有可用组件。');
                return;
            }
            const state = await this.loadState();
            const selected = new Set();
            const installedCount = components.filter((c) => state.installed[c.id]).length;
            const result = await dialogManager.createBaseDialog({
                title: '可选内容',
                message:
                    `当前扩展版本：${this.getVersion() || '未知'}\n` +
                    '勾选需要安装或更新的组件，再点「安装所选」；已安装组件可在「卸载组件」中移除；' +
                    '离线获取的可选内容包可用「导入离线包」导入。',
                dialogOptions: { width: 'min(640px, 92vw)', maxHeight: '85vh' },
                buildContent: (dialog) => {
                    const list = document.createElement('div');
                    list.className = 'lit-ui-content lit-ui-scrollable lit-ui-list';
                    list.style.maxHeight = '52vh';
                    components.forEach((component) => {
                        const record = state.installed[component.id];
                        const row = document.createElement('div');
                        row.className = 'lit-ui-list-item';
                        row.dataset.value = component.id;

                        const checkbox = document.createElement('input');
                        checkbox.type = 'checkbox';
                        checkbox.style.marginRight = '10px';
                        checkbox.style.pointerEvents = 'none';

                        const text = document.createElement('span');
                        text.className = 'lit-ui-list-text';
                        text.style.flex = '1';
                        const sourceLabel = record?.source
                            ? `，${SOURCE_LABELS[record.source] || record.source}`
                            : '';
                        text.textContent =
                            `${component.name}（${formatBytes(component.size)}）` +
                            `${record ? ` 已安装 v${record.version || '?'}${sourceLabel}` : ' 未安装'}`;
                        if (component.description) text.title = component.description;

                        row.appendChild(checkbox);
                        row.appendChild(text);
                        row.addEventListener('click', () => {
                            if (selected.has(component.id)) {
                                selected.delete(component.id);
                                checkbox.checked = false;
                                row.classList.remove('selected');
                            } else {
                                selected.add(component.id);
                                checkbox.checked = true;
                                row.classList.add('selected');
                            }
                            const applyBtn = dialog.querySelector(
                                '.lit-ui-button-row [data-action="optional-apply"]',
                            );
                            if (applyBtn) {
                                applyBtn.disabled = selected.size === 0;
                                applyBtn.style.opacity = applyBtn.disabled ? '0.5' : '1';
                                applyBtn.style.cursor = applyBtn.disabled ? 'not-allowed' : 'pointer';
                            }
                        });
                        list.appendChild(row);
                    });
                    dialog.appendChild(list);
                },
                buttons: [
                    {
                        text: '安装所选',
                        isPrimary: true,
                        action: 'optional-apply',
                        disabled: true,
                        result: () => ({ action: 'apply', ids: [...selected] }),
                    },
                    {
                        text: '导入离线包',
                        action: 'optional-import',
                        result: () => ({ action: 'import' }),
                    },
                    {
                        text: '刷新清单',
                        action: 'optional-refresh',
                        result: () => ({ action: 'refresh' }),
                    },
                    {
                        text: '卸载组件',
                        action: 'optional-uninstall',
                        disabled: installedCount === 0,
                        result: () => ({ action: 'uninstall' }),
                    },
                    { text: '取消', isCancel: true, result: null },
                ],
            });
            if (!result || !result.action) return;

            if (result.action === 'refresh') {
                const next = await this.refreshManifest();
                if (next) manifest = next;
                continue;
            }

            if (result.action === 'import') {
                const file = await this.pickOfflinePackageFile();
                if (!file) continue;
                try {
                    const buffer = await file.arrayBuffer();
                    await this.importOfflinePackage(buffer, { fileName: file.name });
                } catch (error) {
                    await dialogManager.alert(
                        '导入可选内容失败',
                        error && error.message ? error.message : String(error),
                    );
                }
                continue;
            }

            if (result.action === 'uninstall') {
                const installed = components.filter((c) => state.installed[c.id]);
                if (!installed.length) {
                    await dialogManager.alert('可选内容', '当前没有已安装的组件。');
                    continue;
                }
                const labels = installed.map(
                    (c) => `${c.name}（已安装 v${state.installed[c.id].version || '?'}）`,
                );
                labels.push('返回');
                const index = await dialogManager.choice('卸载组件', '选择要卸载的组件：', labels);
                if (index >= 0 && index < installed.length) await this.uninstallComponent(installed[index]);
                continue;
            }

            if (result.action === 'apply' && Array.isArray(result.ids) && result.ids.length) {
                const targets = components.filter((c) => result.ids.includes(c.id));
                if (!targets.length) continue;
                const totalBytes = targets.reduce((n, c) => n + (Number(c.size) || 0), 0);
                const conflicts = this.findInstallConflicts(targets, state);
                const space = await this.estimateStorageSpace();
                const lines = [
                    `将下载并安装 ${targets.length} 个组件（合计约 ${formatBytes(totalBytes)}）：`,
                ];
                for (const c of targets) {
                    lines.push(
                        `· ${c.name}（${formatBytes(Number(c.size) || 0)}，${c.fileCount || 0} 个文件）`,
                    );
                }
                if (conflicts.length) {
                    lines.push('', `注意：${conflicts.length} 个目标路径已被其他已安装组件占用，将被覆盖：`);
                    for (const c of conflicts.slice(0, 5)) {
                        lines.push(`· ${c.path}（原属 ${c.owner}）`);
                    }
                    if (conflicts.length > 5) lines.push(`…其余 ${conflicts.length - 5} 个路径请留意`);
                }
                if (space) {
                    lines.push('', `当前可用存储估计：约 ${formatBytes(space.free)}`);
                    if (space.free < totalBytes) lines.push('可用空间可能不足，安装可能失败。');
                }
                const confirmed = await dialogManager.confirm(
                    '确认安装可选内容',
                    lines.join('\n'),
                    '开始安装',
                    '取消',
                );
                if (!confirmed) continue;
                const multiple = targets.length > 1;
                const failures = [];
                let done = 0;
                let cancelled = false;
                let cancelledName = '';
                for (const component of targets) {
                    const outcome = await this.installComponent(component, manifest, {
                        silentSuccess: multiple,
                        silentError: multiple,
                    });
                    if (outcome && outcome.cancelled) {
                        cancelled = true;
                        cancelledName = component.name;
                        break;
                    }
                    if (outcome && outcome.ok) done++;
                    else failures.push(`${component.name}：${outcome?.error || '未知错误'}`);
                }
                if (cancelled) {
                    if (multiple) {
                        const pending = targets.length - done - failures.length - 1;
                        const summary = [
                            `已取消安装：已完成 ${done} 个组件${failures.length ? `，失败 ${failures.length} 个` : ''}${pending > 0 ? `，其余 ${pending} 个未安装` : ''}。`,
                        ];
                        if (failures.length) summary.push(failures.join('\n'));
                        await dialogManager.alert('可选内容', summary.join('\n'));
                    } else {
                        await dialogManager.alert('可选内容', `已取消安装 ${cancelledName}。`);
                    }
                } else if (multiple) {
                    await dialogManager.alert(
                        '可选内容',
                        failures.length
                            ? `已完成 ${done} 个组件，失败 ${failures.length} 个：\n${failures.join('\n')}`
                            : `已安装/更新 ${done} 个组件。`,
                    );
                }
            }
        }
    }
}
