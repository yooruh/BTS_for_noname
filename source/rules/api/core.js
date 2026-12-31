// 崩铁杀规则 API：core 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const coreApi = {

    /**
     * 派发崩铁杀自定义事件（技能效果自注册的基建）：以 content='emptyEvent' 的子事件裸名派发，
     * 技能侧以 `trigger: { player/global: '<事件名>' }` 监听；事件名须经 rules/index.js
     * installCustomEventHooks 登记 lib.hookmap，否则被引擎门禁吞掉。
     * 时序：不 await → 监听者下一泵点执行；需监听者先于后续代码完成时 await（无死锁）。
     * @param {string} name 事件名（bts_ 前缀）
     * @param {object} fields 事件字段（如 { player, pet, repeated }）
     * @returns {object} 事件本体（可 await；forceDie/includeOut 保证死者/离场者照发）
     */
    emit(name, fields = {}) {
        const next = game.createEvent(name, false, get.event());
        Object.assign(next, fields);
        next.forceDie = true;
        next.includeOut = true;
        next.setContent('emptyEvent');
        return next;
    },


    /**
     * 全场结算遍历顺序（定夺统一）：从当前回合角色（_status.currentPhase）起按座次展开
     *（对齐源 getAllPlayers() 与引擎 sortBySeat 惯例）；全体/多名角色的依次结算一律经此排序。
     * @param {Player[]} list 待排序玩家集合（不修改原数组）
     * @returns {Player[]} 从当前回合角色起按座次展开的新数组
     */
    seatOrder(list) {
        return Array.from(list).sortBySeat(_status.currentPhase);
    },


    /**
     * 额外回合工具集。无名杀回合 = name==='phase' 的 GameEvent，排在父事件（通常 phaseLoop）的 .next：
     * 正常回合由 event.player.phase() 生成（无 .skill）；额外回合由 insertPhase() 生成（必带 .skill）。
     * 故 .skill 是额外回合的判别标记；本工具集据此判「是否额外回合 / 谁发动 / 队列剩几个」。
     */

    /** 
     * 额外回合：插入 count 个额外回合（turnName 建议填技能名 event.name）；count<=0 不入队。
     * @param player 执行额外回合的玩家
     * @param turnName 额外回合的名字
     * @param count 插入数量，默认 1
     */
    extraTurn(player, turnName, count = 1) {
        if (count <= 0) return;
        for (let i = 0; i < count; i++) player.insertPhase(turnName);
    },

    /** 
     * 额外阶段：传入 trigger 时在其所在回合内插入阶段，否则插入新回合后执行。
     * @param player 执行额外阶段的玩家
     * @param phases 阶段名或阶段名数组
     * @param trigger 调用处的时机对象；传入 → 拼入其回合的 phaseList
     * @param turnName 阶段/回合的名字，建议填技能名 event.name
     */
    extraPhase(player, phases, trigger, turnName) {
        phases = Array.isArray(phases) ? phases : [phases];
        turnName = turnName ? turnName : _status.event.name

        if (trigger) { // 回合内：拼入当前回合的 phaseList
            phases.reverse();
            for (const ph of phases) {
                trigger.phaseList.splice(trigger.num, 0, turnName ? `${ph}|${turnName}` : ph);
            }

            return;
        }
        const phaseName = turnName ? turnName :
            phases.length > 1 ? undefined : phases[0];

        const ph = player.insertPhase(phaseName);
        ph._noTurnOver = true;
        ph.phaseList = [].addArray(phases);
        return ph;
    },


    // 合颂/恩赐/再现等技能的额外回合判断均走本家族方法（判别统一基于「额外回合 = phase 事件带 .skill」）。
    /** 当前回合是否是额外回合 */
    isExtraTurn() {
        const phaseEvent = _status.event?.getParent("phase");
        return !!phaseEvent?.skill;
    },


    /**
     * 指定角色是否处在其自身的额外回合内（源 @extra_turn 语义）：较 isExtraTurn() 多核对归属者；
     * 供合颂等「伤害来源是否处于额外回合」判定使用。
     */
    inExtraTurn(player) {
        const phaseEvent = _status.event?.getParent("phase");
        return Boolean(
            player && phaseEvent?.skill && phaseEvent.player === player,
        );
    },


    /** 当前额外回合由哪个技能发动；正常回合返回 undefined */
    getExtraSkill() {
        const phaseEvent = _status.event?.getParent("phase");
        return phaseEvent?.skill;
    },


    /** 单个回合事件是否命中筛选（player / 额外属性 / 来源技能） */
    phaseMatches(phase, { player, extra, skill } = {}) {
        if (!phase || phase.name !== "phase") return false;
        if (player && phase.player !== player) return false;
        if (extra === true && !phase.skill) return false;
        if (extra === false && phase.skill) return false;
        if (skill && phase.skill !== skill) return false;
        return true;
    },


    /**
     * 统计从当前回合起的排队回合数（默认含当前；「只剩之后几个」用 includeCurrent: false）。
     * 当前回合单独判一次（不在自己的 .next 里），其余向上遍历各祖先事件的 .next 队列。
     * @param {object}  [opts]
     * @param {object}  [opts.player=null]      只统计该玩家的回合；不传为所有人
     * @param {boolean} [opts.extra]            true=只算额外回合；false=只算正常回合；不传=都算
     * @param {string}  [opts.skill]            只统计由指定技能发动的额外回合
     * @param {boolean} [opts.includeCurrent=true] 是否把当前回合也算进去
     */
    countPendingPhases({ player = null, extra, skill, includeCurrent = true } = {}) {
        let n = 0;
        const cur = _status.event?.getParent("phase");
        if (includeCurrent && this.phaseMatches(cur, { player, extra, skill })) {
            n++;
        }
        let evt = cur;
        while (evt) {
            for (const queued of evt.next || []) {
                if (this.phaseMatches(queued, { player, extra, skill })) {
                    n++;
                }
            }
            evt = evt.parent;
        }
        return n;
    },

    // 阶段队列事件下沉（白厄·燔世/真珠共用）：在最近阶段事件的队列中插入自定义事件。
    phaseQueueHost() {
        const current = _status.event;
        const phase = current?.getParent?.('phase');
        if (phase?.parent?.next) return phase.parent;
        return current?.parent?.next ? current.parent : null;
    },

    queuePhaseEvent(player, name, content, fields = {}) {
        const host = this.phaseQueueHost();
        if (!host) return null;
        const next = game.createEvent(name, false, host);
        Object.assign(next, fields);
        next.player = player;
        next.forceDie = true;
        next.includeOut = true;
        next.setContent(content);
        return next;
    },


    // 保留 chooseToDiscard 事件（包括只有一张候选时）。数量与手牌上限由技能决定。
    chooseHandDiscard(player, reason, count = 1) {
        const prompt = reason + '：弃置' + get.cnNumber(count) + '张手牌';
        return player.chooseToDiscard(prompt, 'h', count === 1 ? 1 : [count, count], true);
    },

    // 发动条件和选择器都要使用持牌人的牌名及禁弃规则。
    canDiscardSha(card, player) {
        return get.name(card, player) === 'sha' && lib.filter.cardDiscardable(card, player);
    },

    // 存活角色数（掠袭「全场仅剩2人」退出判据，定夺恢复源版条件；源 getAllPlayers(true) 口径）。
    alivePlayerCount() {
        return game.players.filter((p) => p.isAlive()).length;
    },


    /**
     * 强制弃置一张手牌：可用手牌唯一时直接弃置，不向玩家呈现只有一个选项的选牌窗；
     * 多张时仍由该角色自行选择（forced 弃牌）。
     * @param {object} player 弃牌者
     * @param {string} prompt 多张候选时的提示语
     */
    async forceDiscardOne(player, prompt) {
        const cards = player.getCards('h', (card) =>
            lib.filter.cardDiscardable(card, player),
        );
        if (!cards.length) return;
        if (cards.length === 1) {
            await player.discard(cards);
            return;
        }
        await player.chooseToDiscard(prompt, 'h', 1, true);
    },


    /**
     * 结束出牌阶段（源 Global_PlayPhaseTerminated）。phaseUse 运行中 player.skip('phaseUse') 无效
     *（checkSkipped 只在阶段事件创建前查 skipList，且残留标记会误跳下一回合）；正确做法是给当前
     * 运行中的 phaseUse 事件设 skipped=true（content.js 的 `!event.skipped` 判断）。
     * 查找：① 扫 eventManager.eventStack 找未完成 phaseUse（权威、不依赖 parent 链——getParent
     * 找不到时返回 {}，`if (evt)` 恒真）；② 兜底 getParent('phaseUse', true)。
     * 失败不设残留标记；仅用于出牌中/出牌后的技能结算（准备阶段等提前跳出不适用）。
     */
    endPlayPhase(player) {
        const stack = _status.eventManager?.eventStack;
        if (Array.isArray(stack)) {
            for (let i = stack.length - 1; i >= 0; i--) {
                const evt = stack[i];
                if (evt && evt.name === 'phaseUse' && !evt.finished) {
                    evt.skipped = true;
                    return true;
                }
            }
        }
        const evt = _status.event?.getParent?.('phaseUse', true);
        if (evt && evt.name === 'phaseUse') {
            evt.skipped = true;
            return true;
        }
        return false;
    }
};
