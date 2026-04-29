function registerUsersFromCsv(csvText) {
  const text = safeTrim_(
    csvText && typeof csvText === 'object' ? csvText.csvText || csvText.csv || csvText.data : csvText
  );

  if (!text) {
    throw new Error('Paste at least one user row before generating QR codes.');
  }

  const rows = Utilities.parseCsv(text)
    .map(function(columns) {
      return {
        name: safeTrim_(columns[0]),
        email: safeTrim_(columns[1]).toLowerCase(),
      };
    })
    .filter(function(row) {
      return row.name || row.email;
    });

  if (rows.length > 0 && safeTrim_(rows[0].name).toLowerCase() === 'name') {
    rows.shift();
  }

  return registerUsers(rows);
}

function registerUsers(records) {
  assertProjectConfigured_();
  ensureDatabaseStructure_();
  ensureQrSigningSecret_();

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('No user records were provided.');
  }

  const lock = LockService.getScriptLock();

  if (!lock.tryLock(30000)) {
    throw new Error('Another QR generation job is already running. Please wait and try again.');
  }

  try {
    const results = [];

    records.forEach(function(record) {
      const name = safeTrim_(record.name);
      const email = safeTrim_(record.email).toLowerCase();

      if (!name) {
        results.push({
          action: 'skipped_invalid',
          message: 'Name is required.',
          name: '',
          email: email,
        });
        return;
      }

      const existingUser = email ? getUserRecordByEmail_(email) : null;

      if (existingUser) {
        results.push({
          action: 'skipped_duplicate',
          message: 'A user with the same email already exists.',
          userId: safeTrim_(existingUser.user_id),
          name: safeTrim_(existingUser.name),
          email: safeTrim_(existingUser.email),
          qrFileUrl: safeTrim_(existingUser.qr_file_url),
        });
        return;
      }

      const issuedAtIso = new Date().toISOString();
      const userId = generateUserId_();
      const qrPayload = buildQrPayloadString_({
        userId: userId,
        name: name,
        issuedAt: issuedAtIso,
      });
      const fileName = 'qr_' + userId + '.png';
      const qrBlob = createQrImageBlob_(qrPayload, fileName);
      const qrFile = saveQrFile_(qrBlob);
      const now = new Date();
      const userRecord = {
        user_id: userId,
        name: name,
        email: email,
        qr_payload: qrPayload,
        qr_file_id: qrFile.getId(),
        qr_file_url: qrFile.getUrl(),
        is_active: true,
        created_at: now,
        updated_at: now,
      };

      appendUserRecord_(userRecord);

      results.push({
        action: 'created',
        message: 'QR ID generated successfully.',
        userId: userId,
        name: name,
        email: email,
        qrFileUrl: qrFile.getUrl(),
        createdAt: now.toISOString(),
      });
    });

    return {
      createdCount: results.filter(function(item) {
        return item.action === 'created';
      }).length,
      results: results,
    };
  } finally {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
  }
}

function createQrImageBlob_(payload, fileName) {
  const config = assertProjectConfigured_();
  const size = config.qrImageSizePx;
  let lastError = 'QR generation failed.';

  for (let index = 0; index < APP_CONFIG.qrProviders.length; index += 1) {
    const url = APP_CONFIG.qrProviders[index]
      .replace('{{TEXT}}', encodeURIComponent(payload))
      .replace(/{{SIZE}}/g, String(size));

    try {
      const response = UrlFetchApp.fetch(url, {
        method: 'get',
        muteHttpExceptions: true,
      });

      if (response.getResponseCode() >= 200 && response.getResponseCode() < 300) {
        return response.getBlob().setName(fileName).setContentType('image/png');
      }

      lastError = 'Provider returned HTTP ' + response.getResponseCode() + '.';
    } catch (error) {
      lastError = error.message;
    }
  }

  throw new Error('Unable to generate QR image. ' + lastError);
}

function saveQrFile_(blob) {
  const folder = getConfiguredQrFolder_();
  const file = folder.createFile(blob);

  if (getProjectConfig_().shareQrWithLink) {
    try {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (error) {
      // Some Google Workspace domains restrict link-sharing. The file is still saved successfully.
    }
  }

  return file;
}
