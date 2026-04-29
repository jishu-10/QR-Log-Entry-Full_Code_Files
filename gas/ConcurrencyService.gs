const USER_SCAN_LOCK_PROPERTY_PREFIX_ = 'USER_SCAN_LOCK:';

function acquireUserScanLock_(userId) {
  const normalizedUserId = safeTrim_(userId).toUpperCase();

  if (!normalizedUserId) {
    return { acquired: false };
  }

  const config = getProjectConfig_();
  const waitUntil = Date.now() + config.userScanLockWaitMs;
  const leaseMs = config.userScanLockTtlMs;
  const propertyKey = USER_SCAN_LOCK_PROPERTY_PREFIX_ + normalizedUserId;
  const token = generateOpaqueToken_();

  while (Date.now() <= waitUntil) {
    const guardLock = LockService.getScriptLock();

    if (guardLock.tryLock(250)) {
      try {
        const now = Date.now();
        const properties = PropertiesService.getScriptProperties();
        const existing = parseUserScanLock_(properties.getProperty(propertyKey));

        if (!existing || existing.expiresAt <= now) {
          properties.setProperty(
            propertyKey,
            JSON.stringify({
              token: token,
              expiresAt: now + leaseMs,
            })
          );

          return {
            acquired: true,
            propertyKey: propertyKey,
            token: token,
          };
        }
      } finally {
        if (guardLock.hasLock()) {
          guardLock.releaseLock();
        }
      }
    }

    Utilities.sleep(120);
  }

  return {
    acquired: false,
    propertyKey: propertyKey,
    token: token,
  };
}

function releaseUserScanLock_(lockInfo) {
  if (!lockInfo || !lockInfo.acquired || !lockInfo.propertyKey || !lockInfo.token) {
    return;
  }

  const guardLock = LockService.getScriptLock();

  if (!guardLock.tryLock(1000)) {
    return;
  }

  try {
    const properties = PropertiesService.getScriptProperties();
    const existing = parseUserScanLock_(properties.getProperty(lockInfo.propertyKey));

    if (existing && existing.token === lockInfo.token) {
      properties.deleteProperty(lockInfo.propertyKey);
    }
  } finally {
    if (guardLock.hasLock()) {
      guardLock.releaseLock();
    }
  }
}

function parseUserScanLock_(rawValue) {
  if (!rawValue) {
    return null;
  }

  try {
    const parsed = JSON.parse(rawValue);
    const expiresAt = Number(parsed.expiresAt);

    if (!parsed.token || !Number.isFinite(expiresAt)) {
      return null;
    }

    return {
      token: safeTrim_(parsed.token),
      expiresAt: expiresAt,
    };
  } catch (error) {
    return null;
  }
}
