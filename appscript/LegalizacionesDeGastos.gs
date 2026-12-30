/**
 * DICOL — LEGALIZACIONES DE GASTOS (LARK BASE)
 * Backend independiente. No utiliza Google Sheets ni GitHub para almacenar
 * salidas, gastos o soportes. Firebase valida la sesión y los roles.
 *
 * Propiedades de Apps Script requeridas:
 * LARK_APP_ID
 * LARK_APP_SECRET
 * LARK_APP_TOKEN
 * LARK_TABLE_LEGALIZACIONES
 * LARK_TABLE_GASTOS
 * FIREBASE_WEB_API_KEY
 *
 * Opcional:
 * FIREBASE_PROJECT_ID (por defecto: dicol-especialistas)
 * LARK_API_BASE (por defecto: https://open.larksuite.com)
 *
 * Instale este archivo en un proyecto de Apps Script independiente y despliegue
 * la aplicación web ejecutándola como el propietario.
 */
var LG = Object.freeze({
  VERSION: '2.2.0',
  API_BASE_DEFAULT: 'https://open.larksuite.com',
  FIREBASE_PROJECT_DEFAULT: 'dicol-especialistas',
  MAX_FILE_BYTES: 10 * 1024 * 1024,
  PAGE_SIZE: 500,
  TABLE_LEGALIZACIONES: 'LARK_TABLE_LEGALIZACIONES',
  TABLE_GASTOS: 'LARK_TABLE_GASTOS',
  REQUIRED_LEGALIZACIONES: [
    'ID_Legalizacion', 'Numero_legalizacion', 'Especialista_ID', 'Motivo',
    'Fecha', 'Responsable', 'Identificacion', 'Cargo', 'Centro_costo',
    'Ruta', 'Tipo', 'Anticipo', 'Destino', 'Estado', 'Observaciones',
    'Aliado', 'Aliado_ID'
  ],
  REQUIRED_GASTOS: [
    'ID_Gasto', 'ID_Legalizacion', 'Fecha_factura', 'CUFE', 'Concepto',
    'Descripcion', 'Numero_factura', 'NIT_proveedor', 'Proveedor',
    'Medio_pago', 'Subtotal', 'Impto_IVA', 'Impuesto_INC', 'Propina',
    'Valor_Rete_Fte', 'Total_calculado', 'Noches_hospedaje',
    'Numero_personas', 'Estado_lectura_XML', 'Tipo_impuesto_detectado',
    'XML_factura', 'Detalle_impuestos_XML', 'Total_XML', 'Diferencia_XML',
    'Factura_PDF_o_imagen', 'Recibo_firmado', 'RUT_proveedor'
  ],
  OPTIONAL_GASTOS: ['Requiere_recibo_firmado']
});

function doGet() {
  return lgJson_({ ok: true, service: 'DICOL Legalizaciones Lark', version: LG.VERSION, message: 'Endpoint disponible. Para operar se requiere POST con sesión Firebase válida.' });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) throw new Error('Solicitud vacía.');
    var request = JSON.parse(e.postData.contents);
    var data = request.data || {};
    var session = lgFirebaseSession_(request.idToken);
    var result = lgDispatch_(String(request.action || ''), data, request.id, session);
    return lgJson_({ ok: true, data: result, version: LG.VERSION, requestId: request.requestId || '' });
  } catch (error) {
    console.error(error && error.stack ? error.stack : error);
    return lgJson_({
      ok: false,
      error: error && error.message ? error.message : 'Error inesperado en Legalizaciones de Gastos.',
      version: LG.VERSION
    });
  }
}

function lgTestConnection_() {
  lgRequireProperties_();
  var legal = lgLarkApi_('get', '/bitable/v1/apps/' + encodeURIComponent(lgProperty_('LARK_APP_TOKEN')));
  var legalFields = lgGetFields_(lgTableId_(LG.TABLE_LEGALIZACIONES));
  var gastoFields = lgGetFields_(lgTableId_(LG.TABLE_GASTOS));
  lgCheckRequiredFields_(LG.REQUIRED_LEGALIZACIONES, legalFields, 'LEGALIZACIONES');
  lgCheckRequiredFields_(LG.REQUIRED_GASTOS, gastoFields, 'GASTOS');
  return {
    connected: true,
    storage: 'Lark Base',
    baseName: legal.name || '',
    legalizaciones: Object.keys(legalFields).length,
    gastos: Object.keys(gastoFields).length
  };
}

function setupLegalizaciones() {
  lgRequireProperties_();
  var legalFields = lgGetFields_(lgTableId_(LG.TABLE_LEGALIZACIONES));
  var expenseFields = lgGetFields_(lgTableId_(LG.TABLE_GASTOS));
  lgCheckRequiredFields_(LG.REQUIRED_LEGALIZACIONES, legalFields, 'LEGALIZACIONES');
  lgCheckRequiredFields_(LG.REQUIRED_GASTOS, expenseFields, 'GASTOS');

  ['Factura_PDF_o_imagen', 'Recibo_firmado', 'RUT_proveedor'].forEach(function(name) {
    if (Number(expenseFields[name].type) !== 17) {
      throw new Error('La columna GASTOS.' + name + ' debe tener tipo Adjunto (Attachment) en Lark Base. No cambies su nombre.');
    }
  });

  Logger.log('Configuración correcta. Se conectó con las dos tablas de Lark Base.');
  Logger.log('LEGALIZACIONES: ' + lgTableId_(LG.TABLE_LEGALIZACIONES));
  Logger.log('GASTOS: ' + lgTableId_(LG.TABLE_GASTOS));
  return 'Conexión y campos verificados.';
}

