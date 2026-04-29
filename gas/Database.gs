function ensureDatabaseStructure_() {
  const config = getProjectConfig_();

  if (!config.spreadsheetId) {
    return;
  }

  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  spreadsheet.setSpreadsheetTimeZone(config.timeZone);

  upsertSheetStructure_(spreadsheet, APP_CONFIG.sheetNames.users, APP_CONFIG.headers.users);
  upsertSheetStructure_(spreadsheet, APP_CONFIG.sheetNames.scanState, APP_CONFIG.headers.scanState);
  upsertSheetStructure_(spreadsheet, APP_CONFIG.sheetNames.entryLog, APP_CONFIG.headers.entryLog);
  upsertSheetStructure_(spreadsheet, APP_CONFIG.sheetNames.auditLog, APP_CONFIG.headers.auditLog);
}

function upsertSheetStructure_(spreadsheet, sheetName, headers) {
  let sheet = spreadsheet.getSheetByName(sheetName);

  if (!sheet) {
    sheet = spreadsheet.insertSheet(sheetName);
  }

  const headerRange = sheet.getRange(1, 1, 1, headers.length);
  const existingHeaders = headerRange.getValues()[0];
  let shouldWriteHeaders = false;

  for (let index = 0; index < headers.length; index += 1) {
    if (existingHeaders[index] !== headers[index]) {
      shouldWriteHeaders = true;
      break;
    }
  }

  if (shouldWriteHeaders) {
    headerRange.setValues([headers]);
  }

  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}

function getConfiguredSpreadsheet_() {
  const config = assertProjectConfigured_();
  return SpreadsheetApp.openById(config.spreadsheetId);
}

function getConfiguredQrFolder_() {
  const config = assertProjectConfigured_();
  return DriveApp.getFolderById(config.qrFolderId);
}

function getSheetByName_(sheetName) {
  const sheet = getConfiguredSpreadsheet_().getSheetByName(sheetName);

  if (!sheet) {
    throw new Error('Sheet not found: ' + sheetName);
  }

  return sheet;
}

function mapRowToObject_(headers, row) {
  return headers.reduce(function(result, header, index) {
    result[header] = row[index];
    return result;
  }, {});
}

function findRowByColumnExact_(sheet, columnIndex, value) {
  const matchValue = safeTrim_(value);

  if (!matchValue || sheet.getLastRow() < 2) {
    return null;
  }

  return sheet
    .getRange(2, columnIndex, sheet.getLastRow() - 1, 1)
    .createTextFinder(matchValue)
    .matchEntireCell(true)
    .matchCase(false)
    .findNext();
}

function getUserRecordById_(userId) {
  const normalizedUserId = safeTrim_(userId).toUpperCase();
  const cached = CacheScanService.getUser(normalizedUserId);

  if (cached) {
    return cached;
  }

  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const match = findRowByColumnExact_(sheet, 1, normalizedUserId);

  if (!match) {
    return null;
  }

  const row = sheet.getRange(match.getRow(), 1, 1, APP_CONFIG.headers.users.length).getValues()[0];
  const record = mapRowToObject_(APP_CONFIG.headers.users, row);
  CacheScanService.putUser(record);

  return record;
}

function getUserRecordByEmail_(email) {
  const normalizedEmail = safeTrim_(email).toLowerCase();

  if (!normalizedEmail) {
    return null;
  }

  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const match = findRowByColumnExact_(sheet, 3, normalizedEmail);

  if (!match) {
    return null;
  }

  const row = sheet.getRange(match.getRow(), 1, 1, APP_CONFIG.headers.users.length).getValues()[0];
  const record = mapRowToObject_(APP_CONFIG.headers.users, row);
  CacheScanService.putUser(record);

  return record;
}

function cacheUserRecord_(record) {
  if (!record || !record.user_id) {
    return;
  }

  CacheScanService.putUser(record);
}

function appendUserRecord_(record) {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const row = [
    record.user_id,
    record.name,
    record.email,
    record.qr_payload,
    record.qr_file_id,
    record.qr_file_url,
    record.is_active,
    record.created_at,
    record.updated_at,
  ];

  sheet.appendRow(row);
  cacheUserRecord_(record);
}

