// 仅限 playtest room。三个独立浏览器各自加载同一份源码，房主通过 Node 接收回环连接。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { withHeadlessScenario } from './headless-scenario.mjs';
const require = createRequire(import.meta.url);
// 与 headless 入口使用同一套 Playwright 安装，避免另起常驻服务。
function getServerClass() {
    try {
        const { wsServer } = require('playwright-core/lib/utilsBundle');
        if (typeof wsServer === 'function') return wsServer;
    } catch {}
    throw new Error('联机验收需要 playwright-core@1.62.0 和 Chromium，见《工程脚本参考》playtest 节');
}

async function ready(page, predicate) {
    await page.waitForFunction(predicate, undefined, { timeout: 12000 });
}

async function start(base, page, index, test) {
    page.on('console', (m) => {
        if (/invalid message|error|exception/i.test(m.text()) && !m.text().includes('Failed to load resource'))
            console.warn(index, m.text().slice(0, 140));
    });
    await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (index === 2 && test === 'missing' && url.pathname.includes('/anim/'))
            return route.fulfill({ status: 404, body: '' });
        if (url.origin !== new URL(base).origin) return route.abort();
        return route.continue();
    });
    await page.goto(base + '?__bts_test=1', { waitUntil: 'commit' });
    await ready(page, () => window.game?.onlineKey && window.lib?.bts?.api && window._status?.connectMode);
    assert.equal(
        await page.evaluate(() => !!lib.skill.bts_sk_kanxi?._btsAnimWrapped),
        true,
        '联机未安装终结技包装',
    );
}

async function openHost(page) {
    await page.evaluate(() => {
        const create = game.createServer;
        lib.node ??= {};
        game.createServer = function () {
            // 浏览器没有桌面壳的 ws 模块。仅把监听套接字交给 Node，保留引擎的客户端登记和消息处理。
            const prev = game.onlineroom;
            game.onlineroom = true;
            try {
                create.call(this);
            } finally {
                game.onlineroom = prev;
            }
            game.ip = '127.0.0.1';
        };
        window.roomSockets = [];
        window.roomEvent = (id, type, data) => {
            if (type === 'connection') {
                const handlers = {};
                roomSockets[id] = handlers;
                lib.init.connection({
                    on(k, f) {
                        handlers[k] = f;
                    },
                    send(text) {
                        void roomSend(id, text);
                    },
                    close() {
                        void roomSend(id, null);
                    },
                });
            } else roomSockets[id][type]?.(data);
        };
        lib.config.mode_config.identity.connect_player_number = '3';
        lib.config.mode_config.identity.connect_identity_mode = 'normal';
        game.switchMode('identity');
    });
    await ready(page, () => _status.waitingForPlayer);
}

function isAuto(test, index) {
    return test === 'allAuto' || (test === 'auto' && index === 2) || (test === 'hostAuto' && index === 0);
}

