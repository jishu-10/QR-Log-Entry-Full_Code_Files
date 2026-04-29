function doGet(e) {
  return handleRequest(e);
}

function doPost(e) {
  return handleRequest(e);
}

function handleRequest(e) {
  try {
    const params = normalizeRequestParams_(e);
    const action = safeTrim_(params.action);

    if (!action) {
      throw new Error('Missing action');
    }

    let result;

    switch (action) {
      case 'status':
        result = getStatusForRequest_(params);
        break;

      case 'admin_login':
        result = createAdminSession(params);
        break;

      case 'admin_logout':
        assertAdminAccess_(params);
        result = revokeAdminSession_(params);
        break;

      case 'process_scan':
        result = processScanFixed_(params);
        break;

      case 'dashboard_summary':
        assertAdminAccess_(params);
        result = getDashboardSummary();
        break;

      case 'attendance_report':
        assertAdminAccess_(params);
        result = getAttendanceReport(params);
        break;

      case 'filtered_report':
        assertAdminAccess_(params);
        result = getFilteredAttendanceReport(params);
        break;

      case 'recent_users':
        assertAdminAccess_(params);
        result = getRecentUsers(params.limit);
        break;

      case 'search_users':
        assertAdminAccess_(params);
        result = searchUsers(params);
        break;

      case 'register_users_from_csv':
        assertAdminAccess_(params);
        result = registerUsersFromCsv(params);
        break;

      case 'set_user_active':
        assertAdminAccess_(params);
        result = setUserActive(params.userId, params.isActive);
        break;

      case 'bulk_set_user_active':
        assertAdminAccess_(params);
        result = bulkSetUserActive(params);
        break;

      case 'delete_user':
        assertAdminAccess_(params);
        result = deleteUser(params.userId);
        break;

      case 'bulk_delete_users':
        assertAdminAccess_(params);
        result = bulkDeleteUsers(params);
        break;

      case 'update_geolocation_settings':
        assertAdminAccess_(params);
        result = updateGeolocationSettings(params);
        break;

      case 'bootstrap_project':
        assertAdminAccess_(params);
        result = bootstrapProject();
        break;

      default:
        throw new Error('Unknown action: ' + action);
    }

    return jsonResponse_({ success: true, data: result });
  } catch (err) {
    return jsonResponse_({
      success: false,
      error: { message: err.message || 'Request failed' },
    });
  }
}

function normalizeRequestParams_(e) {
  let params = Object.assign({}, (e && e.parameter) || {});

  if (e && e.postData && e.postData.contents) {
    try {
      params = Object.assign(params, JSON.parse(e.postData.contents));
    } catch (error) {
      throw new Error('Invalid JSON request body.');
    }
  }

  return params;
}

function getStatusForRequest_(params) {
  const status = getProjectStatus();

  if (isAdminRequestAuthorized_(params)) {
    status.adminAuthorized = true;
    return status;
  }

  return {
    ready: status.ready,
    duplicateWindowSeconds: status.duplicateWindowSeconds,
    qrImageSizePx: status.qrImageSizePx,
    shareQrWithLink: status.shareQrWithLink,
    timeZone: status.timeZone,
    adminAccessEnabled: status.adminAccessEnabled,
    adminAccessConfigured: status.adminAccessEnabled,
    adminSessionTtlSeconds: status.adminSessionTtlSeconds,
    qrSigningEnabled: status.qrSigningEnabled,
    adminAuthorized: false,
    geolocation: status.geolocation,
    sheetNames: status.sheetNames,
  };
}

function processScanFixed_(params) {
  const scannerContext = parseMaybeJson_(params.scannerContext);
  return processScan(params.rawQrText || params.rawQr || params.qrText || '', scannerContext);
}

function parseMaybeJson_(value) {
  if (!value || typeof value !== 'string') {
    return value || {};
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    return {};
  }
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
