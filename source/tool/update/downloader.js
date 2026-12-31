import { game } from '../../../../../noname.js';
import { UPDATE_CONFIG as CONFIG } from './config.js';
import { updateUtils as utils } from './utils.js';
import { updateEnvironment as Environment } from './repository.js';
import { md5Hex } from './md5.js';
import { updateLogger } from './logger.js';

// Capacitor Filesystem 的 EXTERNAL 目录 = Android getExternalFilesDir(null)，
// 与官方移动端壳 SafFs 插件的数据私有根（SafOverlayStore.privRoot）是同一个目录，
// 因此原生下到这里之后，仍可用 game.promises.readFile 按扩展内相对路径读回。
const NATIVE_DOWNLOAD_DIRECTORY = 'EXTERNAL';

// 取消与既有 ExtensionUpdater 约定的错误口径保持一致（classifyError 归类为 cancelled）
const CANCEL_MESSAGE = '下载已取消';

// 把扩展内相对路径拆成「目录 + 文件名」，供 game.promises.writeFile(data, path, name) 使用
function splitTempPath(tempPath) {
    const index = tempPath.lastIndexOf('/');
    if (index < 0) return { dir: '', name: tempPath };
    return { dir: tempPath.slice(0, index), name: tempPath.slice(index + 1) };
}

function createCancelError(reason) {
    const error = new Error(reason || CANCEL_MESSAGE);
    error.cancelled = true;
    return error;
}

function isCancelError(error) {
    if (!error) return false;
    if (error.cancelled) return true;
    return String(error?.message || error).includes(CANCEL_MESSAGE);
}

// Range 续传响应不符合预期（服务器忽略 Range 或 Content-Range 不匹配）时由 download 丢弃部分文件重下
function createRangeFallbackError(message) {
    const error = new Error(message || '服务器未按 Range 返回部分内容');
    error.rangeFallback = true;
    return error;
}

// 只请求 bytes=offset-，一次响应必须覆盖剩余内容。总长未知时仍可核对末字节与实收大小。
function resumeTotal(range, length, offset, expectedSize) {
    const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(String(range || '').trim());
    if (!match || Number(match[1]) !== offset) {
        throw createRangeFallbackError('续传响应的 Content-Range 无效：' + (range || '缺失'));
    }
    const total = Number(match[2]) + 1;
    if (!Number.isSafeInteger(total) || total <= offset ||
        (match[3] !== '*' && Number(match[3]) !== total) ||
        (expectedSize > 0 && expectedSize !== total) ||
        (length != null && Number(length) !== total - offset)) {
        throw createRangeFallbackError('续传区间与文件长度不符：' + range);
    }
    return total;
}

function toUint8Array(data) {
    if (!data) return new Uint8Array(0);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (typeof data === 'string') return new TextEncoder().encode(data);
    return new Uint8Array(0);
}

function concatChunks(parts) {
    let size = 0;
    for (const part of parts) {
        size += part?.byteLength || part?.length || 0;
    }
    const merged = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) {
        if (!part) continue;
        const bytes = part instanceof Uint8Array ? part : toUint8Array(part);
        merged.set(bytes, offset);
        offset += bytes.byteLength;
    }
    return merged;
}

function exactArrayBuffer(bytes) {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
}

// 取消句柄：调用方持有并调用 abort()/cancel()；同时兼容浏览器标准 AbortSignal
class DownloadCancelToken {
    constructor() {
        this.aborted = false;
        this.reason = '';
        this._listeners = new Set();
    }

    abort(reason = CANCEL_MESSAGE) {
        if (this.aborted) return;
        this.aborted = true;
        this.reason = reason || CANCEL_MESSAGE;
        const listeners = [...this._listeners];
        this._listeners.clear();
        for (const listener of listeners) {
            try {
                listener(this.reason);
            } catch (error) {
                console.warn('[下载取消] 监听器执行失败:', error);
            }
        }
    }

    cancel() {
        this.abort(CANCEL_MESSAGE);
    }

    onAbort(listener) {
        if (typeof listener !== 'function') return () => { };
        if (this.aborted) {
            listener(this.reason);
            return () => { };
        }
        this._listeners.add(listener);
        return () => { this._listeners.delete(listener); };
    }

    throwIfAborted() {
        if (this.aborted) throw createCancelError(this.reason);
    }
}

function normalizeCancelHandle(handle) {
    if (!handle) return null;
    if (typeof handle.onAbort === 'function' && typeof handle.aborted === 'boolean') return handle;
    if (typeof handle.addEventListener === 'function' && typeof handle.aborted === 'boolean') {
        const token = new DownloadCancelToken();
        if (handle.aborted) token.abort(CANCEL_MESSAGE);
        else handle.addEventListener('abort', () => token.abort(CANCEL_MESSAGE), { once: true });
        return token;
    }
    return null;
}

// 续传元数据必须与本次清单声明的组件版本、归档与 MD5 完全一致，否则不得复用旧部分文件
function isResumeMetaValid(meta, identity) {
    if (!meta || typeof meta !== 'object' || meta.schema !== 1) return false;
    if (!identity || !identity.md5) return false;
    const saved = meta.identity;
    if (!saved || typeof saved !== 'object') return false;
    if (String(saved.remote || '') !== String(identity.remote || '')) return false;
    if (String(saved.md5 || '') !== String(identity.md5 || '')) return false;
    if ((Number(saved.size) || 0) !== (Number(identity.size) || 0)) return false;
    if (String(saved.version || '') !== String(identity.version || '')) return false;
    if (String(saved.archive || '') !== String(identity.archive || '')) return false;
    const received = Number(meta.received) || 0;
    if (received <= 0) return false;
    if (identity.size > 0 && received >= identity.size) return false;
    return true;
}

