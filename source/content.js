// 阶段2（content）：安装非游戏规则类注册（工具/UI/AI/poptip），并消费预载角色包信息。
// 规则类注册（gamerule/目标规则/标记来源/BGM 跟随/AI 守卫）统一在 rules/index.js 命名
// 导出、此处 import 调用；其余非游戏规则注册内联于本文件。设置项定义在 source/config.js。
import { lib, game, ui, get } from '../../../noname.js';
import {
    registerRules,
    installBgmControl,
    installBgmFollow,
    installSceneBgm,
    installMarkSourceTrack,
    installCustomEventHooks,
    installAiGuard,
} from './rules/index.js';
import {
    registerPoptips,
    registerNaturePathPoptips,
    registerKingdomPoptips,
} from './tool/ui/poptips.js';
import { installKingdomIconPoptip } from './tool/ui/kingdomIcon.js';
import { installKingdomLayoutHook } from './tool/ui/kingdomLayout.js';
import { installNodeintroWide } from './tool/ui/nodeintroWidth.js';
import { installUltimateSkillLabel } from './tool/ui/skillLabel.js';
import { installUltimateAnim } from './tool/ui/ultimateAnim.js';
import { installCardsInfo } from './tool/ui/cardsInfo.js';
import { installCharacterPickAI } from './tool/ai/characterPick.js';
import { installCordovaFileCompat } from './tool/utils/cordovaCompat.js';
import { installDBCompat } from './tool/utils/dbCompat.js';

// ── AI 选将（配置项 bts_ai_character_mode）──────────────────────────────────
// 实现于 tool/ai/characterPick.js：包装 game.chooseCharacter 的同步执行窗口、替换 next.ai
// 决策（引擎分支与取位见该文件头部）。仅单机·标准身份（identity_mode=normal）生效。

export async function content(config, pack) {
    const extensionPack = lib.extensionPack['崩铁杀'];
    if (extensionPack) {
        extensionPack.author = "一个月惹";
        extensionPack.version = game.getExtensionConfig('崩铁杀', 'version');
    }
    // 更新内容展示（对齐叁岛）：扩展版本变化时登记更新日志，开局由引擎
    // game.showChangeLog 弹窗展示「崩铁杀 X 更新内容」；版本未变化时不重复弹出。
    game.showExtensionChangeLog(updateContent, '崩铁杀');
    // 规则类注册（rules/index.js 直接导出）：全局规则技能 + 词条 + API 挂载。
    registerRules();
    // 非游戏规则注册：安卓(cordova)文件接口兼容垫片（同步异常转失败回调、避免全屏报错炸 UI；
    // 见 tool/utils/cordovaCompat.js）。
    installCordovaFileCompat();
    // 非游戏规则注册：引擎 IndexedDB 接口守卫（无 onError 的 getDB/putDB 调用不再产生
    // 「isTrusted」孤儿 rejection 崩溃弹窗，降级为可读日志；见 tool/utils/dbCompat.js）。
    installDBCompat();
    // 非游戏规则注册：武将卡势力标签排版（唯一薄包装，登记见 tool/ui/kingdomLayout.js）。
    installKingdomLayoutHook();
    // 非游戏规则注册：势力图标点击解释（tool/ui/kingdomIcon.js；词条在下方 registerKingdomPoptips）。
    installKingdomIconPoptip();
    // 规则类注册：BGM 切换/还原机制（lib.bts.bgm；供角色技能调用 + 每局清栈）。
    installBgmControl();
    // 规则类注册：BGM 跟随主公（全局技能 bts_bgm_follow；与技能切换共用设置开关）。
    installBgmFollow();
    // 非游戏规则注册：场景曲（源 due30）登记进「设置·音效·背景音乐」可选列表。
    installSceneBgm();
    // 规则类注册：标记来源追踪（全局技能 bts_mk_source_track）。
    installMarkSourceTrack();
    // 规则类注册：技能效果自注册自定义事件（bts_pet_*/bts_resource_add/… 的 hookmap 置位）。
    installCustomEventHooks();
    // 非游戏规则注册：AI 选将（评分/流派；tool/ai/characterPick.js）。
    installCharacterPickAI();
    // 规则类注册：AI 防重试守卫（全局技能 bts_aiGuardReset）——模式加载完成后再安装，
    // 避免 global 列表被模式覆盖。
    installAiGuard();
    // 非游戏规则注册（内联）：配置项 bts_nodeintro_wide 技能详情弹窗（#nodeintro）宽度加倍。
    installNodeintroWide();
    // 非游戏规则注册（内联）：配置项 bts_cardsInfo 卡牌上显示出牌信息。
    installCardsInfo();
    // 非游戏规则注册：终结技技能栏标签回落 _ab（tool/ui/skillLabel.js；其余位置仍显示全名）。
    installUltimateSkillLabel();
    // 非游戏规则注册：终结技全屏演出（tool/ui/ultimateAnim.js；纯本地表现层，素材随拓展包）。
    installUltimateAnim();

    // 非游戏规则注册（内联）：角色与专有名词词条、属性/命途/势力 poptip。
    registerPoptips(lib.bts.characterPacks || {});
    registerNaturePathPoptips();
    registerKingdomPoptips();
    delete lib.bts.characterPacks;
}

// 更新内容数据（扩展更新弹窗 + 帮助「更新内容」分区）：
// 由 `npm run build`（scripts/build.mjs）依据 release/releases.json 自动生成，勿手改。
export const updateContent = [
    {
        type: "text", addText: true, data: `<div style="text-align: left;font-size: 16px;">
① 优化了打包逻辑，将较小存储占用的版本作为崩铁杀默认版本<br>
② 优化了技能AI及技能描述和结算提示，简化了部分技能的操作<br>
③ 调整了针对太阳神底层差异导致的机制适配，现在的底层函数更偏向于无名杀原生功能<br>
④ 调整了部分角色的强度<br>
<hr>
<li>由于太阳神已经支持了手机版，无名杀版本以后的开发方向将转为联机及单机的其他模式</li>
</div>`
    }
];