function getScanStateByUserId_(userId) {
  const normalizedUserId = safeTrim_(userId).toUpperCase();
  const cached = CacheScanService.getScanState(normalizedUserId);

  if (cached) {
    return cached;
  }

  const sheet = getSheetByName_(APP_CONFIG.sheetNames.scanState);
  const match = findRowByColumnExact_(sheet, 1, normalizedUserId);

  if (!match) {
    return null;
  }

  const row = sheet.getRange(match.getRow(), 1, 1, APP_CONFIG.headers.scanState.length).getValues()[0];
  const record = mapRowToObject_(APP_CONFIG.headers.scanState, row);
  CacheScanService.putScanState(record);

  return record;
}

function upsertScanState_(record) {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.scanState);
  const rowValues = [
    record.user_id,
    record.last_status,
    record.last_scan_time,
    record.last_scan_iso,
    record.last_event_id,
    record.last_raw_qr,
    record.updated_at,
  ];
  const match = findRowByColumnExact_(sheet, 1, record.user_id);

  if (match) {
    sheet.getRange(match.getRow(), 1, 1, rowValues.length).setValues([rowValues]);
    CacheScanService.putScanState(record);
    return;
  }

  sheet.appendRow(rowValues);
  CacheScanService.putScanState(record);
}

function appendEntryLog_(record) {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.entryLog);
  sheet.appendRow([
    record.event_id,
    record.user_id,
    record.name,
    record.timestamp,
    record.timestamp_iso,
    record.status,
    record.raw_qr,
    record.scanner_label,
    record.scanner_user_agent,
    record.scanner_latitude,
    record.scanner_longitude,
    record.geolocation_distance_meters,
    record.geolocation_result,
  ]);
}

function appendAuditLog_(record) {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.auditLog);
  sheet.appendRow([
    record.event_id,
    record.user_id,
    record.timestamp,
    record.timestamp_iso,
    record.result,
    record.message,
    record.raw_qr,
    record.scanner_label,
    record.scanner_user_agent,
    record.scanner_latitude,
    record.scanner_longitude,
    record.geolocation_distance_meters,
    record.geolocation_result,
  ]);
}

function getRecentUsers(limit) {
  const status = getProjectStatus();

  if (!status.ready) {
    return [];
  }

  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const totalRows = Math.max(sheet.getLastRow() - 1, 0);
  const safeLimit = Math.min(Math.max(Number(limit) || 10, 1), 50);

  if (totalRows === 0) {
    return [];
  }

  const startRow = Math.max(sheet.getLastRow() - safeLimit + 1, 2);
  const rowCount = sheet.getLastRow() - startRow + 1;
  const rows = sheet.getRange(startRow, 1, rowCount, APP_CONFIG.headers.users.length).getValues();

  return rows
    .map(function(row) {
      return normalizeUserRecordForClient_(mapRowToObject_(APP_CONFIG.headers.users, row));
    })
    .reverse();
}

function searchUsers(params) {
  const status = getProjectStatus();

  if (!status.ready) {
    return buildEmptyUserSearchResult_();
  }

  ensureDatabaseStructure_();

  const config = assertProjectConfigured_();
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const totalRows = Math.max(sheet.getLastRow() - 1, 0);
  const filters = normalizeUserSearchFilters_(params || {});
  const limit = normalizeResultLimit_(params && params.limit, 25, 100);
  const offset = Math.max(Number(params && params.offset) || 0, 0);

  if (totalRows === 0) {
    return {
      ready: true,
      total: 0,
      offset: offset,
      limit: limit,
      returned: 0,
      hasMore: false,
      users: [],
    };
  }

  const rows = sheet.getRange(2, 1, totalRows, APP_CONFIG.headers.users.length).getValues();
  const users = [];
  let matchedCount = 0;

  rows.forEach(function(row) {
    const record = mapRowToObject_(APP_CONFIG.headers.users, row);

    if (!matchesUserSearchFilters_(record, filters, config.timeZone)) {
      return;
    }

    matchedCount += 1;

    if (matchedCount > offset && users.length < limit) {
      users.push(normalizeUserRecordForClient_(record));
    }
  });

  return {
    ready: true,
    total: matchedCount,
    offset: offset,
    limit: limit,
    returned: users.length,
    hasMore: offset + users.length < matchedCount,
    users: users,
  };
}