function lgDispatch_(action, data, id, session) {
  switch (action) {
    case 'getVersion': return {version:LG.VERSION,storage:'Lark Base'};
    case 'testLark':
      if(session.role!=='admin')throw new Error('Sólo ADMIN puede probar la conexión con Lark.');
      return lgTestConnection_();
    case 'listExpenses':
      lgRequirePermission_(session,'legalizations','view');
      return lgListExpenses_(session);
    case 'saveExpense': return lgWithLock_(function(){return lgSaveExpense_(session,data);});
    case 'saveInvoice': return lgWithLock_(function(){return lgSaveInvoice_(session,data);});
    case 'uploadSupport':
      lgRequirePermission_(session,'legalizations','attachments');
      return lgWithLock_(function(){return lgUploadSupport_(session,data);});
    case 'downloadSupport':
      lgRequirePermission_(session,'legalizations','download');
      return lgDownloadSupport_(session,data);
    case 'attachReceipt':
    case 'attachRut':
      lgRequirePermission_(session,'legalizations','attachments');
      return lgWithLock_(function(){return lgAttachDocument_(session,data,action==='attachReceipt'?'Recibo_firmado':'RUT_proveedor');});
    case 'deleteInvoice':
      lgRequirePermission_(session,'legalizations','deleteInvoices');
      return lgWithLock_(function(){return lgDeleteInvoice_(session,data);});
    case 'deleteExpense':
      lgRequirePermission_(session,'legalizations','delete');
      return lgWithLock_(function(){return lgDeleteExpense_(session,id);});
    default: throw new Error('Acción no permitida por el backend Lark: '+(action||'(vacía)')+'.');
  }
}

function lgWithLock_(callback) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    return callback();
  } catch (error) {
    if (String(error && error.message || error).toLowerCase().indexOf('lock') >= 0) {
      throw new Error('Hay otra actualización en curso. Espera unos segundos y vuelve a intentarlo.');
    }
    throw error;
  } finally {
    if (lock.hasLock()) lock.releaseLock();
  }
}

/* -------------------------------------------------------------------------- */
/* Firebase: valida token, usuario activo, rol e ID de especialista en Firestore */
/* -------------------------------------------------------------------------- */

function lgFirebaseSession_(idToken) {
  if (!idToken) throw new Error('Sesión requerida. Inicia sesión nuevamente en DICOL.');
  var props = PropertiesService.getScriptProperties();
  var apiKey = props.getProperty('FIREBASE_WEB_API_KEY');
  if (!apiKey) throw new Error('Falta FIREBASE_WEB_API_KEY en las propiedades del script.');

  var lookup = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(apiKey),
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }),
      muteHttpExceptions: true
    }
  );
  var lookupBody = lgParseJson_(lookup.getContentText(), 'Firebase Authentication');
  var firebaseUser = lookupBody.users && lookupBody.users[0];
  if (lookup.getResponseCode() !== 200 || !firebaseUser || firebaseUser.disabled) {
    throw new Error('La sesión Firebase no es válida o expiró. Cierra sesión e ingresa nuevamente.');
  }

  var projectId = props.getProperty('FIREBASE_PROJECT_ID') || LG.FIREBASE_PROJECT_DEFAULT;
  var profileUrl = 'https://firestore.googleapis.com/v1/projects/' +
    encodeURIComponent(projectId) + '/databases/(default)/documents/users/' +
    encodeURIComponent(firebaseUser.localId);
  var profileResponse = UrlFetchApp.fetch(profileUrl, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + idToken },
    muteHttpExceptions: true
  });
  if (profileResponse.getResponseCode() !== 200) {
    throw new Error('Firebase autenticó la cuenta, pero no fue posible leer su perfil activo en Firestore. Verifica users/' + firebaseUser.localId + '.');
  }

  var profileDocument = lgParseJson_(profileResponse.getContentText(), 'Perfil Firestore');
  var profile = lgDecodeFirestoreMap_(profileDocument.fields || {});
  if (profile.active !== true) throw new Error('El perfil DICOL está inactivo o no tiene active=true.');

  var accessRoleId = String(profile.accessRoleId || profile.accessProfileId || '').trim();
  var rawRole = String(profile.role || profile.rol || '').trim().toLowerCase();
  var role = '';
  if (['admin', 'administrador', 'administrador general'].indexOf(rawRole) >= 0) role = 'admin';
  else if (['especialista', 'specialist', 'especialista de zona'].indexOf(rawRole) >= 0) role = 'specialist';
  else if (accessRoleId) role = 'staff';
  if (!role) throw new Error('La cuenta no tiene un rol o perfil de acceso autorizado para Legalizaciones de Gastos.');

  var accessRole = {};
  if (accessRoleId && accessRoleId !== 'legacy-specialist') {
    var roleUrl = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(projectId) +
      '/databases/(default)/documents/accessProfiles/' + encodeURIComponent(accessRoleId);
    var roleResponse = UrlFetchApp.fetch(roleUrl, {
      method: 'get',
      headers: { Authorization: 'Bearer ' + idToken },
      muteHttpExceptions: true
    });
    if (roleResponse.getResponseCode() !== 200) {
      throw new Error('No fue posible leer el rol operativo asignado en Firestore.');
    }
    accessRole = lgDecodeFirestoreMap_(lgParseJson_(roleResponse.getContentText(), 'Rol operativo').fields || {});
    if (accessRole.active !== true) throw new Error('El rol operativo está inactivo.');
  }

  var specialistId = lgFirstValue_([
    profile.specialistId, profile.specialist_id, profile.especialistaId,
    profile.especialista_id, profile.Especialista_ID, profile.idEspecialista
  ]);
  if (role === 'specialist' && !specialistId) {
    throw new Error('El perfil ESPECIALISTA no tiene specialistId en Firestore.');
  }

  var permissionOverrides = profile.permissionOverrides && typeof profile.permissionOverrides === 'object'
    ? profile.permissionOverrides : {};
  var permissions = lgPermissions_(
    role, accessRole.permissions, accessRole.windows || {}, permissionOverrides
  );

  return {
    uid: String(firebaseUser.localId),
    idToken: String(idToken),
    email: String(firebaseUser.email || ''),
    role: role,
    specialistId: specialistId,
    permissions: permissions,
    permissionOverrides: permissionOverrides,
    accessRoleId: accessRoleId,
    accessRoleName: String(accessRole.name || profile.accessRoleName || profile.accessProfileName || ''),
    // Alias de compatibilidad para los despliegues y documentos previos.
    accessProfileId: accessRoleId,
    accessProfileName: String(accessRole.name || profile.accessRoleName || profile.accessProfileName || ''),
    displayName: String(profile.displayName || profile.nombre || profile.name || firebaseUser.displayName || firebaseUser.email || '')
  };
}


