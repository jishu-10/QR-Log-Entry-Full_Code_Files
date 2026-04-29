function processScan(rawQrText, scannerContext) {
  const status = getProjectStatus();

  if (!status.ready) {
    return buildScanFailureResponse_(
      'PROJECT_NOT_READY',
      'Project setup is incomplete. Open the admin view and run Bootstrap Project first.'
    );
  }

  ensureDatabaseStructure_();

  const normalizedContext = normalizeScannerContext_(scannerContext);
  let parsedQr;

  try {
    parsedQr = parseQrPayload_(rawQrText);
  } catch (error) {
    logRejectedScan_(null, rawQrText, normalizedContext, 'INVALID_QR', error.message);
    return buildScanFailureResponse_('INVALID_QR', error.message);
  }

  const geolocationCheck = evaluateGeolocation_(normalizedContext);
  normalizedContext.geolocationDistanceMeters = geolocationCheck.distanceMeters;
  normalizedContext.geolocationResult = geolocationCheck.result;

  if (!geolocationCheck.ok) {
    logRejectedScan_(
      parsedQr.userId,
      parsedQr.rawText,
      normalizedContext,
      geolocationCheck.code,
      geolocationCheck.message
    );
    return buildScanFailureResponse_(geolocationCheck.code, geolocationCheck.message);
  }

  try {
    const user = getUserRecordById_(parsedQr.userId);

    if (!user || !normalizeBoolean_(user.is_active, true)) {
      logRejectedScan_(parsedQr.userId, parsedQr.rawText, normalizedContext, 'USER_NOT_FOUND', 'User record was not found.');
      return buildScanFailureResponse_('USER_NOT_FOUND', 'User record was not found.');
    }

    const qrValidation = validateIssuedQrPayload_(parsedQr, user);

    if (!qrValidation.ok) {
      logRejectedScan_(
        parsedQr.userId,
        parsedQr.rawText,
        normalizedContext,
        qrValidation.code,
        qrValidation.auditMessage
      );
      return buildScanFailureResponse_(qrValidation.code, qrValidation.message);
    }

    const userLock = acquireUserScanLock_(parsedQr.userId);

    if (!userLock.acquired) {
      logRejectedScan_(
        parsedQr.userId,
        parsedQr.rawText,
        normalizedContext,
        'SYSTEM_BUSY',
        'Another scan for this user is already being processed.'
      );
      return buildScanFailureResponse_('SYSTEM_BUSY', 'This user is being processed. Please scan again.');
    }

    try {
      const scanState = getScanStateByUserId_(parsedQr.userId);
      const now = new Date();

      if (isRapidDuplicate_(scanState, now)) {
        logRejectedScan_(
          parsedQr.userId,
          parsedQr.rawText,
          normalizedContext,
          'DUPLICATE_SCAN',
          'Duplicate scan blocked inside the cooldown window.'
        );
        return buildScanFailureResponse_(
          'DUPLICATE_SCAN',
          'Duplicate scan blocked. Wait a few seconds before scanning again.'
        );
      }

      const nextStatus = determineNextStatus_(scanState);
      const eventId = generateEventId_();
      const timestampIso = now.toISOString();

      appendEntryLog_({
        event_id: eventId,
        user_id: safeTrim_(user.user_id).toUpperCase(),
        name: safeTrim_(user.name),
        timestamp: now,
        timestamp_iso: timestampIso,
        status: nextStatus,
        raw_qr: parsedQr.rawText,
        scanner_label: normalizedContext.scannerLabel,
        scanner_user_agent: normalizedContext.userAgent,
        scanner_latitude: normalizedContext.latitude,
        scanner_longitude: normalizedContext.longitude,
        geolocation_distance_meters: normalizedContext.geolocationDistanceMeters,
        geolocation_result: normalizedContext.geolocationResult,
      });

      upsertScanState_({
        user_id: safeTrim_(user.user_id).toUpperCase(),
        last_status: nextStatus,
        last_scan_time: now,
        last_scan_iso: timestampIso,
        last_event_id: eventId,
        last_raw_qr: parsedQr.rawText,
        updated_at: now,
      });

      return {
        ok: true,
        code: 'SCAN_LOGGED',
        message: nextStatus === 'IN' ? 'Entry logged successfully.' : 'Exit logged successfully.',
        userId: safeTrim_(user.user_id),
        name: safeTrim_(user.name),
        status: nextStatus,
        timestampIso: timestampIso,
        geolocation: {
          result: normalizedContext.geolocationResult,
          distanceMeters: normalizedContext.geolocationDistanceMeters,
        },
      };
    } finally {
      releaseUserScanLock_(userLock);
    }
  } catch (error) {
    logRejectedScan_(parsedQr.userId, parsedQr.rawText, normalizedContext, 'SERVER_ERROR', error.message);
    return buildScanFailureResponse_('SERVER_ERROR', 'The scan could not be processed. Please try again.');
  }
}

