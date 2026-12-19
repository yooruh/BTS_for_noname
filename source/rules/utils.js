// 崩铁杀规则辅助 API（对应 animal.lua L33-857）。挂载为 lib.bts.api，并由 shared.js 导出为 bts。
// 各机制实现已拆分到 rules/api/* 模块；合并后仍保持 lib.bts.api 的冻结方法集与同名签名。
import { coreApi } from './api/core.js';
import { marksApi } from './api/marks.js';
import { blessApi } from './api/bless.js';
import { abnormalApi } from './api/abnormal.js';
import { natureApi } from './api/nature.js';
import { combatApi } from './api/combat.js';
import { petApi } from './api/pet.js';
import { funnyApi } from './api/funny.js';

// 本对象只保留通用规则 API（怒气/祝福/护盾/诅咒/异常/元素/回合/变形等）；角色技能特化方法
// 按叁岛范式挂到对应技能的 util 字段（如 bts_sk_fanshi.util / bts_sk_canmeng.util）。
export const bts = {
    ...coreApi,
    ...marksApi,
    ...blessApi,
    ...abnormalApi,
    ...natureApi,
    ...combatApi,
    ...petApi,
    ...funnyApi,
};