function lgDecodeFirestoreMap_(fields) {
  var result = {};
  Object.keys(fields || {}).forEach(function(key) {
    result[key] = lgDecodeFirestoreValue_(fields[key]);
  });
  return result;
}

function lgDecodeFirestoreValue_(value) {
  if (!value || typeof value !== 'object') return value;
  if (Object.prototype.hasOwnProperty.call(value, 'stringValue')) return value.stringValue;
  if (Object.prototype.hasOwnProperty.call(value, 'booleanValue')) return value.booleanValue;
  if (Object.prototype.hasOwnProperty.call(value, 'integerValue')) return Number(value.integerValue);
  if (Object.prototype.hasOwnProperty.call(value, 'doubleValue')) return Number(value.doubleValue);
  if (Object.prototype.hasOwnProperty.call(value, 'timestampValue')) return value.timestampValue;
  if (Object.prototype.hasOwnProperty.call(value, 'nullValue')) return null;
  if (value.mapValue) return lgDecodeFirestoreMap_(value.mapValue.fields || {});
  if (value.arrayValue) return (value.arrayValue.values || []).map(lgDecodeFirestoreValue_);
  return value;
}

function lgFirstValue_(values) {
  for (var i = 0; i < values.length; i++) {
    if (values[i] !== undefined && values[i] !== null && String(values[i]).trim() !== '') {
      return String(values[i]).trim();
    }
  }
  return '';
}

function lgPermissions_(role, source, windows, overrides) {
  var result = {
    legalizations: {
      view:false, create:false, edit:false, delete:false,
      createInvoices:false, editInvoices:false, deleteInvoices:false,
      attachments:false, download:false, approve:false, reject:false,
      viewAll:false, manageAll:false
    }
  };

  if (role === 'admin') {
    Object.keys(result.legalizations).forEach(function(action) {
      result.legalizations[action] = true;
    });
    return result;
  }

  // Mantiene módulos y acciones nuevos para que una versión futura del backend
  // pueda validarlos sin descartar el mapa guardado en el rol o en el usuario.
  function merge(map) {
    if (!map || typeof map !== 'object' || Array.isArray(map)) return;
    Object.keys(map).forEach(function(moduleId) {
      var actions = map[moduleId];
      if (!actions || typeof actions !== 'object' || Array.isArray(actions)) return;
      if (!result[moduleId]) result[moduleId] = {};
      Object.keys(actions).forEach(function(action) {
        if (typeof actions[action] === 'boolean') result[moduleId][action] = actions[action];
      });
    });
  }

  if (source && typeof source === 'object' && !Array.isArray(source)) {
    merge(source);
  } else if (role === 'specialist' && (!windows || windows.legalizations !== false)) {
    merge({
      legalizations: {
        view:true, create:true, edit:true, delete:true,
        createInvoices:true, editInvoices:true, deleteInvoices:true,
        attachments:true, download:true, approve:false, reject:false,
        viewAll:false, manageAll:false
      }
    });
  } else if (windows && windows.legalizations === true) {
    result.legalizations.view = true;
  }

  // true concede y false restringe; las demás acciones heredan el rol.
  merge(overrides);
  Object.keys(result).forEach(function(moduleId) {
    var actions = result[moduleId];
    if (overrides && overrides[moduleId] && overrides[moduleId].view === false) {
      Object.keys(actions).forEach(function(action) {
        if (action !== 'view') actions[action] = false;
      });
      actions.view = false;
      return;
    }
    if (Object.keys(actions).some(function(action) {
      return action !== 'view' && actions[action] === true;
    })) actions.view = true;
    if (actions.manageAll === true && !(overrides && overrides[moduleId] && overrides[moduleId].viewAll === false)) {
      actions.viewAll = true;
    }
  });
  return result;
}


function lgHasPermission_(session,moduleName,action){
  return !!(session && (session.role==='admin' || (session.permissions && session.permissions[moduleName] && session.permissions[moduleName][action]===true)));
}
function lgRequirePermission_(session,moduleName,action){
  if(!lgHasPermission_(session,moduleName,action))throw new Error('Tu perfil no tiene permiso para «'+action+'» en '+moduleName+'.');
}

/* -------------------------------------------------------------------------- */
/* Credenciales y llamadas a Lark OpenAPI                                      */
/* -------------------------------------------------------------------------- */

function lgRequireProperties_() {
  var props = PropertiesService.getScriptProperties();
  [
    'LARK_APP_ID', 'LARK_APP_SECRET', 'LARK_APP_TOKEN',
    'LARK_TABLE_LEGALIZACIONES', 'LARK_TABLE_GASTOS', 'FIREBASE_WEB_API_KEY'
  ].forEach(function(name) {
    if (!props.getProperty(name)) throw new Error('Falta la propiedad de Apps Script: ' + name);
  });
}

function lgProperty_(name) {
  var value = PropertiesService.getScriptProperties().getProperty(name);
  if (!value) throw new Error('Falta la propiedad de Apps Script: ' + name);
  return value;
}

function lgApiBase_() {
  var custom = PropertiesService.getScriptProperties().getProperty('LARK_API_BASE');
  return String(custom || LG.API_BASE_DEFAULT).replace(/\/+$/, '');
}

function lgTenantToken_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('DICOL_LARK_TENANT_TOKEN');
  if (cached) return cached;

  var response = UrlFetchApp.fetch(lgApiBase_() + '/open-apis/auth/v3/tenant_access_token/internal', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    payload: JSON.stringify({
      app_id: lgProperty_('LARK_APP_ID'),
      app_secret: lgProperty_('LARK_APP_SECRET')
    }),
    muteHttpExceptions: true
  });
  var body = lgParseJson_(response.getContentText(), 'Autenticación de Lark');
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || Number(body.code || 0) !== 0 || !body.tenant_access_token) {
    throw new Error('Lark no entregó tenant_access_token. Revisa LARK_APP_ID, LARK_APP_SECRET, la instalación de la app y los permisos API. Detalle: ' + (body.msg || body.message || body.code || response.getResponseCode()));
  }
  var ttl = Math.max(60, Math.min(6500, Number(body.expire || 7200) - 300));
  cache.put('DICOL_LARK_TENANT_TOKEN', body.tenant_access_token, ttl);
  return body.tenant_access_token;
}