function buildEmptyUserSearchResult_() {
  return {
    ready: false,
    total: 0,
    offset: 0,
    limit: 0,
    returned: 0,
    hasMore: false,
    users: [],
  };
}

function normalizeUserSearchFilters_(params) {
  return {
    userId: safeTrim_(params.userId || params.user_id).toUpperCase(),
    name: safeTrim_(params.name).toLowerCase(),
    email: safeTrim_(params.email).toLowerCase(),
    activeStatus: safeTrim_(params.activeStatus || params.status).toLowerCase(),
    dateFrom: safeTrim_(params.dateFrom || params.createdDateFrom),
    dateTo: safeTrim_(params.dateTo || params.createdDateTo),
    timeFrom: safeTrim_(params.timeFrom || params.createdTimeFrom),
    timeTo: safeTrim_(params.timeTo || params.createdTimeTo),
  };
}

function matchesUserSearchFilters_(record, filters, timeZone) {
  const userId = safeTrim_(record.user_id).toUpperCase();
  const name = safeTrim_(record.name).toLowerCase();
  const email = safeTrim_(record.email).toLowerCase();

  if (filters.userId && userId.indexOf(filters.userId) === -1) {
    return false;
  }

  if (filters.name && name.indexOf(filters.name) === -1) {
    return false;
  }

  if (filters.email && email.indexOf(filters.email) === -1) {
    return false;
  }

  if (filters.activeStatus === 'active' && !normalizeBoolean_(record.is_active, true)) {
    return false;
  }

  if (filters.activeStatus === 'inactive' && normalizeBoolean_(record.is_active, true)) {
    return false;
  }

  const createdAt = asDate_(record.created_at) || asDate_(record.updated_at);

  if (!matchesDateAndTimeFilters_(createdAt, filters.dateFrom, filters.dateTo, filters.timeFrom, filters.timeTo, timeZone)) {
    return false;
  }

  return true;
}

function setUserActive(userId, isActive) {
  assertProjectConfigured_();
  ensureDatabaseStructure_();

  const normalizedUserId = safeTrim_(userId).toUpperCase();
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const match = findRowByColumnExact_(sheet, 1, normalizedUserId);

  if (!match) {
    throw new Error('User record was not found.');
  }

  const active = normalizeBoolean_(isActive, true);
  const now = new Date();
  sheet.getRange(match.getRow(), 7, 1, 3).setValues([[active, sheet.getRange(match.getRow(), 8).getValue(), now]]);

  const row = sheet.getRange(match.getRow(), 1, 1, APP_CONFIG.headers.users.length).getValues()[0];
  const record = mapRowToObject_(APP_CONFIG.headers.users, row);
  CacheScanService.putUser(record);
  logAdminAudit_(normalizedUserId, active ? 'USER_ENABLED' : 'USER_DISABLED', 'User active status updated.');

  return normalizeUserRecordForClient_(record);
}

function bulkSetUserActive(params) {
  assertProjectConfigured_();
  ensureDatabaseStructure_();

  const userIds = parseUserIdList_(params && (params.userIds || params.userIdList || params.userId));
  const active = normalizeBoolean_(params && params.isActive, true);

  if (userIds.length === 0) {
    throw new Error('Select at least one user before applying a bulk action.');
  }

  const results = [];

  userIds.forEach(function(userId) {
    try {
      const user = setUserActive(userId, active);
      results.push({
        userId: user.userId,
        ok: true,
        action: active ? 'enabled' : 'disabled',
        user: user,
      });
    } catch (error) {
      results.push({
        userId: safeTrim_(userId).toUpperCase(),
        ok: false,
        action: active ? 'enable_failed' : 'disable_failed',
        message: error.message || 'User update failed.',
      });
    }
  });

  return summarizeBulkResults_(results);
}