// ==================== 下载任务实体 ====================
class DownloadTask {
    constructor(info) {
        this.remote = info.remote;
        this.temp = info.temp;
        this.target = info.target;
        this.size = info.size || 0;
        this.type = info.type;
        this.critical = info.critical;
        this.priority = info.priority || 0;
        this.skip = info.skip || false;
        this.md5 = info.md5 || null;           // 清单中的期望 md5（null 表示跳过校验）
        this.kind = info.kind || 'file';       // 'file' 普通文件 | 'zip' 代码包哨兵
        this.urls = Array.isArray(info.urls) && info.urls.length > 0 ? info.urls : null; // 显式下载地址列表
        this.downloadedBytes = 0;
        this.cancelToken = normalizeCancelHandle(info.cancelToken || info.signal || null);
        this.resume = info.resume === true;                  // 允许取消后保留部分文件并在下次续传
        this.resumeMetaPath = info.resumeMetaPath || null;   // 续传元数据路径（默认 `${temp}.resume.json`）
        this.resumeIdentity = info.resumeIdentity || null;   // 归属校验信息（版本/归档名等，配合 remote/md5/size 使用）
        this.resumeOffset = 0;                               // 本次下载实际使用的续传偏移（供进度文案读取）
        this.rangeIgnored = false;                           // 服务器忽略 Range 并回退整包重下
    }
}

// ==================== 智能下载器 ====================
class SmartDownloader {
    constructor(repo, tokenManager) {
        this.repo = repo;
        this.tokens = tokenManager;
        this.env = Environment.getEnvironmentType();
        this.activeRequests = new Set();
        this.lenientMd5 = false;          // 预览模式：md5 不一致仅警告，不删临时文件、不失败
        this.lenientMismatches = [];      // 宽松模式下被接受的 md5 不符文件（供汇总警告）
        this.nativeProgressBound = false; // 原生进度监听只向原生注册一次（按 url 分发，避免每个文件都注册回调）
        this.nativeProgressByUrl = new Map();
    }

    // 将 AggregateError/cause 中的底层网络错误展开，保留可用于分类和展示的信息
    formatError(error) {
        const seen = new Set();
        const messages = [];
        const visit = (item) => {
            if (!item || seen.has(item)) return;
            if (typeof item === 'object') seen.add(item);

            const code = item?.code ? `[${item.code}] ` : '';
            const message = item?.message || (typeof item === 'string' ? item : '');
            if (code || message) messages.push(`${code}${message}`.trim());
            if (Array.isArray(item?.errors)) item.errors.forEach(visit);
            if (item?.cause) visit(item.cause);
        };
        visit(error);
        return [...new Set(messages)].join('；') || String(error || '未知错误');
    }

    // 统一错误分类
    classifyError(error) {
        const msg = this.formatError(error).toUpperCase();
        if (msg.includes('401') || msg.includes('TOKEN_INVALID')) {
            return { type: 'token', recoverable: true };
        }
        // fetch 被跨域策略拦截时抛的是 TypeError("Failed to fetch")，不含 CORS 字样，需单独识别
        if (/FAILED TO FETCH|LOAD FAILED|NETWORKERROR|CORS/.test(msg) || msg.includes('403')) {
            return { type: 'cors', recoverable: true };
        }
        if (/TIMEOUT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|EAI_AGAIN|ENOTFOUND|NETWORK|SOCKET HANG UP|UND_ERR_SOCKET|连接中断|下载不完整|FAILED TO CONNECT/.test(msg)) {
            return { type: 'network', recoverable: true };
        }
        if (/ENOSPC|EACCES|EPERM|PERMISSION/.test(msg)) {
            return { type: 'disk', recoverable: false };
        }
        if (msg.includes('NOT_FOUND') || msg.includes('404')) {
            // 404 只代表当前源没有该文件，继续尝试下一镜像，不应中断整条下载链
            return { type: 'not_found', recoverable: true };
        }
        if (msg.includes('MD5校验失败') || msg.includes('MD5')) {
            return { type: 'md5', recoverable: true };
        }
        if (msg.includes('下载已取消')) {
            return { type: 'cancelled', recoverable: true };
        }
        return { type: 'unknown', recoverable: true };
    }

    // TLS 证书校验类错误（UNABLE_TO_VERIFY_LEAF_SIGNATURE / CERT_* 等）。
    // 国内网络/代理中间证书场景常见；是降级为宽松校验重试的触发条件。
    isCertError(error) {
        const code = error?.code || '';
        return /^(UNABLE_TO_VERIFY_LEAF_SIGNATURE|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|ERR_TLS_CERT_ALTNAME_INVALID|CERT_)/.test(code);
    }

    async emitProgress(onProgress, received, total) {
        if (!onProgress) return;
        try {
            await onProgress(received, total);
        } catch (error) {
            // 取消错误必须向上传播，其余界面回调异常保持只告警
            if (error && error.cancelled) throw error;
            console.warn('[下载进度] 回调失败:', error);
        }
    }

    // 当前环境实际使用的下载通道及能力：Node/Fetch 可按 Range 续传并硬中断，原生与 game.download 仅能边界停止
    getChannelCapabilities() {
        if (this.env === 'node' || this.env === 'electron-renderer') {
            return { name: this.env, resumable: true, interruptible: true };
        }
        if (typeof game.download === 'function') {
            return { name: 'game', resumable: false, interruptible: false };
        }
        if (this.getNativeBridge()) {
            return { name: 'capacitor', resumable: false, interruptible: false };
        }
        return { name: 'fetch', resumable: true, interruptible: true };
    }

