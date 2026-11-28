/**
 * 生データ → 売上明細 への変換（純粋な関数。スプレッドシートには触らない）
 *
 * 1行の生データ（1回の乗車）を、検証・整形して、売上明細の行にする。
 *  - チケットで払いきれない分は「現金」の行に分ける（1乗車が2行になる）
 *  - 委託の乗車は明細には残すが、売上の集計からは外す（委託フラグを立てる）
 *  - 自動で判断できない行は「要確認」に回し、明細には入れない
 *  - 同じ内容が2回送られた行（二重送信）は、2回目以降を除く
 */

const DETAIL_HEADERS = ['搬送日', '週の始まり', '号車', '利用者名', '区間', '決済方法', '金額', '券の枚数', '委託', '備考', '元の行'];
const REVIEW_HEADERS = ['元の行', '搬送日', '号車', '利用者名', '理由'];

/** 生データの1行（配列）を、列名つきのオブジェクトにする */
function rowToRecord(row, rowNumber) {
  const r = { rowNumber: rowNumber };
  CONFIG.RAW_HEADERS.forEach((h, i) => { r[h] = row[i]; });
  return r;
}

/**
 * 1件の生データを検証・整形する。
 * @return {{ok: true, ride: Object} | {ok: false, reasons: string[]}}
 */
function parseRide(r) {
  const reasons = [];
  const date = normalizeDate(r['搬送日']);
  const car = normalizeCar(r['号車']);
  const name = normalizeName(r['利用者名']);
  const leg = normalizeLeg(r['区間']);
  const payment = normalizePayment(r['決済方法']);
  const fare = normalizeAmount(r['運賃']);

  if (!date) reasons.push('搬送日が読み取れない');
  if (!car || CONFIG.CARS.indexOf(car) < 0) reasons.push('号車が読み取れない');
  if (!name) reasons.push('利用者名が空欄');
  if (!leg) reasons.push('区間が読み取れない');
  if (!payment) reasons.push('決済方法が読み取れない');
  if (fare === null || fare <= 0) reasons.push('運賃が空欄か、数字ではない');

  const ride = { date, car, name, leg, payment, fare, rowNumber: r.rowNumber, notes: [] };

  if (payment === 'チケット') {
    const count = normalizeAmount(r['枚数']);
    const kind = String(r['券の種類'] || '').trim();
    if (count === null || count < 1) reasons.push('タクシー券の枚数がない');
    else if (fare !== null && count * CONFIG.TICKET_UNIT > fare) reasons.push('券の金額が運賃を超えている');
    ride.ticketCount = count;
    ride.ticketLabel = (kind ? kind.replace(/タクシー券$/, '') + 'タクシー券' : 'タクシー券');
  }
  if (payment === '生保') {
    const ward = normalizeWard(r['生保の区']);
    const cw = String(r['CWの名字'] || '').trim();
    if (!ward) reasons.push('生保の区がない');
    if (!/^[゠-ヿ]+$/.test(cw)) reasons.push('CWの名字がカタカナで入っていない');
    ride.notes.push((ward || '') + '_' + cw + 'CWに請求');
  }
  if (payment === '銀行振込') {
    const from = String(r['振込元'] || '').trim();
    if (!from) reasons.push('振込元がない');
    ride.notes.push('振込元：' + from);
  }

  const itaku = withSan(r['委託先']);
  ride.itaku = !!itaku;
  if (itaku) ride.notes.push('委託先：' + itaku + '（' + (String(r['精算状況'] || '').trim() || '精算状況未記入') + '）');

  const memo = String(r['備考'] || '').trim();
  if (memo) ride.notes.push(memo);

  return reasons.length ? { ok: false, reasons } : { ok: true, ride };
}

/** 二重送信を見分けるためのキー（送信日時は含めない） */
function rideKey(ride) {
  return [formatDate(ride.date), ride.car, ride.name, ride.leg, ride.payment, ride.fare].join('|');
}

/** 1件の乗車を、売上明細の行（1行または2行）にする */
function rideToDetailRows(ride) {
  const base = [ride.date, weekStartOf(ride.date), ride.car, ride.name, ride.leg];
  const note = ride.notes.join('、');
  if (ride.payment !== 'チケット') {
    return [base.concat([ride.payment, ride.fare, 0, ride.itaku, note, ride.rowNumber])];
  }
  const ticketAmount = ride.ticketCount * CONFIG.TICKET_UNIT;
  const rows = [base.concat(['チケット', ticketAmount, ride.ticketCount, ride.itaku,
    [ride.ticketLabel + '・' + ride.ticketCount + '枚'].concat(ride.notes).join('、'), ride.rowNumber])];
  if (ride.fare > ticketAmount) {
    rows.push(base.concat(['現金', ride.fare - ticketAmount, 0, ride.itaku, 'チケット併用の残額', ride.rowNumber]));
  }
  return rows;
}

/**
 * 生データ全体を変換する。
 * @param {Array[]} rawRows 見出しを除いた生データ（2行目から）
 * @return {{details: Array[], reviews: Array[], rides: Object[], duplicates: number}}
 */
function buildDetails(rawRows) {
  const details = [], reviews = [], rides = [];
  const seen = {};
  let duplicates = 0;

  rawRows.forEach((row, i) => {
    const rowNumber = i + 2; // シート上の行番号（見出しが1行目）
    if (row.every(v => v === '' || v == null)) return; // 空行は飛ばす
    const result = parseRide(rowToRecord(row, rowNumber));
    if (!result.ok) {
      reviews.push([rowNumber, row[1], row[2], row[3], result.reasons.join('／')]);
      return;
    }
    const key = rideKey(result.ride);
    if (seen[key]) { duplicates++; return; }
    seen[key] = true;
    rides.push(result.ride);
    rideToDetailRows(result.ride).forEach(d => details.push(d));
  });

  details.sort((a, b) => a[0] - b[0] || a[2].localeCompare(b[2]) || a[10] - b[10]);
  return { details, reviews, rides, duplicates };
}