async function play(pages, bases, test) {
    const [host, ...clients] = pages;
    const peers = [];
    const path = '/' + randomUUID();
    const errors = [];
    const WebSocketServer = getServerClass();
    const server = new WebSocketServer({
        host: '127.0.0.1',
        port: 0,
        path,
        verifyClient: ({ origin }) => bases.slice(1).some((base) => new URL(base).origin === origin),
    });
    await once(server, 'listening');
    try {
        const url = 'ws://127.0.0.1:' + server.address().port + path;
        await host.exposeFunction('roomSend', (id, text) => {
            const socket = peers[id];
            if (text === null) socket.close();
            else if (socket.readyState === 1) socket.send(text);
        });
        server.on('connection', (socket) => {
            const id = peers.push(socket) - 1;
            socket.on('error', (error) => errors.push(error.message));
            const send = (type, data) =>
                host
                    .evaluate((args) => roomEvent(...args), [id, type, data])
                    .catch((e) => errors.push(e.message));
            socket.on('message', (data) => send('message', data.toString()));
            void send('connection');
        });
        await openHost(host);
        for (const client of clients) {
            await client.evaluate((u) => game.connect(u), url);
            await ready(client, () => game.online && lib.configOL?.mode === 'identity');
        }
        await ready(host, () => lib.node.clients.filter((c) => c.inited).length === 2);
        for (const page of pages) {
            const settings = await page.evaluate(() => [
                lib.configOL.number,
                lib.configOL.bts_ultimateAnim,
                lib.configOL.identity_mode,
                lib.configOL.characterPack?.includes('bts'),
                !!lib.characterPack.bts?.bts_ch_guinaifen,
            ]);
            assert.deepEqual(settings, [3, test !== 'off', 'normal', true, true], '配置未送达');
        }
        const order = [1, 0, 2].filter((i) => !isAuto(test, i));
        await host.evaluate((manualSeats) => {
            window.manualSeats = manualSeats;
            // 保留引擎开房、座次和联机玩家映射。仅替换自由选将，使用同一组角色和起始体力。
            game.chooseCharacterOL = () =>
                game.createEvent('bts_t12_room', false).setContent(async () => {
                    const ids = game.players.map((p) => p.playerid);
                    game.broadcastAll(function (ids) {
                        const names = ['bts_ch_guinaifen', 'bts_ch_kaituozhe', 'bts_ch_aisida'];
                        ids.forEach((id, i) => {
                            const p = lib.playerOL[id];
                            p.init(names[i]);
                            p.hp = p.maxHp = 8;
                            p.update();
                        });
                    }, ids);
                    window.beginTest = Promise.withResolvers();
                    await beginTest.promise;
                    try {
                        const [p, t] = game.players;
                        const api = lib.bts.api;
                        api.addAngry(p, 3);
                        await api.addAbnormal(t, 'burn', 1, p);
                        await p.useSkill('bts_sk_kanxi', [t]);
                        const replies = [];
                        for (const i of window.manualSeats) {
                            const actor = i === 0 ? game.me : game.players.find((x) => x.nickname === 'T12-' + i);
                            if (!actor || (i !== 0 && !actor.isOnline())) throw Error('手动玩家不在线 ' + i);
                            const answer = await actor.chooseBool('T12 联机输入 ' + i).forResult();
                            if (!answer.bool) throw Error('输入未送达 ' + i);
                            replies.push(i);
                        }
                        window.result = [replies, t.hp, api.getAngry(p), api.getAbnor(t, 'burn', -1)];
                    } catch (e) {
                        window.result = e.stack;
                    }
                    // 读完三端终态就由 playtest 关闭浏览器，不进入随机身份流程。
                    await new Promise(() => {});
                });
            game.resume();
        }, order);
        for (const p of pages)
            await ready(p, () => game.players.length === 3 && game.players.every((x) => x.name));
        await Promise.all(
            pages.map((p, index) =>
                p.evaluate(
                    ([i, test, auto]) => {
                        const start = performance.now(),
                            ms = () => Math.round(performance.now() - start);
                        const selector = '.bts-ultimate-wait,.bts-ultimate-anim';
                        if (auto) {
                            __BTS_PLAYTEST.state.testAutoCleared = true;
                            __BTS_PLAYTEST.test.setAuto(true);
                        }
                        const row = (window.timeline = {
                            events: [],
                            plays: 0,
                            auto: _status.auto,
                        });
                        lib.hooks.checkSkillAnimate.push((player, id) => {
                            if (id === 'bts_sk_kanxi') row.events.push(['signal', ms()]);
                        });
                        let last;
                        new MutationObserver(() => {
                            const node = document.querySelector(selector);
                            if (node === last) return;
                            last = node;
                            row.events.push([
                                !node ? 'end' : node.classList.contains('bts-ultimate-wait') ? 'hint' : 'media',
                                ms(),
                            ]);
                            if (node?.classList.contains('bts-ultimate-wait')) row.hint = node.textContent;
                            if (node && ((i === 1 && test === 'normal') || (i === 0 && test === 'missing')))
                                setTimeout(() => node.click(), 400);
                            if (node?.querySelector('video'))
                                node.querySelector('video').addEventListener('playing', () => row.plays++);
                        }).observe(document.body, { childList: true });
                        const t = game.players.find((x) => x.name === 'bts_ch_kaituozhe');
                        const timer = setInterval(() => {
                            if (t.hp < 8) {
                                row.hp = ms();
                                clearInterval(timer);
                            }
                        }, 10);
                    },
                    [index, test, isAuto(test, index)],
                ),
            ),
        );
        if (test === 'allAuto') await ready(host, () => game.players.every((x) => !x.isOnline()));
        if (test === 'auto') await ready(host, () => game.players.filter((x) => x.isOnline()).length === 1);
        await host.evaluate(() => beginTest.resolve());
        for (const index of order) {
            const page = pages[index];
            await ready(
                page,
                () => _status.event?.name === 'chooseBool' && _status.event.choosing && ui.confirm?.isConnected,
            );
            const button = await page.evaluateHandle(() => {
                timeline.covered = !!document.querySelector('.bts-ultimate-wait,.bts-ultimate-anim');
                return Array.from(ui.confirm.children).find((x) => x.link === 'ok');
            });
            // 让浏览器实际命中确认按钮，覆盖遮挡、不可点击和焦点未恢复的情形。
            assert.ok(button.asElement(), '未找到确认按钮 ' + index);
            await button.asElement().click({ timeout: 4000 });
            await button.dispose();
        }
        await ready(host, () => window.result);
        await host.waitForTimeout(300);
        assert.deepEqual(await host.evaluate(() => result), [order, 7, 0, 0]);
        const records = await Promise.all(
            pages.map((p) =>
                p.evaluate(() => ({
                    ...timeline,
                    left: document.querySelectorAll('.bts-ultimate-anim,.bts-ultimate-wait').length,
                    state: game.players
                        .map((x) => [x.name, x.hp, lib.bts.api.getAngry(x), lib.bts.api.getAbnor(x, 'burn', -1)])
                        .sort(),
                })),
            ),
        );
        console.log(
            test,
            JSON.stringify(records.map(({ events, hp, plays, covered }) => ({ events, hp, plays, covered }))),
        );
        assert.deepEqual(errors, [], '转发联机消息失败');
        checkRecords(test, records);
    } finally {
        for (const socket of peers) socket.terminate();
        server.close();
    }
}