    async downloadViaNode(url, tempPath, onProgress, redirectsLeft = 5, relaxTls = false, options = {}) {
        const require = window.require;
        const fs = require('fs');
        const path = require('path');
        const { URL } = require('url');
        const targetPath = path.resolve(window.__dirname, tempPath);
        await fs.promises.mkdir(path.dirname(targetPath), { recursive: true });

        const cancelToken = options.cancelToken || null;
        const resumeOffset = Math.max(0, Number(options.resumeOffset) || 0);
        const expectedSize = Number(options.expectedSize) || 0;
        const keepPartial = options.keepPartial === true;

        // 续传前核对本地部分文件长度，与元数据不一致时交给 download 丢弃缓存整包重下
        if (resumeOffset > 0) {
            try {
                const stat = await fs.promises.stat(targetPath);
                if (stat.size !== resumeOffset) {
                    throw createRangeFallbackError(`本地部分文件大小不一致：${stat.size} != ${resumeOffset}`);
                }
            } catch (error) {
                if (error?.rangeFallback) throw error;
                throw createRangeFallbackError(`本地部分文件不可续传：${String(error?.message || error)}`);
            }
        }

        return await new Promise((resolve, reject) => {
            let request = null;
            let response = null;
            let file = null;
            let settled = false;
            let cancelled = false;
            let writtenBytes = 0;
            let total = 0;
            let rangeIgnored = false;
            let writeChain = Promise.resolve();
            let removeCancelListener = () => { };

            const cleanupFile = async () => {
                try {
                    await fs.promises.rm(targetPath, { force: true });
                } catch (e) { }
            };

            const closeFile = async () => {
                if (!file || file.closed || file.destroyed) return;
                await new Promise((resolveClose) => {
                    let done = false;
                    let timer = null;
                    const finish = () => {
                        if (done) return;
                        done = true;
                        if (timer) clearTimeout(timer);
                        resolveClose();
                    };
                    file.once('close', finish);
                    file.once('error', finish);
                    try {
                        file.end();
                    } catch (e) {
                        finish();
                        return;
                    }
                    timer = setTimeout(finish, 3000);
                });
            };

            const fail = async (error) => {
                if (settled) return;
                settled = true;
                removeCancelListener();
                const wrapped = error instanceof Error ? error : new Error(String(error));
                const cancelError = isCancelError(wrapped);
                if (response && !response.destroyed) response.destroy();
                if (request && !request.destroyed) request.destroy();
                await closeFile();
                let partialBytes = writtenBytes;
                if (cancelError) {
                    try {
                        const stat = await fs.promises.stat(targetPath);
                        partialBytes = Math.max(0, Number(stat.size) || 0);
                    } catch (e) { }
                    wrapped.partialBytes = partialBytes;
                }
                if (!(cancelError && keepPartial && partialBytes > 0)) {
                    await cleanupFile();
                }
                reject(wrapped);
            };

            const handleCancel = () => {
                if (settled || cancelled) return;
                cancelled = true;
                if (response && !response.destroyed) response.destroy();
                if (request && !request.destroyed) request.destroy();
                fail(createCancelError(cancelToken?.reason));
            };

            let parsed;
            try {
                parsed = new URL(url);
                const transport = parsed.protocol === 'https:' ? require('https') : require('http');
                const headers = { 'User-Agent': 'AppleWebkit' };
                if (resumeOffset > 0) headers.Range = `bytes=${resumeOffset}-`;
                request = transport.get(parsed, {
                    headers,
                    // 默认严格校验证书；relaxTls（证书错误降级）时关闭，保证国内网络/代理下仍可下载
                    ...(parsed.protocol === 'https:' ? { rejectUnauthorized: !relaxTls } : {})
                });
            } catch (error) {
                fail(error);
                return;
            }

            if (cancelToken) {
                if (cancelToken.aborted) {
                    fail(createCancelError(cancelToken.reason));
                    return;
                }
                removeCancelListener = cancelToken.onAbort(handleCancel);
            }

            request.once('error', (error) => {
                if (settled) return;
                if (cancelled || cancelToken?.aborted) {
                    fail(createCancelError(cancelToken?.reason));
                    return;
                }
                // TLS 证书校验失败 → 清理后以宽松校验对该 URL 重试一次
                if (!relaxTls && this.isCertError(error)) {
                    updateLogger.warn('下载', `证书校验失败，自动降级为宽松校验重试: ${url}`);
                    settled = true;
                    removeCancelListener();
                    if (request && !request.destroyed) request.destroy();
                    const cleanupFirst = resumeOffset > 0 ? Promise.resolve() : cleanupFile();
                    cleanupFirst.then(() => {
                        this.downloadViaNode(url, tempPath, onProgress, redirectsLeft, true, options)
                            .then(resolve, reject);
                    });
                    return;
                }
                fail(error);
            });
            request.setTimeout(CONFIG.limits.timeout, () => {
                if (settled || cancelled) return;
                const error = new Error(`下载超时: ${url}`);
                error.code = 'ETIMEDOUT';
                fail(error);
            });

            request.once('response', (res) => {
                response = res;
                if (settled || cancelled) {
                    res.resume();
                    return;
                }
                const status = res.statusCode || 0;
                const location = res.headers.location;
                if ([301, 302, 303, 307, 308].includes(status) && location) {
                    res.resume();
                    if (redirectsLeft <= 0) {
                        fail(new Error(`重定向次数过多: ${url}`));
                        return;
                    }
                    settled = true;
                    removeCancelListener();
                    request.destroy();
                    // 续传时已有部分文件，重定向前不得删除
                    const cleanupFirst = resumeOffset > 0 ? Promise.resolve() : cleanupFile();
                    cleanupFirst
                        .then(() => this.downloadViaNode(new URL(location, parsed).href, tempPath, onProgress, redirectsLeft - 1, relaxTls, options))
                        .then(resolve, reject);
                    return;
                }

                let startOffset = 0;
                let responseTotal = 0;
                if (resumeOffset > 0) {
                    if (status === 206) {
                        try {
                            responseTotal = resumeTotal(res.headers['content-range'], res.headers['content-length'],
                                resumeOffset, expectedSize);
                        } catch (error) {
                            res.resume();
                            fail(error);
                            return;
                        }
                        startOffset = resumeOffset;
                    } else if (status === 416) {
                        res.resume();
                        fail(createRangeFallbackError('服务器拒绝 Range 请求（HTTP 416）'));
                        return;
                    } else if (status >= 200 && status < 300) {
                        // 服务器忽略 Range，返回整包：以截断模式重写临时文件并回退整包重下
                        rangeIgnored = true;
                        try {
                            options.onRangeIgnored?.({ url, status });
                        } catch (e) { }
                        responseTotal = Number(res.headers['content-length']) || 0;
                    } else {
                        res.resume();
                        const error = new Error(`HTTP ${status}: ${url}`);
                        error.code = `HTTP_${status}`;
                        fail(error);
                        return;
                    }
                } else {
                    if (status < 200 || status >= 300) {
                        res.resume();
                        const error = new Error(`HTTP ${status}: ${url}`);
                        error.code = `HTTP_${status}`;
                        fail(error);
                        return;
                    }
                    responseTotal = Number(res.headers['content-length']) || 0;
                }

                writtenBytes = startOffset;
                total = responseTotal;
                try {
                    file = fs.createWriteStream(targetPath, { flags: startOffset > 0 ? 'a' : 'w' });
                } catch (error) {
                    res.destroy();
                    fail(error);
                    return;
                }

                res.once('error', (error) => {
                    if (settled) return;
                    if (cancelled || cancelToken?.aborted) fail(createCancelError(cancelToken?.reason));
                    else fail(error);
                });
                res.once('aborted', () => {
                    if (settled) return;
                    if (!cancelled && !cancelToken?.aborted) fail(new Error(`连接中断: ${url}`));
                });
                file.once('error', (error) => {
                    if (settled) return;
                    fail(error);
                });
                // 手动写入以支持异步进度回调背压，保证UI事件按字节顺序到达。
                res.on('data', (chunk) => {
                    if (settled || cancelled) return;
                    res.pause();
                    writeChain = writeChain.then(async () => {
                        if (settled) return;
                        if (cancelToken?.aborted) throw createCancelError(cancelToken.reason);
                        await new Promise((resolveWrite, rejectWrite) => {
                            file.write(chunk, (error) => error ? rejectWrite(error) : resolveWrite());
                        });
                        writtenBytes += chunk.length;
                        await this.emitProgress(onProgress, writtenBytes, total || writtenBytes);
                        if (!settled && !cancelToken?.aborted) res.resume();
                    }).catch((error) => {
                        if (settled) return;
                        if (cancelled || cancelToken?.aborted) fail(createCancelError(cancelToken?.reason));
                        else fail(error);
                    });
                });
                res.once('end', () => {
                    if (settled) return;
                    writeChain.then(async () => {
                        if (settled) return;
                        await closeFile();
                        if (settled) return;
                        if (cancelled || cancelToken?.aborted) {
                            fail(createCancelError(cancelToken?.reason));
                            return;
                        }
                        if (startOffset > 0 && writtenBytes !== total) {
                            fail(createRangeFallbackError(`续传实收长度不符：${writtenBytes}/${total}`));
                            return;
                        }
                        if (total > 0 && writtenBytes < total) {
                            fail(new Error(`下载不完整: ${writtenBytes}/${total}`));
                            return;
                        }
                        await this.emitProgress(onProgress, writtenBytes, total || writtenBytes);
                        const data = await fs.promises.readFile(targetPath);
                        settled = true;
                        removeCancelListener();
                        resolve({ data, size: data.byteLength, resumed: startOffset > 0, rangeIgnored });
                    }).catch((error) => {
                        if (settled) return;
                        fail(error);
                    });
                });
            });
        });
    }

