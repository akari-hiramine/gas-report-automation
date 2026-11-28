/**
 * 表記ゆれの吸収（純粋な関数だけを置く。スプレッドシートには触らない）
 */

/** 全角の英数字・記号・スペースを半角にする */
function toHalfWidth(value) {
  return String(value == null ? '' : value)
    .replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/　/g, ' ');
}

/** 「１号車」「1号」「1」などを「1号車」にそろえる。判定できなければ null */
function normalizeCar(value) {
  const s = toHalfWidth(value).replace(/\s/g, '');
  const m = s.match(/^([1-9])(号車|号)?$/);
  return m ? m[1] + '号車' : null;
}

/** 「¥3,960」「３９６０円」などを整数にする。数値でなければ null */
function normalizeAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value) : null;
  const s = toHalfWidth(value).replace(/[¥￥,円\s]/g, '');
  if (s === '') return null;
  return /^-?\d+$/.test(s) ? parseInt(s, 10) : null;
}

/** 利用者名：前後の空白を取り、間の空白を全角1つにそろえ、末尾に「様」を付ける */
function normalizeName(value) {
  let s = String(value == null ? '' : value).trim().replace(/[ 　]+/g, '　');
  if (s === '') return null;
  if (!/様$/.test(s)) s += '様';
  return s;
}

/** 決済方法の表記ゆれを、CONFIG.PAYMENTS のどれかにそろえる */
function normalizePayment(value) {
  const s = toHalfWidth(value).replace(/\s/g, '');
  if (/^(現金|げんきん)$/.test(s)) return '現金';
  if (/チケット|タクシー券|券/.test(s)) return 'チケット';
  if (/生保|生活保護/.test(s)) return '生保';
  if (/カード|クレカ|クレジット/.test(s)) return 'カード';
  if (/振込|振り込み/.test(s)) return '銀行振込';
  return null;
}

/** 区間：「往路」→「行き」、「復路」→「帰り」 */
function normalizeLeg(value) {
  const s = toHalfWidth(value).replace(/\s/g, '');
  if (/^(行き|往路|行)$/.test(s)) return '行き';
  if (/^(帰り|復路|帰)$/.test(s)) return '帰り';
  if (/^(片道)?$/.test(s)) return '片道';
  return null;
}

/** 日付：Date でも「2026/11/21」「2026-11-21」でも受け取り、その日の0時の Date にする */
function normalizeDate(value) {
  if (value instanceof Date && !isNaN(value)) {
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  const m = toHalfWidth(value).trim().match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null; // 2/30 などを弾く
}

/** その日を含む週の始まり（CONFIG.WEEK_START_DAY）の日付 */
function weekStartOf(date) {
  const back = (date.getDay() - CONFIG.WEEK_START_DAY + 7) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - back);
}

/** Date → 「2026/11/21」 */
function formatDate(date) {
  const p = n => String(n).padStart(2, '0');
  return date.getFullYear() + '/' + p(date.getMonth() + 1) + '/' + p(date.getDate());
}

/** Date → 「11/21（土）」 */
function formatShortDate(date) {
  return (date.getMonth() + 1) + '/' + date.getDate() + '（' + '日月火水木金土'[date.getDay()] + '）';
}

/** 区（「青葉」→「青葉区」） */
function normalizeWard(value) {
  const s = String(value == null ? '' : value).trim();
  if (s === '') return null;
  return /区$/.test(s) ? s : s + '区';
}

/** 委託先などの人名：「さん」をそろえる */
function withSan(value) {
  const s = String(value == null ? '' : value).trim().replace(/さん$/, '');
  return s === '' ? null : s + 'さん';
}
