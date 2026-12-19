// 崩铁杀规则 API：pet 机制模块（由 rules/utils.js 拆分；通过 Object.assign 合并进 lib.bts.api，方法内 this 指向合并对象）。
import { lib, game, ui, get, _status } from '../../../../../noname.js';
import { MARKS, syncMarkSources, isLordGodEnabled, shouldLogMark } from '../markRegistry.js';
import { NATURES } from '../natures.js';
import { markName, allMarks, addMarkWithLifecycle, removeMarkWithLifecycle, readSkillSnapshot, getSuppressMarkKeys } from './_shared.js';

export const petApi = {

    // 忆灵换卡（A↔C 组合形态；源 ChangeHero L125-149，定夺统一）：
    //   ① 召唤 A→C：C_h = A_h*+B_h、C_m = A_m*+B_m（主公 +1，源 L132-137）
    //   ② 消失 C→A：A_h = Min(C_h*, A_m*)、A_m* = C_m*-B_m（主公 -1，源 L134-135）
    // reinit 换卡：基础技能逐个移除/补上（不触发 changeSkills）；超出基础的临时/授予技能与 storage 天然保留。
    // 与 changeHero 区分：卡厄斯兰那换角色走 changeHero（不继承技能、继承血量）。
    changePetForm(player, to, { from, pet, petMaxHp, petHp } = {}) {
        if (!player || !lib.character[to] || !lib.character[from])
            throw new Error(`忆灵换卡失败：缺少武将 ${from}/${to}`);
        const petInfo = pet ? lib.character[`bts_ch_${pet}`] : null;
        petMaxHp ??= petInfo?.[2] ?? 0;
        petHp ??= petMaxHp;
        const isLord = player.isLord?.() || player.isZhu === true;
        let newMaxHp, newHp;
        if (to.includes('_and_')) {
            // ① 召唤：C_h = A_h*+B_h、C_m = A_m*+B_m
            newMaxHp = player.maxHp + petMaxHp + (isLord ? 1 : 0);
            newHp = player.hp + petHp + (isLord ? 1 : 0);
        } else {
            // ② 消失：A_h = Min(C_h*, A_m*)、A_m* = C_m*-B_m
            newMaxHp = player.maxHp - petMaxHp - (isLord ? 1 : 0);
            newHp = Math.min(player.hp, newMaxHp);
        }
        player.reinit(from, to, [newHp, newMaxHp]);
        game.log(player, '变形为', `#g【${lib.translate[to] || to}】`);
        return player;
    },

    // 忆灵/组合形态生命周期：组合角色经 transformCharacter 注册；宠物标记为唯一状态源，基础角色 ID 写入
    // storage 以便还原。opts 可省略：base 取当前武将名，combined 按 bts_ch_<base>_and_<pet> 派生，
    // petHp 取 bts_ch_<pet> 体力（可显式覆盖）。
    getPet(player, pet) {
        return player.countMark(MARKS.pet(pet)) > 0;
    },

    // 召唤忆灵（源 AddPet/RemovePet 全量对齐，定夺）：小伊卡每次 +1 怒气、乐手首召 +1 怒气/重召 +6
    // 气氛、长夜重召 +1 体力——由各形态技能（漆黑/心跳/展落）监听 bts_pet_add（repeated）结算；
    // await 保证监听者先于后续代码完成。重复召唤不变形、返回 false。
    async addPet(player, pet, { base, combined, petHp } = {}) {
        if (!player) throw new Error(`无法召唤忆灵 ${pet}`);
        // 死人不获得忆灵：changePetForm 按 hp+petHp 重算体力，先失体致死（咒礼 loseHp）后继续执行
        // 会把尸体 hp 重算为 1；离场侧忆灵技能 filter 亦有 isAlive 门。
        if (!player.isAlive()) return false;
        // 重复召唤（源 AddPet else + 尾块）：已在场不变形，广播 bts_pet_add 由各技能结算
        if (this.getPet(player, pet)) {
            await this.emit('bts_pet_add', { player, pet, repeated: true });
            return false;
        }
        base ??= player.name1 || player.name;
        combined ??= `bts_ch_${base.replace(/^bts_ch_/, '')}_and_${pet}`;
        if (!lib.character[combined])
            throw new Error(`忆灵 ${pet} 缺少可用组合形态 ${combined}`);
        if (!lib.character[base])
            throw new Error(`忆灵 ${pet} 缺少基础角色 ${base}`);
        const petInfo = lib.character[`bts_ch_${pet}`];
        petHp ??= petInfo?.[2] ?? 1;
        player.storage.btsPets ??= {};
        player.storage.btsPets[pet] = {
            base,
            combined,
            petHp,
            petMaxHp: petInfo?.[2] ?? petHp,
        };
        this.changePetForm(player, combined, {
            from: base,
            pet,
            petHp,
            petMaxHp: petInfo?.[2] ?? petHp,
        });
        // 源 L788-790：@pet_<pet> 初始 = 忆灵上限（主公再 +1），与 GetPetMaxHp 回补封顶一致
        const petLordBonus =
            player.isLord?.() || player.isZhu === true ? 1 : 0;
        player.setMark(MARKS.pet(pet), petHp + petLordBonus);
        // 首次登场结算（源 AddPet 首起分支 + 尾块）：乐手/小伊卡 +1 怒气——由形态技能监听结算。
        await this.emit('bts_pet_add', { player, pet, repeated: false });
        return true;
    },

    async removePet(player, pet, { base } = {}) {
        if (!player || !this.getPet(player, pet)) return false;
        const record = player.storage.btsPets?.[pet];
        base ??= record?.base;
        if (!base || !lib.character[base])
            throw new Error(`忆灵 ${pet} 缺少可还原的基础角色`);
        // 先广播 bts_pet_remove（此刻形态技能仍挂载、标记仍在场，离场技能才能命中），再变形还原 +
        // 清标记——须前置，置于还原之后触发器收不到。
        await this.emit('bts_pet_remove', { player, pet });
        const from = player.name1 || player.name;
        this.changePetForm(player, base, {
            from,
            pet,
            petMaxHp: record?.petMaxHp,
        });
        player.setMark(MARKS.pet(pet), 0);
        if (player.storage.btsPets) delete player.storage.btsPets[pet];
        // 衣匠：回怒气（源 RemovePet AddAngry；该忆灵无对应角色技能壳，保留为忆灵系统机制）
        if (pet === 'yijiang' && player.isAlive()) lib.bts.api.addAngry(player);
        return true;
    },

    // 忆灵生命池（源 HpChanged L1354-1396，定夺统一）：受伤等量扣、回复等量回补（封顶 GetPetMaxHp），
    // 归零自动 RemovePet。
    getPetLostHp(player, pet) {
        // 源 GetPetLostHp（L884-888）= 忆灵上限 − 当前忆灵生命（主公 +1 补偿初值 +1）
        const petInfo = lib.character[`bts_ch_${pet}`];
        const max = petInfo?.[2] ?? 1;
        const lordBonus = player.isLord?.() || player.isZhu === true ? 1 : 0;
        return Math.max(0, max - player.countMark(MARKS.pet(pet)) + lordBonus);
    },

    async petLifeDelta(player, delta) {
        // delta > 0 = 回复回补；delta < 0 = 承伤扣减；归零触发 removePet（含各自离场结算）
        if (!player || !delta) return;
        const marks = Object.keys(player.storage || {}).filter(
            (key) => key.startsWith('bts_pet_') && player.countMark(key) > 0,
        );
        for (const mark of marks) {
            const pet = mark.slice('bts_pet_'.length);
            const petInfo = lib.character[`bts_ch_${pet}`];
            const max =
                (petInfo?.[2] ?? 1) +
                (player.isLord?.() || player.isZhu === true ? 1 : 0);
            const cur = player.countMark(mark);
            if (delta > 0) {
                player.setMark(mark, Math.min(max, cur + delta));
            } else {
                const dec = Math.min(cur, -delta);
                const remaining = cur - dec;
                if (remaining < 1) {
                    // 归零：交 removePet 统一处理（清零标记 + 变形还原 + 离场结算）；勿先清零——
                    // 否则 removePet 的前置 getPet 检查直接 return false。
                    await this.removePet(player, pet);
                } else {
                    removeMarkWithLifecycle(player, mark, dec);
                }
            }
        }
    }
};
