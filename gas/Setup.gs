function bootstrapProject() {
  const properties = PropertiesService.getScriptProperties();
  const current = getProjectConfig_();
  const updates = {};
  let spreadsheetId = current.spreadsheetId;
  let qrFolderId = current.qrFolderId;

  if (!spreadsheetId) {
    const spreadsheet = SpreadsheetApp.create('QR Entry Logger');
    spreadsheetId = spreadsheet.getId();
    updates.spreadsheetId = spreadsheetId;
  }

  if (!qrFolderId) {
    const folder = DriveApp.createFolder('QR Codes');
    qrFolderId = folder.getId();
    updates.qrFolderId = qrFolderId;
  }

  if (!properties.getProperty('APP_TIMEZONE')) {
    updates.timeZone = Session.getScriptTimeZone() || APP_CONFIG.defaults.timeZone;
  }

  if (!properties.getProperty('DUPLICATE_WINDOW_MS')) {
    updates.duplicateWindowMs = APP_CONFIG.defaults.duplicateWindowMs;
  }

  if (!properties.getProperty('QR_IMAGE_SIZE_PX')) {
    updates.qrImageSizePx = APP_CONFIG.defaults.qrImageSizePx;
  }

  if (!properties.getProperty('SHARE_QR_WITH_LINK')) {
    updates.shareQrWithLink = APP_CONFIG.defaults.shareQrWithLink;
  }

  if (!properties.getProperty('GEOLOCATION_ENABLED')) {
    updates.geolocationEnabled = APP_CONFIG.defaults.geolocationEnabled;
  }

  if (!properties.getProperty('GEOLOCATION_RADIUS_METERS')) {
    updates.geolocationRadiusMeters = APP_CONFIG.defaults.geolocationRadiusMeters;
  }

  ensureQrSigningSecret_();
  persistProjectConfig_(updates);
  ensureDatabaseStructure_();

  return getProjectStatus();
}

function connectToExistingResources(spreadsheetId, qrFolderId) {
  const trimmedSpreadsheetId = safeTrim_(spreadsheetId);
  const trimmedFolderId = safeTrim_(qrFolderId);

  if (!trimmedSpreadsheetId || !trimmedFolderId) {
    throw new Error('Both spreadsheetId and qrFolderId are required.');
  }

  SpreadsheetApp.openById(trimmedSpreadsheetId);
  DriveApp.getFolderById(trimmedFolderId);

  persistProjectConfig_({
    spreadsheetId: trimmedSpreadsheetId,
    qrFolderId: trimmedFolderId,
  });

  ensureQrSigningSecret_();
  ensureDatabaseStructure_();

  return getProjectStatus();
}

function getProjectStatus() {
  const config = getProjectConfig_();
  const ready = Boolean(config.spreadsheetId && config.qrFolderId);
  let spreadsheetUrl = '';
  let qrFolderUrl = '';

  if (ready) {
    try {
      const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
      spreadsheet.setSpreadsheetTimeZone(config.timeZone);
      spreadsheetUrl = spreadsheet.getUrl();
    } catch (error) {
      spreadsheetUrl = '';
    }

    try {
      qrFolderUrl = DriveApp.getFolderById(config.qrFolderId).getUrl();
    } catch (error) {
      qrFolderUrl = '';
    }
  }

  return {
    ready: ready,
    spreadsheetId: config.spreadsheetId,
    qrFolderId: config.qrFolderId,
    spreadsheetUrl: spreadsheetUrl,
    qrFolderUrl: qrFolderUrl,
    duplicateWindowSeconds: Math.floor(config.duplicateWindowMs / 1000),
    qrImageSizePx: config.qrImageSizePx,
    shareQrWithLink: config.shareQrWithLink,
    timeZone: config.timeZone,
    adminAccessEnabled: isAdminAccessEnabled_(),
    adminAccessConfigured: isAdminAccessEnabled_(),
    adminSessionTtlSeconds: config.adminSessionTtlSeconds,
    qrSigningEnabled: Boolean(getQrSigningSecret_()),
    geolocation: getGeolocationSettingsForClient_(),
    sheetNames: APP_CONFIG.sheetNames,
  };
}

