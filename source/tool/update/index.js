import { game } from '../../../../../noname.js';
import { UPDATE_CONFIG as CONFIG } from './config.js';
import { TokenManager, Environment } from './repository.js';
import { ExtensionUpdater } from './extensionUpdater.js';
import { OptionalContentManager } from './optionalContent.js';
import { updateLogger } from './logger.js';

// ==================== 对外接口 ====================
export const extensionUpdateManager = {
    async showUI() {
        const updater = new ExtensionUpdater();
        updateLogger.reset(); // 开始新的更新会话，清空上次日志

        try {
            const resumeInfo = await updater.checkResume();
            const hasToken = {
                github: updater.tokens.has('github'),
                gitee: updater.tokens.has('gitee')
            };

            // 一级菜单：更新中心
            const mainChoice = await updater.ui.showMainMenu(resumeInfo, hasToken);
            if (!mainChoice) return;

            if (mainChoice === 'token') {
                await updater.manageTokens();
                return;
            }

            if (mainChoice === 'rollback') {
                await updater.manageRollback();
                return;
            }

            if (mainChoice === 'optional') {
                await new OptionalContentManager().showUI();
                return;
            }

            // 二级菜单：更新菜单（检查更新 / 更新至预览版 / 更新至发布版 / 继续上次 / 重试失败）
            const choice = await updater.ui.showUpdateMenu(resumeInfo, hasToken);
            if (!choice) return;

            let mode = 'simple';
            let isResumeMode = false;
            let isRetryMode = false;

            if (choice === 'resume') {
                // 断点续传模式：使用现有状态继续下载
                if (!updater.state || !updater.state.data) {
                    throw new Error('恢复状态失败，请重新开始更新');
                }
                if (resumeInfo.canResume && resumeInfo.tempDir) {
                    updater.tempDir = resumeInfo.tempDir;
                    await updater.resumeFromState(resumeInfo.tempDir);
                }
                isResumeMode = true;
                if (updater.state.hasPendingApply()) {
                    game.print(`[恢复] 继续应用已下载文件: ${updater.state.data.stats.success}/${updater.state.data.stats.total} 文件已就绪`);
                } else {
                    game.print(`[断点续传] 恢复下载: ${updater.state.data.stats.success}/${updater.state.data.stats.total} 文件已完成`);
                }
            } else if (choice === 'retry_failed') {
                // 仅重试失败模式
                if (!updater.state || !updater.state.data) {
                    throw new Error('没有可重试的失败文件');
                }
                if (resumeInfo.canResume && resumeInfo.tempDir) {
                    updater.tempDir = resumeInfo.tempDir;
                    await updater.resumeFromState(resumeInfo.tempDir);
                }
                isRetryMode = true;
            } else if (choice === 'check') {
                // 检查更新：仅检查本地与线上 md5，不下载
                const platform = await updater.ui.selectPlatform();
                if (!platform) return;
                await updater.init(platform, 'auto');
                updater.checkOnly = true;
                updater.versionSelect = false; // 检查针对最新兼容分支，不弹版本选择
            } else if (choice === 'preview') {
                // 更新至预览版：固定 main 分支，版本/md5 差异仅警告
                const platform = await updater.ui.selectPlatform();
                if (!platform) return;
                if (resumeInfo.tempDir) {
                    const cleaning = await updater.ui.showLoading('正在清理', '正在清理旧的临时文件...');
                    try {
                        await updater.cleanup();
                    } finally {
                        cleaning.close();
                    }
                }
                updater.previewMode = true; // 先于 init 设置，init 据此配置下载器宽松校验
                await updater.init(platform, 'auto');
                updater.versionSelect = false;
            } else {
                // 更新至发布版：新任务（选源 + 选模式 + 下载应用）
                const config = await updater.ui.showUpdateConfig(
                    'github',
                    resumeInfo.canResume,
                    resumeInfo.hasFailures
                );
                if (!config) return;

                // 清理旧临时目录
                if (resumeInfo.tempDir && config.mode !== 'retry_failed') {
                    const cleaning = await updater.ui.showLoading('正在清理', '正在清理旧的临时文件...');
                    try {
                        await updater.cleanup();
                    } finally {
                        cleaning.close();
                    }
                }

                await updater.init(config.platform, config.mode);
                updater.versionSelect = true; // 交互路径允许自选更新版本
            }

            const result = await updater.update(false, isResumeMode, isRetryMode);

            // 已是最新版本（检查更新 / 更新至发布版·自动 均可能触发）
            if (result.upToDate) {
                game.print('当前已是最新版本');
                await updater.ui.alert('在线更新', '当前已是最新版本');
                return;
            }

            // 检查更新：存在差异，报告并询问是否更新（仅检查可随时退出）
            if (result.needsUpdate) {
                const fileCheck = result.fileCheck || {};
                const mismatched = fileCheck.mismatched || [];
                const missing = fileCheck.missing || [];
                const diffLines = [
                    ...mismatched.slice(0, 8).map(p => `・ ${p}（md5 不一致）`),
                    ...missing.slice(0, 8).map(p => `・ ${p}（缺失）`),
                ];
                const totalDiff = mismatched.length + missing.length;
                const more = totalDiff > diffLines.length ? `\n...等 ${totalDiff} 个文件` : '';
                const proceed = await updater.ui.confirm(
                    '检查更新',
                    `发现 ${mismatched.length} 个文件与线上不一致，${missing.length} 个文件缺失：\n\n` +
                    `${diffLines.join('\n')}${more}\n\n是否立即更新至发布版？`,
                    '更新至发布版',
                    '取消'
                );
                if (!proceed) {
                    game.print('[检查更新] 已检查，未执行下载');
                    return;
                }
                // 更新至发布版：选模式后重新走更新流程
                updater.checkOnly = false;
                const config = await updater.ui.showUpdateConfig('github', false, false);
                if (!config) return;
                await updater.init(config.platform, config.mode);
                updater.versionSelect = true;
                const result2 = await updater.update(false, false, false);
                await this.handleUpdateResult(updater, result2);
                return;
            }

            await this.handleUpdateResult(updater, result);

        } catch (error) {
            console.error('[更新失败]', error);

            // 细化错误提示
            const stage = error.updateStage || 'download';
            const isApplyStage = stage === 'apply';
            let errorTitle = isApplyStage ? '应用更新失败' : (stage === 'version' ? '无可用发布版本' : '下载更新失败');
            let errorMsg = error.message;

            if (error.message.includes('CORS') || error.message.includes('403')) {
                errorMsg += '\n\n建议解决方案：\n1. 使用客户端环境\n2. 切换更新源\n3. 稍后重试';
            }
            if (isApplyStage) {
                errorMsg += '\n\n当前已保留已下载文件，可稍后继续应用，无需重新完整下载。';
            } else {
                errorMsg += '\n\n当前可保留下载进度，稍后继续更新。';
            }

            await updater.ui.alert(errorTitle, errorMsg);

            // 失败后：先存档日志到临时下载目录（赶在用户清理临时目录之前），再展示可复制日志
            updateLogger.error('更新', `更新失败: ${errorMsg}`);
            const logPath = await updateLogger.writeToFile(updater.tempDir);

            if (error.message !== '下载已取消' && updater.tempDir) {
                const canResume = await updater.ui.confirm(
                    '恢复提示',
                    isApplyStage ? '是否保留当前进度，以便稍后继续应用已下载文件？' : '是否保留当前进度以便稍后重试？',
                    '保留进度',
                    '清空临时文件'
                );
                if (!canResume) {
                    const cleaning = await updater.ui.showLoading('正在清空', '正在清空临时文件...');
                    try {
                        await updater.cleanup();
                    } finally {
                        cleaning.close();
                    }
                }
            }

            await updater.ui.showLogReport(updateLogger.format(), logPath);
        }
    },

    // 存档日志文件到临时下载目录，并弹出可复制日志（供发群排查）
    async archiveAndShowLog(updater, summary) {
        updateLogger.error('更新', summary);
        const logPath = await updateLogger.writeToFile(updater.tempDir);
        await updater.ui.showLogReport(updateLogger.format(), logPath);
    },

    // 处理 update() 返回结果的共同部分（cancelled / retryLater / 部分完成）。
    // upToDate / needsUpdate 已由 showUI 单独处理。
    async handleUpdateResult(updater, result) {
        if (result.cancelled) {
            game.print('[更新] 已取消，进度已保存');
            return false;
        }

        if (result.retryLater) {
            let msg = '已保留下载进度，下次可继续';
            await updater.ui.alert('进度已保存', msg);
            // 下载失败（如 code.zip 失败）：存档日志并弹可复制日志
            await this.archiveAndShowLog(updater, `下载失败：${result.failed?.length || 0} 个文件未完成，进度已保存`);
            return false;
        }

        if (result.success && result.partial) {
            game.print(`[更新] 部分完成: ${result.message}`);
            // 部分文件下载失败（已忽略并应用）：同样存档日志供排查
            await this.archiveAndShowLog(updater, `部分完成：${result.stats?.failed || 0} 个文件下载失败`);
        }
        return true;
    },

    async manageTokens() {
        const updater = new ExtensionUpdater();
        await updater.manageTokens();
    },

    async manageRollback() {
        const updater = new ExtensionUpdater();
        await updater.manageRollback();
    },

    token: {
        set: (platform, token) => new TokenManager().set(platform, token),
        get: (platform) => new TokenManager().get(platform),
        clear: (platform) => new TokenManager().clear(platform),
        has: (platform) => new TokenManager().has(platform)
    },

    getEnvironment() {
        return {
            type: Environment.getEnvironmentType(),
            details: Environment
        };
    }
};

