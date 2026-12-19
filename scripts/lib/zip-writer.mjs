/**
 * 统一 ZIP 读写工具：打包脚本（本体包、APK、安装器载荷、可选内容组件、发布包）共用。
 *
 * - 写入：逐条目流式写盘，不在内存中拼出整包；已压缩格式默认直存（store）。
 * - 读取：只读中央目录与按需解压条目，供安装器/APK/自检复用。
 * - 路径：写入前统一校验归档路径，拒绝绝对路径、盘符、反斜杠与 `..`。
 */
import {
    closeSync,
    openSync,
    readFileSync,
    readSync,
    statSync,
    writeSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { crc32 } from './crc32.mjs';

export const EOCD_SIG = 0x06054b50;

/** 已压缩格式：再压几乎不缩，写入时直存。 */
export const PRECOMPRESSED_EXTS = new Set([
    'mp3', 'ogg', 'opus', 'm4a', 'aac', 'flac', 'wav', 'webm', 'mp4', 'mkv',
    'jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'jxl',
    'woff', 'woff2', 'pak', 'zip', 'apk', '7z', 'rar', 'gz', 'xz', 'bz2',
]);

export function isPrecompressed(rel) {
    const i = String(rel || '').lastIndexOf('.');
    return i >= 0 && PRECOMPRESSED_EXTS.has(rel.slice(i + 1).toLowerCase());
}

/**
 * 规范化并校验归档内路径；返回安全路径或抛错。
 * @param {string} rel 归档内路径
 * @param {{ allowDir?: boolean }} options
 */
export function assertSafeZipPath(rel, { allowDir = true } = {}) {
    if (typeof rel !== 'string' || !rel) throw new Error('ZIP 条目路径为空');
    if (/^[a-zA-Z]:/.test(rel) || rel.startsWith('/') || rel.includes('\\')) {
        throw new Error(`ZIP 路径不合法：${rel}`);
    }
    const dir = rel.endsWith('/');
    if (dir && !allowDir) throw new Error(`ZIP 路径不应为目录：${rel}`);
    const body = dir ? rel.slice(0, -1) : rel;
    const segs = body.split('/');
    if (segs.some((s) => !s || s === '.' || s === '..')) {
        throw new Error(`ZIP 路径包含非法片段：${rel}`);
    }
    return dir ? `${segs.join('/')}/` : segs.join('/');
}

export function dosDateTime(d) {
    return {
        date: (((d.getFullYear() - 1980) & 0x7f) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
        time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    };
}

function decodeName(raw, flags) {
    if (flags & 0x0800) return raw.toString('utf8');
    const asUtf8 = raw.toString('utf8');
    if (Buffer.compare(Buffer.from(asUtf8, 'utf8'), raw) === 0) return asUtf8;
    try {
        return new TextDecoder('gbk').decode(raw);
    } catch {
        return asUtf8;
    }
}

export function makeZipWriter(outPath, { onProgress } = {}) {
    const fd = openSync(outPath, 'w');
    let offset = 0;
    let count = 0;
    const cdChunks = [];
    const w = (buf) => {
        writeSync(fd, buf, 0, buf.length, offset);
        offset += buf.length;
    };
    const emit = (nameBuf, meta, compBuf) => {
        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034b50, 0);
        lh.writeUInt16LE(20, 4);
        lh.writeUInt16LE(meta.flags & ~0x08, 6);
        lh.writeUInt16LE(meta.method, 8);
        lh.writeUInt16LE(meta.time, 10);
        lh.writeUInt16LE(meta.date, 12);
        lh.writeUInt32LE(meta.crc, 14);
        lh.writeUInt32LE(compBuf ? compBuf.length : 0, 18);
        lh.writeUInt32LE(meta.usize, 22);
        lh.writeUInt16LE(nameBuf.length, 26);
        lh.writeUInt16LE(0, 28);
        const localOffset = offset;
        w(lh);
        w(nameBuf);
        if (compBuf && compBuf.length) w(compBuf);
        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(meta.flags & ~0x08, 8);
        cd.writeUInt16LE(meta.method, 10);
        cd.writeUInt16LE(meta.time, 12);
        cd.writeUInt16LE(meta.date, 14);
        cd.writeUInt32LE(meta.crc, 16);
        cd.writeUInt32LE(compBuf ? compBuf.length : 0, 20);
        cd.writeUInt32LE(meta.usize, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt16LE(0, 30);
        cd.writeUInt16LE(0, 32);
        cd.writeUInt16LE(0, 34);
        cd.writeUInt16LE(0, 36);
        cd.writeUInt32LE(0, 38);
        cd.writeUInt32LE(localOffset, 42);
        cdChunks.push(cd, nameBuf);
        count++;
        if (onProgress && count % 3000 === 0) onProgress(count, offset);
    };
    return {
        addDir(name) {
            const safe = assertSafeZipPath(name);
            if (!safe.endsWith('/')) throw new Error(`目录条目必须以 / 结尾：${name}`);
            const t = dosDateTime(new Date());
            emit(Buffer.from(safe, 'utf8'), { method: 0, flags: 0x0800, crc: 0, usize: 0, time: t.time, date: t.date }, null);
        },
        addBuffer(name, buf, meta = {}) {
            const safe = assertSafeZipPath(name);
            const t = meta.time !== undefined ? { time: meta.time, date: meta.date } : dosDateTime(new Date());
            const store = meta.store === undefined ? isPrecompressed(safe) : !!meta.store;
            const body = store ? buf : deflateRawSync(buf, { level: meta.level || 6 });
            emit(
                Buffer.from(safe, 'utf8'),
                { method: store ? 0 : 8, flags: 0x0800, crc: crc32(buf), usize: buf.length, time: t.time, date: t.date },
                body,
            );
            return {
                name: safe,
                size: buf.length,
                compressedSize: body.length,
                method: store ? 0 : 8,
                md5: createHash('md5').update(buf).digest('hex'),
            };
        },
        addFile(name, absPath, meta = {}) {
            const buf = readFileSync(absPath);
            return this.addBuffer(name, buf, meta);
        },
        addRaw(nameBuf, entry, compBuf) {
            const name = nameBuf.toString('utf8');
            assertSafeZipPath(name);
            emit(nameBuf, { method: entry.method, flags: entry.flags, crc: entry.crc, usize: entry.usize, time: entry.time, date: entry.date }, compBuf);
        },
        finish() {
            const cdOffset = offset;
            for (const c of cdChunks) w(c);
            const cdSize = offset - cdOffset;
            const eocd = Buffer.alloc(22);
            eocd.writeUInt32LE(EOCD_SIG, 0);
            eocd.writeUInt16LE(0, 4);
            eocd.writeUInt16LE(0, 6);
            eocd.writeUInt16LE(count, 8);
            eocd.writeUInt16LE(count, 10);
            eocd.writeUInt32LE(cdSize, 12);
            eocd.writeUInt32LE(cdOffset, 16);
            eocd.writeUInt16LE(0, 20);
            w(eocd);
            closeSync(fd);
            return { path: outPath, count, bytes: offset };
        },
        abort() {
            try {
                closeSync(fd);
            } catch {
                /* ignore */
            }
        },
    };
}

export function openZip(path) {
    const fd = openSync(path, 'r');
    const fileSize = statSync(path).size;
    const scan = Math.min(fileSize, 22 + 0xffff);
    const tail = Buffer.alloc(scan);
    readSync(fd, tail, 0, scan, fileSize - scan);
    let rel = -1;
    for (let i = scan - 22; i >= 0; i--) {
        if (tail.readUInt32LE(i) === EOCD_SIG) {
            const cl = tail.readUInt16LE(i + 20);
            if (i + 22 + cl === scan) {
                rel = i;
                break;
            }
        }
    }
    if (rel < 0) {
        closeSync(fd);
        throw new Error(`不是有效的 zip：${path}`);
    }
    const count = tail.readUInt16LE(rel + 10);
    const cdSize = tail.readUInt32LE(rel + 12);
    const cdOffset = tail.readUInt32LE(rel + 16);
    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
        closeSync(fd);
        throw new Error(`ZIP64 暂不受支持：${path}`);
    }
    const cd = Buffer.alloc(cdSize);
    readSync(fd, cd, 0, cdSize, cdOffset);
    const entries = [];
    let p = 0;
    while (p < cdSize) {
        if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error(`中央目录损坏：${path}`);
        const nameLen = cd.readUInt16LE(p + 28);
        const extraLen = cd.readUInt16LE(p + 30);
        const commentLen = cd.readUInt16LE(p + 32);
        const flags = cd.readUInt16LE(p + 8);
        const nameRaw = cd.subarray(p + 46, p + 46 + nameLen);
        entries.push({
            flags,
            method: cd.readUInt16LE(p + 10),
            time: cd.readUInt16LE(p + 12),
            date: cd.readUInt16LE(p + 14),
            crc: cd.readUInt32LE(p + 16),
            csize: cd.readUInt32LE(p + 20),
            usize: cd.readUInt32LE(p + 24),
            localOffset: cd.readUInt32LE(p + 42),
            nameRaw,
            name: decodeName(nameRaw, flags),
            isDir: nameRaw.length > 0 && nameRaw[nameRaw.length - 1] === 0x2f,
        });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return {
        path,
        fd,
        fileSize,
        count,
        entries,
        close() {
            closeSync(fd);
        },
    };
}

export function readEntryRaw(zip, e) {
    const lh = Buffer.alloc(30);
    readSync(zip.fd, lh, 0, 30, e.localOffset);
    if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(`本地头异常：${e.name}`);
    const nameLen = lh.readUInt16LE(26);
    const extraLen = lh.readUInt16LE(28);
    const pos = e.localOffset + 30 + nameLen + extraLen;
    const buf = Buffer.alloc(e.csize);
    readSync(zip.fd, buf, 0, e.csize, pos);
    return buf;
}

export function readEntryData(zip, e) {
    const raw = readEntryRaw(zip, e);
    return e.method === 0 ? raw : inflateRawSync(raw);
}

export function md5Buffer(buf) {
    return createHash('md5').update(buf).digest('hex');
}
