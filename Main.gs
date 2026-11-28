/**
 * スプレッドシートとのやりとり（読み込み・書き出し・メニュー）
 * 計算そのものは Normalize / Transform / Aggregate に分けてある。
 */

/** スプレッドシートを開いたときに、メニューを追加する */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('レポート自動化')
    .addItem('すべて実行（明細 → 集計 → お知らせ → 突き合わせ）', 'runAll')
    .addSeparator()
    .addItem('サンプルデータを入れ直す', 'resetSampleData')
    .addToUi();
}

/** メインの処理。何度実行しても同じ結果になる（出力シートは毎回作り直す） */
function runAll() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) {
    notify_('ほかの人が実行中です。少し待ってから、もう一度実行してください。');
    return;
  }
  const started = new Date();
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const raw = ss.getSheetByName(CONFIG.SHEETS.RAW);
    if (!raw) throw new Error('「' + CONFIG.SHEETS.RAW + '」シートが見つかりません。');
    checkHeaders_(raw);

    const values = raw.getLastRow() > 1
      ? raw.getRange(2, 1, raw.getLastRow() - 1, CONFIG.RAW_HEADERS.length).getValues()
      : [];

    // 1. 明細を作る
    const { details, reviews, rides, duplicates } = buildDetails(values);
    writeTable_(CONFIG.SHEETS.DETAIL, DETAIL_HEADERS, details, { dateCols: [1, 2], yenCols: [7] });
    writeTable_(CONFIG.SHEETS.REVIEW, REVIEW_HEADERS, reviews, {});

    // 2. 週次で集計する
    const weekly = aggregateWeekly(details);
    const headers = weeklyHeaders();
    writeTable_(CONFIG.SHEETS.WEEKLY, headers, weekly, {
      dateCols: [1, 2],
      yenCols: headers.map((h, i) => i + 1).filter(c => c >= 5 && c <= headers.length - 1),
    });

    // 3. いちばん新しい週の告知文を作る
    const latest = weekly.length ? weekly[weekly.length - 1][0] : null;
    const notice = latest ? buildNotice(weekly, latest) : '集計するデータがありません。';
    const noticeSheet = getOrCreateSheet_(CONFIG.SHEETS.NOTICE);
    noticeSheet.clear();
    noticeSheet.getRange('A1').setValue(notice).setWrap(true).setVerticalAlignment('top');
    noticeSheet.setColumnWidth(1, 520);

    // 4. 突き合わせ
    const checks = reconcile(rides, details, weekly);
    writeTable_(CONFIG.SHEETS.CHECK, ['項目', '元データ側', '集計側', '判定'], checks, { yenCols: [2, 3] });
    const ng = checks.filter(c => c[3] !== 'OK').length;

    const summary = '明細 ' + details.length + '行／要確認 ' + reviews.length + '件／二重送信の除外 ' + duplicates + '件／突き合わせ NG ' + ng + '件';
    log_(started, ng ? 'NG' : 'OK', summary);
    notify_(ng ? '突き合わせで差が出ました。「チェック結果」を確認してください。\n' + summary : '完了しました。\n' + summary);
  } catch (e) {
    log_(started, 'エラー', e.message);
    notify_('エラーで止まりました：' + e.message + '\n「実行ログ」に記録しています。');
    throw e;
  } finally {
    lock.releaseLock();
  }
}

/** 生データの見出しが想定どおりか確かめる（列の入れ替わりによる集計ミスを防ぐ） */
function checkHeaders_(sheet) {
  const actual = sheet.getRange(1, 1, 1, CONFIG.RAW_HEADERS.length).getValues()[0].map(String);
  const diff = CONFIG.RAW_HEADERS.filter((h, i) => actual[i] !== h);
  if (diff.length) {
    throw new Error('生データの見出しが想定と違います（' + diff.join('、') + '）。Config.gs の RAW_HEADERS と見比べてください。');
  }
}

function getOrCreateSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

/** 見出しと行をまとめて書き出す（毎回シートを空にしてから書く） */
function writeTable_(name, headers, rows, opt) {
  const sheet = getOrCreateSheet_(name);
  sheet.clear();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#e8eef2');
  sheet.setFrozenRows(1);
  if (rows.length) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
    (opt.dateCols || []).forEach(c => sheet.getRange(2, c, rows.length, 1).setNumberFormat('yyyy/mm/dd'));
    (opt.yenCols || []).forEach(c => sheet.getRange(2, c, rows.length, 1).setNumberFormat('#,##0'));
  }
  sheet.autoResizeColumns(1, headers.length);
}

function log_(started, status, message) {
  const sheet = getOrCreateSheet_(CONFIG.SHEETS.LOG);
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(['実行日時', '実行した人', '所要秒', '結果', '内容']);
    sheet.getRange(1, 1, 1, 5).setFontWeight('bold');
  }
  const user = Session.getActiveUser().getEmail() || '（不明）';
  sheet.appendRow([started, user, (new Date() - started) / 1000, status, message]);
}

function notify_(message) {
  try { SpreadsheetApp.getUi().alert(message); } catch (e) { console.log(message); } // トリガー実行時は画面がないのでログへ
}