function lgLarkApi_(method, path, payload) {
  var options = {
    method: String(method || 'get').toLowerCase(),
    headers: { Authorization: 'Bearer ' + lgTenantToken_() },
    muteHttpExceptions: true
  };
  if (payload !== undefined && payload !== null) {
    options.contentType = 'application/json; charset=utf-8';
    options.payload = JSON.stringify(payload);
  }
  var response = UrlFetchApp.fetch(lgApiBase_() + '/open-apis' + path, options);
  var body = lgParseJson_(response.getContentText(), 'Lark OpenAPI');
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || Number(body.code || 0) !== 0) {
    var detail = body.msg || body.message || body.error || 'sin detalle';
    throw new Error('Lark API rechazó ' + method.toUpperCase() + ' ' + path + ' (HTTP ' + response.getResponseCode() + ', código ' + (body.code === undefined ? '?' : body.code) + '): ' + detail);
  }
  return body.data || {};
}

function lgParseJson_(raw, serviceName) {
  try { return JSON.parse(raw || '{}'); }
  catch (error) { throw new Error(serviceName + ' devolvió una respuesta que no es JSON.'); }
}

function lgJson_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

function lgTableId_(propertyName) {
  return lgProperty_(propertyName);
}

function lgTablePath_(tableId, suffix) {
  return '/bitable/v1/apps/' + encodeURIComponent(lgProperty_('LARK_APP_TOKEN')) +
    '/tables/' + encodeURIComponent(tableId) + suffix;
}

/* -------------------------------------------------------------------------- */
/* Metadatos de campos y operaciones de registros                             */
/* -------------------------------------------------------------------------- */

function lgGetFields_(tableId) {
  var cache = CacheService.getScriptCache();
  var key = 'DICOL_LARK_FIELDS_' + tableId;
  var cached = cache.get(key);
  if (cached) return JSON.parse(cached);

  var fields = {};
  var pageToken = '';
  var guard = 0;
  do {
    var query = '?page_size=100' + (pageToken ? '&page_token=' + encodeURIComponent(pageToken) : '');
    var data = lgLarkApi_('get', lgTablePath_(tableId, '/fields' + query));
    (data.items || []).forEach(function(field) {
      fields[field.field_name] = {
        field_id: field.field_id,
        type: Number(field.type),
        ui_type: field.ui_type || '',
        property: field.property || {}
      };
    });
    pageToken = data.has_more ? (data.page_token || '') : '';
    guard++;
  } while (pageToken && guard < 20);

  cache.put(key, JSON.stringify(fields), 300);
  return fields;
}

function lgCheckRequiredFields_(required, actual, tableName) {
  var missing = required.filter(function(name) { return !actual[name]; });
  if (missing.length) {
    throw new Error('Faltan columnas en la tabla ' + tableName + ': ' + missing.join(', ') + '. Deben conservar exactamente esos nombres.');
  }
}

function lgListRecords_(tableId) {
  var records = [];
  var pageToken = '';
  var guard = 0;
  do {
    var query = '?page_size=' + LG.PAGE_SIZE + (pageToken ? '&page_token=' + encodeURIComponent(pageToken) : '');
    var data = lgLarkApi_('get', lgTablePath_(tableId, '/records' + query));
    (data.items || []).forEach(function(record) { records.push(record); });
    pageToken = data.has_more ? (data.page_token || '') : '';
    guard++;
    if (guard > 100) throw new Error('La consulta de Lark superó el límite de paginación de seguridad.');
  } while (pageToken);
  return records;
}

function lgFindRecord_(tableId, fieldName, value) {
  var expected = String(value || '');
  if (!expected) return null;
  var records = lgListRecords_(tableId);
  for (var i = 0; i < records.length; i++) {
    var fields = records[i].fields || {};
    if (String(fields[fieldName] || '') === expected) return records[i];
  }
  return null;
}

function lgWriteRecord_(tableId, existingRecord, fields) {
  var data;
  if (existingRecord && existingRecord.record_id) {
    data = lgLarkApi_('put', lgTablePath_(tableId, '/records/' + encodeURIComponent(existingRecord.record_id)), { fields: fields });
  } else {
    data = lgLarkApi_('post', lgTablePath_(tableId, '/records'), { fields: fields });
  }
  return data.record || data;
}

function lgDeleteRecord_(tableId, recordId) {
  if (!recordId) return;
  lgLarkApi_('delete', lgTablePath_(tableId, '/records/' + encodeURIComponent(recordId)));
}

function lgAuthorizeExpense_(session, expenseRecord, accessMode) {
  if(!expenseRecord)throw new Error('La salida solicitada no existe en Lark Base.');
  if(session.role==='admin')return;
  var ownerId=String((expenseRecord.fields||{}).Especialista_ID||'');
  if(ownerId && ownerId===session.specialistId)return;
  var p=session.permissions&&session.permissions.legalizations||{};
  var allowed=accessMode==='view'?p.viewAll===true:p.manageAll===true;
  if(!allowed)throw new Error('No tienes permiso para consultar o modificar esta salida.');
}

