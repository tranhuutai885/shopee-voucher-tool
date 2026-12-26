/**
 * TOSCHAFF dashboard gateway.
 * Deploy this project as a Web App that executes as the owner.
 * Set Script Property DASHBOARD_GATEWAY_TOKEN before deployment.
 */
const DASHBOARD_SHEET_ID = '1f3hUvWaA9QM3T0WWjPX2cgPEXMesmmDIUX90UqBU1vY';
const DASHBOARD_SHEET_NAME = 'Tóm tắt';
const DASHBOARD_TIMEZONE = 'Asia/Ho_Chi_Minh';
const KOC_ACTIVITY_LOG_SHEET_ID = '1kAAg1LVdvaPyDIp4GWvt9E7oN4mwreP6wnPFaTYrZ54';

function doPost(e) {
  const expectedToken = PropertiesService.getScriptProperties().getProperty('DASHBOARD_GATEWAY_TOKEN');
  const suppliedToken = String(e?.parameter?.token || '');
  if (!expectedToken || suppliedToken !== expectedToken) return jsonOutput({ ok: false, error: 'Unauthorized.' });

  try {
    const body = JSON.parse(e?.postData?.contents || '{}');
    const logBook = SpreadsheetApp.openById(KOC_ACTIVITY_LOG_SHEET_ID);
    const requestsSheet = logBook.getSheetByName('Requests');
    const linksSheet = logBook.getSheetByName('Links');
    if (!requestsSheet) throw new Error('Requests tab missing.');

    if (body.action === 'update_shortlink_timing') {
      const requestId = String(body.requestId || '').trim();
      const timings = body.timings || {};
      if (!/^[0-9a-f-]{36}$/i.test(requestId)) {
        return jsonOutput({ ok: false, error: 'Invalid request ID.' });
      }

      for (let attempt = 0; attempt < 20; attempt += 1) {
        const lock = LockService.getScriptLock();
        lock.waitLock(10000);
        let updated = false;
        try {
          const lastRow = requestsSheet.getLastRow();
          if (lastRow >= 2) {
            const match = requestsSheet
              .getRange(2, 1, lastRow - 1, 1)
              .createTextFinder(requestId)
              .matchEntireCell(true)
              .findNext();
            if (match) {
              requestsSheet.getRange(match.getRow(), 8, 1, 3).setValues([[
                safeDurationMs_(timings.clientClickToResponseMs),
                safeDurationMs_(timings.wrapperResolveWallMs),
                safeDurationMs_(timings.shopeeApiWallMs)
              ]]);
              updated = true;
            }
          }
        } finally {
          lock.releaseLock();
        }
        if (updated) return jsonOutput({ ok: true, requestId: requestId });
        if (attempt < 19) Utilities.sleep(200);
      }
      return jsonOutput({ ok: false, error: 'Request log not found.' });
    }

    if (body.action !== 'log_shortlink_request' || !body.request?.requestId || !Array.isArray(body.links)) {
      return jsonOutput({ ok: false, error: 'Invalid log payload.' });
    }
    if (!linksSheet) throw new Error('Links tab missing.');

    const request = body.request;
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      requestsSheet.appendRow([
        safeLogCell_(request.requestId), safeLogCell_(request.createdAt), safeLogCell_(request.kocSubId1),
        safeLogCell_(request.mode), safeLogCell_(request.originalText), Number(request.inputCount) || 0,
        safeLogCell_(request.resultSummary), '', safeDurationMs_(request.wrapperResolveWallMs), safeDurationMs_(request.shopeeApiWallMs)
      ]);
      if (body.links.length) {
        const values = body.links.map(item => {
          const ids = Array.isArray(item.subIds) ? item.subIds : [];
          return [
            safeLogCell_(item.requestId), safeLogCell_(item.createdAt), safeLogCell_(item.kocSubId1), safeLogCell_(item.mode), Number(item.itemIndex) || 0,
            safeLogCell_(item.originalUrl), safeLogCell_(ids[0] || ''), safeLogCell_(ids[1] || ''), safeLogCell_(ids[2] || ''), safeLogCell_(ids[3] || ''),
            safeLogCell_(item.shortLink || ''), safeLogCell_(item.status || ''), safeLogCell_(item.errorMessage || '')
          ];
        });
        linksSheet.getRange(linksSheet.getLastRow() + 1, 1, values.length, values[0].length).setValues(values);
      }
    } finally {
      lock.releaseLock();
    }
    return jsonOutput({ ok: true, requestId: request.requestId, linksLogged: body.links.length });
  } catch (error) {
    console.error('Central KOC activity log failed', error);
    return jsonOutput({ ok: false, error: 'Could not save activity log.' });
  }
}

