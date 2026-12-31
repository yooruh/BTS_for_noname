// 崩铁杀规则 API：funny 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, _status } from '../../../../../noname.js';
import { addMarkWithLifecycle, readSkillSnapshot } from './_shared.js';

// 行动调度器需要等待监听结束。独立追补沿用 afterFunnyAct 的同步、无返回值接口。
function emitFunnyActAfter(api, player) {
    addMarkWithLifecycle(player, 'bts_mk_funnypoint', 1);
    return api.emit('bts_funny_act_after', { player });
}

async function runFunnyTurn(api, player, funny, num, initiator) {
    const storage = player.storage;
    const hadFlag = Object.hasOwn(storage, 'bts_funny_time');
    const previous = storage.bts_funny_time;
    storage.bts_funny_time = true;
    try {
        await api.funnyAct(player, funny, null, initiator);
        if (num === 'max_changyao' && player.isIn() && api.funnyNumber(player, 0.0116)) {
            // 首次行动已结束。只为有欢愉技能的角色标出追加段，离场时按实际返回次数收尾。
            const announce = api.funnyPlayer(player);
            let extra = 0;
            if (announce) game.log(player, '开始追加欢愉行动');
            try {
                for (; extra < 9 && player.isIn(); extra++)
                    await api.funnyAct(player, funny, null, initiator);
            } finally {
                if (announce) game.log(player, `的欢愉连发结束，追加结算了${extra}次`);
            }
        }
    } finally {
        if (hadFlag) storage.bts_funny_time = previous;
        else delete storage.bts_funny_time;
    }
}

