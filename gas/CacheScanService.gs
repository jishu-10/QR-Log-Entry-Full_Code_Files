const CacheScanService = Object.freeze({
  ttlSeconds: 21600,
  namespace: 'scan-cache:v1:',

  getUser: function(userId) {
    return readScanCacheJson_('user', normalizeScanCacheUserId_(userId));
  },

  putUser: function(record) {
    const userId = record && record.user_id;

    if (!userId) {
      return;
    }

    writeScanCacheJson_('user', normalizeScanCacheUserId_(userId), record);
  },

  removeUser: function(userId) {
    removeScanCacheKey_('user', normalizeScanCacheUserId_(userId));
  },

  getScanState: function(userId) {
    return readScanCacheJson_('state', normalizeScanCacheUserId_(userId));
  },

  putScanState: function(record) {
    const userId = record && record.user_id;

    if (!userId) {
      return;
    }

    writeScanCacheJson_('state', normalizeScanCacheUserId_(userId), record);
  },

  removeScanState: function(userId) {
    removeScanCacheKey_('state', normalizeScanCacheUserId_(userId));
  },
});

function normalizeScanCacheUserId_(userId) {
  return safeTrim_(userId).toUpperCase();
}

function buildScanCacheKey_(type, userId) {
  return CacheScanService.namespace + type + ':' + userId;
}

function readScanCacheJson_(type, userId) {
  if (!userId) {
    return null;
  }

  try {
    const cached = CacheService.getScriptCache().get(buildScanCacheKey_(type, userId));
    return cached ? JSON.parse(cached) : null;
  } catch (error) {
    return null;
  }
}

function writeScanCacheJson_(type, userId, value) {
  if (!userId || !value) {
    return;
  }

  try {
    CacheService.getScriptCache().put(
      buildScanCacheKey_(type, userId),
      JSON.stringify(value),
      CacheScanService.ttlSeconds
    );
  } catch (error) {
    // Cache failures should not block scan processing or admin writes.
  }
}

function removeScanCacheKey_(type, userId) {
  if (!userId) {
    return;
  }

  try {
    CacheService.getScriptCache().remove(buildScanCacheKey_(type, userId));
  } catch (error) {
    // Cache eviction is best-effort.
  }
}
