/**
 * 売上明細 → 週次集計・告知文・突き合わせ（純粋な関数。スプレッドシートには触らない）
 */

/** 週次集計の見出し（CONFIG を読むので、ファイルの読み込み順に左右されないよう関数にしている） */
function weeklyHeaders() {
  return ['週の始まり', '週の終わり', '号車', '件数'].concat(CONFIG.PAYMENTS, ['合計', '徴収：現金', '徴収：券の枚数']);
}

/**
 * 週×号車で集計する。委託の行は売上に入れない。
 * 件数は「乗車の数」で数える（チケットと現金に分かれた2行は1件）。
 */
function aggregateWeekly(details) {
  const map = {};
  details.forEach(d => {
    const [, weekStart, car, , , payment, amount, tickets, itaku, , rowNumber] = d;
    if (itaku) return;
    const key = formatDate(weekStart) + '|' + car;
    if (!map[key]) {
      map[key] = { weekStart, car, rides: {}, byPayment: {}, total: 0, tickets: 0 };
      CONFIG.PAYMENTS.forEach(p => { map[key].byPayment[p] = 0; });
    }
    const g = map[key];
    g.rides[rowNumber] = true;
    g.byPayment[payment] += amount;
    g.total += amount;
    g.tickets += tickets;
  });

  return Object.keys(map).sort().map(k => {
    const g = map[k];
    const weekEnd = new Date(g.weekStart.getFullYear(), g.weekStart.getMonth(), g.weekStart.getDate() + 6);
    return [g.weekStart, weekEnd, g.car, Object.keys(g.rides).length]
      .concat(CONFIG.PAYMENTS.map(p => g.byPayment[p]), [g.total, g.byPayment['現金'], g.tickets]);
  });
}

/** 指定した週の、ドライバー向け告知文を作る */
function buildNotice(weeklyRows, weekStart) {
  const target = formatDate(weekStart);
  const rows = weeklyRows.filter(r => formatDate(r[0]) === target);
  if (!rows.length) return '対象の週のデータがありません。';
  const weekEnd = rows[0][1];
  const yen = n => '¥' + Number(n).toLocaleString('ja-JP');
  const cashCol = weeklyHeaders().indexOf('徴収：現金');
  const ticketCol = weeklyHeaders().indexOf('徴収：券の枚数');
  const totalCol = weeklyHeaders().indexOf('合計');

  const lines = [
    '【徴収金額のお知らせ】',
    '',
    formatShortDate(weekStart) + '〜' + formatShortDate(weekEnd) + '分の売上集計が確定しました。',
    '下記のとおり、現金売上金とタクシー券の提出をお願いします。',
    '',
    '＝＝＝＝＝＝＝＝＝＝',
  ];
  rows.forEach(r => {
    lines.push('●' + r[2]);
    if (r[cashCol] === 0 && r[ticketCol] === 0) lines.push('今週の提出物はありません');
    if (r[cashCol] > 0) lines.push('1️⃣ 現金売上金：【 ' + yen(r[cashCol]) + ' 】');
    if (r[ticketCol] > 0) lines.push('2️⃣ タクシー券：【 ' + r[ticketCol] + '枚 】');
    lines.push('');
  });
  const grand = rows.reduce((s, r) => s + r[totalCol], 0);
  lines.push('●全体の売上：' + yen(grand));
  lines.push('＝＝＝＝＝＝＝＝＝＝');
  lines.push('');
  lines.push('以上、よろしくお願いします。');
  return lines.join('\n');
}

/**
 * 突き合わせ：生データ → 明細 → 週次集計 で、金額と枚数が途中で増減していないかを確かめる。
 * @return {Array[]} [項目, 元データ側, 集計側, 判定]
 */
function reconcile(rides, details, weeklyRows) {
  const sales = rides.filter(r => !r.itaku);
  const rawTotal = sales.reduce((s, r) => s + r.fare, 0);
  const rawTickets = sales.reduce((s, r) => s + (r.payment === 'チケット' ? r.ticketCount : 0), 0);
  const detailTotal = details.filter(d => !d[8]).reduce((s, d) => s + d[6], 0);
  const totalCol = weeklyHeaders().indexOf('合計');
  const ticketCol = weeklyHeaders().indexOf('徴収：券の枚数');
  const countCol = weeklyHeaders().indexOf('件数');
  const weeklyTotal = weeklyRows.reduce((s, r) => s + r[totalCol], 0);
  const weeklyTickets = weeklyRows.reduce((s, r) => s + r[ticketCol], 0);
  const weeklyCount = weeklyRows.reduce((s, r) => s + r[countCol], 0);

  const judge = (a, b) => (a === b ? 'OK' : 'NG（差 ' + (b - a) + '）');
  return [
    ['売上合計（生データ → 明細）', rawTotal, detailTotal, judge(rawTotal, detailTotal)],
    ['売上合計（生データ → 週次集計）', rawTotal, weeklyTotal, judge(rawTotal, weeklyTotal)],
    ['タクシー券の枚数（生データ → 週次集計）', rawTickets, weeklyTickets, judge(rawTickets, weeklyTickets)],
    ['乗車の件数（生データ → 週次集計）', sales.length, weeklyCount, judge(sales.length, weeklyCount)],
  ];
}