    // 读取刚落盘的临时文件，作为下载结果返回（md5 校验与解压都基于这份内存数据）
    // 移动壳的本地资源处理器直接返回私有目录的 InputStream。
    // 大组件若经 SafFs.readFile 读回，会同时持有整包字节、Base64 和桥接字符串。
    componentStreamURL(tempPath, origin = globalThis.location?.origin) {
        if (origin !== 'https://localhost') return null;
        const bridge = this.getNativeBridge();
        if (!bridge?.PluginHeaders?.some(p => p?.name === 'SafFs')) return null;
        const parts = tempPath.split('/');
        if (parts.at(-2) !== '_temp_optional' || !/^[\w.-]+\.part(?:\.\d+)?$/.test(parts.at(-1)) ||
            parts.some(part => !part || part === '.' || part === '..')) return null;
        return '/' + parts.map(encodeURIComponent).join('/');
    }

    async readDownloadedTemp(tempPath, onProgress, options = {}) {
        const url = options.returnData && this.componentStreamURL(tempPath);
        let content;
        if (url) {
            options.onStage?.('读取本地组件流');
            const controller = new AbortController();
            const unbind = options.cancelToken?.onAbort(() => controller.abort());
            try {
                const response = await fetch(url, {
                    cache: 'no-store', mode: 'same-origin', redirect: 'error', signal: controller.signal,
                });
                if (!response.ok) throw new Error('读取本地组件失败：' + response.status);
                content = await response.arrayBuffer();
                if (options.expectedSize > 0 && content.byteLength !== options.expectedSize) {
                    throw new Error('本地组件大小与清单不符');
                }
            } finally {
                unbind?.();
            }
        } else {
            content = await game.promises.readFile(tempPath);
        }
        const size = content?.byteLength ?? content?.length ?? 0;
        await this.emitProgress(onProgress, size, size);
        return { data: content, size };
    }

