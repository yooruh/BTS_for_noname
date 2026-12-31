/**
 * 产物注册表与构建目录分层。
 *
 * 所有打包/发布脚本从本表读取产物类别、平台、命名、内容规则、消费方、是否上传 Release
 * 与校验项；不得再靠文件名反推变体或另写一套命名。
 */
import { join, resolve } from 'node:path';
import { PATHS } from './shared.mjs';

export const ARTIFACT_META_ENTRY = 'bts-artifact.json';
export const OPTIONAL_MANIFEST_ENTRY = 'bts-manifest.json';

export const ARTIFACT_CATEGORIES = {
    PLAYER: 'player',
    MACHINE: 'machine',
    INTERMEDIATE: 'intermediate',
};

/** 默认构建根：_others/build。可用 --out 或 dev-config 的 pack.outDir 覆盖。 */
export function getDefaultBuildBase() {
    return resolve(PATHS.root, '..', '_others', 'build');
}

/** 版本对应的分层目录。 */
export function resolveBuildLayout({ outBase, version }) {
    const base = resolve(outBase || getDefaultBuildBase());
    return {
        base,
        intermediateDir: join(base, 'intermediate'),
        playerDir: join(base, 'player', String(version)),
        updateDir: join(base, 'update', String(version)),
    };
}

/**
 * 产物定义表。
 * - template：命名模板；占位符由 artifactFileName 替换。
 * - releaseUpload：是否由 publish.mjs 上传 GitHub Release。
 * - requiredForRelease：发布时必须存在；缺失直接报错。
 * - contentRule：内容裁剪/生成规则说明（脚本按 id 执行对应实现）。
 */
export const ARTIFACT_DEFS = {
    'body-full': {
        title: '拓展包本体（内部中间产物）',
        category: ARTIFACT_CATEGORIES.INTERMEDIATE,
        platform: 'all',
        template: '{version}_拓展包{noBtsSuffix}.zip',
        releaseUpload: false,
        consumers: ['pack:apk?（仅基础包允许）', 'pack:installer'],
        contentRule: '官方扩展 + 全部媒体（含可选内容），仅内部中间产物',
        validate: ['zip', 'body-meta'],
    },
    'body-slim': {
        title: '基础包本体（内部中间产物）',
        category: ARTIFACT_CATEGORIES.INTERMEDIATE,
        platform: 'all',
        template: '{version}_基础包{noBtsSuffix}.zip',
        releaseUpload: false,
        consumers: ['pack:apk', 'pack:installer'],
        contentRule: '崩铁杀扩展 + 核心资源（卡牌图、背景/启动画面、卡牌与结算音效、字体）',
        validate: ['zip', 'body-meta', 'core-only'],
    },
    'body-update': {
        title: '更新包本体（内部中间产物）',
        category: ARTIFACT_CATEGORIES.INTERMEDIATE,
        platform: 'all',
        template: '{version}_更新包.zip',
        releaseUpload: false,
        consumers: ['pack:installer'],
        contentRule: '崩铁杀扩展（--with-engine 时附引擎程序文件），不含可选内容',
        validate: ['zip', 'body-meta', 'core-only'],
    },
    'desktop-merged': {
        title: '电脑基座合体包（内部中间产物）',
        category: ARTIFACT_CATEGORIES.INTERMEDIATE,
        platform: 'windows',
        template: '{baseStem}_合体_{bodyStem}.zip',
        releaseUpload: false,
        consumers: ['pack:installer'],
        contentRule: '电脑基座 + 本体包合并，仅安装器原料',
        validate: ['zip', 'merged-meta'],
    },
    'android-base-apk': {
        title: 'Android 基础包 APK',
        category: ARTIFACT_CATEGORIES.PLAYER,
        platform: 'android',
        template: '{version}_基础包{compatSuffix}.ApK',
        releaseUpload: false,
        consumers: ['Android 玩家首次安装与升级'],
        contentRule: '内置引擎、崩铁杀扩展代码与核心资源，不含可选内容',
        validate: ['apk', 'manifest-version', 'base-only'],
    },
    'windows-installer': {
        title: 'Windows 安装器',
        category: ARTIFACT_CATEGORIES.PLAYER,
        platform: 'windows',
        template: '{version}_电脑安装器.exe',
        releaseUpload: false,
        consumers: ['Windows 玩家首次安装/离线完整安装'],
        contentRule: '组件页选择可选内容，默认勾选崩铁杀扩展',
        validate: ['exe'],
    },
    'windows-updater': {
        title: 'Windows 更新器',
        category: ARTIFACT_CATEGORIES.PLAYER,
        platform: 'windows',
        template: '{version}_电脑更新器.exe',
        releaseUpload: false,
        consumers: ['已有 Windows 安装的离线更新'],
        contentRule: '只更新崩铁杀扩展及必要程序文件',
        validate: ['exe'],
    },
    'extension-import-zip': {
        title: '崩铁杀扩展导入包',
        category: ARTIFACT_CATEGORIES.PLAYER,
        platform: 'all',
        template: '{version}崩铁杀.zip',
        releaseTemplate: '{version}.zip',
        releaseUpload: true,
        requiredForRelease: true,
        consumers: ['已有无名杀本体时导入或覆盖更新'],
        contentRule: '不含无名杀引擎；只用于不自带本扩展的无名杀版本；Release 附件名使用 ASCII `{version}.zip`',
        validate: ['zip', 'extension-root', 'version'],
    },
    'optional-offline-pack': {
        title: '可选内容离线包',
        category: ARTIFACT_CATEGORIES.PLAYER,
        platform: 'all',
        template: '{version}_可选内容_{componentId}.zip',
        releaseUpload: false,
        consumers: ['Android/离线环境导入可选内容'],
        contentRule: '与在线组件共用格式并内嵌 manifest，单卷不超过 150 MB',
        validate: ['zip', 'optional-manifest'],
    },
    'update-data-zip': {
        title: '在线更新数据包',
        category: ARTIFACT_CATEGORIES.MACHINE,
        platform: 'all',
        template: '{version}-code.zip',
        releaseUpload: true,
        requiredForRelease: true,
        consumers: ['游戏内更新器'],
        contentRule: '不含 image/ 与 audio/，供逐文件更新通道使用；教程不列为手动导入文件',
        validate: ['zip', 'update-structure', 'version'],
    },
    'components-manifest': {
        title: '可选内容组件清单',
        category: ARTIFACT_CATEGORIES.MACHINE,
        platform: 'all',
        template: 'components.json',
        releaseUpload: true,
        requiredForRelease: true,
        consumers: ['游戏内可选内容面板'],
        contentRule: '与组件 zip 同版本、同 release 标签；逐文件 md5 与 archiveSize/archiveMd5 与磁盘一致',
        validate: ['json', 'components-consistency'],
    },
    'component-zip': {
        title: '可选内容组件包',
        category: ARTIFACT_CATEGORIES.MACHINE,
        platform: 'all',
        template: '{version}_component_{componentId}.zip',
        releaseUpload: true,
        requiredForRelease: true,
        consumers: ['游戏内可选内容面板下载安装', '离线内容导入'],
        contentRule: '内嵌 manifest；路径只允许可选内容白名单；单卷不超过 150 MB；文件名使用 ASCII 以适配 GitHub Release',
        validate: ['zip', 'optional-manifest', 'component-consistency'],
    },
};

