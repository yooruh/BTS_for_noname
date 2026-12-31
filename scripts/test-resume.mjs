// 用本机 HTTP 服务和隔离文件测试桌面下载通道，不依赖公网或玩家数据。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm, rmdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installBtsLoader } from './lib/bts-loader.mjs';

installBtsLoader();
const { SmartDownloader } = await import('../source/tool/update/downloader.js');
const data = Buffer.from('abcdefghijkl');
const cases = [
    // 场景、Content-Range、Content-Length、实际响应体、是否允许追加
    ['ok', 'bytes 4-11/12', 8, 'efghijkl', true],
    ['unknown', 'bytes 4-11/*', null, 'efghijkl', true],
    ['reversed', 'bytes 4-3/12', 8, 'efghijkl', false],
    ['early', 'bytes 4-10/12', 7, 'efghijk', false],
    ['shifted', 'bytes 3-11/12', 9, 'defghijkl', false],
    ['length', 'bytes 4-11/12', 7, 'efghijk', false],
    ['wrongTotal', 'bytes 4-12/13', 9, 'efghijklm', false],
    ['excess', 'bytes 4-11/12', null, 'efghijklm', false],
    ['truncated', 'bytes 4-11/12', null, 'efghijk', false],
];
const seen = [];
const server = createServer((req, res) => {
    const [, range, length, body] = cases.find(([name]) => req.url === '/' + name);
    seen.push(req.headers.range);
    res.setHeader('Content-Range', range);
    if (length !== null) res.setHeader('Content-Length', length);
    res.writeHead(206);
    res.write(body);
    res.end();
});
const root = await mkdtemp(join(tmpdir(), 'bts-resume-'));
const temp = join(root, 'sample.part');
try {
    globalThis.window = { require: createRequire(import.meta.url), __dirname: root };
    const dl = new SmartDownloader();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    for (const [name, , , , valid] of cases) {
        await writeFile(temp, data.subarray(0, 4));
        const url = 'http://127.0.0.1:' + server.address().port + '/' + name;
        const pending = dl.downloadViaNode(url, 'sample.part', null, 0, false, {
            resumeOffset: 4, expectedSize: data.length,
        });
        if (valid) {
            assert.equal((await pending).resumed, true, name);
            assert.deepEqual(await readFile(temp), data, name);
        } else {
            await assert.rejects(pending, { rangeFallback: true }, name);
            await assert.rejects(readFile(temp), { code: 'ENOENT' }, name);
        }
    }
    assert.deepEqual(seen, cases.map(() => 'bytes=4-'));
    console.log('桌面续传通过', cases.length);
} finally {
    server.close();
    delete globalThis.window;
    await rm(temp, { force: true });
    await rmdir(root);
}
