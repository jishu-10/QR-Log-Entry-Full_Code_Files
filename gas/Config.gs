const APP_CONFIG = Object.freeze({
  defaults: Object.freeze({
    duplicateWindowMs: 10000,
    qrImageSizePx: 400,
    shareQrWithLink: true,
    timeZone: 'Asia/Kolkata',
    geolocationEnabled: false,
    geolocationRadiusMeters: 100,
    adminSessionTtlSeconds: 21600,
    userScanLockWaitMs: 5000,
    userScanLockTtlMs: 15000,
  }),
  sheetNames: Object.freeze({
    users: 'Users',
    scanState: 'Scan_State',
    entryLog: 'Entry_Log',
    auditLog: 'Audit_Log',
  }),
  headers: Object.freeze({
    users: [
      'user_id',
      'name',
      'email',
      'qr_payload',
      'qr_file_id',
      'qr_file_url',
      'is_active',
      'created_at',
      'updated_at',
    ],
    scanState: [
      'user_id',
      'last_status',
      'last_scan_time',
      'last_scan_iso',
      'last_event_id',
      'last_raw_qr',
      'updated_at',
    ],
    entryLog: [
      'event_id',
      'user_id',
      'name',
      'timestamp',
      'timestamp_iso',
      'status',
      'raw_qr',
      'scanner_label',
      'scanner_user_agent',
      'scanner_latitude',
      'scanner_longitude',
      'geolocation_distance_meters',
      'geolocation_result',
    ],
    auditLog: [
      'event_id',
      'user_id',
      'timestamp',
      'timestamp_iso',
      'result',
      'message',
      'raw_qr',
      'scanner_label',
      'scanner_user_agent',
      'scanner_latitude',
      'scanner_longitude',
      'geolocation_distance_meters',
      'geolocation_result',
    ],
  }),
  qrProviders: Object.freeze([
    'https://quickchart.io/qr?text={{TEXT}}&size={{SIZE}}',
    'https://api.qrserver.com/v1/create-qr-code/?size={{SIZE}}x{{SIZE}}&data={{TEXT}}',
  ]),
});

function getProjectConfig_() {
  const properties = PropertiesService.getScriptProperties();

  return {
    spreadsheetId: safeTrim_(properties.getProperty('SPREADSHEET_ID')),
    qrFolderId: safeTrim_(properties.getProperty('QR_FOLDER_ID')),
    duplicateWindowMs: toNumberOrFallback_(
      properties.getProperty('DUPLICATE_WINDOW_MS'),
      APP_CONFIG.defaults.duplicateWindowMs
    ),
    qrImageSizePx: toNumberOrFallback_(
      properties.getProperty('QR_IMAGE_SIZE_PX'),
      APP_CONFIG.defaults.qrImageSizePx
    ),
    shareQrWithLink: normalizeBoolean_(
      properties.getProperty('SHARE_QR_WITH_LINK'),
      APP_CONFIG.defaults.shareQrWithLink
    ),
    timeZone:
      safeTrim_(properties.getProperty('APP_TIMEZONE')) ||
      Session.getScriptTimeZone() ||
      APP_CONFIG.defaults.timeZone,
    geolocationEnabled: normalizeBoolean_(
      properties.getProperty('GEOLOCATION_ENABLED'),
      APP_CONFIG.defaults.geolocationEnabled
    ),
    geolocationLatitude: toNullableNumber_(properties.getProperty('GEOLOCATION_LATITUDE')),
    geolocationLongitude: toNullableNumber_(properties.getProperty('GEOLOCATION_LONGITUDE')),
    geolocationRadiusMeters: toNumberOrFallback_(
      properties.getProperty('GEOLOCATION_RADIUS_METERS'),
      APP_CONFIG.defaults.geolocationRadiusMeters
    ),
    adminSessionTtlSeconds: Math.min(
      toNumberOrFallback_(properties.getProperty('ADMIN_SESSION_TTL_SECONDS'), APP_CONFIG.defaults.adminSessionTtlSeconds),
      APP_CONFIG.defaults.adminSessionTtlSeconds
    ),
    userScanLockWaitMs: toNumberOrFallback_(
      properties.getProperty('USER_SCAN_LOCK_WAIT_MS'),
      APP_CONFIG.defaults.userScanLockWaitMs
    ),
    userScanLockTtlMs: toNumberOrFallback_(
      properties.getProperty('USER_SCAN_LOCK_TTL_MS'),
      APP_CONFIG.defaults.userScanLockTtlMs
    ),
  };
}

function isAdminAccessEnabled_() {
  return Boolean(getAdminAccessKey_());
}

function getAdminAccessKey_() {
  return safeTrim_(PropertiesService.getScriptProperties().getProperty('ADMIN_ACCESS_KEY'));
}

function getAdminKeyFromParams_(params) {
  if (!params) {
    return '';
  }

  return safeTrim_(params.adminKey || params.adminAccessKey || params.admin_access_key || params.admin_key);
}

function getAdminSessionTokenFromParams_(params) {
  if (!params) {
    return '';
  }

  return safeTrim_(params.adminSessionToken || params.sessionToken || params.admin_session_token);
}

