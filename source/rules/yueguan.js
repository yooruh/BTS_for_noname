// 月冠强化（飞霄·钺贯 / 貊泽·掠袭共用）显式契约：集中管理「钺贯已用」标记与强化子技的挂摘。
// 飞霄与貊泽都只调用本模块，不再各自拼写月冠标记/技能字符串或直接操作对方的技能。
import { lib } from '../../../../noname.js';

export async function grantYueguanEnhance(player) {
    lib.bts.api.addMark(player, 'bts_mk_yueguan-clear', 1);
    // 内部子技能，不触发 changeSkills 事件（A19）。
    await player.addSkill('bts_sk_yueguan_buff');
}

export function revokeYueguanEnhance(player) {
    lib.bts.api.removeMark(player, 'bts_mk_yueguan-clear', player.countMark('bts_mk_yueguan-clear'));
    // 内部子技能，不触发 changeSkills 事件（A19）。
    player.removeSkill('bts_sk_yueguan_buff');
    // 内部子技能，不触发 changeSkills 事件
    player.removeSkill('bts_sk_yueguan_buff_hit');
}
