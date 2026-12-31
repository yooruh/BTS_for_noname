// 崩铁杀规则 API：abnormal 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const abnormalApi = {

    getAbnor(player, name, amount) {
        if (name == null) return allMarks(player, 'bts_abnormal_').length > 0;
        if (name === 'all' || name === 'allabnormal') {
            const count = allMarks(player, 'bts_abnormal_').length;
            return amount == null ? count : count >= amount;
        }
        const value = player.countMark(markName(name, 'abnormal'));
        return amount == null
            ? value > 0
            : amount === -1
                ? value
                : value >= amount;
    },

    abnormalCount(player) {
        return allMarks(player, 'bts_abnormal_').length;
    },

    async addAbnormal(player, name, amount = 1, from = player) {
        const mark = markName(name, 'abnormal');
        // 无名杀特化：体力上限减少异常保底 1——只施加实际可扣层数（源 L8192 同思路）；未生效层
        // 不入账、移除按入账回补（账目自洽）。引擎 loseMaxHp 在 maxHp≤0 时直接令玩家死亡（content.js）。
        if (mark === MARKS.abnormal('losemaxhp')) {
            amount = this.maxHpDeductable(player, amount);
            if (!amount) return 0;
        }
        addMarkWithLifecycle(player, mark, amount);
        if (mark === MARKS.abnormal('lieyang') && player.countMark(mark) >= 2) {
            // 满 2 层引爆（源 @abnormal_lieyang）：伤害无来源，不写日志时玩家只看到莫名掉血。
            game.log(
                player,
                `因【${get.translation(mark)}】达到2层，移除2层并受到1点无来源伤害`,
            );
            removeMarkWithLifecycle(player, mark, 2);
            const damage = player.damage(1, 'nosource');
            damage.reason = 'bts_gamerule_bts_reason_fatal';
        }
        // await 驱动（无名杀惯例）：有父事件随链执行，无父事件主动执行（then→start）；不可 fire-and-forget。
        if (mark === MARKS.abnormal('losemaxhp'))
            await this.loseMaxHpGuarded(player, amount);
        return amount;
    },

    async removeAbnormal(player, name, amount = 1) {
        if (name === 'allabnormal') {
            for (const mark of allMarks(player, 'bts_abnormal_'))
                await this.removeAbnormal(player, mark, amount);
            return;
        }
        const mark = markName(name, 'abnormal');
        const removed =
            amount === -1
                ? player.countMark(mark)
                : Math.min(amount, player.countMark(mark));
        removeMarkWithLifecycle(player, mark, removed);
        // 按入账层数对称回补（账目自洽）；await 原因同 addAbnormal（不可 fire-and-forget）。
        if (mark === MARKS.abnormal('losemaxhp') && removed)
            await this.gainMaxHp(player, removed);
        return removed;
    },


    // 通用异常引爆（原卡芙卡 bts_sk_mosuo.util.kafuka，供卡芙卡与海瑟音等显式调用）：
    // num 缺省引爆全部，指定则麻痹/烧伤/中毒各引爆至多 num 层；麻痹/烧伤为无来源伤害，中毒为失去体力。
    async burstAbnormal(target, from, num) {
        if (!target?.isIn()) return;
        const layers = {
            numb: target.countMark(markName('numb', 'abnormal')),
            burn: target.countMark(markName('burn', 'abnormal')),
            poison: target.countMark(markName('poison', 'abnormal')),
        };
        const take = (name) => (num == null ? layers[name] : Math.min(num, layers[name]));
        const rm = { numb: take('numb'), burn: take('burn'), poison: take('poison') };
        if (rm.numb) await this.removeAbnormal(target, 'numb', rm.numb);
        if (rm.burn) await this.removeAbnormal(target, 'burn', rm.burn);
        if (rm.poison) await this.removeAbnormal(target, 'poison', rm.poison);
        // 引爆造成的伤害/失体力无归因，须先写明来源，否则只看到莫名掉血。
        const burst = ['numb', 'burn', 'poison']
            .filter((name) => rm[name])
            .map((name) => `${get.translation(markName(name, 'abnormal'))}${rm[name]}`);
        if (burst.length) game.log(target, `引爆异常：${burst.join('、')}`);
        // 层数已经扣除。每段都可能触发阵亡或暂离，离场后不再派发后续事件。
        for (let i = 0; i < rm.numb && target.isIn(); i++) {
            const damage = target.damage(1, 'nosource');
            damage.reason = 'bts_abnormal_numb';
            await damage;
        }
        for (let i = 0; i < rm.burn && target.isIn(); i++) {
            const damage = target.damage(1, 'nosource');
            damage.reason = 'bts_abnormal_burn';
            await damage;
        }
        for (let i = 0; i < rm.poison && target.isIn(); i++) await target.loseHp(); // 与上方 numb/burn 一致地 await，避免结算滞后
    },


    async removeAbnormalChoice(player, chooser) {
        // 源 RemoveAbnormal(player,"choice",1,chooser)：由 chooser（默认被移除者）任选一种异常移除
        // 1 层；选面用技能选择界面（弃用 chooseControl——键序不稳定，定夺 F-05）。
        const names = this.abnormalNames(player);
        if (!names.length) return;
        if (names.length === 1) {
            this.removeAbnormal(player, names[0], 1);
            return;
        }
        const chosen = await this.chooseAbnormal(
            chooser || player,
            names,
            `请选择移除${get.translation(player)}的一种异常`,
        );
        if (chosen) this.removeAbnormal(player, chosen, 1);
    },


    // 目标当前拥有的异常内部名列表（bts_abnormal_ 前缀、层数>0）。
    abnormalNames(player) {
        return Object.keys(player.storage || {})
            .filter(
                (key) =>
                    key.startsWith('bts_abnormal_') && player.countMark(key) > 0,
            )
            .map((key) => key.slice('bts_abnormal_'.length));
    },


    // 技能选择界面（左慈化身式：列出技能、带描述）——从异常内部名中选一个。
    // 联机适配：chooseButton + createDialog（选项 [键, html]，tdnodes 渲染）；远程玩家经 event.send()
    // 到其客户端执行——选项全为可序列化原语、无需回调（filterButton/ai 用默认）。
    async chooseAbnormal(picker, names, prompt) {
        // 同 chooseSkill：仅列出有描述的技能（全无描述 → 按旧行为缺省首个）。
        const options = [];
        for (const name of names) {
            const key = `bts_abnormal_${name}`;
            const desc =
                (lib.skill[key]?.glossaryId &&
                    lib.translate[lib.skill[key].glossaryId + '_info']) ||
                lib.translate[key + '_info'];
            if (!desc) continue;
            options.push([
                key,
                `<div class="skill">【${get.translation(key)}】</div><div>${desc}</div>`,
            ]);
        }
        if (!options.length) return names[0];
        const result = await picker
            .chooseButton({
                createDialog: [
                    prompt || '请选择移除一种异常',
                    [options, 'tdnodes'],
                ],
                selectButton: 1,
                forced: true,
            })
            .forResult();
        const link =
            result?.links?.[0] ??
            result?.buttons?.[0]?.link ??
            result?.button?.[0]?.link;
        return typeof link === 'string' && link.startsWith('bts_abnormal_')
            ? link.slice('bts_abnormal_'.length)
            : names[0];
    }
};