export function getArtifactDef(id) {
    const def = ARTIFACT_DEFS[id];
    if (!def) throw new Error(`未知产物类型：${id}`);
    return def;
}

function renderArtifactTemplate(id, template, vars = {}) {
    const v = {
        version: vars.version ?? '',
        baseStem: vars.baseStem ?? '',
        bodyStem: vars.bodyStem ?? '',
        componentId: vars.componentId ?? '',
        noBtsSuffix: vars.withBts === false ? '_不含崩铁杀' : '',
        compatSuffix: vars.compat ? '_兼容版' : '',
    };
    for (const key of ['version', 'baseStem', 'bodyStem', 'componentId']) {
        if (String(v[key]) === '') {
            if (template.includes(`{${key}}`)) {
                throw new Error(`产物 ${id} 缺少模板变量 ${key}`);
            }
        }
    }
    return template.replace(/\{(\w+)\}/g, (_, key) => String(v[key] ?? ''));
}

/**
 * 计算产物文件名。
 * @param {string} id 产物 id
 * @param {Record<string, any>} vars 模板变量
 */
export function artifactFileName(id, vars = {}) {
    const def = getArtifactDef(id);
    return renderArtifactTemplate(id, def.template, vars);
}

/** 计算产物上传 GitHub Release 时的附件名（附件名只用 ASCII；缺省与本地文件名相同）。 */
export function artifactReleaseName(id, vars = {}) {
    const def = getArtifactDef(id);
    const name = renderArtifactTemplate(id, def.releaseTemplate || def.template, vars);
    if (/[^\x20-\x7E]/.test(name)) {
        throw new Error(`Release 附件名必须为 ASCII：${name}`);
    }
    return name;
}

/** 发布时必须存在的产物类型（按注册表生成白名单）。 */
export function listReleaseArtifactIds() {
    return Object.entries(ARTIFACT_DEFS)
        .filter(([, def]) => def.releaseUpload)
        .map(([id]) => id);
}

export function listArtifactPlan(version, { componentIds = [] } = {}) {
    const rows = [];
    for (const [id, def] of Object.entries(ARTIFACT_DEFS)) {
        const categoryDir =
            def.category === ARTIFACT_CATEGORIES.INTERMEDIATE
                ? 'intermediate'
                : def.category === ARTIFACT_CATEGORIES.PLAYER
                  ? `player/${version}`
                  : `update/${version}`;
        if (id === 'component-zip' || id === 'optional-offline-pack') {
            for (const componentId of componentIds) {
                rows.push({
                    id,
                    category: def.category,
                    platform: def.platform,
                    fileName: artifactFileName(id, { version, componentId }),
                    dir: id === 'optional-offline-pack' ? `player/${version}` : `update/${version}`,
                    releaseUpload: id === 'optional-offline-pack' ? false : def.releaseUpload,
                    consumers: def.consumers,
                });
            }
            continue;
        }
        let fileName;
        try {
            if (id === 'body-full' || id === 'body-slim' || id === 'body-update') {
                fileName = artifactFileName(id, { version, withBts: true });
            } else if (id === 'desktop-merged') {
                fileName = artifactFileName(id, { baseStem: '{基座名}', bodyStem: '{本体包名}' });
            } else if (id === 'android-base-apk') {
                fileName = artifactFileName(id, { version, compat: false });
            } else {
                fileName = artifactFileName(id, { version });
            }
        } catch {
            continue;
        }
        rows.push({
            id,
            category: def.category,
            platform: def.platform,
            fileName,
            dir: categoryDir,
            releaseUpload: def.releaseUpload,
            consumers: def.consumers,
        });
    }
    return rows;
}

/** 文件名是否可能是内部中间产物（用于发布/自检拦截混入）。 */
export function isIntermediateArtifactName(name) {
    const base = String(name || '');
    return (
        /_拓展包(?:\.zip|_不含崩铁杀\.zip)$/.test(base) ||
        /_基础包(?:\.zip|_不含崩铁杀\.zip)$/.test(base) ||
        /_更新包\.zip$/.test(base) ||
        /_合体_.*\.zip$/.test(base)
    );
}