function parseQrPayload_(rawQrText) {
  const rawText = safeTrim_(rawQrText);

  if (!rawText) {
    throw new Error('QR data is empty.');
  }

  let payload;

  try {
    payload = JSON.parse(rawText);
  } catch (error) {
    payload = { userId: rawText };
  }

  if (!payload.userId && payload.id) {
    payload.userId = payload.id;
  }

  const userId = safeTrim_(payload.userId).toUpperCase();

  if (!userId) {
    throw new Error('QR data is missing userId.');
  }

  return {
    rawText: rawText,
    userId: userId,
    payload: payload,
  };
}

function validateIssuedQrPayload_(parsedQr, user) {
  const storedPayload = safeTrim_(user && user.qr_payload);

  if (storedPayload !== parsedQr.rawText) {
    return {
      ok: false,
      code: 'PAYLOAD_MISMATCH',
      auditMessage: 'Scanned QR does not match the issued payload.',
      message: 'Scanned QR is invalid for this user.',
    };
  }

  const payloadVersion = Number(parsedQr.payload.version);

  if ((!Number.isFinite(payloadVersion) || payloadVersion < 2) && !parsedQr.payload.sig) {
    return {
      ok: true,
      legacy: true,
    };
  }

  if (!Number.isFinite(payloadVersion) || payloadVersion < 2) {
    return {
      ok: false,
      code: 'QR_VERSION_UNSUPPORTED',
      auditMessage: 'QR payload includes security fields on an unsupported version.',
      message: 'Scanned QR uses an unsupported security version.',
    };
  }

  if (!safeTrim_(parsedQr.payload.nonce)) {
    return {
      ok: false,
      code: 'QR_NONCE_MISSING',
      auditMessage: 'Signed QR payload is missing its nonce.',
      message: 'Scanned QR is missing required security data.',
    };
  }

  if (!isQrSignatureValid_(parsedQr.payload)) {
    return {
      ok: false,
      code: 'QR_SIGNATURE_INVALID',
      auditMessage: 'Signed QR payload failed HMAC validation.',
      message: 'Scanned QR failed signature validation.',
    };
  }

  if (safeTrim_(parsedQr.payload.userId).toUpperCase() !== safeTrim_(user.user_id).toUpperCase()) {
    return {
      ok: false,
      code: 'QR_USER_MISMATCH',
      auditMessage: 'Signed QR payload userId does not match the stored user record.',
      message: 'Scanned QR is invalid for this user.',
    };
  }

  return {
    ok: true,
    legacy: false,
  };
}

function normalizeScannerContext_(scannerContext) {
  const location = scannerContext && scannerContext.location ? scannerContext.location : {};
  const latitudeValue = Object.prototype.hasOwnProperty.call(location, 'latitude')
    ? location.latitude
    : scannerContext && scannerContext.latitude;
  const longitudeValue = Object.prototype.hasOwnProperty.call(location, 'longitude')
    ? location.longitude
    : scannerContext && scannerContext.longitude;
  const accuracyValue = Object.prototype.hasOwnProperty.call(location, 'accuracy')
    ? location.accuracy
    : scannerContext && scannerContext.accuracy;

  return {
    scannerLabel: safeTrim_(scannerContext && scannerContext.cameraLabel) || 'Unknown Camera',
    userAgent: safeTrim_(scannerContext && scannerContext.userAgent) || 'Unknown User Agent',
    latitude: toNullableNumber_(latitudeValue),
    longitude: toNullableNumber_(longitudeValue),
    accuracy: toNullableNumber_(accuracyValue),
    geolocationError: safeTrim_(scannerContext && scannerContext.geolocationError),
    geolocationDistanceMeters: '',
    geolocationResult: 'UNCHECKED',
  };
}