export const funnyApi = {

    // 【阿哈！】发动代价（源 max_ahaVS V2.5：n = 4 或 8）。星启且本局尚未用过
    // 「首发优惠」时为 4，否则 8。storage 布尔 `bts_aha_discount_used` 记录是否已用。
    ahaCost(player) {
        return lib.bts.api.god(player) && !player.storage.bts_aha_discount_used
            ? 4
            : 8;
    },


    // ── 欢愉子系统（源 L11072-11205）────────────────────────────────────
    // 欢愉行动（FunnyAct）：按技能 bts_funny 注册表泛化派发；欢愉时刻令全场各执行一次；
    // 笑点（bts_mk_funnypoint）与欢愉祝福（bts_bless_funny）决定层数/概率。

    /** 是否拥有欢愉行动（源 FunnyPlayer L11072-11074）——技能自注册口径：凡带 bts_funny_skill
     * 标签的技能持有者即为「欢愉角色」。现役：抛注（砂金·熙郎）/连线（火花）/补缀（真珠）/
     * 爆射·狼尊（银狼LV999）/千光（爻光）【阿哈！】——新增技能打上该标签即自动纳入，
     * 勿再回改本函数。 */
    funnyPlayer(player) {
        if (!player || typeof player.getSkills !== 'function') return false;
        return readSkillSnapshot(player).flags.funnySkill;
    },


    /** 欢愉概率判定（源 FunnyNumber L11199-11205）：随机 1..100 ≤ num + 欢愉祝福层数×10 */
    funnyNumber(player, num) {
        const roll = Math.floor(Math.random() * 100) + 1;
        return roll <= num + this.getBless(player, 'funny', -1) * 10;
    },


    /** 忙盒（源 manghe L11356-11372）：随机 1..3 → 摸2 / +3 笑点 / 对伤过你的角色各失去1点体力 */
    async manghe(player, tim = 1) {
        for (let i = 0; i < tim; i++) {
            const n = Math.floor(Math.random() * 3) + 1;
            if (n === 1) {
                await player.draw(player, 2);
            } else if (n === 2) {
                addMarkWithLifecycle(player, 'bts_mk_funnypoint', 3);
            } else {
                const ids = new Set(
                    player
                        .getAllHistory('damage')
                        .map((e) => e.source?.playerid)
                        .filter(Boolean),
                );
                for (const p of this.seatOrder(
                    game.filterPlayer((p) => ids.has(p.playerid)),
                ))
                    await p.loseHp();
            }
        }
    },


    /** 欢愉行动后置（源 AfterFunnyAct L11137-11192）：+1 笑点并广播 bts_funny_act_after；
     * 花手弃牌等效果由各技能监听该事件结算。 */
    afterFunnyAct(player) {
        emitFunnyActAfter(this, player);
    },


    /** 欢愉时刻（源 FunnyTime）：全场各执行一次欢愉行动。
     * @param {number|null} funny 传 -1/空=按笑点换算；其余按 funny/10
     * @param {*} num 'max_changyao' 时调用 funnyNumber(player, 0.0116)，命中后追加 9 次
     * @param {string} [initiator] 发起技能 id（透传给 funnyAct 做日志去重） */
    async funnyTime(room, funny, num, initiator) {
        // 洗牌可由行动中的摸牌触发。嵌套请求须立即返回，不能等待仍在等本次摸牌的外层。
        // D-036 按到达顺序追加，保留已执行项计入三轮上限（含首轮）。
        const request = { funny: funny == null || funny === -1 ? -1 : funny / 10, num, initiator };
        if (_status.bts_funny_time_busy) {
            const queue = _status.bts_funny_time_pending;
            if (queue.length < 3) queue.push(request);
            else console.warn('[崩铁杀] 欢愉时刻嵌套补发超限，丢弃请求', initiator);
            return;
        }
        const queue = [request];
        _status.bts_funny_time_busy = true;
        _status.bts_funny_time_pending = queue;
        try {
            for (const current of queue) {
                for (const p of this.seatOrder(game.filterPlayer((p) => p.isAlive()))) {
                    // 前一位的行动可能导致后续参与者死亡或离场。
                    if (p.isIn()) await runFunnyTurn(this, p, current.funny, current.num, current.initiator);
                }
            }
        } finally {
            _status.bts_funny_time_pending = false;
            _status.bts_funny_time_busy = false;
        }
    },


    /**
     * 欢愉行动（源 FunnyAct L11079-11136）：funny 为层数/类型，target 为行动对象（默认自身）。
     * 各技能声明 `bts_funny: { order, act(ctx), late? }`，按 order 泛化执行：
     * act 阶段 → 欢愉祝福步（funnytime）→ late 阶段（爆射）→ 收束（afterFunnyAct 广播）。
     * ctx = { player, target, funny, funnytime, after, done, aborted }；act 可改写 ctx.funny/after。
     * 日志：行动技能 ≠ initiator（发起技能由引擎自动记）时补 logSkill，保证日志/音频归因完整。
     * @param {object} player 执行欢愉行动的角色
     * @param {number|null} funny 层数/类型（null=自发行动）
     * @param {object} [target] 行动对象（默认 player 自身）
     * @param {string} [initiator] 发起技能 id（重复日志豁免；缺省=全部执行者记日志）
     * @returns {boolean} done（ctx.done；任一步 aborted 时为 false）
     */
    async funnyAct(player, funny, target, initiator) {
        if (target == null) target = player;
        const snapshot = readSkillSnapshot(player);
        const { funnyPointMult, funnyValueBonus } = snapshot.flags;
        const hasShengge =
            player.countMark('bts_mk_huanju_shengge-clear') > 0;
        let funnytime = false;
        if (funny != null) {
            funnytime = true;
            if (funny === -1) {
                // 欢愉时刻：消耗全部笑点换算层数；抛注已发动时把热意一并替换为欢愉（抛注的后续效果）
                // 源 L1255-1256：银狼LV999 处于欢愉升格且拥有狼尊（bts_funny_point_mult:5）时，笑点按 ×5 计
                let points = player.countMark('bts_mk_funnypoint');
                if (hasShengge && funnyPointMult > 1)
                    points *= funnyPointMult;
                funny = Math.ceil(points / 10);
                if (player.getStorage('bts_mk_paozhu_funny_used', false)) {
                    player.setStorage('bts_mk_paozhu_funny_used', false, true);
                    funny += this.getBless(player, 'reyi', -1);
                    await this.removeBless(player, 'reyi', -1);
                }
                player.setMark('bts_mk_funnypoint', 0);
            }
        }
        // 源 L1266-1269：银狼LV999·假局——拥有欢愉升格时，欢愉行动执行数值+1
        //（bts_funny_value_bonus:1 声明；自发行动 funny 为 null 时按 1 计；funnytime 已在上面定格，此处不回写）。
        if (hasShengge && funnyValueBonus) {
            if (funny == null) funny = 1;
            funny += funnyValueBonus;
        }
        const ctx = {
            player,
            target,
            funny,
            funnytime,
            after: true,
            done: false,
            aborted: false,
        };
        // 收集已注册的欢愉行动（须已挂载且未被封锁——快照技能已滤 skillBlocker）。
        const skills = snapshot.skills;
        const handlers = skills
            .filter(
                (skill) =>
                    typeof lib.skill[skill]?.bts_funny?.act === 'function',
            )
            .map((skill) => ({ ...lib.skill[skill].bts_funny, skill }))
            .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
        const run = async (handler) => {
            // 非发起技能的行动补日志（含音频/动画）；发起技能由引擎自动日志，避免重复。
            if (handler.skill !== initiator && !lib.skill[handler.skill]?.silent)
                player.logSkill(handler.skill);
            await handler.act(ctx);
            return !ctx.aborted;
        };
        for (const handler of handlers)
            if (!handler.late && !(await run(handler))) return false;
        if (ctx.funnytime && this.funnyPlayer(player))
            await this.addBless(player, 'funny', ctx.funny);
        for (const handler of handlers)
            if (handler.late && !(await run(handler))) return false;
        if (ctx.after && this.funnyPlayer(player)) await emitFunnyActAfter(this, player);
        return ctx.done;
    },


    /** 视为使用【欢愉万相】（阿哈·原创）：万相为 bts_cd 包衍生物牌（效果见 lib.card 定义）。 */
    async useHuanjuWanxiang(player) {
        await player.useCard(
            { name: 'bts_cd_huanju_wanxiang', isCard: false },
            [],
        );
    },


    // ── 欢愉 AI 辅助（源 animal.lua L11075-11078 / StarRail-ai.lua L3706 NaturePlayer）──

    /** 伤害牌判定（源 DamageCardForFun L11075-11078）：万箭/南蛮/决斗/杀 */
    damageCardForFun(card) {
        return ['wanjian', 'nanman', 'juedou', 'sha'].includes(card?.name);
    }
};