function deleteUser(userId) {
  assertProjectConfigured_();
  ensureDatabaseStructure_();

  const normalizedUserId = safeTrim_(userId).toUpperCase();
  const usersSheet = getSheetByName_(APP_CONFIG.sheetNames.users);
  const userMatch = findRowByColumnExact_(usersSheet, 1, normalizedUserId);

  if (!userMatch) {
    throw new Error('User record was not found.');
  }

  usersSheet.deleteRow(userMatch.getRow());

  const stateSheet = getSheetByName_(APP_CONFIG.sheetNames.scanState);
  const stateMatch = findRowByColumnExact_(stateSheet, 1, normalizedUserId);

  if (stateMatch) {
    stateSheet.deleteRow(stateMatch.getRow());
  }

  CacheScanService.removeUser(normalizedUserId);
  CacheScanService.removeScanState(normalizedUserId);
  logAdminAudit_(normalizedUserId, 'USER_REMOVED', 'User record removed by admin.');

  return {
    userId: normalizedUserId,
    removed: true,
  };
}

function bulkDeleteUsers(params) {
  assertProjectConfigured_();
  ensureDatabaseStructure_();

  const userIds = parseUserIdList_(params && (params.userIds || params.userIdList || params.userId));

  if (userIds.length === 0) {
    throw new Error('Select at least one user before applying a bulk action.');
  }

  const results = [];

  userIds.forEach(function(userId) {
    try {
      const result = deleteUser(userId);
      results.push({
        userId: result.userId,
        ok: true,
        action: 'removed',
      });
    } catch (error) {
      results.push({
        userId: safeTrim_(userId).toUpperCase(),
        ok: false,
        action: 'remove_failed',
        message: error.message || 'User removal failed.',
      });
    }
  });

  return summarizeBulkResults_(results);
}

function getAttendanceReport(params) {
  const status = getProjectStatus();

  if (!status.ready) {
    return {
      ready: false,
      daily: buildEmptyReport_(),
      weekly: buildEmptyReport_(),
      users: [],
    };
  }

  ensureDatabaseStructure_();

  const config = assertProjectConfigured_();
  const users = readUsersForReport_();
  const stateByUserId = readStateMapForReport_();
  const logSheet = getSheetByName_(APP_CONFIG.sheetNames.entryLog);
  const todayKey = Utilities.formatDate(new Date(), config.timeZone, 'yyyy-MM-dd');
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const daily = buildEmptyReport_();
  const weekly = buildEmptyReport_();

  users.forEach(function(user) {
    daily.usersById[user.userId] = buildUserReportRow_(user, stateByUserId[user.userId]);
    weekly.usersById[user.userId] = buildUserReportRow_(user, stateByUserId[user.userId]);
  });

  if (logSheet.getLastRow() > 1) {
    const rows = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, APP_CONFIG.headers.entryLog.length).getValues();

    rows.forEach(function(row) {
      const userId = safeTrim_(row[1]).toUpperCase();
      const timestamp = asDate_(row[3]) || asDate_(row[4]);
      const statusValue = safeTrim_(row[5]).toUpperCase();

      if (!userId || !timestamp) {
        return;
      }

      if (Utilities.formatDate(timestamp, config.timeZone, 'yyyy-MM-dd') === todayKey) {
        addLogToReport_(daily, userId, row[2], timestamp, statusValue);
      }

      if (timestamp.getTime() >= weekStart.getTime()) {
        addLogToReport_(weekly, userId, row[2], timestamp, statusValue);
      }
    });
  }

  return {
    ready: true,
    generatedAtIso: new Date().toISOString(),
    daily: finalizeReport_(daily),
    weekly: finalizeReport_(weekly),
  };
}

