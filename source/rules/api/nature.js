// 崩铁杀规则 API：nature 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES, NATURE_CONFIG } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const natureApi = {

    getNature(damage, player) {
        if (player)
            return (
                NATURES.find(
                    (nature) => player.countMark(MARKS.nature(nature)) > 0,
                ) ?? null
            );
        if (damage?._btsNature) return damage._btsNature;
        if (damage?.card?.storage?._btsNature)
            return damage.card.storage._btsNature;
        return (
            NATURES.find((nature) => damage?.reason?.includes(nature)) ?? null
        );
    },

    async addNature(player, nature, repeated = false) {
        if (!NATURES.includes(nature))
            throw new Error(`未知崩铁元素：${nature}`);
        const previous = this.getNature(null, player);
        if (previous) {
            this.removeNature(player);
            if (previous === nature) {
                await this.addAbnormal(player, NATURE_CONFIG[nature].stackAbnormal);
                return 'NatureXYZ';
            }
            await player.recover('nosource'); // 源 L331：RecoverStruct(nil) 无来源（原误作自源，G-01）
        }
        addMarkWithLifecycle(player, MARKS.nature(nature));
        // 原生 addMark 没有旧元素和重复附加信息。只在外层附加成功后派发，等监听全部结算再返回。
        if (!repeated)
            await this.emit('bts_nature_added', { player, nature, previous });
        return null;
    },

    removeNature(player, nature) {
        if (nature) {
            const mark = MARKS.nature(nature);
            removeMarkWithLifecycle(player, mark, player.countMark(mark));
            return;
        }
        for (const element of NATURES) {
            const mark = MARKS.nature(element);
            removeMarkWithLifecycle(player, mark, player.countMark(mark));
        }
    },


    /** 元素/属性相关角色判定（源 NaturePlayer StarRail-ai.lua L3706-3728）：用于摇风/舔舐等 AI 选目标。
     *  各角色技能用顶层标签 bts_nature_player 声明条件（true=恒真；{angry:N} 怒气≥N；
     *  {mark:'key', above:N} 标记层数>N），规则层不写死技能名单。 */
    naturePlayer(player) {
        if (!player || typeof player.getSkills !== 'function') return false;
        if (this.getBless(player, 'cifu')) return true;
        for (const rule of readSkillSnapshot(player).flags.natureRules) {
            if (rule === true || rule?.always) return true;
            if (
                typeof rule?.angry === 'number' &&
                this.getAngry(player, rule.angry)
            )
                return true;
            if (
                rule?.mark &&
                player.countMark(rule.mark) > (rule.above ?? 0)
            )
                return true;
        }
        return false;
    }
};
