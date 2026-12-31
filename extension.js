import { lib, game, ui, get, ai, _status } from '../../noname.js'
import { config } from './source/config.js'
import { precontent } from './source/precontent.js'
import { content } from './source/content.js'
import help from './source/help.js'
import { extensionPath } from './source/tool/utils/paths.js'
export let type = 'extension';

// 崩铁杀（崩坏：星穹铁道·三国杀）无名杀扩展入口
// 移植自《太阳神三国杀 V2 EX》的 Lua 扩展：extensions/animal.lua + lua/ai/StarRail-ai.lua
// 结构框架借鉴"叁岛世界"（Legend of Island Three）扩展。
export default async function () {
	// 特别提醒+最低版本限制
	const btsVersion = "27.1.1.3", minGameVersion = "1.10.0".split('.').slice(), gameVersion = lib.version.split('.').slice();
	// 版本号写入后的「最多自动重载一次」标记，防止写盘异常时无限重载
	const versionReloadLock = 'bts_version_reload_lock';
	// 注意：这里不做「本体素材/引擎是否完整」的检测。只装了更新包时游戏根本起不来，
	// 壳层会直接显示引导页（apps/mobile/src/bootstrap.html）提示去装基础包或拓展包，
	// 扩展层无需（也无法）再重复判断。
	const alertsConfig = [
		{
			id: 'gameVersion',
			shouldAlert: () => {
				for (let i in minGameVersion) {
					let ver = Number(gameVersion[i] ?? 0);
					if (ver < minGameVersion[i]) return true;
					if (ver > minGameVersion[i]) return false;
				}
				return false;
			},
			shouldReload: true,
			message: `※ 检测到当前无名杀版本（v${lib.version}）低于测试过的最低版本(v${minGameVersion.join(".")})，已自动关闭本扩展，此后可自行开启`,
			action: () => {
				game.saveExtensionConfig('崩铁杀', 'enable', false);
			},
		},
	];
	const alertDone = game.getExtensionConfig('崩铁杀', 'firstTime') ?? [];
	const triggeredAlerts = [], alertMessages = [], pendingActions = [];
	for (const { id, shouldAlert, shouldReload, message, action } of alertsConfig) {
		if (!alertDone.includes(id) && shouldAlert()) {
			triggeredAlerts.push(id);
			alertMessages.push(message);
			if (action) pendingActions.push(action);
			if (shouldReload) pendingActions.push("reload");
		}
	}
	if (triggeredAlerts.length) {
		alert(`《崩铁杀》扩展提示您：\n${alertMessages.join('\n')}`);
		pendingActions.forEach(action => typeof action === 'function' ? action() : null);
		alertDone.push(...triggeredAlerts);
		game.saveExtensionConfig('崩铁杀', 'firstTime', alertDone);
		if (pendingActions.includes("reload")) game.reload();
	}

	// 于info.json配置中获取当前版本信息并记录于配置内
	let extensionInfo;
	try {
		extensionInfo = await lib.init.promises.json(`${extensionPath}/info.json`);
		// info版本和代码版本不一致时使用代码版本
		let versionIndex = extensionInfo.intro.lastIndexOf('版本：') + 3;
		if (versionIndex > 3) {
			let infoVersion = extensionInfo.intro.slice(versionIndex);
			if (btsVersion != infoVersion) {
				extensionInfo.intro = extensionInfo.intro.replace(infoVersion, btsVersion);
				const jsonStr = JSON.stringify(extensionInfo, null, 2);
				game.writeFile(jsonStr, extensionPath, 'info.json', (writeError) => {
					if (writeError) console.error(`创建info.json时发生错误:`, writeError);
				});
			}
		} else {
			extensionInfo.intro += `<li>版本：${btsVersion}`;
		}
	} catch (e) {
		// 使用默认info
		extensionInfo = { name: "崩铁杀", author: "崩铁杀项目组", intro: `<li>版本：${btsVersion}` };
		if (e && e.message?.includes("Not Found")) {
			const jsonStr = JSON.stringify(extensionInfo, null, 2);
			game.writeFile(jsonStr, extensionPath, 'info.json', (writeError) => {
				if (writeError) console.error(`创建info.json时发生错误:`, writeError);
			});
		}
	}
	if (game.getExtensionConfig('崩铁杀', 'version') != btsVersion) {
		game.saveExtensionConfig('崩铁杀', 'version', btsVersion);
		// 附加功能判断时间早于init应用，首次启动时对应配置为空，故手动应用默认配置并重载游戏
		// 逐键保存；不能调用无参 saveConfig（手机版会清空整个配置库）
		Object.keys(config).forEach(s => {
			if (s.startsWith('bts_') || s === "intro") return;
			const key = 'extension_崩铁杀_' + s;
			if (lib.config[key] == null && config[s] && "init" in config[s]) {
				game.saveConfig(key, config[s].init);
			}
		});
		// 同一版本最多自动重载一次：重载后仍读不到新版本号（写盘异常等）时不再反复重载
		if (localStorage.getItem(versionReloadLock) != btsVersion) {
			localStorage.setItem(versionReloadLock, btsVersion);
			game.reload();
		}
	} else {
		localStorage.removeItem(versionReloadLock);
	}
	const extension = {
		name: extensionInfo.name, editable: false,
		// 引擎在联机模式按扩展入口的 connect 加载 content，角色包的标志只决定武将可用性。
		connect: true,
		content, precontent, config, help,
		package: {},
	};
	if (!extension.config.intro.name.endsWith(extensionInfo.intro)) {
		extension.config.intro.name += extensionInfo.intro;
	}
	return extension;
}