function getFilteredAttendanceReport(params) {
  const status = getProjectStatus();

  if (!status.ready) {
    return {
      ready: false,
      summary: buildReportSummary_(),
      users: [],
      logs: [],
      csv: '',
    };
  }

  ensureDatabaseStructure_();

  const config = assertProjectConfigured_();
  const filters = normalizeReportFilters_(params || {});
  const limit = normalizeResultLimit_(params && params.limit, 100, 500);
  const offset = Math.max(Number(params && params.offset) || 0, 0);
  const reportType = normalizeReportType_(params && params.reportType);
  const userMap = readUserMapForReports_();
  const logSheet = getSheetByName_(APP_CONFIG.sheetNames.entryLog);
  const summary = buildReportSummary_();
  const usersById = {};
  const logs = [];
  let matchedCount = 0;

  if (logSheet.getLastRow() > 1) {
    const rows = logSheet.getRange(2, 1, logSheet.getLastRow() - 1, APP_CONFIG.headers.entryLog.length).getValues();

    rows.forEach(function(row) {
      const log = normalizeEntryLogRowForReport_(row, userMap);

      if (!matchesReportFilters_(log, filters, config.timeZone)) {
        return;
      }

      matchedCount += 1;
      addLogToFilteredSummary_(summary, usersById, log);

      if (matchedCount > offset && logs.length < limit) {
        logs.push(log);
      }
    });
  }

  summary.uniqueUsers = Object.keys(usersById).length;

  const users = Object.keys(usersById)
    .map(function(userId) {
      return usersById[userId];
    })
    .sort(function(a, b) {
      if (b.scans !== a.scans) {
        return b.scans - a.scans;
      }

      return a.name.localeCompare(b.name);
    });

  return {
    ready: true,
    generatedAtIso: new Date().toISOString(),
    reportType: reportType,
    totalMatched: matchedCount,
    offset: offset,
    limit: limit,
    returned: logs.length,
    hasMore: offset + logs.length < matchedCount,
    summary: summary,
    users: users,
    logs: logs,
    csv: buildFilteredReportCsv_(reportType, summary, users, logs),
  };
}

function normalizeReportFilters_(params) {
  return {
    userId: safeTrim_(params.userId || params.user_id).toUpperCase(),
    name: safeTrim_(params.name).toLowerCase(),
    email: safeTrim_(params.email).toLowerCase(),
    status: safeTrim_(params.status).toUpperCase(),
    dateFrom: safeTrim_(params.dateFrom),
    dateTo: safeTrim_(params.dateTo),
    timeFrom: safeTrim_(params.timeFrom),
    timeTo: safeTrim_(params.timeTo),
  };
}

function normalizeReportType_(value) {
  const reportType = safeTrim_(value).toLowerCase();

  if (reportType === 'user' || reportType === 'logs') {
    return reportType;
  }

  return 'overall';
}

function buildReportSummary_() {
  return {
    totalScans: 0,
    inScans: 0,
    outScans: 0,
    uniqueUsers: 0,
    firstScanIso: '',
    lastScanIso: '',
  };
}

function readUserMapForReports_() {
  const users = readUsersForReport_();

  return users.reduce(function(result, user) {
    result[user.userId] = user;
    return result;
  }, {});
}

function normalizeEntryLogRowForReport_(row, userMap) {
  const userId = safeTrim_(row[1]).toUpperCase();
  const timestamp = asDate_(row[3]) || asDate_(row[4]);
  const user = userMap[userId] || {
    userId: userId,
    name: safeTrim_(row[2]),
    email: '',
    isActive: true,
  };

  return {
    eventId: safeTrim_(row[0]),
    userId: userId,
    name: safeTrim_(user.name || row[2]),
    email: safeTrim_(user.email),
    isActive: user.isActive !== false,
    timestampIso: timestamp ? timestamp.toISOString() : safeTrim_(row[4]),
    timestamp: timestamp,
    status: safeTrim_(row[5]).toUpperCase(),
    scannerLabel: safeTrim_(row[7]),
    geolocationResult: safeTrim_(row[12]),
    geolocationDistanceMeters: row[11] === null || row[11] === undefined ? '' : row[11],
  };
}

function matchesReportFilters_(log, filters, timeZone) {
  if (!log.userId || !log.timestamp) {
    return false;
  }

  if (filters.userId && log.userId.indexOf(filters.userId) === -1) {
    return false;
  }

  if (filters.name && safeTrim_(log.name).toLowerCase().indexOf(filters.name) === -1) {
    return false;
  }

  if (filters.email && safeTrim_(log.email).toLowerCase().indexOf(filters.email) === -1) {
    return false;
  }

  if (filters.status && log.status !== filters.status) {
    return false;
  }

  return matchesDateAndTimeFilters_(
    log.timestamp,
    filters.dateFrom,
    filters.dateTo,
    filters.timeFrom,
    filters.timeTo,
    timeZone
  );
}