function lgDateToMilliseconds_(value) {
  if (value === undefined || value === null || value === '') return value;
  if (typeof value === 'number') return value;
  var raw = String(value).trim();
  var match = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    var parsed = new Date(raw);
    if (isNaN(parsed.getTime())) throw new Error('Fecha no válida: ' + raw);
    return parsed.getTime();
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function lgUploadMedia_(fileName, mimeType, bytes, imageMode) {
  if (!bytes || !bytes.length) throw new Error('El archivo está vacío.');
  if (bytes.length > LG.MAX_FILE_BYTES) throw new Error('El archivo supera el límite de 10 MB.');
  var blob = Utilities.newBlob(bytes, mimeType || 'application/octet-stream', fileName || 'soporte');
  var form = {
    file_name: fileName || 'soporte',
    parent_type: imageMode ? 'bitable_image' : 'bitable_file',
    parent_node: lgProperty_('LARK_APP_TOKEN'),
    size: String(bytes.length),
    file: blob
  };
  var response = UrlFetchApp.fetch(lgApiBase_() + '/open-apis/drive/v1/medias/upload_all', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + lgTenantToken_() },
    payload: form,
    muteHttpExceptions: true
  });
  var body = lgParseJson_(response.getContentText(), 'Carga de archivo a Lark');
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || Number(body.code || 0) !== 0 || !body.data || !body.data.file_token) {
    throw new Error('Lark no pudo almacenar el archivo (HTTP ' + response.getResponseCode() + ', código ' + body.code + '): ' + (body.msg || body.message || 'sin detalle'));
  }
  return body.data.file_token;
}

function lgPrepareWriteFields_(tableId, input, optionalNames) {
  var metadata = lgGetFields_(tableId);
  var output = {};
  Object.keys(input || {}).forEach(function(name) {
    var value = input[name];
    if (value === undefined) return;
    var field = metadata[name];
    if (!field) {
      if ((optionalNames || []).indexOf(name) >= 0) return;
      throw new Error('No existe la columna "' + name + '" en la tabla Lark correspondiente.');
    }

    if (Number(field.type) === 17) {
      if (value === '' || value === null) {
        output[name] = [];
      } else if (Array.isArray(value)) {
        output[name] = value.map(function(item) {
          if (item && item.file_token) return { file_token: item.file_token };
          throw new Error('El campo adjunto "' + name + '" recibió un archivo sin file_token.');
        });
      } else if (typeof value === 'object' && value.file_token) {
        output[name] = [{ file_token: value.file_token }];
      } else {
        var textValue = String(value);
        if (textValue.replace(/^\uFEFF/, '').trim().charAt(0) === '<') {
          var xmlBytes = Utilities.newBlob(textValue, 'application/xml', 'factura.xml').getBytes();
          var xmlToken = lgUploadMedia_('factura.xml', 'application/xml', xmlBytes, false);
          output[name] = [{ file_token: xmlToken }];
        } else {
          output[name] = [{ file_token: textValue }];
        }
      }
      return;
    }

    if (Number(field.type) === 5 && typeof value === 'string') {
      output[name] = lgDateToMilliseconds_(value);
      return;
    }
    if (Number(field.type) === 2 && value !== '' && value !== null) {
      var number = Number(value);
      if (!isFinite(number)) throw new Error('El campo numérico "' + name + '" no contiene un número válido.');
      output[name] = number;
      return;
    }
    if (Number(field.type) === 7) {
      output[name] = value === true || String(value).toLowerCase() === 'true';
      return;
    }
    output[name] = value;
  });
  return output;
}

/* -------------------------------------------------------------------------- */
/* Salidas y numeración consecutiva                                            */
/* -------------------------------------------------------------------------- */

function lgNextLegalizationNumber_() {
  var records = lgListRecords_(lgTableId_(LG.TABLE_LEGALIZACIONES));
  var maximum = Number(PropertiesService.getScriptProperties().getProperty('LEGALIZACION_NUMERO_ULTIMO') || 0);
  records.forEach(function(record) {
    var raw = String((record.fields || {}).Numero_legalizacion || '');
    var groups = raw.match(/\d+/g);
    if (groups && groups.length) maximum = Math.max(maximum, Number(groups[groups.length - 1]) || 0);
  });
  var next = maximum + 1;
  return String(next);
}

function lgMasterSpecialist_(specialistId, session) {
  if(!lgHasPermission_(session,'legalizations','manageAll'))throw new Error('Tu perfil no puede asignar salidas a otro especialista.');
  if (!specialistId) throw new Error('Selecciona el especialista responsable de esta salida.');

  var url = PropertiesService.getScriptProperties().getProperty('DICOL_MASTER_APPS_SCRIPT_URL') ||
    'https://script.google.com/macros/s/AKfycbyxEKQfHQ_39AcIjS69B-5xRyleIsL4w25LJTGMmwyKMgp9uLucsNWFfHwuyWBOtUjVjQ/exec';
  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'text/plain; charset=utf-8',
    payload: JSON.stringify({
      action: 'getData',
      data: {},
      idToken: session.idToken,
      requestId: Utilities.getUuid()
    }),
    muteHttpExceptions: true
  });
  var body = lgParseJson_(response.getContentText(), 'Directorio maestro DICOL');
  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300 || !body.ok) {
    throw new Error('No fue posible validar el especialista con el directorio maestro DICOL. Verifica la conexión con el Apps Script principal. ' + (body.error || response.getResponseCode()));
  }
  var specialists = body.data && body.data.specialists || [];
  var found = specialists.filter(function(person) {
    var active = person.activo !== false && String(person.activo === undefined ? true : person.activo).toLowerCase() !== 'false';
    return active && String(person.id || '') === String(specialistId);
  })[0];
  if (!found) throw new Error('El especialista seleccionado no existe o está inactivo en el directorio maestro DICOL.');
  return { id: String(found.id), name: String(found.nombre || found.name || '').trim() };
}