function safeLogCell_(value) {
  const text = String(value == null ? '' : value);
  return /^[=+@]/.test(text) ? "'" + text : text;
}

function safeDurationMs_(value) {
  if (value === null || value === undefined || value === '') return '';
  const duration = Number(value);
  return Number.isFinite(duration) && duration >= 0 && duration <= 600000
    ? Math.round(duration)
    : '';
}

function doGet(e) {
  const expectedToken = PropertiesService.getScriptProperties().getProperty('DASHBOARD_GATEWAY_TOKEN');
  const suppliedToken = String(e?.parameter?.token || '');
  if (!expectedToken || suppliedToken !== expectedToken) {
    return jsonOutput({ ok: false, error: 'Unauthorized.' });
  }

  if (String(e.parameter.view || '') === 'reconciliation') {
    return getReconciliationData_(e);
  }

  const start = String(e.parameter.start || '');
  const end = String(e.parameter.end || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    return jsonOutput({ ok: false, error: 'Khoảng ngày không hợp lệ.' });
  }

  try {
    const sheet = SpreadsheetApp.openById(DASHBOARD_SHEET_ID).getSheetByName(DASHBOARD_SHEET_NAME);
    if (!sheet) throw new Error('Không tìm thấy tab ' + DASHBOARD_SHEET_NAME);

    const lastRow = sheet.getLastRow();
    const rows = lastRow < 2 ? [] : sheet.getRange(2, 1, lastRow - 1, 15).getValues();
    const updatedAt = rows.length ? formatUpdatedAt(rows[0][0]) : null;
    const rangeLength = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) + 1;
    const previousEnd = addDays(start, -1);
    const previousStart = addDays(previousEnd, -(rangeLength - 1));
    const currentByDate = {};
    const previousByDate = {};
    let latestOrderDate = null;

    rows.forEach(row => {
      const status = String(row[2] == null ? '' : row[2]).trim().toLocaleLowerCase('vi');
      if (status === 'đã hủy') return;

      const date = dateKey(row[1]);
      if (!date) return;
      if (!latestOrderDate || date > latestOrderDate) latestOrderDate = date;

      let bucket = null;
      if (date >= start && date <= end) bucket = currentByDate;
      else if (date >= previousStart && date <= previousEnd) bucket = previousByDate;
      if (!bucket) return;

      const item = bucket[date] || { date: date, orders: 0, orderValue: 0, estimatedCommission: 0 };
      item.orders += numeric(row[10]); // K: Đơn hàng
      item.orderValue += numeric(row[11]); // L: Giá trị đơn hàng (₫)
      item.estimatedCommission += numeric(row[14]); // O: Tổng hoa hồng sản phẩm (₫)
      bucket[date] = item;
    });

    const days = Object.keys(currentByDate).sort().map(date => currentByDate[date]);
    const previousDays = Object.keys(previousByDate).map(date => previousByDate[date]);
    const totals = sumDays(days);
    const previousTotals = sumDays(previousDays);
    totals.estimatedRate = totals.orderValue ? totals.estimatedCommission / totals.orderValue : 0;
    previousTotals.estimatedRate = previousTotals.orderValue
      ? previousTotals.estimatedCommission / previousTotals.orderValue
      : 0;

    return jsonOutput({
      ok: true,
      start: start,
      end: end,
      updatedAt: updatedAt,
      latestOrderDate: latestOrderDate,
      totals: totals,
      previousStart: previousStart,
      previousEnd: previousEnd,
      changes: {
        orders: relativeChange(totals.orders, previousTotals.orders),
        orderValue: relativeChange(totals.orderValue, previousTotals.orderValue),
        estimatedCommission: relativeChange(totals.estimatedCommission, previousTotals.estimatedCommission),
        estimatedRate: relativeChange(totals.estimatedRate, previousTotals.estimatedRate)
      },
      days: days
    });
  } catch (error) {
    console.error(error);
    return jsonOutput({ ok: false, error: 'Không đọc được dữ liệu tab Tóm tắt.' });
  }
}