    // 检测 Capacitor 原生桥是否可用（Filesystem 插件随官方移动端壳一同打包）
    // 扩展代码运行在引擎沙盒里，跨运行域读 window.Capacitor 有可能被拦截，故整段兜 try
    getNativeBridge() {
        if (typeof window === 'undefined') return null;
        try {
            const bridge = window.Capacitor;
            if (!bridge || typeof bridge.nativePromise !== 'function') return null;
            const headers = Array.isArray(bridge.PluginHeaders) ? bridge.PluginHeaders : null;
            if (headers && !headers.some(header => header && header.name === 'Filesystem')) return null;
            return bridge;
        } catch (error) {
            updateLogger.warn('下载', `原生桥探测失败，改用 fetch 通道: ${String(error?.message || error)}`);
            return null;
        }
    }

    // 原生下载进度监听：只向原生注册一次，按 payload.url 分发给当前正在下载的任务。
    // 逐个文件注册会在原生侧持续累积回调（一局更新几百个文件），故用常驻单监听。
    ensureNativeProgressBridge(bridge) {
        if (this.nativeProgressBound || typeof bridge.nativeCallback !== 'function') return;
        this.nativeProgressBound = true;
        try {
            bridge.nativeCallback('Filesystem', 'addListener', { eventName: 'progress' }, payload => {
                const handler = this.nativeProgressByUrl.get(String(payload?.url || ''));
                if (!handler) return;
                handler(Number(payload?.bytes) || 0, Number(payload?.contentLength) || 0);
            });
        } catch (error) {
            this.nativeProgressBound = false;
            updateLogger.warn('下载', `原生进度监听注册失败（仅影响进度显示）: ${String(error?.message || error)}`);
        }
    }

    /**
     * Capacitor 原生下载：对应诗笺版（Cordova）用 cordova-plugin-file-transfer 的 FileTransfer，
     * 由原生层直接发请求落盘——不受 WebView 跨域（CORS）限制，也不需要把整包读进 JS 内存。
     * 提供 game.download 的壳层优先使用该接口。旧壳直接调用 Filesystem。
     * 原生桥不支持中断也不支持 Range：取消只能在返回后的边界检查并清理临时文件。
     */
    async downloadViaCapacitor(url, tempPath, onProgress, options = {}) {
        const bridge = this.getNativeBridge();
        const { dir } = splitTempPath(tempPath);
        if (!bridge) throw new Error('当前环境不支持原生下载（Capacitor 桥不可用）');
        const cancelToken = options.cancelToken || null;
        if (cancelToken?.aborted) throw createCancelError(cancelToken.reason);
        // 原生 downloadFile 只创建根目录，不创建子目录，这里先建好
        if (dir) await game.promises.ensureDirectory(dir);

        this.ensureNativeProgressBridge(bridge);
        const progressHandler = onProgress
            ? (received, total) => {
                this.emitProgress(onProgress, received, total).catch((error) => {
                    if (error?.cancelled) return;
                    console.warn('[下载进度] 回调失败:', error);
                });
            }
            : null;
        if (progressHandler) this.nativeProgressByUrl.set(url, progressHandler);
        try {
            await bridge.nativePromise('Filesystem', 'downloadFile', {
                url,
                path: tempPath,
                directory: NATIVE_DOWNLOAD_DIRECTORY,
                progress: !!progressHandler,
                connectTimeout: CONFIG.limits.timeout,
                readTimeout: CONFIG.limits.timeout,
            });
        } catch (error) {
            if (cancelToken?.aborted) throw createCancelError(cancelToken.reason);
            throw error;
        } finally {
            if (progressHandler) this.nativeProgressByUrl.delete(url);
        }

        // 原生返回后检查取消：无法硬中断，只能在此边界停止并清理临时文件
        if (cancelToken?.aborted) {
            await this.removeTempFile(tempPath);
            throw createCancelError(cancelToken.reason);
        }

        // 原生层可能「调用成功但文件没落盘」（目录/权限异常），以实际文件为准
        const exists = await game.promises.checkFile(tempPath);
        if (exists !== 1) throw new Error(`原生下载未生成文件: ${tempPath}`);
        options.onStage?.('读取下载文件');
        return await this.readDownloadedTemp(tempPath, onProgress, options);
    }