function lgSaveExpense_(session, data) {
  var id=String(data.ID_Legalizacion||'').trim();
  if(!id)throw new Error('La salida llegó sin ID_Legalizacion.');
  var tableId=lgTableId_(LG.TABLE_LEGALIZACIONES);
  var existing=lgFindRecord_(tableId,'ID_Legalizacion',id);
  if(existing && !lgHasPermission_(session,'legalizations','edit')){
    // La aprobación/rechazo requiere que el usuario pueda consultar esta salida,
    // pero no le concede permiso para modificar los demás campos.
    lgAuthorizeExpense_(session,existing,'view');
    var oldStatus=String((existing.fields||{}).Estado||'Pendiente');
    var statusOnly=String(data.Estado||oldStatus);
    if(statusOnly===oldStatus)throw new Error('Tu perfil no tiene permiso para editar los datos de esta salida.');
    if(['Pendiente','En proceso','Revisado','Denegado','Aprobado'].indexOf(statusOnly)<0)throw new Error('El estado de la legalización no es válido.');
    if(statusOnly==='Denegado')lgRequirePermission_(session,'legalizations','reject');
    else if(statusOnly==='Revisado'||statusOnly==='Aprobado')lgRequirePermission_(session,'legalizations','approve');
    else throw new Error('Para regresar una legalización a ese estado se requiere permiso de edición.');
    var statusFields=lgPrepareWriteFields_(tableId,{Estado:statusOnly},[]);
    var statusSaved=lgWriteRecord_(tableId,existing,statusFields);
    return {ID_Legalizacion:id,Numero_legalizacion:String((existing.fields||{}).Numero_legalizacion||''),record_id:statusSaved.record_id||existing.record_id,Estado:statusOnly};
  }
  lgRequirePermission_(session,'legalizations',existing?'edit':'create');
  if(existing)lgAuthorizeExpense_(session,existing,'manage');
  var oldFields=existing?existing.fields||{}:{};
  var assignedSpecialist,canManageAll=lgHasPermission_(session,'legalizations','manageAll');
  if(session.role==='admin'||canManageAll){
    var requestedSpecialistId=String(data.Especialista_ID||(existing?oldFields.Especialista_ID:'')||'').trim();
    assignedSpecialist=lgMasterSpecialist_(requestedSpecialistId,session);
  }else{
    if(!session.specialistId)throw new Error('Esta cuenta debe estar vinculada a un especialista o tener el permiso «Gestionar salidas de cualquier responsable».');
    assignedSpecialist={id:session.specialistId,name:session.displayName};
  }
  var specialistId = assignedSpecialist.id;

  var nextNumber=existing?String(oldFields.Numero_legalizacion||''):lgNextLegalizationNumber_();
  var nextStatus=String(data.Estado||(existing?oldFields.Estado:'Pendiente'));
  var previousStatus=String(existing?oldFields.Estado||'Pendiente':'Pendiente');
  var validStatuses=['Pendiente','En proceso','Revisado','Denegado','Aprobado'];
  if(validStatuses.indexOf(nextStatus)<0)throw new Error('El estado de la legalización no es válido.');
  if(nextStatus!==previousStatus){
    if(nextStatus==='Denegado')lgRequirePermission_(session,'legalizations','reject');
    else if(nextStatus==='Revisado'||nextStatus==='Aprobado')lgRequirePermission_(session,'legalizations','approve');
  }
  if(!existing&&nextStatus!=='Pendiente')throw new Error('Una nueva salida debe iniciar en estado Pendiente.');
  var fields = {
    ID_Legalizacion: id,
    Motivo: String(data.Motivo || '').trim(),
    Fecha: data.Fecha || '',
    Responsable: (session.role === 'admin' || canManageAll) ? assignedSpecialist.name : (session.displayName || String(data.Responsable || '')),
    Identificacion: String(data.Identificacion || ''),
    Cargo: String(data.Cargo || ''),
    Centro_costo: String(data.Centro_costo || ''),
    Ruta: String(data.Ruta || ''),
    Tipo: String(data.Tipo || ''),
    Anticipo: Number(data.Anticipo || 0),
    Destino: String(data.Destino || ''),
    Estado: nextStatus,
    Observaciones: String(data.Observaciones || ''),
    Aliado: String(data.Aliado || ''),
    Aliado_ID: String(data.Aliado_ID || ''),
    Especialista_ID: specialistId,
    Numero_legalizacion: nextNumber
  };
  if (!fields.Motivo) throw new Error('Escribe el motivo de la salida antes de guardar.');
  if (!fields.Aliado_ID) throw new Error('Selecciona un aliado de DICOL antes de guardar.');
  if (session.role !== 'admin' && fields.Especialista_ID !== session.specialistId) {
    throw new Error('No puedes asignar una salida a otro especialista.');
  }

  var payload = lgPrepareWriteFields_(tableId, fields, []);
  var saved = lgWriteRecord_(tableId, existing, payload);
  if (!existing) PropertiesService.getScriptProperties().setProperty('LEGALIZACION_NUMERO_ULTIMO', fields.Numero_legalizacion);
  return { ID_Legalizacion: id, Numero_legalizacion: fields.Numero_legalizacion, record_id: saved.record_id || '' };
}

function lgListExpenses_(session) {
  var legalRecords = lgListRecords_(lgTableId_(LG.TABLE_LEGALIZACIONES));
  var expenseRecords = lgListRecords_(lgTableId_(LG.TABLE_GASTOS));
  var byExpense = {};
  expenseRecords.forEach(function(record) {
    var fields = record.fields || {};
    var parentId = String(fields.ID_Legalizacion || '');
    var expenseId = String(fields.ID_Gasto || '');
    if (!parentId || !expenseId) return;
    if (!byExpense[parentId]) byExpense[parentId] = [];
    byExpense[parentId].push(lgPublicInvoice_(record));
  });

  var output = [];
  legalRecords.forEach(function(record) {
    var fields = record.fields || {};
    var id = String(fields.ID_Legalizacion || '');
    if (!id) return;
    var p=session.permissions&&session.permissions.legalizations||{};
    if(session.role!=='admin' && p.viewAll!==true && String(fields.Especialista_ID||'')!==session.specialistId)return;
    var invoices = byExpense[id] || [];
    invoices.sort(function(a, b) {
      return String((a.fields || {}).Fecha_factura || '').localeCompare(String((b.fields || {}).Fecha_factura || ''));
    });
    output.push({ fields: fields, record_id: record.record_id, invoices: invoices });
  });
  output.sort(function(a, b) {
    return String((b.fields || {}).Fecha || '').localeCompare(String((a.fields || {}).Fecha || ''));
  });
  return { expenses: output };
}

function lgPublicInvoice_(record) {
  var fields = record.fields || {};
  var main = lgAttachmentInfo_(fields.Factura_PDF_o_imagen);
  var receipt = lgAttachmentInfo_(fields.Recibo_firmado);
  var rut = lgAttachmentInfo_(fields.RUT_proveedor);
  return {
    fields: fields,
    record_id: record.record_id,
    supportPath: main.token,
    supportUrl: '',
    supportKind: main.kind,
    receiptPath: receipt.token,
    receiptUrl: '',
    rutPath: rut.token,
    rutUrl: '',
    requiresReceipt: fields.Requiere_recibo_firmado === true || String(fields.Requiere_recibo_firmado).toLowerCase() === 'true'
  };
}

