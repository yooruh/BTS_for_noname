// 终结技演出动画（阶段 5 / D2）
// 素材（拓展包内 `extension/崩铁杀/anim/`）：
//   `bts_sk_<技能>.webp` —— 带 alpha 的动图（美术交付透明特效素材时走这条，优先）
//   `bts_sk_<技能>.mp4`  —— 不透明全屏视频（源序列转码，兜底）
// 接入：content 阶段遍历 `bts_ultimate === true` 且 content 为函数的技能，把 content 包一层
//       「先 await playUltimateAnim 再执行原函数」。引擎的限定技文字/立绘特效不动。
// 门控：扩展设置 bts_ultimateAnim（auto/full/simple/off）、lib.config.skill_animation_type、
//       lib.config.low_performance、托管/自动跑局；联机房主取值（lib.configOL）决定是否进入
//       演出阶段；本端取值决定是否播放视频，本端不播/无素材时等待 T 并显示「终结技结算中」。
// 约束：纯本地表现层——不写 trigger/storage、不发 broadcast、不写 game.addVideo。
import { lib, game, get, _status } from '../../../../../noname.js';

const CONFIG_KEY = 'bts_ultimateAnim';
const ANIM_PREFIX = 'extension/崩铁杀/anim';
const STYLE_ID = 'bts-ultimate-anim-style';
/** 固定等待时长 T（毫秒）。与素材时长无关，保证各端节奏一致（D2.12.5）。 */
const WAIT_MS = 3000;
/** 资源探测超时（毫秒）：超时按「不可用」处理，走简单动画。 */
const PROBE_MS = 1500;

/** 本端模式：auto（按资源探测）/ full（有资源就播）/ simple（本端不播）/ off（单机不等待；联机房主开启时等待并提示）。 */
function localMode() {
    const v = game.getExtensionConfig?.('崩铁杀', CONFIG_KEY);
    return ['auto', 'full', 'simple', 'off'].includes(v) ? v : 'auto';
}

/** 是否处于联机会话（含本地开房房主与在线客户端）。 */
function isOnlineSession() {
    return Boolean(game.online || game.onlineroom || _status.connectMode);
}

/** 联机房主取值：true=进入演出阶段，false=不进入，undefined=未下发（按进入处理）。 */
function onlinePhase() {
    if (!isOnlineSession()) return true;
    const v = lib.configOL ? lib.configOL[CONFIG_KEY] : undefined;
    if (v === false) return false;
    return true;
}

function isAutoPlayMode() {
    return Boolean(_status.auto || _status.auto_skill);
}

/** 是否允许本端播放（不判断资源）。 */
function canPlayLocally(mode) {
    if (mode === 'off' || mode === 'simple') return false;
    if (lib.config.low_performance) return false;
    if (lib.config.skill_animation_type === 'off') return false;
    if (isAutoPlayMode()) return false; // 托管/自动跑局不播、不等
    return true;
}

