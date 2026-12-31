import { lib, game, get } from '../../../../../noname.js';

/**
 * AI 纯函数工具箱（接口与量纲见《AI设计规范》§2.1）。
 * 挂载点：lib.bts.aiHelpers —— precontent.js 直接植入 lib_bts，content 前即可用。
 *
 * ── 硬性约束（纯函数协议）──
 *   ① 全部函数禁 await / 引擎事件派发 / 状态写入 / 随机数；
 *   ② 同参同果：引擎会按参数缓存 AI 回调结果，多读一个可变状态就可能与缓存不一致；
 *   ③ 只读局面（isAlive / get.attitude / marks / storage 只读），不改任何玩家数据。
 *
 * ── 量纲（AI设计规范 §2）──
 *   1 点伤害/体力 ≈ 1.5 评估单位；击杀（含护盾抵扣）额外 +2.5；怒气 1 点 ≈ 1.0。
 */
export const aiHelpers = {
    /* ── 局面读取（存活 + 态度分类，口径与各技能 AI 手写循环一致） ── */
    // 与引擎 filterPlayer/hasPlayer 一致。复刻 game.players 直接遍历时显式传 true。
    enemiesOf(player, includeOut = false) {
        return game.filterPlayer((t) => this.isEnemyTarget(player, t), [], includeOut);
    },
    friendsOf(player) {
        return game.players.filter((t) => t.isAlive() && t !== player && get.attitude(player, t) > 0);
    },
    hasEnemy(player, includeOut = false) {
        return game.hasPlayer((t) => this.isEnemyTarget(player, t), includeOut);
    },
    // 通用目标价值口径（各角色 xxxWorth 共用；保留 alive/excludeSelf 开关以覆盖不同原口径）
    isEnemyTarget(player, target) {
        return Boolean(
            target &&
                target !== player &&
                target.isAlive() &&
                get.attitude(player, target) < 0,
        );
    },
    isAllyTarget(player, target, { alive = true, excludeSelf = true } = {}) {
        if (!target) return false;
        if (excludeSelf && target === player) return false;
        if (alive && !target.isAlive()) return false;
        return get.attitude(player, target) > 0;
    },
    // 对敌方使用指定牌的引擎估值；非敌方返回 fallback（默认 -1 表示不选）
    enemyCardEffect(player, target, card, fallback = -1) {
        if (!this.isEnemyTarget(player, target)) return fallback;
        return get.effect(target, card, player, player);
    },
    // 仅敌方目标且引擎估值 > 0（xinyan 等自动确认/选目标口径）
    isEnemyCardEffectPositive(player, target, card) {
        return this.enemyCardEffect(player, target, card, 0) > 0;
    },
    // 目标集净收益：可用目标中至少一名敌方且不含友方（全部目标一并结算的技能口径）
    enemyExclusiveTargets(player, targets, canTarget) {
        const valid = (targets || []).filter(
            (target) =>
                target &&
                target.isAlive() &&
                (!canTarget || canTarget(target)),
        );
        if (!valid.length) return false;
        return (
            valid.some((target) => get.attitude(player, target) < 0) &&
            !valid.some((target) => get.attitude(player, target) > 0)
        );
    },

    // 局中只查当前生效的技能。未注册分支时，不推断其他人的行动。
    activeBranch(player, skill, tag) {
        return player.hasSkill(skill) && lib.skill[skill]?.bts_profile?.some(row => row.tags.includes(tag));
    },
    emptyHandAnger(target) {
        return target.countCards('h') === 0 && this.activeBranch(target, 'bts_sk_hexian', '空手') &&
            lib.bts.api.hasAngryUltimate(target);
    },
    legalSkillTarget(skill, player, target) {
        return !!target?.isIn() && lib.bts.api.targetable(player, target) &&
            !!lib.skill[skill]?.filterTarget(null, player, target);
    },
    // 普通座次中，在目标下次出牌前有机会行动的队友。只看公开技能、怒气与跳阶段记录。
    // 不预测额外回合、摸牌或翻面恢复。无法确认时沿用自己的收益判断。
    allyCanBurnFirst(player, target) {
        if (lib.bts.api.getAbnor(target, 'burn', -1) < 2) return false;
        let seat = player;
        for (let i = 0; i < game.players.length; i++) {
            seat = seat.getNext();
            if (!seat || seat === player || seat === target) break;
            if (!seat.isIn() || seat.isTurnedOver() || seat.skipList.includes('phaseUse')) continue;
            if (this.isAllyTarget(player, seat) && this.activeBranch(seat, 'bts_sk_kanxi', '消耗烧伤') &&
                lib.skill.bts_sk_kanxi.filter(null, seat) && this.legalSkillTarget('bts_sk_kanxi', seat, target))
                return true;
        }
        return false;
    },
    // 逐段估算体力和原有护盾的损失。麻痹先于烧伤，中毒另算。只推演公开的锁定效果。
    burstDamage(target, numb, burn, poison = 0) {
        if ((!numb && !burn) || this.activeBranch(target, 'bts_sk_zhitong', '伤害防止')) {
            return Math.min(poison, Math.max(0, target.hp));
        }
        const api = lib.bts.api;
        let shield = api.getShield(target), hp = target.hp, curse = api.getCurse(target);
        const gun = shield > 0 && game.players.some(seat =>
            seat.isIn() && this.activeBranch(seat, 'bts_sk_qiangkou', '异常补盾'));
        const guard = this.activeBranch(target, 'bts_sk_zhongshu', '减自身伤害') &&
            lib.skill.bts_sk_zhongshu.hasGroupMate(target);
        const yangyi = burn > 1 && game.players.some(seat =>
            seat.isIn() && this.activeBranch(seat, 'bts_sk_yangyi', '施加诅咒'));
        let loss = 0;
        for (let i = 0; i < numb + burn && hp > 0; i++) {
            // 枪口按增伤前的数值补盾。诅咒只用于当前段，养艺在实际烧伤后重新附加。
            const damage = 1 + curse - Number(guard && hp <= 1);
            const net = Math.max(0, damage - Number(gun && shield > 0));
            const absorbed = Math.min(shield, net);
            shield -= absorbed;
            hp -= net - absorbed;
            loss += net;
            curse = yangyi && i >= numb && net > absorbed ? 1 : 0;
        }
        // 不预测濒死救援。前段已经致死时，后续中毒不会继续结算。
        return loss + Math.min(poison, Math.max(0, hp));
    },
    // 颤音先附加一层麻痹，再结算所有层。行动顺序与目标选择共用同一份估值。
    fullBurstLayers(player, target) {
        if (!this.legalSkillTarget('bts_sk_chanyin', player, target)) return 0;
        const layers = name => lib.bts.api.getAbnor(target, name, -1);
        return this.burstDamage(target, layers('numb') + 1, layers('burn'), layers('poison'));
    },
    // 摩挲只消耗每种异常各一层。只有烧伤、不能立刻击杀且队友能整批引爆时保留【杀】。
    burstKinds(player, target) {
        if (!this.legalSkillTarget('bts_sk_mosuo', player, target)) return 0;
        const has = name => Number(!!lib.bts.api.getAbnor(target, name));
        const burn = has('burn'), numb = has('numb'), poison = has('poison');
        const damage = this.burstDamage(target, numb, burn, poison);
        if (damage && burn && !numb && !poison && !this.wouldKill(target, damage) &&
            this.allyCanBurnFirst(player, target)) return 0;
        return damage;
    },

    /* ── 量纲换算（§2 量表统一入口：改量表只改这里） ── */
    damageValue(n) {
        return n * 1.5;
    },
    // 含护盾抵扣的致死判定（护盾先吸收伤害，再比体力；对齐残梦门/乱蝶类手写口径）
    wouldKill(target, dmg) {
        const shield = Number(lib.bts.api.getShield(target)) || 0;
        return target.hp + Math.min(dmg, shield) <= dmg;
    },
    killBonus(target, dmg, bonus = 2.5) {
        return this.wouldKill(target, dmg) ? bonus : 0;
    },
    expected(p, value) {
        return p * value;
    },

    /* ── 威胁排序 ── */
    // 遍历敌方（enemiesOf 口径），取 score(t) 最大值；无正分返回 0（对齐手写 let best=0 循环）
    bestEnemyScore(player, score) {
        let best = 0;
        for (const t of this.enemiesOf(player)) {
            const v = score(t);
            if (v > best) best = v;
        }
        return best;
    },
};