function checkRecords(test, records) {
    const gated = test !== 'off' && test !== 'allAuto';
    for (const [index, row] of records.entries()) {
        const where = test + ' 端 ' + index;
        const auto = isAuto(test, index);
        assert.equal(row.auto, auto, where);
        assert.deepEqual(row.state, records[0].state, where + ' 终态不一致');
        assert.equal(row.left, 0, where + ' 遮罩残留');
        if (!auto)
            assert.equal(row.covered, false, where + ' 下一次输入被遮挡');
        const times = (kind) => row.events.filter(([name]) => name === kind).map(([, ms]) => ms);
        const signals = times('signal');
        assert.equal(signals.length, 1, where + ' 引擎技能通知');
        assert.ok(gated ? row.hp - signals[0] >= 2900 : row.hp - signals[0] < 2500, where + ' 伤害时序');
        if (!gated || auto) {
            assert.equal(row.events.length, 1, where + ' 本应跳过');
            continue;
        }
        const ends = times('end');
        assert.equal(row.hint, '终结技结算中', where);
        assert.equal(ends.length, 1, where);
        const duration = ends[0] - times('hint')[0];
        const skip = (index === 1 && test === 'normal') || (index === 0 && test === 'missing');
        assert.ok(skip ? duration < 1500 : duration >= 2900 && duration < 4000, where + ' 展示时长 ' + duration);
        assert.ok(ends[0] <= row.hp, where + ' 伤害时演出尚未结束');
        const video = index !== 1 && !(index === 2 && test === 'missing');
        assert.equal(row.plays, Number(video), where + ' 视频播放次数');
    }
}

async function trial(options, test) {
    const pages = [],
        bases = [];
    async function enter(index) {
        if (index === 3) return play(pages, bases, test);
        const room = { name: 'T12-' + index, mode: index === 1 || (!index && test === 'off') ? 'off' : 'full' };
        return withHeadlessScenario({ ...options, room }, async (base, page, commit) => {
            pages.push(page);
            bases.push(base);
            try {
                await start(base, page, index, test);
                if (!index) console.log('引擎', await page.evaluate(() => lib.version), commit || '工作区');
                await enter(index + 1);
            } catch (e) {
                console.log(
                    '现场',
                    index,
                    await page.evaluate(() => [
                        window.lib?.config.mode,
                        !!window.game?.onlineKey,
                        !!window.lib?.bts,
                        window._status?.event?.name,
                        window._status?.paused,
                        window._status?.paused2,
                        document.body.innerText.slice(0, 130),
                    ]),
                );
                throw e;
            }
        });
    }
    await enter(0);
}

export async function runRoom(options) {
    for (const test of ['normal', 'hostAuto', 'allAuto', 'missing', 'auto', 'off']) await trial(options, test);
}