function createAdminSession(params) {
  const configuredKey = getAdminAccessKey_();

  if (!configuredKey) {
    throw new Error(
      'Admin access is not configured. Set ADMIN_ACCESS_KEY in Apps Script Script Properties before using the admin console.'
    );
  }

  if (!constantTimeEquals_(getAdminKeyFromParams_(params), configuredKey)) {
    throw new Error('Admin access denied. Check the Admin Access Key.');
  }

  const config = getProjectConfig_();
  const ttlSeconds = config.adminSessionTtlSeconds;
  const token = generateOpaqueToken_();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

  CacheService.getScriptCache().put(
    buildAdminSessionCacheKey_(token),
    JSON.stringify({
      createdAtIso: now.toISOString(),
      expiresAtIso: expiresAt.toISOString(),
    }),
    ttlSeconds
  );

  return {
    adminAuthorized: true,
    sessionToken: token,
    expiresAtIso: expiresAt.toISOString(),
    expiresInSeconds: ttlSeconds,
  };
}

function revokeAdminSession_(params) {
  const token = getAdminSessionTokenFromParams_(params);

  if (token) {
    CacheService.getScriptCache().remove(buildAdminSessionCacheKey_(token));
  }

  return {
    revoked: Boolean(token),
  };
}

function assertAdminAccess_(params) {
  const configuredKey = getAdminAccessKey_();

  if (!configuredKey) {
    throw new Error(
      'Admin access is not configured. Set ADMIN_ACCESS_KEY in Apps Script Script Properties before using the admin console.'
    );
  }

  if (!isAdminRequestAuthorized_(params)) {
    throw new Error('Admin access denied or session expired. Unlock the admin console again.');
  }
}

function isAdminRequestAuthorized_(params) {
  const configuredKey = getAdminAccessKey_();

  if (!configuredKey) {
    return false;
  }

  const adminKey = getAdminKeyFromParams_(params);

  if (adminKey && constantTimeEquals_(adminKey, configuredKey)) {
    return true;
  }

  return isAdminSessionAuthorized_(params);
}

function isAdminSessionAuthorized_(params) {
  const token = getAdminSessionTokenFromParams_(params);

  if (!token) {
    return false;
  }

  try {
    const cache = CacheService.getScriptCache();
    const cacheKey = buildAdminSessionCacheKey_(token);
    const cached = cache.get(cacheKey);

    if (!cached) {
      return false;
    }

    cache.put(cacheKey, cached, getProjectConfig_().adminSessionTtlSeconds);
    return true;
  } catch (error) {
    return false;
  }
}

function buildAdminSessionCacheKey_(token) {
  return 'admin-session:' + sha256Hex_(token);
}

function persistProjectConfig_(updates) {
  const properties = PropertiesService.getScriptProperties();
  const payload = {};

  if (Object.prototype.hasOwnProperty.call(updates, 'spreadsheetId')) {
    payload.SPREADSHEET_ID = safeTrim_(updates.spreadsheetId);
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'qrFolderId')) {
    payload.QR_FOLDER_ID = safeTrim_(updates.qrFolderId);
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'duplicateWindowMs')) {
    payload.DUPLICATE_WINDOW_MS = String(
      toNumberOrFallback_(updates.duplicateWindowMs, APP_CONFIG.defaults.duplicateWindowMs)
    );
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'qrImageSizePx')) {
    payload.QR_IMAGE_SIZE_PX = String(
      toNumberOrFallback_(updates.qrImageSizePx, APP_CONFIG.defaults.qrImageSizePx)
    );
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'shareQrWithLink')) {
    payload.SHARE_QR_WITH_LINK = String(
      normalizeBoolean_(updates.shareQrWithLink, APP_CONFIG.defaults.shareQrWithLink)
    );
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'timeZone')) {
    payload.APP_TIMEZONE = safeTrim_(updates.timeZone) || APP_CONFIG.defaults.timeZone;
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'geolocationEnabled')) {
    payload.GEOLOCATION_ENABLED = String(
      normalizeBoolean_(updates.geolocationEnabled, APP_CONFIG.defaults.geolocationEnabled)
    );
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'geolocationLatitude')) {
    const latitude = toNullableNumber_(updates.geolocationLatitude);
    payload.GEOLOCATION_LATITUDE = latitude === null ? '' : String(latitude);
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'geolocationLongitude')) {
    const longitude = toNullableNumber_(updates.geolocationLongitude);
    payload.GEOLOCATION_LONGITUDE = longitude === null ? '' : String(longitude);
  }

  if (Object.prototype.hasOwnProperty.call(updates, 'geolocationRadiusMeters')) {
    payload.GEOLOCATION_RADIUS_METERS = String(
      toNumberOrFallback_(updates.geolocationRadiusMeters, APP_CONFIG.defaults.geolocationRadiusMeters)
    );
  }

  if (Object.keys(payload).length > 0) {
    properties.setProperties(payload, false);
  }
}