function lgAttachmentInfo_(value) {
  if (!value) return { token: '', kind: 'pdf', name: '', mimeType: '' };
  var item = Array.isArray(value) ? value[0] : value;
  if (typeof item === 'string') return { token: item, kind: 'pdf', name: '', mimeType: '' };
  if (!item || typeof item !== 'object') return { token: '', kind: 'pdf', name: '', mimeType: '' };
  var token = item.file_token || item.fileToken || '';
  var name = String(item.name || '');
  var mimeType = String(item.type || item.mime_type || '');
  var isImage = mimeType.indexOf('image/') === 0 || /\.(jpe?g|png|webp|gif)$/i.test(name);
  return { token: token, kind: isImage ? 'image' : 'pdf', name: name, mimeType: mimeType };
}

/* -------------------------------------------------------------------------- */
/* Facturas y soportes                                                         */
/* -------------------------------------------------------------------------- */

function lgSaveInvoice_(session, data) {
  var expenseId = String(data.ID_Legalizacion || '').trim();
  var invoiceId = String(data.ID_Gasto || '').trim();
  if (!expenseId || !invoiceId) throw new Error('La factura debe incluir ID_Legalizacion e ID_Gasto.');

  var legalTable = lgTableId_(LG.TABLE_LEGALIZACIONES);
  var expense = lgFindRecord_(legalTable, 'ID_Legalizacion', expenseId);
  lgAuthorizeExpense_(session, expense);

  var tableId=lgTableId_(LG.TABLE_GASTOS);
  var existing=lgFindRecord_(tableId,'ID_Gasto',invoiceId);
  if(existing && String((existing.fields||{}).ID_Legalizacion||'')!==expenseId)throw new Error('El ID_Gasto ya está asociado a otra salida.');
  lgRequirePermission_(session,'legalizations',existing?'editInvoices':'createInvoices');
  lgAuthorizeExpense_(session,expense,'manage');

  var allowed = [
    'ID_Gasto', 'ID_Legalizacion', 'Fecha_factura', 'CUFE', 'Concepto',
    'Descripcion', 'Numero_factura', 'NIT_proveedor', 'Proveedor',
    'Medio_pago', 'Subtotal', 'Impto_IVA', 'Impuesto_INC', 'Propina',
    'Valor_Rete_Fte', 'Total_calculado', 'Noches_hospedaje', 'Numero_personas',
    'Estado_lectura_XML', 'Tipo_impuesto_detectado', 'XML_factura',
    'Detalle_impuestos_XML', 'Total_XML', 'Diferencia_XML',
    'Factura_PDF_o_imagen', 'Recibo_firmado', 'RUT_proveedor',
    'Requiere_recibo_firmado'
  ];
  var clean = {};
  allowed.forEach(function(name) {
    if (Object.prototype.hasOwnProperty.call(data, name)) clean[name] = data[name];
  });
  clean.ID_Gasto = invoiceId;
  clean.ID_Legalizacion = expenseId;

  if (!clean.Factura_PDF_o_imagen) throw new Error('No llegó el soporte principal de la factura. Carga nuevamente el archivo.');
  var fields = lgPrepareWriteFields_(tableId, clean, LG.OPTIONAL_GASTOS);
  var saved = lgWriteRecord_(tableId, existing, fields);
  return Object.assign({}, clean, {
    record_id: saved.record_id || '',
    supportPath: lgAttachmentInfo_(fields.Factura_PDF_o_imagen).token || (typeof clean.Factura_PDF_o_imagen === 'string' ? clean.Factura_PDF_o_imagen : ''),
    supportUrl: '',
    supportKind: lgAttachmentInfo_(fields.Factura_PDF_o_imagen).kind,
    requiresReceipt: clean.Requiere_recibo_firmado === true
  });
}