function jsonOutput(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

function dateKey(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, DASHBOARD_TIMEZONE, 'yyyy-MM-dd');
  }
  if (typeof value === 'number' && isFinite(value)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.round(value * 86400000));
    return Utilities.formatDate(date, 'UTC', 'yyyy-MM-dd');
  }
  const text = String(value == null ? '' : value).trim();
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return match[1] + '-' + pad2(match[2]) + '-' + pad2(match[3]);
  match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (match) return match[3] + '-' + pad2(match[1]) + '-' + pad2(match[2]);
  return null;
}

function formatUpdatedAt(value) {
  if (value instanceof Date && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, DASHBOARD_TIMEZONE, 'dd-MM-yyyy HH:mm:ss');
  }
  return value == null || value === '' ? null : String(value);
}

function numeric(value) {
  if (typeof value === 'number' && isFinite(value)) return value;
  if (value == null || value === '') return 0;
  const parsed = Number(String(value).replace(/,/g, '').replace(/₫/g, '').trim());
  return isFinite(parsed) ? parsed : 0;
}

function sumDays(days) {
  return days.reduce((sum, item) => ({
    orders: sum.orders + item.orders,
    orderValue: sum.orderValue + item.orderValue,
    estimatedCommission: sum.estimatedCommission + item.estimatedCommission
  }), { orders: 0, orderValue: 0, estimatedCommission: 0 });
}

function relativeChange(current, previous) {
  return previous ? (current - previous) / Math.abs(previous) : null;
}

function addDays(isoDate, amount) {
  const date = new Date(isoDate + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return Utilities.formatDate(date, 'UTC', 'yyyy-MM-dd');
}

function pad2(value) {
  return String(value).padStart(2, '0');
}


function getReconciliationData_(e) {
  const start = String(e.parameter.start || '');
  const end = String(e.parameter.end || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
    return jsonOutput({ ok: false, error: 'Khoảng ngày không hợp lệ.' });
  }

  try {
    const sheet = SpreadsheetApp.openById(DASHBOARD_SHEET_ID).getSheetByName('Đối soát_ID_List');
    if (!sheet) throw new Error('Không tìm thấy tab Đối soát_ID_List.');

    const lastRow = sheet.getLastRow();
    if (lastRow < 2) return jsonOutput({ ok: true, rows: [] });

    // Cột A có các ngày nghiệp vụ; các công thức ở E/H kéo dài tới hàng 50k.
    // Chỉ đọc đủ tới hàng cuối có ngày để tránh gửi hàng loạt dòng công thức trống.
    const dates = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    let lastDateRow = 1;
    for (let i = dates.length - 1; i >= 0; i--) {
      if (dateKey(dates[i][0])) {
        lastDateRow = i + 2;
        break;
      }
    }
    if (lastDateRow < 2) return jsonOutput({ ok: true, rows: [] });

    const values = sheet.getRange(2, 1, lastDateRow - 1, 8).getValues();
    const rows = [];
    values.forEach((row, index) => {
      const completionDate = dateKey(row[0]);
      if (!completionDate || completionDate < start || completionDate > end) return;

      const reconciliationId = String(row[2] == null ? '' : row[2]).trim();
      const dataMarker = String(row[3] == null ? '' : row[3]).trim();
      const dataReady = dataMarker !== '' && !['no', 'false', '0'].includes(dataMarker.toLowerCase());
      const paid = row[7] === true || String(row[7]).trim().toLowerCase() === 'true';
      let status;
      if (paid) status = 'paid';
      else if (dataReady) status = 'awaiting_payment';
      else if (reconciliationId) status = 'awaiting_data';
      else status = 'awaiting_reconciliation';

      rows.push({
        sourceRow: index + 2,
        completionDate: completionDate,
        reconciliationDate: dateKey(row[1]),
        reconciliationId: reconciliationId || null,
        dataReady: dataReady,
        duplicateCheck: numeric(row[4]),
        netCommissionAfterFee: dataReady ? numeric(row[5]) : null,
        expectedPaymentDate: dateKey(row[6]),
        paid: paid,
        status: status,
        needsReview: paid && !dataReady
      });
    });

    rows.sort((a, b) => b.completionDate.localeCompare(a.completionDate));
    return jsonOutput({ ok: true, start: start, end: end, rows: rows });
  } catch (error) {
    console.error(error);
    return jsonOutput({ ok: false, error: 'Không đọc được tab Đối soát_ID_List.' });
  }
}