function updateGeolocationSettings(params) {
  const enabledValue = Object.prototype.hasOwnProperty.call(params, 'enabled')
    ? params.enabled
    : params.geolocationEnabled;
  const latitudeValue = Object.prototype.hasOwnProperty.call(params, 'latitude')
    ? params.latitude
    : params.geolocationLatitude;
  const longitudeValue = Object.prototype.hasOwnProperty.call(params, 'longitude')
    ? params.longitude
    : params.geolocationLongitude;
  const radiusValue = Object.prototype.hasOwnProperty.call(params, 'radiusMeters')
    ? params.radiusMeters
    : params.geolocationRadiusMeters;
  const enabled = normalizeBoolean_(
    enabledValue,
    APP_CONFIG.defaults.geolocationEnabled
  );
  const latitude = toNullableNumber_(latitudeValue);
  const longitude = toNullableNumber_(longitudeValue);
  const radiusMeters = toNumberOrFallback_(
    radiusValue,
    APP_CONFIG.defaults.geolocationRadiusMeters
  );

  if (latitude !== null && (latitude < -90 || latitude > 90)) {
    throw new Error('Latitude must be between -90 and 90.');
  }

  if (longitude !== null && (longitude < -180 || longitude > 180)) {
    throw new Error('Longitude must be between -180 and 180.');
  }

  if (enabled && (latitude === null || longitude === null || radiusMeters <= 0)) {
    throw new Error('Enable geolocation only after setting latitude, longitude, and radius.');
  }

  persistProjectConfig_({
    geolocationEnabled: enabled,
    geolocationLatitude: latitude,
    geolocationLongitude: longitude,
    geolocationRadiusMeters: radiusMeters,
  });

  return getGeolocationSettingsForClient_();
}

function getDashboardSummary() {
  const status = getProjectStatus();

  if (!status.ready) {
    return {
      ready: false,
      totalUsers: 0,
      currentlyInside: 0,
      scansToday: 0,
      scansThisWeek: 0,
    };
  }

  ensureDatabaseStructure_();

  const config = assertProjectConfigured_();
  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  const usersSheet = spreadsheet.getSheetByName(APP_CONFIG.sheetNames.users);
  const stateSheet = spreadsheet.getSheetByName(APP_CONFIG.sheetNames.scanState);
  const logSheet = spreadsheet.getSheetByName(APP_CONFIG.sheetNames.entryLog);
  const todayKey = Utilities.formatDate(new Date(), config.timeZone, 'yyyy-MM-dd');
  const weekStart = new Date();
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);

  const totalUsers = Math.max(usersSheet.getLastRow() - 1, 0);
  let activeUsers = 0;
  let inactiveUsers = 0;
  let currentlyInside = 0;
  let scansToday = 0;
  let scansThisWeek = 0;

  if (usersSheet.getLastRow() > 1) {
    const users = usersSheet
      .getRange(2, 1, usersSheet.getLastRow() - 1, APP_CONFIG.headers.users.length)
      .getValues();

    users.forEach(function(row) {
      if (normalizeBoolean_(row[6], true)) {
        activeUsers += 1;
      } else {
        inactiveUsers += 1;
      }
    });
  }

  if (stateSheet.getLastRow() > 1) {
    const states = stateSheet
      .getRange(2, 1, stateSheet.getLastRow() - 1, APP_CONFIG.headers.scanState.length)
      .getValues();

    states.forEach(function(row) {
      const lastStatus = safeTrim_(row[1]).toUpperCase();
      if (lastStatus === 'IN') {
        currentlyInside += 1;
      }
    });
  }

  if (logSheet.getLastRow() > 1) {
    const timestamps = logSheet.getRange(2, 4, logSheet.getLastRow() - 1, 1).getValues();

    timestamps.forEach(function(row) {
      const timestamp = asDate_(row[0]);
      if (!timestamp) {
        return;
      }

      if (Utilities.formatDate(timestamp, config.timeZone, 'yyyy-MM-dd') === todayKey) {
        scansToday += 1;
      }

      if (timestamp.getTime() >= weekStart.getTime()) {
        scansThisWeek += 1;
      }
    });
  }

  return {
    ready: true,
    totalUsers: totalUsers,
    activeUsers: activeUsers,
    inactiveUsers: inactiveUsers,
    currentlyInside: currentlyInside,
    scansToday: scansToday,
    scansThisWeek: scansThisWeek,
    lastUpdatedIso: new Date().toISOString(),
  };
}
