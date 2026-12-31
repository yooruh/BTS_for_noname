// 只读取已有产物。模拟压缩时保留原始 ZIP 头开销，计时不含打包准备与写盘。
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { crc32 } from './lib/crc32.mjs';
import { openZip, readEntryData, md5Buffer, isPrecompressed } from './lib/zip-writer.mjs';

function inspect(path, previous, bench) {
    const start = performance.now();
    const zip = openZip(path);
    try {
        const name = basename(path);
        const types = new Map(), hashes = new Map(), files = [];
        const profiles = bench ? ['level6', 'level9', 'adaptive'].map(strategy => ({
            strategy, bytes: zip.fileSize, compressMs: 0, inflateMs: 0,
        })) : [];
        let readMs = 0, hashMs = 0;
        for (const entry of zip.entries) {
            if (entry.isDir) continue;
            const { name: file, usize, csize, method } = entry;
            if (![0, 8].includes(method)) throw Error('不支持的压缩方法 ' + file);
            const readStart = performance.now();
            const data = readEntryData(zip, entry);
            readMs += performance.now() - readStart;
            const hashStart = performance.now();
            if (data.length !== usize || crc32(data) !== entry.crc) throw Error('文件校验失败 ' + file);
            const hash = md5Buffer(data);
            hashMs += performance.now() - hashStart;
            if (!hashes.has(hash)) hashes.set(hash, []);
            hashes.get(hash).push(file);
            const type = extname(file).toLowerCase() || '(无后缀)';
            if (!types.has(type)) types.set(type, { type, count: 0, raw: 0, packed: 0 });
            const row = types.get(type);
            row.count++;
            row.raw += usize;
            row.packed += csize;
            files.push({ file, usize, csize });
            for (const profile of profiles) {
                const adaptive = profile.strategy === 'adaptive';
                if (adaptive ? isPrecompressed(file) : method === 0) continue;
                const level = profile.strategy === 'level9' ? 9 : 6;
                const t = performance.now();
                const compressed = deflateRawSync(data, { level });
                profile.compressMs += performance.now() - t;
                const verify = performance.now();
                if (!inflateRawSync(compressed).equals(data)) throw Error('重压后内容不一致 ' + file);
                profile.inflateMs += performance.now() - verify;
                profile.bytes += (adaptive ? Math.min(usize, compressed.length) : compressed.length) - csize;
            }
        }
        const rows = [...types.values()].sort((a, b) => b.packed - a.packed);
        return {
            name, bytes: zip.fileSize, delta: previous ? zip.fileSize - previous.bytes : null,
            types: rows, lowSavings: rows.filter(t => t.raw && t.packed >= t.raw * 0.99).map(t => t.type),
            largest: files.sort((a, b) => b.csize - a.csize).slice(0, 10),
            duplicates: [...hashes.values()].filter(group => group.length > 1),
            readMs, hashMs, profiles, elapsedMs: performance.now() - start,
        };
    } finally {
        zip.close();
    }
}

const args = process.argv.slice(2);
const prior = args.find(a => a.startsWith('--previous='));
const previous = prior ? JSON.parse(readFileSync(prior.slice(11), 'utf8').replace(/^\uFEFF/, '')).archives : [];
const paths = args.filter(a => a !== '--bench' && a !== prior);
if (!paths.length || paths.some(p => !p.endsWith('.zip'))) {
    throw Error('用法：node scripts/pack-report.mjs [--bench] [--previous=报告.json] <包.zip> ...');
}
const key = name => name.replace(/^v?\d+(?:\.\d+)+/, '');
const archives = paths.map(p => inspect(p, previous.find(a => key(a.name) === key(basename(p))), args.includes('--bench')));
const components = archives.filter(a => a.name.includes('_component_'));
const total = components.reduce((sum, a) => sum + a.bytes, 0);
for (const a of components) a.componentShare = a.bytes / total;
console.log(JSON.stringify({ node: process.version, peakRSSKiB: process.resourceUsage().maxRSS, archives }, null, 2));
