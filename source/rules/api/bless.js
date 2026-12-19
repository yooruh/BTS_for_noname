// 崩铁杀规则 API：bless 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const blessApi = {

    getBless(player, name, amount) {
        // 残梦结算期间所有祝福无效（源 GetBless 返回 false/0；标记带 bts_global_suppress 声明）。
        if (this.isGloballySuppressed('bless'))
            return amount === -1 ? 0 : false;
        const mark = markName(name, 'bless');
        let value = player.countMark(mark);
        // 声明式祝福视图（如绯英·韶华 bts_bless_view）：叠加其它祝福层数并设下限。
        for (const view of readSkillSnapshot(player).flags.blessViews) {
            const rule = view?.[name];
            if (!rule) continue;
            if (typeof rule.add === 'string')
                value += player.countMark(markName(rule.add, 'bless'));
            if (typeof rule.min === 'number')
                value = Math.max(value, rule.min);
        }
        return amount == null
            ? value > 0
            : amount === -1
                ? value
                : value >= amount;
    },

    blessCount(player) {
        return allMarks(player, 'bts_bless_').length;
    },

    // 雨过天晴「快门」（源 st_qingkong 快照）：任一存活角色持有即全场生效（残梦期间 getBless 恒 false）；
    // 体力上限祝福的翻倍与首入补差/末出补收均以此为准。
    yuguotianqingActive() {
        return game.hasPlayer(
            (target) =>
                target.isAlive() && this.getBless(target, 'yuguotianqing'),
        );
    },

    async addBless(player, name, amount = 1, from = player) {
        const mark = markName(name, 'bless');
        // 快照须在标记变更前取（源 AddBless：先算 st_qingkong 再 addPlayerMark）
        const qingkong = this.yuguotianqingActive();
        addMarkWithLifecycle(player, mark, amount);
        // 他人令你附加祝福 → 广播 bts_resource_add，由身炬等技能监听结算（源身炬描述含此法）。
        this.emit('bts_resource_add', {
            player,
            from,
            kind: 'bless',
            markName: mark,
            num: amount,
        });
        if (mark === MARKS.bless('maxhp')) {
            // 源 AddBless L427-430：全场存在雨过天晴 → 翻倍
            await this.gainMaxHp(player, amount * (qingkong ? 2 : 1));
        }
        if (mark === MARKS.bless('yuguotianqing')) {
            // 源 AddBless L431-437：全场首个雨过天晴入场 → 为持有体力上限祝福者补足翻倍差额
            if (
                !qingkong &&
                this.getBless(player, 'yuguotianqing', -1) === amount
            ) {
                for (const holder of this.seatOrder(
                    game.filterPlayer(
                        (target) =>
                            target.isAlive() &&
                            this.getBless(target, 'maxhp'),
                    ),
                )) {
                    await this.gainMaxHp(
                        holder,
                        this.getBless(holder, 'maxhp', -1),
                    );
                }
            }
        }
        if (mark === MARKS.bless('reyi')) {
            // 源 L436-438：热意祝福加层同时附赠等量笑点（欢愉子系统）。
            addMarkWithLifecycle(player, 'bts_mk_funnypoint', amount);
        }
        return amount;
    },

    async removeBless(player, name, amount = 1, from = player) {
        if (name === 'allbless') {
            // 源 allbless（L534-546）：先移除 maxhp（自持雨过天晴+上限祝福时须先取 ×2 快照，再顺序
            // 移除其余；不可并发——翻倍快照依赖前项已移除的次序）。
            let maxhpCleared = false;
            if (
                player.countMark(MARKS.bless('yuguotianqing')) > 0 &&
                player.countMark(MARKS.bless('maxhp')) > 0
            ) {
                await this.removeBless(
                    player,
                    'maxhp',
                    amount === -1
                        ? player.countMark(MARKS.bless('maxhp'))
                        : amount,
                    from,
                );
                maxhpCleared = true;
            }
            for (const mark of allMarks(player, 'bts_bless_')) {
                if (maxhpCleared && mark === MARKS.bless('maxhp')) continue;
                await this.removeBless(player, mark, amount, from);
            }
            return;
        }
        const mark = markName(name, 'bless');
        // 快照须在标记变更前取（源 RemoveBless：先算 st_qingkong 再 removePlayerMark）
        const qingkong = this.yuguotianqingActive();
        const removed =
            amount === -1
                ? player.countMark(mark)
                : Math.min(amount, player.countMark(mark));
        removeMarkWithLifecycle(player, mark, removed);
        if (mark === MARKS.bless('maxhp') && removed) {
            // 源 RemoveBless L556-560：按移除前快照翻倍扣减
            await this.gainMaxHp(player, -removed * (qingkong ? 2 : 1));
        }
        if (
            mark === MARKS.bless('yuguotianqing') &&
            qingkong &&
            !this.getBless(player, 'yuguotianqing')
        ) {
            // 源 RemoveBless L561-576：最后一份雨过天晴被移除（自己归零，且含离场角色在内
            // 再无他人持有）→ 为所有持有体力上限祝福者收回翻倍差额（每层 -1 上限）
            const others = game.filterPlayer2(
                (target) =>
                    target !== player &&
                    this.getBless(target, 'yuguotianqing'),
                [],
                true,
            );
            if (!others.length) {
                for (const holder of this.seatOrder(
                    game.filterPlayer(
                        (target) =>
                            target.isAlive() &&
                            this.getBless(target, 'maxhp'),
                    ),
                )) {
                    await this.gainMaxHp(
                        holder,
                        -this.getBless(holder, 'maxhp', -1),
                    );
                }
            }
        }
        // 不死祝福归零且体力<1 → 立即濒死（源 MarkChanged L570-571）。放本处而非 busi 技能内：
        // 层数归零时其技能已卸载、收不到 removeMark；覆盖衰减/倏忽等全部移除路径
        //（倏忽移除前已先回血，hp>0 不触发）。
        if (
            mark === MARKS.bless('busi') &&
            removed &&
            player.countMark(mark) === 0 &&
            player.hp < 1
        ) {
            await player.dying({});
        }
        return removed;
    },


    // 崩铁杀护盾（异于本体护甲）：shield 标记层数；抵扣在 rules/globalBuffs.js bts_shield
    //（damageBegin4；贯通不抵扣）；残梦期间无效（源 GetShield L725-733）。
    getShield(player, amount) {
        if (this.isGloballySuppressed('shield')) {
            return amount == null ? 0 : false;
        }
        const value = player.countMark(MARKS.SHIELD);
        return amount == null ? value : value >= amount;
    },

    addShield(player, amount = 1, from = player) {
        addMarkWithLifecycle(player, MARKS.SHIELD, amount);
        // 他人令你附加护盾 → 广播 bts_resource_add，由身炬/寸强等技能监听结算（源身炬/寸强描述含此法）。
        this.emit('bts_resource_add', {
            player,
            from,
            kind: 'shield',
            markName: MARKS.SHIELD,
            num: amount,
        });
        return amount;
    },

    removeShield(player, amount = 1) {
        const removed = Math.min(amount, player.countMark(MARKS.SHIELD));
        removeMarkWithLifecycle(player, MARKS.SHIELD, removed);
        return removed;
    }
};
