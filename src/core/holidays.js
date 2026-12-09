// 法定节假日（节假日劳模用）。只出「哪几天放假」，不出调休上班的日子（那几天照常上班，不算假日）。
//
// 中国：按国务院办公厅每年公布的放假安排逐天列出（放假调休的整段都算，含其中的周末）。
//   2025 年：《国务院办公厅关于2025年部分节假日安排的通知》（国办发明电〔2024〕12号，2024 年 11 月 12 日新华社受权发布）
//   2026 年：《国务院办公厅关于2026年部分节假日安排的通知》（国办发明电〔2025〕7号，2025 年 11 月 4 日新华社受权发布）
//   以后每年 11 月左右公布下一年的，照样加一行。表里没有的年份不判这个称号（不瞎猜）。
//
// 国际（时区不是东八区、界面又是英文时用）：美国联邦假日，按 5 U.S.C. 6103 的规则推算，任何年份都有：
//   元旦 1/1、马丁·路德·金纪念日（1 月第三个周一）、华盛顿诞辰（2 月第三个周一）、阵亡将士纪念日（5 月最后一个周一）、
//   六月节 6/19、独立日 7/4、劳动节（9 月第一个周一）、哥伦布日（10 月第二个周一）、退伍军人节 11/11、
//   感恩节（11 月第四个周四）、圣诞节 12/25。固定日期的落在周六时周五补休、落在周日时周一补休（美国人事管理局的做法），
//   节日当天和补休那天都算。选它是因为规则公开、年年可算，元旦、圣诞这些通行的节日都在里面。

const range = (y, m, d, n) => Array.from({ length: n }, (_, i) => key(new Date(Date.UTC(y, m - 1, d + i))));
const key = (dt) => dt.toISOString().slice(0, 10);

const CN = {
  2025: [range(2025, 1, 1, 1), range(2025, 1, 28, 8), range(2025, 4, 4, 3), range(2025, 5, 1, 5), range(2025, 5, 31, 3), range(2025, 10, 1, 8)],
  2026: [range(2026, 1, 1, 3), range(2026, 2, 15, 9), range(2026, 4, 4, 3), range(2026, 5, 1, 5), range(2026, 6, 19, 3), range(2026, 9, 25, 3), range(2026, 10, 1, 7)],
};
export const CN_YEARS = Object.keys(CN).map(Number);

// 某月第 n 个星期几（wd：0 = 周日）；n = -1 是最后一个
function nth(y, m, wd, n) {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return key(new Date(Date.UTC(y, m - 1, 1 + ((wd - first + 7) % 7) + (n - 1) * 7)));
  }
  const last = new Date(Date.UTC(y, m, 0));
  return key(new Date(Date.UTC(y, m - 1, last.getUTCDate() - ((last.getUTCDay() - wd + 7) % 7))));
}

export function usHolidays(y) {
  const out = new Set();
  for (const [m, d] of [
    [1, 1],
    [6, 19],
    [7, 4],
    [11, 11],
    [12, 25],
  ]) {
    const dt = new Date(Date.UTC(y, m - 1, d));
    out.add(key(dt));
    const wd = dt.getUTCDay();
    if (wd === 6) out.add(key(new Date(Date.UTC(y, m - 1, d - 1))));
    if (wd === 0) out.add(key(new Date(Date.UTC(y, m - 1, d + 1))));
  }
  for (const k of [nth(y, 1, 1, 3), nth(y, 2, 1, 3), nth(y, 5, 1, -1), nth(y, 9, 1, 1), nth(y, 10, 1, 2), nth(y, 11, 4, 4)]) out.add(k);
  // 补休挪到别的年份去的（比如 1/1 是周六，补休在上一年 12/31）只留本年的
  return new Set([...out].filter((k) => +k.slice(0, 4) === y));
}

// 这一年、这个地区的假日（'YYYY-MM-DD' 的集合）；没有表就是 null
export function holidaysOf(year, region) {
  if (region === 'cn') return CN[year] ? new Set(CN[year].flat()) : null;
  if (region === 'intl') return usHolidays(year);
  return null;
}

// 用哪一套：东八区或者界面是中文 → 中国；时区不是东八区、界面又是英文 → 国际（美国联邦假日）
export function holidayRegion(offsetMin, lang) {
  return offsetMin === 480 || lang !== 'en' ? 'cn' : 'intl';
}

// 劳模的门槛：中国一年 28～33 天假，来了 5 天以上；美国联邦假日一年 11～12 天，按比例放宽到 3 天以上
export const HOLIDAY_NEED = { cn: 5, intl: 3 };