function evaluateGeolocation_(scannerContext) {
  const settings = getGeolocationSettingsForClient_();

  if (!settings.enabled) {
    return {
      ok: true,
      result: 'DISABLED',
      distanceMeters: '',
    };
  }

  if (!settings.configured) {
    return {
      ok: false,
      code: 'GEOLOCATION_NOT_CONFIGURED',
      message: 'Geolocation validation is enabled but the allowed location is not configured.',
      result: 'NOT_CONFIGURED',
      distanceMeters: '',
    };
  }

  if (!Number.isFinite(scannerContext.latitude) || !Number.isFinite(scannerContext.longitude)) {
    return {
      ok: false,
      code: 'GEOLOCATION_REQUIRED',
      message:
        scannerContext.geolocationError ||
        'Location permission is required for this scanner. Allow location access and scan again.',
      result: 'MISSING',
      distanceMeters: '',
    };
  }

  const distanceMeters = Math.round(
    calculateDistanceMeters_(
      settings.latitude,
      settings.longitude,
      scannerContext.latitude,
      scannerContext.longitude
    )
  );

  if (distanceMeters > settings.radiusMeters) {
    return {
      ok: false,
      code: 'GEOLOCATION_OUT_OF_RANGE',
      message: 'Scan rejected because the device is outside the allowed location radius.',
      result: 'OUT_OF_RANGE',
      distanceMeters: distanceMeters,
    };
  }

  return {
    ok: true,
    result: 'IN_RANGE',
    distanceMeters: distanceMeters,
  };
}

function calculateDistanceMeters_(latitudeA, longitudeA, latitudeB, longitudeB) {
  const earthRadiusMeters = 6371000;
  const latARadians = toRadians_(latitudeA);
  const latBRadians = toRadians_(latitudeB);
  const deltaLat = toRadians_(latitudeB - latitudeA);
  const deltaLong = toRadians_(longitudeB - longitudeA);
  const halfChord =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(latARadians) * Math.cos(latBRadians) * Math.sin(deltaLong / 2) * Math.sin(deltaLong / 2);

  return earthRadiusMeters * 2 * Math.atan2(Math.sqrt(halfChord), Math.sqrt(1 - halfChord));
}

function toRadians_(degrees) {
  return degrees * (Math.PI / 180);
}

function determineNextStatus_(scanState) {
  if (!scanState) {
    return 'IN';
  }

  return safeTrim_(scanState.last_status).toUpperCase() === 'IN' ? 'OUT' : 'IN';
}

function isRapidDuplicate_(scanState, currentTime) {
  if (!scanState) {
    return false;
  }

  const config = getProjectConfig_();
  const lastScanTime = asDate_(scanState.last_scan_time) || asDate_(scanState.last_scan_iso);

  if (!lastScanTime) {
    return false;
  }

  return currentTime.getTime() - lastScanTime.getTime() < config.duplicateWindowMs;
}

function buildScanFailureResponse_(code, message) {
  return {
    ok: false,
    code: code,
    message: message,
  };
}

function logRejectedScan_(userId, rawQrText, scannerContext, resultCode, message) {
  const status = getProjectStatus();

  if (!status.ready) {
    return;
  }

  const now = new Date();

  try {
    appendAuditLog_({
      event_id: generateEventId_(),
      user_id: safeTrim_(userId).toUpperCase(),
      timestamp: now,
      timestamp_iso: now.toISOString(),
      result: resultCode,
      message: message,
      raw_qr: safeTrim_(rawQrText),
      scanner_label: scannerContext.scannerLabel,
      scanner_user_agent: scannerContext.userAgent,
      scanner_latitude: scannerContext.latitude,
      scanner_longitude: scannerContext.longitude,
      geolocation_distance_meters: scannerContext.geolocationDistanceMeters,
      geolocation_result: scannerContext.geolocationResult,
    });
  } catch (error) {
    // Audit logging should never block the main scan response path.
  }
}