function addLogToFilteredSummary_(summary, usersById, log) {
  summary.totalScans += 1;

  if (log.status === 'IN') {
    summary.inScans += 1;
  } else if (log.status === 'OUT') {
    summary.outScans += 1;
  }

  if (!summary.firstScanIso || log.timestampIso < summary.firstScanIso) {
    summary.firstScanIso = log.timestampIso;
  }

  if (!summary.lastScanIso || log.timestampIso > summary.lastScanIso) {
    summary.lastScanIso = log.timestampIso;
  }

  if (!usersById[log.userId]) {
    usersById[log.userId] = {
      userId: log.userId,
      name: log.name,
      email: log.email,
      isActive: log.isActive,
      scans: 0,
      inScans: 0,
      outScans: 0,
      lastStatus: '',
      lastSeenIso: '',
    };
  }

  const userRow = usersById[log.userId];
  userRow.scans += 1;
  userRow.lastStatus = log.status;
  userRow.lastSeenIso = log.timestampIso;

  if (log.status === 'IN') {
    userRow.inScans += 1;
  } else if (log.status === 'OUT') {
    userRow.outScans += 1;
  }
}

function readUsersForReport_() {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.users);

  if (sheet.getLastRow() < 2) {
    return [];
  }

  return sheet
    .getRange(2, 1, sheet.getLastRow() - 1, APP_CONFIG.headers.users.length)
    .getValues()
    .map(function(row) {
      const record = mapRowToObject_(APP_CONFIG.headers.users, row);
      return {
        userId: safeTrim_(record.user_id).toUpperCase(),
        name: safeTrim_(record.name),
        email: safeTrim_(record.email),
        isActive: normalizeBoolean_(record.is_active, true),
      };
    });
}

function readStateMapForReport_() {
  const sheet = getSheetByName_(APP_CONFIG.sheetNames.scanState);
  const stateByUserId = {};

  if (sheet.getLastRow() < 2) {
    return stateByUserId;
  }

  sheet
    .getRange(2, 1, sheet.getLastRow() - 1, APP_CONFIG.headers.scanState.length)
    .getValues()
    .forEach(function(row) {
      const userId = safeTrim_(row[0]).toUpperCase();

      if (userId) {
        stateByUserId[userId] = {
          lastStatus: safeTrim_(row[1]).toUpperCase(),
          lastSeenIso: toIsoString_(row[2]) || safeTrim_(row[3]),
        };
      }
    });

  return stateByUserId;
}

function buildEmptyReport_() {
  return {
    totalScans: 0,
    inScans: 0,
    outScans: 0,
    usersById: {},
  };
}

function buildUserReportRow_(user, state) {
  return {
    userId: user.userId,
    name: user.name,
    email: user.email,
    isActive: user.isActive,
    scans: 0,
    inScans: 0,
    outScans: 0,
    lastStatus: state ? state.lastStatus : '',
    lastSeenIso: state ? state.lastSeenIso : '',
  };
}

function addLogToReport_(report, userId, name, timestamp, statusValue) {
  if (!report.usersById[userId]) {
    report.usersById[userId] = buildUserReportRow_(
      {
        userId: userId,
        name: safeTrim_(name),
        email: '',
        isActive: true,
      },
      null
    );
  }

  const row = report.usersById[userId];
  report.totalScans += 1;
  row.scans += 1;
  row.lastSeenIso = timestamp.toISOString();
  row.lastStatus = statusValue;

  if (statusValue === 'IN') {
    report.inScans += 1;
    row.inScans += 1;
  } else if (statusValue === 'OUT') {
    report.outScans += 1;
    row.outScans += 1;
  }
}

function finalizeReport_(report) {
  const users = Object.keys(report.usersById)
    .map(function(userId) {
      return report.usersById[userId];
    })
    .sort(function(a, b) {
      if (b.scans !== a.scans) {
        return b.scans - a.scans;
      }

      return a.name.localeCompare(b.name);
    });

  return {
    totalScans: report.totalScans,
    inScans: report.inScans,
    outScans: report.outScans,
    users: users,
  };
}