function lgUploadSupport_(session, data) {
  var expenseId = String(data.expenseId || '');
  var invoiceId = String(data.invoiceId || '');
  var attachmentId = String(data.attachmentId || '');
  var kind = String(data.kind || '');
  if (!expenseId || !invoiceId || !attachmentId || !data.base64) {
    throw new Error('El archivo llegó incompleto. Se requiere salida, factura, identificador y contenido.');
  }
  if (['factura', 'recibo-caja', 'rut'].indexOf(kind) < 0) throw new Error('Tipo de soporte no permitido.');
  var expense=lgFindRecord_(lgTableId_(LG.TABLE_LEGALIZACIONES),'ID_Legalizacion',expenseId);
  lgAuthorizeExpense_(session,expense,'manage');
  var bytes;
  try { bytes = Utilities.base64Decode(String(data.base64)); }
  catch (error) { throw new Error('El archivo no llegó en un formato Base64 válido.'); }
  if (!bytes.length || bytes.length > LG.MAX_FILE_BYTES) throw new Error('El archivo está vacío o supera el límite de 10 MB.');

  var fileName = String(data.fileName || 'soporte').replace(/[\\\/:*?"<>|]/g, '_').slice(0, 180);
  var mimeType = String(data.mimeType || 'application/octet-stream').toLowerCase();
  var isImage = mimeType === 'image/jpeg' || mimeType === 'image/png';
  if (mimeType.indexOf('image/') === 0 && !isImage) {
    throw new Error('Para soportes de imagen utiliza JPG o PNG. También puedes cargar un PDF.');
  }
  if (kind === 'factura' && mimeType !== 'application/pdf' && !isImage) {
    throw new Error('La factura principal debe ser PDF, JPG o PNG.');
  }

  var token = lgUploadMedia_(fileName, mimeType, bytes, isImage);
  return {
    url: '',
    path: token,
    fileToken: token,
    attachmentId: attachmentId,
    fileName: fileName,
    mimeType: mimeType,
    kind: kind
  };
}

function lgAttachDocument_(session, data, fieldName) {
  var expenseId = String(data.ID_Legalizacion || '');
  var invoiceId = String(data.ID_Gasto || '');
  var tokenValue = String(data[fieldName] || '');
  if (!expenseId || !invoiceId || !tokenValue) throw new Error('Faltan los datos del soporte que se va a adjuntar.');

  var expense=lgFindRecord_(lgTableId_(LG.TABLE_LEGALIZACIONES),'ID_Legalizacion',expenseId);
  lgAuthorizeExpense_(session,expense,'manage');
  var tableId=lgTableId_(LG.TABLE_GASTOS);
  var invoice = lgFindRecord_(tableId, 'ID_Gasto', invoiceId);
  if (!invoice || String((invoice.fields || {}).ID_Legalizacion || '') !== expenseId) {
    throw new Error('La factura no existe o no pertenece a esta salida.');
  }
  var currentFields = invoice.fields || {};
  var updatedFields = {};
  updatedFields[fieldName] = tokenValue;
  if (fieldName === 'Recibo_firmado') {
    var photo = lgAttachmentInfo_(currentFields.Factura_PDF_o_imagen);
    if (photo.kind !== 'image') throw new Error('El soporte firmado sólo se puede adjuntar a una factura cargada como foto.');
    if (currentFields.Requiere_recibo_firmado === false) throw new Error('Esta factura no tiene activado el requisito de soporte firmado.');
  }
  var prepared = lgPrepareWriteFields_(tableId, updatedFields, []);
  var saved = lgWriteRecord_(tableId, invoice, prepared);
  return Object.assign({}, currentFields, updatedFields, {
    record_id: saved.record_id || invoice.record_id,
    supportPath: lgAttachmentInfo_(currentFields.Factura_PDF_o_imagen).token,
    receiptPath: fieldName === 'Recibo_firmado' ? tokenValue : lgAttachmentInfo_(currentFields.Recibo_firmado).token,
    rutPath: fieldName === 'RUT_proveedor' ? tokenValue : lgAttachmentInfo_(currentFields.RUT_proveedor).token
  });
}

function lgDownloadSupport_(session, data) {
  var expenseId = String(data.expenseId || '');
  var token = String(data.path || '');
  if (!expenseId || !token) throw new Error('No se indicó el soporte que se quiere descargar.');
  var expense=lgFindRecord_(lgTableId_(LG.TABLE_LEGALIZACIONES),'ID_Legalizacion',expenseId);
  lgAuthorizeExpense_(session,expense,'view');

  var tableId=lgTableId_(LG.TABLE_GASTOS);
  var candidates=lgListRecords_(tableId);
  var matched = null;
  var fieldName = '';
  candidates.some(function(record) {
    var f = record.fields || {};
    if (String(f.ID_Legalizacion || '') !== expenseId) return false;
    var names = ['Factura_PDF_o_imagen', 'Recibo_firmado', 'RUT_proveedor'];
    for (var i = 0; i < names.length; i++) {
      var info = lgAttachmentInfo_(f[names[i]]);
      if (info.token && info.token === token) {
        matched = record;
        fieldName = names[i];
        return true;
      }
    }
    return false;
  });
  if (!matched) throw new Error('El archivo solicitado no está asociado a una factura de esta salida.');

  var metadata = lgGetFields_(tableId);
  var fieldMeta = metadata[fieldName];
  if (!fieldMeta || !fieldMeta.field_id) throw new Error('No se pudo identificar la columna de adjunto en Lark.');

  var extra = {
    bitablePerm: {
      tableId: tableId,
      attachments: {}
    }
  };
  extra.bitablePerm.attachments[fieldMeta.field_id] = {};
  extra.bitablePerm.attachments[fieldMeta.field_id][matched.record_id] = [token];

  var url = lgApiBase_() + '/open-apis/drive/v1/medias/' +
    encodeURIComponent(token) + '/download?extra=' + encodeURIComponent(JSON.stringify(extra));
  var response = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + lgTenantToken_() },
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) {
    throw new Error('Lark no permitió descargar el soporte (HTTP ' + response.getResponseCode() + '). Verifica el permiso de Base y que el archivo siga adjunto a esta factura.');
  }
  var bytes = response.getBlob().getBytes();
  if (bytes.length > LG.MAX_FILE_BYTES) throw new Error('El soporte supera el límite de descarga de 10 MB.');
  return { base64: Utilities.base64Encode(bytes) };
}

function lgDeleteInvoice_(session, data) {
  var expenseId = String(data.ID_Legalizacion || '');
  var invoiceId = String(data.ID_Gasto || '');
  if (!expenseId || !invoiceId) throw new Error('Faltan los identificadores de la factura.');
  var expense = lgFindRecord_(lgTableId_(LG.TABLE_LEGALIZACIONES), 'ID_Legalizacion', expenseId);
  lgAuthorizeExpense_(session, expense);
  var tableId = lgTableId_(LG.TABLE_GASTOS);
  var invoice = lgFindRecord_(tableId, 'ID_Gasto', invoiceId);
  if (!invoice || String((invoice.fields || {}).ID_Legalizacion || '') !== expenseId) {
    throw new Error('La factura no existe o no pertenece a esta salida.');
  }
  lgDeleteRecord_(tableId, invoice.record_id);
  return { deleted: true, ID_Gasto: invoiceId };
}

function lgDeleteExpense_(session, id) {
  var expenseId = String(id || '');
  if (!expenseId) throw new Error('No se indicó el ID_Legalizacion que se va a eliminar.');
  var legalTable = lgTableId_(LG.TABLE_LEGALIZACIONES);
  var expense = lgFindRecord_(legalTable, 'ID_Legalizacion', expenseId);
  lgAuthorizeExpense_(session, expense);

  var expenseRows = lgListRecords_(lgTableId_(LG.TABLE_GASTOS));
  expenseRows.forEach(function(record) {
    if (String((record.fields || {}).ID_Legalizacion || '') === expenseId) {
      lgDeleteRecord_(lgTableId_(LG.TABLE_GASTOS), record.record_id);
    }
  });
  lgDeleteRecord_(legalTable, expense.record_id);
  return { deleted: true, ID_Legalizacion: expenseId };
}