function assertProjectConfigured_() {
  const config = getProjectConfig_();

  if (!config.spreadsheetId || !config.qrFolderId) {
    throw new Error('Project resources are not configured yet. Open the admin view and run Bootstrap Project first.');
  }

  return config;
}

function safeTrim_(value) {
  if (value === null || value === undefined) {
    return '';
  }

  return String(value).trim();
}

function toNumberOrFallback_(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function toNullableNumber_(value) {
  if (value === null || value === undefined || value === '') {
    return null;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeBoolean_(value, fallback) {
  if (value === true || value === false) {
    return value;
  }

  if (value === null || value === undefined || value === '') {
    return fallback;
  }

  return String(value).toLowerCase() === 'true';
}

function toIsoString_(value) {
  const date = asDate_(value);
  return date ? date.toISOString() : '';
}

function asDate_(value) {
  if (!value) {
    return null;
  }

  if (Object.prototype.toString.call(value) === '[object Date]' && !Number.isNaN(value.getTime())) {
    return value;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function generateUserId_() {
  return 'ANT-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
}

function generateEventId_() {
  return 'EVT-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12).toUpperCase();
}

function generateOpaqueToken_() {
  return (
    Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '') +
    Utilities.getUuid().replace(/-/g, '')
  );
}

function buildQrPayloadString_(user) {
  ensureQrSigningSecret_();

  const payload = {
    version: 2,
    userId: safeTrim_(user.userId).toUpperCase(),
    name: safeTrim_(user.name),
    issuedAt: user.issuedAt || new Date().toISOString(),
    nonce: safeTrim_(user.nonce) || generateOpaqueToken_().slice(0, 32),
  };

  payload.sig = signQrPayload_(payload);

  return JSON.stringify(payload);
}

function ensureQrSigningSecret_() {
  const properties = PropertiesService.getScriptProperties();
  let secret = safeTrim_(properties.getProperty('QR_SIGNING_SECRET'));

  if (!secret) {
    secret = generateOpaqueToken_();
    properties.setProperty('QR_SIGNING_SECRET', secret);
  }

  return secret;
}

function getQrSigningSecret_() {
  return safeTrim_(PropertiesService.getScriptProperties().getProperty('QR_SIGNING_SECRET'));
}

function signQrPayload_(payload) {
  const secret = getQrSigningSecret_();

  if (!secret) {
    throw new Error('QR signing secret is not configured.');
  }

  const signatureBytes = Utilities.computeHmacSha256Signature(
    canonicalizeQrPayloadForSigning_(payload),
    secret
  );

  return bytesToHex_(signatureBytes);
}

function isQrSignatureValid_(payload) {
  if (!payload || Number(payload.version) < 2 || !payload.sig || !getQrSigningSecret_()) {
    return false;
  }

  return constantTimeEquals_(safeTrim_(payload.sig).toLowerCase(), signQrPayload_(payload));
}

function canonicalizeQrPayloadForSigning_(payload) {
  return [
    'version=' + String(Number(payload.version) || 2),
    'userId=' + safeTrim_(payload.userId).toUpperCase(),
    'name=' + safeTrim_(payload.name),
    'issuedAt=' + safeTrim_(payload.issuedAt),
    'nonce=' + safeTrim_(payload.nonce),
  ].join('\n');
}

function sha256Hex_(value) {
  return bytesToHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, safeTrim_(value)));
}

function bytesToHex_(bytes) {
  return bytes
    .map(function(byte) {
      const normalized = byte < 0 ? byte + 256 : byte;
      return ('0' + normalized.toString(16)).slice(-2);
    })
    .join('');
}

function constantTimeEquals_(left, right) {
  const leftValue = safeTrim_(left);
  const rightValue = safeTrim_(right);
  const maxLength = Math.max(leftValue.length, rightValue.length);
  let mismatch = leftValue.length === rightValue.length ? 0 : 1;

  for (let index = 0; index < maxLength; index += 1) {
    const leftCode = index < leftValue.length ? leftValue.charCodeAt(index) : 0;
    const rightCode = index < rightValue.length ? rightValue.charCodeAt(index) : 0;
    mismatch |= leftCode ^ rightCode;
  }

  return mismatch === 0;
}

function normalizeUserRecordForClient_(record) {
  if (!record) {
    return null;
  }

  return {
    userId: safeTrim_(record.user_id),
    name: safeTrim_(record.name),
    email: safeTrim_(record.email),
    qrFileUrl: safeTrim_(record.qr_file_url),
    isActive: normalizeBoolean_(record.is_active, true),
    createdAt: toIsoString_(record.created_at),
    updatedAt: toIsoString_(record.updated_at),
  };
}

function getGeolocationSettingsForClient_() {
  const config = getProjectConfig_();
  const hasCoordinates =
    Number.isFinite(config.geolocationLatitude) &&
    Number.isFinite(config.geolocationLongitude) &&
    config.geolocationRadiusMeters > 0;

  return {
    enabled: Boolean(config.geolocationEnabled),
    configured: hasCoordinates,
    latitude: config.geolocationLatitude,
    longitude: config.geolocationLongitude,
    radiusMeters: config.geolocationRadiusMeters,
  };
}