function normalizeResultLimit_(value, fallback, maximum) {
  return Math.min(Math.max(Number(value) || fallback, 1), maximum);
}

function parseUserIdList_(value) {
  const rawItems = Array.isArray(value)
    ? value
    : safeTrim_(value)
        .split(/[\s,]+/)
        .filter(Boolean);
  const seen = {};
  const userIds = [];

  rawItems.forEach(function(item) {
    const userId = safeTrim_(item).toUpperCase();

    if (userId && !seen[userId]) {
      seen[userId] = true;
      userIds.push(userId);
    }
  });

  return userIds.slice(0, 100);
}

function summarizeBulkResults_(results) {
  return {
    requested: results.length,
    successCount: results.filter(function(item) {
      return item.ok;
    }).length,
    failureCount: results.filter(function(item) {
      return !item.ok;
    }).length,
    results: results,
  };
}

function matchesDateAndTimeFilters_(timestamp, dateFrom, dateTo, timeFrom, timeTo, timeZone) {
  if (!timestamp) {
    return !(dateFrom || dateTo || timeFrom || timeTo);
  }

  const dateKey = Utilities.formatDate(timestamp, timeZone, 'yyyy-MM-dd');
  const timeKey = Utilities.formatDate(timestamp, timeZone, 'HH:mm');

  if (dateFrom && dateKey < dateFrom) {
    return false;
  }

  if (dateTo && dateKey > dateTo) {
    return false;
  }

  if (timeFrom && timeTo && timeFrom > timeTo) {
    return timeKey >= timeFrom || timeKey <= timeTo;
  }

  if (timeFrom && timeKey < timeFrom) {
    return false;
  }

  if (timeTo && timeKey > timeTo) {
    return false;
  }

  return true;
}

function buildFilteredReportCsv_(reportType, summary, users, logs) {
  if (reportType === 'logs') {
    return buildCsv_(
      ['Event ID', 'User ID', 'Name', 'Email', 'Timestamp', 'Status', 'Scanner', 'Geolocation', 'Distance Meters'],
      logs.map(function(log) {
        return [
          log.eventId,
          log.userId,
          log.name,
          log.email,
          log.timestampIso,
          log.status,
          log.scannerLabel,
          log.geolocationResult,
          log.geolocationDistanceMeters,
        ];
      })
    );
  }

  if (reportType === 'user') {
    return buildCsv_(
      ['User ID', 'Name', 'Email', 'Scans', 'IN', 'OUT', 'Last Status', 'Last Seen'],
      users.map(function(user) {
        return [
          user.userId,
          user.name,
          user.email,
          user.scans,
          user.inScans,
          user.outScans,
          user.lastStatus,
          user.lastSeenIso,
        ];
      })
    );
  }

  return buildCsv_(
    ['Metric', 'Value'],
    [
      ['Total Scans', summary.totalScans],
      ['IN Scans', summary.inScans],
      ['OUT Scans', summary.outScans],
      ['Unique Users', summary.uniqueUsers],
      ['First Scan', summary.firstScanIso],
      ['Last Scan', summary.lastScanIso],
    ]
  );
}

function buildCsv_(headers, rows) {
  return [headers]
    .concat(rows)
    .map(function(row) {
      return row.map(csvEscape_).join(',');
    })
    .join('\n');
}

function csvEscape_(value) {
  const text = value === null || value === undefined ? '' : String(value);

  if (/[",\r\n]/.test(text)) {
    return '"' + text.replace(/"/g, '""') + '"';
  }

  return text;
}

function logAdminAudit_(userId, resultCode, message) {
  try {
    const now = new Date();
    appendAuditLog_({
      event_id: generateEventId_(),
      user_id: safeTrim_(userId).toUpperCase(),
      timestamp: now,
      timestamp_iso: now.toISOString(),
      result: resultCode,
      message: message,
      raw_qr: '',
      scanner_label: 'Admin Console',
      scanner_user_agent: '',
      scanner_latitude: '',
      scanner_longitude: '',
      geolocation_distance_meters: '',
      geolocation_result: '',
    });
  } catch (error) {
    // Admin audit rows are helpful but should not block moderation actions.
  }
}
