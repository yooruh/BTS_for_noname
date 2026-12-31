// 崩铁杀规则 API：combat 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const combatApi = {

    // 常用口径直接传参：额外回合总数 = { extra: true }；「当前结束后还剩几次」再加 includeCurrent: false；
    // 正常回合 = { extra: false }。

    // 只替换 useCard 的虚拟牌。额外效果、祝福消耗和归还时机由触发方负责。
    convertToDuel(trigger, player, reason) {
        const card = trigger.card;
        const duel = get.autoViewAs(
            { name: 'juedou', suit: card.suit, number: card.number },
            trigger.cards,
        );
        duel.storage = { ...(card.storage || {}) };
        trigger.card = duel;
        game.log(player, '触发了' + reason + (card.name === 'sha' ? '，此【杀】视为【决斗】' : ''));
    },

    getAngry(player, amount, maxskill = true) {
        const value = player.countMark(MARKS.ANGRY);
        return amount == null
            ? value
            : (maxskill && player.countMark(MARKS.EXTRA_MAX) > 0) ||
            value >= amount;
    },

    // ── 怒气获取门控（定夺）：仅拥有「以怒气发动的终结技」的角色获得怒气 ——
    //  ① 无任何 bts_ultimate 技能 → 不获得（怒气无用，免 UI/日志噪声）；
    //  ② 资源型终结技（燔世/残梦/凿荒/誓约/亡哮/无启等）标 bts_ultimate_angry: false → 不获得。
    hasAngryUltimate(player) {
        return readSkillSnapshot(player).flags.angryUltimate;
    },

    addAngry(player, amount = 1, from = player) {
        if (!this.hasAngryUltimate(player)) return 0;
        addMarkWithLifecycle(player, MARKS.ANGRY, amount);
        // 他人令你获得怒气 → 广播 bts_resource_add（身炬/寸强等监听结算；按定夺补源描述含此法）。
        this.emit('bts_resource_add', {
            player,
            from,
            kind: 'angry',
            markName: MARKS.ANGRY,
            num: amount,
        });
        return amount;
    },

    loseAngry(player, amount = 1) {
        if (player.countMark(MARKS.EXTRA_MAX) > 0)
            removeMarkWithLifecycle(player, MARKS.EXTRA_MAX, 1);
        else removeMarkWithLifecycle(player, MARKS.ANGRY, amount);
        return amount;
    },


    // 「不可被其他角色指定为目标」状态（A18 标签声明）：持有带 `bts_untargetable` 顶层标签
    // 的技能（如潜行标记技能）即不可被指定；规则层不写死角色技能或标记键名。
    untargetable(target) {
        if (!target || typeof target.getSkills !== 'function') return false;
        return readSkillSnapshot(target).flags.untargetable;
    },

    /** 来源角色 player 能否指定 target：自身永远可以，其余由 untargetable 判定。 */
    targetable(player, target) {
        return player === target || !this.untargetable(target);
    },

    /** 包装目标过滤函数，叠加 targetable 守卫（供 filterTarget 与 AI 复用）；幂等。 */
    filterTarget(base) {
        const api = this;
        const baseFilter =
            typeof base === 'function' ? base : () => base !== false;
        const guarded = function (card, player, target) {
            return (
                api.targetable(player, target) &&
                baseFilter.apply(this, arguments)
            );
        };
        guarded.__btsTargetGuarded = true;
        return guarded;
    },


    // 伤害 reason 后缀为崩铁杀特有，统一命名空间 _bts_reason_<tag>
    //（_common/_fatal/_critical/_through/_nature），避免与本体/其他扩展 reason 经 includes 误撞（定夺 #2）。
    // API 收短标签（'_fatal' 等）并在内部映射；元素名后缀（_frost 等）属技能基名，不在此列。
    markDamage(damage, suffix) {
        if (!damage) return damage;
        const tag = `_bts_reason_${suffix.replace(/^_/, '')}`;
        if (
            damage.reason?.includes('_bts_reason_common') ||
            damage.reason?.includes(tag)
        )
            return damage;
        damage.reason = `${damage.reason || 'bts'}${tag}`;
        return damage;
    },

    setDamageNature(damage, nature) {
        if (!NATURES.includes(nature))
            throw new Error(`未知崩铁元素：${nature}`);
        damage._btsNature = nature;
        if (damage.card) {
            damage.card.storage ??= {};
            damage.card.storage._btsNature = nature;
        }
        return damage;
    },

    isSpecialDamage(damage, suffix) {
        // 空 reason（本体/其他扩展伤害）不提前排除（源 getReason 语义；无后缀自然判 false）；
        // 仅显式 _bts_reason_common 豁免（定夺）。
        if (!damage || damage.reason?.includes('_bts_reason_common'))
            return false;
        if (suffix === '_allspecial')
            return [
                '_bts_reason_fatal',
                '_bts_reason_critical',
                '_bts_reason_through',
            ].some((key) => damage.reason?.includes(key));
        return Boolean(
            damage.reason?.includes(`_bts_reason_${suffix.replace(/^_/, '')}`),
        );
    },


    // 伤害原因串是否终结技伤害（源 AddNew(damage,"max_")）：以 bts_ultimate 标签判定——从尾往前逐段
    // 剥 "_后缀"，命中 lib.skill[id]?.bts_ultimate 即真（兼容 markDamage 追加的多级后缀）。
    isUltimateReason(reason) {
        if (typeof reason !== 'string' || !reason) return false;
        let base = reason;
        while (base.includes('_')) {
            if (lib.skill[base]?.bts_ultimate === true) return true;
            base = base.slice(0, base.lastIndexOf('_'));
        }
        return false;
    },


    // 最近一次对 player 造成伤害的来源（源 LastDamagedLink 单槽语义：只记最近伤害者）。
    // 取 damage 历史末尾有来源的事件；末端无来源事件不掩盖更早来源。
    lastDamageSource(player) {
        const events =
            typeof player?.getAllHistory === 'function'
                ? player.getAllHistory('damage')
                : [];
        for (let i = events.length - 1; i >= 0; i--) {
            if (events[i]?.source) return events[i].source;
        }
        return undefined;
    },


    // 本次体力净变化量：正=恢复、负=丢失（changeHp/recover 的 num 即净变化；damage/loseHp 的 num 与
    // loseMaxHp 的 loseHp 为正失量取负；符号对齐叁岛 hupan.js）。事件名取基名（event.name），
    // 后缀在 triggername——勿写 'damageEnd'/'loseHpEnd'。
    getChangedHp(event) {
        if (!event) return 0;
        const name = event.name;
        if (name === 'changeHp' || name === 'recover')
            return event.num || 0;
        if (name === 'damage' || name === 'loseHp')
            return -(event.num || 0);
        if (name === 'loseMaxHp') return -(event.loseHp || 0);
        return 0;
    },


    // 本次丢失的体力量（绝对值），由 getChangedHp 派生：净变化为负则取正、否则 0。
    getLostHp(event) {
        return -Math.min(0, this.getChangedHp(event));
    },


    // ── 无名杀特化：移除体力上限保底 1 ─────────────────────────────────────
    // 引擎 loseMaxHp 在 maxHp≤0 时直接令玩家死亡（content.js），源 sgs 允许扣至低值；
    // 故所有「移除体力上限」统一保底：最多扣到 1 点（按调用时刻 maxHp 计算；同刻连扣由调用方顺序化）。
    maxHpDeductable(player, amount) {
        return Math.min(
            Math.max(amount, 0),
            Math.max(0, player.maxHp - 1),
        );
    },

    // 保底扣除：返回 loseMaxHp 事件（可 await）；无点可扣时返回 null。
    loseMaxHpGuarded(player, amount) {
        const dec = this.maxHpDeductable(player, amount);
        return dec > 0 ? player.loseMaxHp(dec) : null;
    },

    async gainMaxHp(player, amount = 1) {
        if (amount >= 0) await player.gainMaxHp(amount);
        else await this.loseMaxHpGuarded(player, -amount);
        return amount;
    },

    changeHero(player, to, { from, maxHp = null } = {}) {
        if (!player || !lib.character[to])
            throw new Error(`无法变形：未找到目标武将 ${to}`);
        from ??= player.name1 || player.name;
        if (!lib.character[from])
            throw new Error(`无法变形：未找到当前武将 ${from}`);
        // 换将（源 ChangeHero L125-149）：保留「额外上限」(当前 maxHp − 本将默认上限) 沿续；
        // hp = min(新上限, 旧hp)。忆灵召唤/消失不走本方法（见 changePetForm）。
        // reinit 第三参 [hp,maxHp] 可显式设体力与上限（null 只调上限、不动体力）。
        const oldHp = player.hp;
        const fromDef = get.infoMaxHp(lib.character[from][2]);
        const toDef = get.infoMaxHp(lib.character[to][2]);
        const newMaxHp = toDef + (player.maxHp - fromDef);
        if (Array.isArray(maxHp)) {
            // 显式 [hp, maxHp]：原样透传
            player.reinit(from, to, maxHp);
        } else if (maxHp != null) {
            // 数字 = 指定目标上限；hp 取原体力与上限较小者（源 Math.min）
            player.reinit(from, to, [Math.min(maxHp, oldHp), maxHp]);
        } else {
            player.reinit(from, to, [Math.min(newMaxHp, oldHp), newMaxHp]);
        }
        game.log(`#b【${lib.translate[from] || from}】`, '变为了', `#b【${lib.translate[to] || to}】`);
        return player;
    }
};