    /**
     * fetch 流式下载（浏览器/桌面网页）：
     * 受目标站 CORS 限制——Gitee raw 不返回 Access-Control-Allow-Origin，跨域会被浏览器拦截；
     * GitHub raw / jsDelivr 允许跨域，故这条通道主要作为桌面浏览器调试与备用源的兜底。
     * 支持 AbortController 硬中断与 Range 断点续传。
     */
    async downloadViaFetch(url, tempPath, onProgress, options = {}) {
        const { dir, name } = splitTempPath(tempPath);
        const cancelToken = options.cancelToken || null;
        const resumeOffset = Math.max(0, Number(options.resumeOffset) || 0);
        const expectedSize = Number(options.expectedSize) || 0;
        const keepPartial = options.keepPartial === true;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        let removeCancelListener = () => { };
        const abortRequest = () => {
            try {
                controller?.abort();
            } catch (e) { }
        };
        if (controller && cancelToken) {
            if (cancelToken.aborted) abortRequest();
            else removeCancelListener = cancelToken.onAbort(abortRequest);
        }

        const toCancelError = (partialBytes) => {
            const error = createCancelError(cancelToken?.reason);
            error.partialBytes = Math.max(0, Number(partialBytes) || 0);
            return error;
        };

        try {
            if (cancelToken?.aborted) throw toCancelError(resumeOffset);
            let existing = null;
            if (resumeOffset > 0) {
                try {
                    existing = toUint8Array(await game.promises.readFile(tempPath));
                } catch {
                    throw createRangeFallbackError('本地部分文件不可读取');
                }
                if (existing.byteLength !== resumeOffset) {
                    throw createRangeFallbackError(`本地部分文件大小不一致：${existing.byteLength} != ${resumeOffset}`);
                }
            }
            const response = await fetch(url, {
                cache: 'no-store',
                headers: resumeOffset > 0 ? { Range: `bytes=${resumeOffset}-` } : undefined,
                signal: controller ? controller.signal : undefined,
            });
            if (cancelToken?.aborted) {
                try {
                    response.body?.cancel?.();
                } catch (e) { }
                throw toCancelError(resumeOffset);
            }
            const status = response.status;
            let startOffset = 0;
            let total = 0;
            let rangeIgnored = false;
            if (resumeOffset > 0) {
                if (status === 206) {
                    try {
                        total = resumeTotal(response.headers.get('content-range'), response.headers.get('content-length'),
                            resumeOffset, expectedSize);
                    } catch (error) {
                        try {
                            await response.body?.cancel?.();
                        } catch (e) { }
                        throw error;
                    }
                    startOffset = resumeOffset;
                } else if (status === 416) {
                    try {
                        response.body?.cancel?.();
                    } catch (e) { }
                    throw createRangeFallbackError('服务器拒绝 Range 请求（HTTP 416）');
                } else if (response.ok) {
                    // 服务器忽略 Range，返回整包：丢弃本地部分文件，全程重下
                    existing = null;
                    rangeIgnored = true;
                    try {
                        options.onRangeIgnored?.({ url, status });
                    } catch (e) { }
                    total = Number(response.headers.get('content-length')) || 0;
                } else {
                    const error = new Error(`HTTP ${status}: ${url}`);
                    error.code = `HTTP_${status}`;
                    throw error;
                }
            } else if (!response.ok) {
                const error = new Error(`HTTP ${status}: ${url}`);
                error.code = `HTTP_${status}`;
                throw error;
            } else {
                total = Number(response.headers.get('content-length')) || 0;
            }

            const chunks = [];
            let received = startOffset;
            if (response.body && typeof response.body.getReader === 'function') {
                const reader = response.body.getReader();
                let cancelled = false;
                try {
                    for (; ;) {
                        if (cancelToken?.aborted) {
                            cancelled = true;
                            break;
                        }
                        const { done, value } = await reader.read();
                        if (done) break;
                        const chunk = toUint8Array(value);
                        chunks.push(chunk);
                        received += chunk.byteLength;
                        await this.emitProgress(onProgress, received, total);
                    }
                } catch (error) {
                    if (cancelToken?.aborted || isCancelError(error)) cancelled = true;
                    else throw error;
                }
                if (cancelled || cancelToken?.aborted) {
                    try {
                        await reader.cancel();
                    } catch (e) { }
                    const partial = concatChunks([...(existing ? [existing] : []), ...chunks]);
                    const partialBytes = partial.byteLength;
                    if (keepPartial && partialBytes > 0) {
                        try {
                            await game.promises.writeFile(exactArrayBuffer(partial), dir, name);
                        } catch {
                            throw toCancelError(0);
                        }
                    }
                    throw toCancelError(partialBytes);
                }
            } else {
                const full = toUint8Array(await response.arrayBuffer());
                if (cancelToken?.aborted) throw toCancelError(existing ? existing.byteLength : 0);
                chunks.push(full);
            }

            const merged = concatChunks([...(existing ? [existing] : []), ...chunks]);
            if (startOffset > 0 && merged.byteLength !== total) {
                throw createRangeFallbackError(`续传实收长度不符：${merged.byteLength}/${total}`);
            }
            if (total > 0 && merged.byteLength < total) {
                throw new Error(`下载不完整: ${merged.byteLength}/${total}`);
            }
            const buffer = exactArrayBuffer(merged);
            // 手机壳的 writeFile 会把 ArrayBuffer 转 base64 写进私有目录，与 game.promises.readFile 读回口径一致
            await game.promises.writeFile(buffer, dir, name);
            await this.emitProgress(onProgress, merged.byteLength, total || merged.byteLength);
            return { data: buffer, size: merged.byteLength, resumed: startOffset > 0, rangeIgnored };
        } catch (error) {
            if (cancelToken?.aborted && !isCancelError(error)) {
                throw toCancelError(resumeOffset);
            }
            throw error;
        } finally {
            removeCancelListener();
        }
    }

    // 统一入口：按「本体下载能力 → 原生桥 → fetch」顺序选通道
    async downloadViaGame(url, tempPath, onProgress, options = {}) {
        this.activeRequests.add(tempPath);
        try {
            if (this.env === 'node' || this.env === 'electron-renderer') {
                return await this.downloadViaNode(url, tempPath, onProgress, 5, false, options);
            }
            if (typeof game.download === 'function') {
                try {
                    await game.promises.download(url, tempPath, null, !onProgress ? undefined : (received, total) => {
                        this.emitProgress(onProgress, received, total).catch((error) => {
                            if (error?.cancelled) return;
                            console.warn('[下载进度] 回调失败:', error);
                        });
                    });
                } catch (error) {
                    if (options.cancelToken?.aborted) throw createCancelError(options.cancelToken.reason);
                    await this.removeTempFile(tempPath);
                    throw error;
                }
                // game.download 无法硬中断：在返回边界检查取消并清理临时文件
                if (options.cancelToken?.aborted) {
                    await this.removeTempFile(tempPath);
                    throw createCancelError(options.cancelToken.reason);
                }
                options.onStage?.('读取下载文件');
                return await this.readDownloadedTemp(tempPath, onProgress, options);
            }
            if (this.getNativeBridge()) {
                return await this.downloadViaCapacitor(url, tempPath, onProgress, options);
            }
            return await this.downloadViaFetch(url, tempPath, onProgress, options);
        } finally {
            this.activeRequests.delete(tempPath);
        }
    }

