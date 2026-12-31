// 仅供 playtest 无头验证。源码副本和浏览器数据随场景销毁，静态资源沿用安装树。
import { execFileSync, fork } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { appendFile, cp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const scenarioFiles = ['source', 'style', 'extension.js', 'info.json'];

// 只读取指定提交的扩展，不切换工作树。引擎、剧本、测试台和静态素材沿用本次环境。
function exportRevision(project, root, target, revision) {
    if (!/^[0-9a-f]{7,40}$/i.test(revision)) throw new Error('--revision 需要 7 至 40 位本地提交哈希');
    const git = (...args) => execFileSync('git', args, { cwd: project, windowsHide: true, encoding: 'utf8' });
    const commit = git('rev-parse', '--verify', revision + '^{commit}').trim();
    const archive = join(root, 'revision.tar');
    git('archive', '--format=tar', '--output', archive, commit, '--', ...scenarioFiles);
    execFileSync('tar', ['-xf', archive], { cwd: target, windowsHide: true });
    return commit;
}

export async function withHeadlessScenario({ debugDir, engineRoot, dataDir, project, revision, sample, room }, run) {
    const { chromium } = await import('playwright-core').catch(error => {
        if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
        throw new Error('请先安装可选依赖 playwright-core 和 Chromium，见《工程脚本参考》playtest 节');
    });
    const root = mkdtempSync(join(tmpdir(), 'bts-scenario-'));
    try {
        const overlay = join(root, 'overlay');
        const target = join(overlay, 'extension', '崩铁杀');
        mkdirSync(target, { recursive: true });
        const commit = revision === undefined ? null : exportRevision(project, root, target, revision);
        if (!commit) {
            for (const item of scenarioFiles)
                await cp(join(project, item), join(target, item), { recursive: true });
        }
        if (sample) {
            // 仅改一次性副本，正式扩展不装载候选、身份和技能统计探针。
            if (sample.startsWith('previous-')) {
                // 对照组只导入旧 AI。流布的询问写在 cost 中，支付与实际结算使用当前版本。
                for (const [folder,name,id,part] of [
                    ['xianzhou','hanya','zunxing','ai'], ['xianzhou','tingyun_wangguiren','liubu','cost'],
                    ['xianzhou','guinaifen','kanxi','ai'], ['xinghelieshou','kafuka','mosuo','ai'],
                ]) {
                    const path = 'source/character/bts/roles/' + folder + '/' + name;
                    const before = execFileSync('git',['show','327a3c2:'+path+'.js'],{ cwd:project,windowsHide:true });
                    await writeFile(join(target,path+'.baseline.js'),before);
                    await appendFile(join(target,path+'.js'), '\nimport { skill as baseline } from "./' + name +
                        '.baseline.js";\nskill.bts_sk_' + id + '.' + part + ' = baseline.bts_sk_' + id + '.' + part + ';\n');
                }
            }
            const probe = await readFile(join(debugDir,'t15-probe.js'),'utf8');
            await appendFile(join(target,'source/tool/ai/characterPick.js'), '\n' + probe + '\n');
        }
        // 仅播种已有配置。独立目录不消费调试页待注入的设置，也不回写原备份。
        const seed = join(dataDir, 'persist.json');
        if (!room && existsSync(seed)) copyFileSync(seed, join(root, 'persist.json'));
        // 首次建库早于持久化客户端恢复。浏览器没有 Electron 的 process，不能先加载桌面专用扩展。
        const defaults = JSON.parse(await readFile(join(engineRoot, 'game', 'config.json'), 'utf8'));
        defaults.extensions = ['崩铁杀'];
        defaults.extension_崩铁杀_enable = true;
        defaults.dev = true;
        if (room) Object.assign(defaults, {
            mode: 'connect', debug: true, show_splash: 'off', new_tutorial: true,
            extension_崩铁杀_bts_ultimateAnim: room.mode, connect_nickname: room.name,
        });
        mkdirSync(join(overlay, 'game'));
        await writeFile(join(overlay, 'game', 'config.json'), JSON.stringify(defaults));
        const server = fork('server.mjs', [engineRoot, '0', overlay, root], {
            cwd: debugDir, windowsHide: true,
            env: { ...process.env, BTS_PLAYTEST: '1', BTS_PLAYTEST_OFF: '0' },
        });
        const exited = once(server, 'exit');
        try {
            const [{ port }] = await Promise.race([
                once(server, 'message', { signal: AbortSignal.timeout(10000) }),
                exited.then(([code]) => { throw new Error(`场景服务器提前退出（${code}）`); }),
            ]);
            const browser = await chromium.launch();
            try {
                const page = await browser.newPage();
                if (sample) await page.addInitScript(key => {
                    const [mode,num] = key.split('-');
                    let seed = Number(num);
                    const random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
                    globalThis.__btsMatch = { mode, seed, reset: s => { seed = s; } };
                    Math.random = random;
                }, sample);
                const errors = [];
                page.on('pageerror', error => {
                    errors.push(error);
                    console.error('[pageerror]', error.message);
                });
                // 新浏览器首次启动时引擎会暂停在更新日志，只确认该说明框。
                await page.addInitScript(() => {
                    const timer = setInterval(() => {
                        if (window.game?.roundNumber >= 1) return clearInterval(timer);
                        const text = window.ui?.dialog?.textContent;
                        if (!text?.startsWith('扩展更新') || !text.includes('崩铁杀')) return;
                        const button = Array.from(document.querySelectorAll('#control .control > div'))
                            .find(node => node.textContent.trim() === '确定');
                        if (button) {
                            clearInterval(timer);
                            button.click();
                        }
                    }, 350);
                });
                await run(`http://127.0.0.1:${port}/`, page, commit);
                if (errors.length) throw new Error(`场景期间出现 ${errors.length} 个未处理的页面异常`);
            } finally {
                await browser.close();
            }
        } finally {
            if (server.connected) server.disconnect();
            await exited;
        }
    } finally {
        rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
}
