// 崩铁杀规则 API：marks 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const marksApi = {

    getMark(player, mark, amount, maxskill = false) {
        const value = player.countMark(mark);
        return amount == null
            ? value
            : (maxskill && player.countMark(MARKS.EXTRA_MAX) > 0) ||
            value >= amount;
    },

    addMark(player, mark, amount = 1, log = undefined) {
        addMarkWithLifecycle(player, mark, amount, log);
        return amount;
    },

    removeMark(player, mark, amount = 1, from, maxskill = false, log = undefined) {
        if (maxskill && player.countMark(MARKS.EXTRA_MAX) > 0)
            removeMarkWithLifecycle(player, MARKS.EXTRA_MAX, 1, log);
        else removeMarkWithLifecycle(player, mark, amount, log);
        return amount;
    },


    // 星启（源 God = isLord() or @bless_god）：主公以 isZhu 判断（身份模式）且受 bts_god_condition 门控
    //（isLordGodEnabled，见 markRegistry.js）；技能星启（bless_god 层数）不受门控。
    god(player) {
        // 防御非 Player 对象传入（如技能按钮评估期）。
        if (!player || typeof player.countMark !== 'function') return false;
        return (
            (player.isZhu === true && isLordGodEnabled()) ||
            player.countMark(MARKS.bless('god')) > 0
        );
    },


    // 统一标记来源同步（规则见 markRegistry.js SOURCE_TRACKABLE_MARKS：来源并集、耗尽归空；
    // 其它标记启用来源只需注册并传 trackSource）。保留 godSync 命名供 content.js 钩子调用。
    godSync(player) {
        syncMarkSources(player);
    },


    /** 全局封锁判定（A18 声明式）：任一存活角色持有带 bts_global_suppress 标签的标记时，
     *  指定类别（bless/shield/buff）全场失效。规则层不读取具体角色技能或 util。 */
    isGloballySuppressed(kind) {
        const players = game.players || [];
        for (const markKey of getSuppressMarkKeys()) {
            const tags = lib.skill[markKey]?.bts_global_suppress;
            if (!Array.isArray(tags) || !tags.includes(kind)) continue;
            if (
                players.some(
                    (player) =>
                        player?.isAlive?.() && player.countMark(markKey) > 0,
                )
            )
                return true;
        }
        return false;
    },


    /** 是否持有带指定顶层标签的技能（读 readSkillSnapshot 缓存的技能列表）。 */
    hasSkillTag(player, tag) {
        if (!player || typeof player.getSkills !== 'function') return false;
        return readSkillSnapshot(player).skills.some(
            (skill) => lib.skill[skill]?.[tag] === true,
        );
    },


    getCurse(player, amount) {
        const value = player.countMark(MARKS.CURSE);
        return amount == null ? value : value >= amount;
    },

    addCurse(player, amount = 1) {
        addMarkWithLifecycle(player, MARKS.CURSE, amount);
        return amount;
    },

    removeCurse(player, amount = 1) {
        const removed = Math.min(amount, player.countMark(MARKS.CURSE));
        removeMarkWithLifecycle(player, MARKS.CURSE, removed);
        return removed;
    }
};