function installStyle() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.bts-ultimate-anim{position:fixed;inset:0;z-index:9999;background:#000;display:flex;align-items:center;justify-content:center;cursor:pointer}
.bts-ultimate-anim.bts-anim-alpha{background:transparent}
.bts-ultimate-anim video,.bts-ultimate-anim img{width:100%;height:100%;object-fit:contain;background:transparent}
.bts-ultimate-anim .bts-ultimate-anim-hint{position:absolute;bottom:12px;right:16px;color:#fff9;font-size:13px;letter-spacing:.05em;text-shadow:0 1px 2px #000}
.bts-ultimate-wait{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:9999;padding:4px 12px;border-radius:999px;background:rgba(0,0,0,.62);color:#fff;font-size:14px;line-height:1.4;text-shadow:0 1px 2px #000;cursor:pointer;user-select:none;pointer-events:auto}
`;
    document.head.appendChild(style);
}

/** 探测单个资源（能加载/解码即为可用）；结果按 url 缓存。 */
const probeCache = new Map();
function probeOne(url, kind) {
    if (probeCache.has(url)) return Promise.resolve(probeCache.get(url));
    return new Promise((resolve) => {
        let done = false;
        let el;
        const finish = (ok) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (el && kind === 'video') {
                el.removeAttribute('src');
                try {
                    el.load();
                } catch {
                    /* 忽略 */
                }
            }
            probeCache.set(url, ok);
            resolve(ok);
        };
        const timer = setTimeout(() => finish(false), PROBE_MS);
        if (kind === 'video') {
            el = document.createElement('video');
            el.preload = 'auto';
            el.muted = true;
            el.playsInline = true;
            el.addEventListener('loadeddata', () => finish(true), { once: true });
            el.addEventListener('error', () => finish(false), { once: true });
            el.src = url;
        } else {
            el = new Image();
            el.onload = () => finish(true);
            el.onerror = () => finish(false);
            el.src = url;
        }
    });
}

/** 解析技能可用的素材：带 alpha 的 webp 优先，其次 mp4；都没有返回 null。 */
const assetCache = new Map();
async function resolveAsset(skillId) {
    if (assetCache.has(skillId)) return assetCache.get(skillId);
    const candidates = [
        { kind: 'img', ext: 'webp', url: `${lib.assetURL}${ANIM_PREFIX}/${skillId}.webp` },
        { kind: 'video', ext: 'mp4', url: `${lib.assetURL}${ANIM_PREFIX}/${skillId}.mp4` },
    ];
    let hit = null;
    for (const c of candidates) {
        if (await probeOne(c.url, c.kind)) {
            hit = c;
            break;
        }
    }
    assetCache.set(skillId, hit);
    return hit;
}

/** 播放全屏层（webp 用 <img>，mp4 用 <video>），T 内可点击跳过。 */
function showOverlay(asset) {
    return new Promise((resolve) => {
        installStyle();
        const layer = document.createElement('div');
        layer.className = `bts-ultimate-anim${asset.kind === 'img' ? ' bts-anim-alpha' : ''}`;
        let el;
        if (asset.kind === 'img') {
            el = document.createElement('img');
            el.src = asset.url;
        } else {
            el = document.createElement('video');
            el.src = asset.url;
            el.muted = true;
            el.autoplay = true;
            el.playsInline = true;
        }
        const hint = document.createElement('div');
        hint.className = 'bts-ultimate-anim-hint';
        hint.textContent = '点击跳过';
        layer.append(el, hint);
        document.body.appendChild(layer);
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            if (asset.kind === 'video') {
                el.pause();
                try {
                    el.removeAttribute('src');
                } catch {
                    /* 忽略 */
                }
            }
            layer.remove();
            resolve();
        };
        const timer = setTimeout(finish, WAIT_MS);
        layer.addEventListener('click', finish);
        if (asset.kind === 'video') {
            el.addEventListener('ended', finish);
            el.play().catch(() => finish());
        }
    });
}

/** 联机等待 T：本端不播视频/无素材时显示「终结技结算中」小字，点击可结束本端等待。 */
function waitOnlineWithHint() {
    return new Promise((resolve) => {
        installStyle();
        const hint = document.createElement('div');
        hint.className = 'bts-ultimate-wait';
        hint.textContent = '终结技结算中';
        hint.title = '点击跳过';
        let finished = false;
        const finish = () => {
            if (finished) return;
            finished = true;
            clearTimeout(timer);
            if (typeof hint.remove === 'function') hint.remove();
            resolve();
        };
        const timer = setTimeout(finish, WAIT_MS);
        hint.addEventListener('click', finish);
        (document.body || document.documentElement).appendChild(hint);
    });
}

/** 房主生效值：除「关闭」外均进入演出阶段（本端是否播视频由各端设置决定）。 */
function hostRoomPhaseEnabled() {
    return localMode() !== 'off';
}

/**
 * 联机房间配置兜底（D2.12.4）：引擎房间配置只收集 `lib.mode[mode].connect`，不自动包含扩展配置；
 * 房主在 `waitForPlayer` 执行前把本端设置写入 lib.configOL，随引擎既有 config 广播下发；
 * 在线服务器模式的房主额外补发 changeRoomConfig。仅写本扩展一个键，其余配置原样透传。
 */
function syncHostRoomConfig() {
    if (!lib.configOL || typeof lib.configOL !== 'object') return;
    const enabled = hostRoomPhaseEnabled();
    const isLocalHost = Boolean(game.onlineroom);
    const isServerHost =
        !isLocalHost &&
        Boolean(game.online) &&
        (game.onlinezhu === true ||
            game.onlinezhu === '1' ||
            game.onlinezhu === 1);
    if (!isLocalHost && !isServerHost) return;
    const previous = lib.configOL[CONFIG_KEY];
    lib.configOL[CONFIG_KEY] = enabled;
    if (isServerHost && previous !== enabled && typeof game.send === 'function') {
        game.send('changeRoomConfig', { [CONFIG_KEY]: enabled });
    }
}

function installWaitForPlayerSync() {
    const content = lib.element?.content;
    const original = content?.waitForPlayer;
    if (typeof original !== 'function' || original.__btsUltimateRoomSync)
        return;
    const wrapped = async function () {
        syncHostRoomConfig();
        return original.apply(this, arguments);
    };
    wrapped.__btsUltimateRoomSync = true;
    lib.element.content.waitForPlayer = wrapped;
}

/**
 * 终结技演出入口。返回 Promise，调用方 await 后继续原 content。
 * @param {object} player 发动者
 * @param {string} skillId 技能键
 */
export async function playUltimateAnim(player, skillId) {
    if (!player || !skillId) return;
    const mode = localMode();
    if (!onlinePhase()) return; // 房主关：所有端不进入演出阶段
    const online = isOnlineSession();
    if (online && isAutoPlayMode()) return; // 托管与自动跑局不播放、不等待
    if (!online && mode === 'off') return; // 单机关闭不播也不等待
    if (!canPlayLocally(mode)) {
        // 本端不播但房主开（联机）→ 等待 T 并显示提示；单机不播则不等待
        if (online) await waitOnlineWithHint();
        return;
    }
    const asset = await resolveAsset(skillId);
    if (!asset) {
        if (online) await waitOnlineWithHint();
        return;
    }
    await showOverlay(asset);
}

/**
 * 包装全部终结技的 content（幂等），并安装联机房间配置同步。
 * 适配层登记：
 * - 引擎依据：终结技演出需在技能 content 前播放全屏素材，引擎无技能演出扩展点；
 *   联机房间配置只收集 `lib.mode[mode].connect`，不收集扩展设置，`waitForPlayer` 是开局前配置广播入口。
 * - 影响范围：仅 `bts_ultimate === true` 且存在 content 的技能定义；以及 `lib.element.content.waitForPlayer`
 *   前置写入本扩展的 `bts_ultimateAnim` 房间配置键（其余透传原函数）。
 * - 移除条件：引擎提供技能演出钩子或可注册的动画事件，以及房间配置支持扩展设置后移除对应包装。
 */
export function installUltimateAnim() {
    if (!lib.skill) return;
    for (const id of Object.keys(lib.skill)) {
        const skill = lib.skill[id];
        if (!skill || skill.bts_ultimate !== true) continue;
        if (typeof skill.content !== 'function' || skill._btsAnimWrapped) continue;
        const original = skill.content;
        skill.content = async function (event, trigger, player) {
            await playUltimateAnim(player, id);
            return original.call(this, event, trigger, player);
        };
        skill._btsAnimWrapped = true;
    }
    installWaitForPlayerSync();
}

/** 测试/调试：清空探测与素材缓存。 */
export function resetAnimCache() {
    probeCache.clear();
    assetCache.clear();
}