    async removeTempFile(path) {
        try {
            const exists = await game.promises.checkFile(path);
            if (exists === 1) {
                await game.promises.removeFile(path);
            }
        } catch (e) { }
    }

    async readResumeMeta(metaPath) {
        try {
            const text = await game.promises.readFileAsText(metaPath);
            const meta = JSON.parse(text);
            return meta && typeof meta === 'object' ? meta : null;
        } catch (e) {
            return null;
        }
    }

    async writeResumeMeta(metaPath, meta) {
        const { dir, name } = splitTempPath(metaPath);
        try {
            if (dir) await game.promises.ensureDirectory(dir);
            await game.promises.writeFile(JSON.stringify(meta), dir, name);
            return true;
        } catch (error) {
            updateLogger.warn('下载', `续传信息写入失败: ${String(error?.message || error)}`);
            return false;
        }
    }

    // 主下载方法：options 可传 cancelToken（也可放在 task 上）与 resume
    async download(task, onProgress, stateManager = null, options = {}) {
        const cancelToken = normalizeCancelHandle(options.cancelToken || task.cancelToken || null);
        const resumeEnabled = options.resume === true || task.resume === true;
        const resumeMetaPath = options.resumeMetaPath || task.resumeMetaPath || `${task.temp}.resume.json`;
        const resumeIdentity = {
            remote: task.remote || '',
            md5: task.md5 || null,
            size: Number(task.size) || 0,
            version: options.resumeVersion || task.resumeIdentity?.version || '',
            archive: options.resumeArchive || task.resumeIdentity?.archive || '',
        };
        const capabilities = typeof this.getChannelCapabilities === 'function'
            ? this.getChannelCapabilities()
            : { name: this.env, resumable: false, interruptible: false };
        const resumable = resumeEnabled && capabilities.resumable === true;

        const cancelledResult = (resumableKept) => ({
            success: false,
            cancelled: true,
            resumable: !!resumableKept,
            error: CANCEL_MESSAGE,
            errorType: 'cancelled',
            needToken: false,
        });

        task.resumeOffset = 0;
        task.rangeIgnored = false;

        const finishCancel = async (partialBytes) => {
            const bytes = Number(partialBytes) || 0;
            const complete = resumeIdentity.size > 0 && bytes >= resumeIdentity.size;
            // 没有清单 MD5 无法复核续传结果，或整包已落盘时，不保留部分文件
            const kept = resumable && bytes > 0 && Boolean(resumeIdentity.md5) && !complete;
            if (kept) {
                const saved = await this.writeResumeMeta(resumeMetaPath, {
                    schema: 1,
                    identity: resumeIdentity,
                    received: bytes,
                    updatedAt: new Date().toISOString(),
                });
                if (!saved) {
                    await this.removeTempFile(task.temp);
                    await this.removeTempFile(resumeMetaPath);
                    return cancelledResult(false);
                }
                task.resumeOffset = bytes;
                updateLogger.info('下载', `${task.remote} 下载已取消，已保留部分文件用于续传：${bytes} 字节`);
                return cancelledResult(true);
            }
            await this.removeTempFile(task.temp);
            await this.removeTempFile(resumeMetaPath);
            updateLogger.info('下载', `${task.remote} 下载已取消`);
            return cancelledResult(false);
        };

        const guardedProgress = onProgress ? async (received, total) => {
            if (cancelToken?.aborted) {
                const error = createCancelError(cancelToken.reason);
                error.partialBytes = Number(received) || 0;
                throw error;
            }
            return await onProgress(received, total);
        } : null;

        if (cancelToken?.aborted) {
            return await finishCancel(0);
        }

        // 计算可续传偏移：仅在使用续传且通道支持 Range 时生效
        let resumeOffset = 0;
        if (resumable) {
            const meta = await this.readResumeMeta(resumeMetaPath);
            if (meta) {
                if (isResumeMetaValid(meta, resumeIdentity)) {
                    const exists = await game.promises.checkFile(task.temp).catch(() => 0);
                    if (exists === 1) {
                        resumeOffset = Number(meta.received) || 0;
                        updateLogger.info('下载', `${task.remote} 发现可续传的部分文件：${resumeOffset} 字节${resumeIdentity.size ? ` / ${resumeIdentity.size}` : ''}`);
                    } else {
                        await this.removeTempFile(resumeMetaPath);
                    }
                } else {
                    updateLogger.info('下载', `${task.remote} 续传缓存与当前版本或校验信息不一致，丢弃旧临时文件`);
                    await this.removeTempFile(task.temp);
                    await this.removeTempFile(resumeMetaPath);
                }
            }
        } else if (resumeEnabled) {
            // 通道不支持续传：丢弃可能遗留的续传缓存，按整包重下
            await this.removeTempFile(task.temp);
            await this.removeTempFile(resumeMetaPath);
            updateLogger.info('下载', `${task.remote} 当前下载通道(${capabilities.name})不支持断点续传，将整包下载`);
        }

        // 显式 URL 列表（代码包哨兵）或默认三源：raw → 镜像 → 备用（见 repository.js）
        const urls = task.urls && task.urls.length > 0
            ? task.urls.slice()
            : [this.repo.getURL(task.remote), this.repo.getMirrorURL(task.remote), this.repo.getFallbackURL(task.remote)];
        const attempts = [...new Set(urls.filter(Boolean))];

        if (stateManager) {
            await stateManager.updateFile(task.remote, 'downloading', null, null, 0, true);
        }

        let lastError = null;
        let stopped = false;
        const attemptedResume = resumeOffset > 0;
        for (let index = 0; index < attempts.length && !stopped; index++) {
            const currentUrl = attempts[index];
            let attemptOffset = index === 0 ? resumeOffset : 0;
            let retriedFull = false;
            while (true) {
                if (cancelToken?.aborted) {
                    return await finishCancel(0);
                }
                if (attemptOffset <= 0) {
                    await this.removeTempFile(task.temp);
                    if (resumable) await this.removeTempFile(resumeMetaPath);
                }
                task.resumeOffset = attemptOffset;
                updateLogger.info('下载', `${task.remote} 尝试源 ${index + 1}/${attempts.length}: ${currentUrl}${attemptOffset > 0 ? `（断点续传 ${attemptOffset} 字节起）` : ''}${task.md5 ? ` 期望md5=${task.md5}` : ''}`);
                try {
                    const result = await this.downloadViaGame(currentUrl, task.temp, guardedProgress, {
                        onStage: options.onStage,
                        returnData: options.returnData,
                        cancelToken,
                        resumeOffset: attemptOffset,
                        expectedSize: Number(task.size) || 0,
                        keepPartial: resumable,
                        onRangeIgnored: (info) => {
                            task.rangeIgnored = true;
                            updateLogger.warn('下载', `${task.remote} 服务器未按 Range 返回部分内容（HTTP ${info?.status || '?'}），已丢弃部分文件并整包重新下载`);
                        },
                    });
                    // 下载完成后写入/校验前再次检查取消
                    if (cancelToken?.aborted) {
                        throw createCancelError(cancelToken.reason);
                    }
                    options.onStage?.('校验下载文件');
                    const actual = result?.data ? md5Hex(result.data) : null;
                    const usedResume = attemptOffset > 0 && !result?.rangeIgnored;

                    // 内容完整性校验：与清单 md5 不一致视为失败（媒体逐文件与代码包共用此钩子）。
                    // 预览模式（lenientMd5）下不一致仅警告并接受，不强制中断。
                    if (task.md5) {
                        if (actual !== task.md5) {
                            if (this.lenientMd5) {
                                updateLogger.warn('下载', `${task.remote} md5 不一致，预览模式已接受：size=${result.size}B 实际=${actual} 期望=${task.md5}`);
                                this.lenientMismatches.push(task.remote);
                            } else {
                                updateLogger.warn('下载', `${task.remote} md5 校验失败：size=${result.size}B 实际=${actual} 期望=${task.md5}`);
                                await this.removeTempFile(task.temp);
                                await this.removeTempFile(resumeMetaPath);
                                throw new Error(`MD5校验失败: ${task.remote}`);
                            }
                        } else {
                            updateLogger.info('下载', `${task.remote} md5 校验通过：size=${result.size}B md5=${actual}${usedResume ? '（断点续传）' : ''}`);
                        }
                    } else {
                        updateLogger.info('下载', `${task.remote} 下载完成（清单无 md5，跳过校验）：size=${result.size}B`);
                    }

                    await this.removeTempFile(resumeMetaPath);
                    if (stateManager) {
                        await stateManager.updateFile(task.remote, 'success', null, null, result.size, true);
                    }

                    return {
                        success: true,
                        ...(options.returnData ? { data: result.data } : {}),
                        size: result.size,
                        mode: this.env,
                        source: index === 0 ? 'primary' : 'fallback',
                        resumed: usedResume,
                        redownloaded: attemptedResume && !usedResume,
                    };
                } catch (error) {
                    const detail = this.formatError(error);
                    // 取消优先：即使通道在取消后抛出底层网络/磁盘错误，也不归类为下载失败
                    if (cancelToken?.aborted || isCancelError(error)) {
                        const partialBytes = Number(error?.partialBytes) || 0;
                        return await finishCancel(partialBytes);
                    }
                    const { type, recoverable } = this.classifyError(error);
                    if (error?.rangeFallback && attemptOffset > 0 && !retriedFull) {
                        retriedFull = true;
                        updateLogger.warn('下载', `${task.remote} 续传响应无效(${detail})，丢弃部分文件改为整包重下`);
                        await this.removeTempFile(task.temp);
                        await this.removeTempFile(resumeMetaPath);
                        resumeOffset = 0;
                        attemptOffset = 0;
                        continue;
                    }
                    lastError = new Error(detail);
                    if (error?.code) lastError.code = error.code;
                    await this.removeTempFile(task.temp);
                    await this.removeTempFile(resumeMetaPath);
                    const hasMoreAttempts = index < attempts.length - 1;
                    updateLogger.warn('下载', `${task.remote} 源 ${index + 1}/${attempts.length} 失败: ${detail}（类型=${type}${recoverable ? '' : '，不可恢复'}）`);

                    if (!recoverable || !hasMoreAttempts) {
                        stopped = true;
                        break;
                    }
                    game.print(index === 0 ? '🔄 主源失败，尝试备用源...' : '🔄 下载失败，重试其他来源...');
                    await utils.sleep(CONFIG.limits.retryDelay);
                    if (cancelToken?.aborted) {
                        return await finishCancel(0);
                    }
                    break;
                }
            }
        }

        const { type } = this.classifyError(lastError);
        updateLogger.error('下载', `${task.remote} 全部源失败，最终判定：${String(lastError?.message || lastError || '下载失败')}（类型=${type}）`);
        if (type === 'cors') {
            updateLogger.warn('下载', '跨域(CORS)受限：Gitee raw 未开放 Access-Control-Allow-Origin；' +
                '移动端可用原生下载通道（Capacitor Filesystem）绕过，浏览器环境请改用允许跨域的源（GitHub / jsDelivr）');
        }
        if (stateManager) {
            await stateManager.updateFile(task.remote, 'failed', String(lastError?.message || lastError), type, 0, true);
        }

        return {
            success: false,
            error: String(lastError?.message || lastError || '下载失败'),
            errorType: type,
            needToken: false
        };
    }
}

export {
    DownloadTask,
    SmartDownloader,
    DownloadCancelToken,
    CANCEL_MESSAGE,
    createCancelError,
    isCancelError,
    normalizeCancelHandle,
};
