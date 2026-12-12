/**
 * DICOL — API de seguimiento de rebates en Google Sheets.
 *
 * Ejecute setup() una vez. Las metas se configuran por aliado y trimestre
 * desde la pantalla "Metas del aliado"; setup no crea metas sin aliado.
 *
 * Seguridad: configure FIREBASE_WEB_API_KEY en las propiedades del script con
 * configureFirebaseApiKey('...'). Los roles llegan como custom claims firmados
 * por Firebase; nunca se aceptan desde el navegador.
 */
const SHEET_NAMES = {
  specialists: "Especialistas",
  partners: "Aliados",
  evaluations: "Evaluaciones",
  policy: "Politica",
  parameters: "Parametros",
  modelPurchases: "ComprasModelos",
  rebateCredits: "RebateCreditos",
  auditLog: "AuditLog",
  activities: "ActividadesTerritoriales",
  salesDetails: "VentasDetalle",
  assignedCoverage: "CoberturaAsignada",
  territorialPending: "PendientesTerritoriales",
};
const API_VERSION = "1.4";
const NUMERIC_COLUMNS = new Set(["latitud", "longitud", "latitud_base", "longitud_base", "cantidad_total", "cantidad_ubicada", "cantidad_pendiente", "participantes", "pilotos_certificados", "valor_unitario_cop", "valor_total_cop", "resultado_ventas", "rebate_calculado", "rebate_aplicado", "diferencia", "sales", "demos", "parts", "pilots", "information", "demos_pequenas", "demos_grandes", "certificados_dji", "monto_equipos", "monto_refacciones", "cartas_firmadas", "meta", "rebate_pct", "equipos_ganados", "equipos_aplicados", "saldo_equipos", "cantidad", "valor"]);
const BOOLEAN_COLUMNS = new Set(["activo", "ubicacion_confirmada", "certificacion_dji_obligatoria"]);
const DATE_COLUMNS = new Set(["creado_en", "actualizado_en", "timestamp"]);
const HEADERS = {
  specialists: ["id", "nombre", "zona", "activo", "creado_en"],
  partners: ["id", "nombre", "especialista_id", "zona", "notas", "activo", "creado_en"],
  evaluations: [
    "aliado_id", "periodo", "resultado_ventas", "rebate_calculado",
    "rebate_aplicado", "diferencia", "justificacion", "sales", "demos",
    "parts", "pilots", "information", "demos_pequenas", "demos_grandes",
    "certificados_dji", "certificacion_dji_obligatoria", "monto_equipos",
    "monto_refacciones", "cartas_firmadas", "actualizado_en",
  ],
  policy: ["tipo", "clave", "nombre", "valor", "meta"],
  parameters: ["id", "aliado_id", "periodo", "clave", "nombre", "meta", "unidad", "activo"],
  modelPurchases: ["id", "aliado_id", "periodo", "mes", "modelo", "modelo_normalizado", "cantidad", "origen", "actualizado_en"],
  rebateCredits: ["id", "aliado_id", "periodo_origen", "rebate_pct", "equipos_ganados", "equipos_aplicados", "saldo_equipos", "periodo_aplicacion", "creado_en", "actualizado_en"],
  auditLog: ["id", "timestamp", "actor_uid", "actor_email", "actor_role", "action", "entity", "entity_id", "status", "detail"],
};

const VISOR_HEADERS = {
  specialists: ["id","nombre","zona","activo","creado_en","departamento_base","municipio_base","codigo_divipola_base","latitud_base","longitud_base"],
  partners: ["id","nombre","especialista_id","zona","notas","activo","creado_en","direccion","departamento","municipio","codigo_divipola","latitud","longitud","ubicacion_confirmada"],
  activities: ["id","tipo_actividad","subtipo_actividad","aliado_id","especialista_id","fecha","mes_referencia","periodo","departamento","municipio","codigo_divipola","latitud","longitud","cultivo","modelo_agras","cantidad","participantes","pilotos_certificados","observaciones","estado_ubicacion","pendiente_id","origen","creado_en","actualizado_en"],
  salesDetails: ["id","venta_id","aliado_id","especialista_id","fecha_venta","mes_referencia","periodo","cliente","tipo_cliente","departamento","municipio","codigo_divipola","latitud","longitud","modelo","cantidad","valor_unitario_cop","valor_total_cop","factura_referencia","cultivo","observaciones","estado_ubicacion","origen","pendiente_id","creado_en","actualizado_en"],
  assignedCoverage: ["id","tipo_responsable","responsable_id","departamento","municipio","codigo_divipola","fecha_inicio","fecha_fin","estado","observaciones","creado_en","actualizado_en"],
  territorialPending: ["id","tipo_registro","aliado_id","especialista_id","periodo","mes_referencia","modelo","cantidad_total","cantidad_ubicada","cantidad_pendiente","origen_tabla","origen_id","estado","observaciones","creado_en","actualizado_en"]
};

const DEFAULT_PARAMETERS = [
  ["ventas_equipos", "Meta de compra de equipos", 1, "unidades"],
  ["demos_pequenas", "Demostraciones pequeñas", 3, "unidades"],
  ["demos_grandes", "Demostraciones grandes", 1, "unidades"],
  ["porcentaje_refacciones", "Compra de refacciones", 8, "% del monto de equipos"],
  ["certificados_dji", "Pilotos certificados DJI Academy", 1, "certificados"],
  ["cartas_firmadas", "Cartas firmadas", 1, "cartas"],
];
const REQUIRED_PARAMETER_KEYS = DEFAULT_PARAMETERS.map((item) => item[0]);
const DEFAULT_POLICY = [
  ["indicador", "sales", "Cumplimiento de la meta por compra", 50, 100],
  ["indicador", "demos", "Demostraciones pequeñas y grandes", 20, 100],
  ["indicador", "parts", "Compra de refacciones", 10, 100],
  ["indicador", "pilots", "Certificados DJI Academy", 10, 100],
  ["indicador", "information", "Cartas firmadas", 10, 100],
  ["nivel", "A", "Categoría A", 5, 80],
  ["nivel", "B", "Categoría B", 3, 60],
  ["nivel", "C", "Categoría C", 0, 0],
];
// Cache de una sola ejecución: evita volver a leer una pestaña en la misma
// solicitud, sin conservar datos entre usuarios ni entre escrituras.
const REQUEST_ROWS = {};

function setup() {
  const spreadsheet = SpreadsheetApp.getActive();
  Object.keys(HEADERS).forEach((key) => ensureSheet_(spreadsheet, SHEET_NAMES[key], HEADERS[key]));
  restorePolicyBoletin2025();
}

// Ejecute una sola vez al pasar del formato antiguo Q1…Q4 al formato 2026-Q1.
// El año es obligatorio para no atribuir silenciosamente históricos al año equivocado.
function migrateLegacyPeriods(year) {
  if (!/^\d{4}$/.test(String(year))) throw new Error("Indique el año de los datos antiguos, por ejemplo 2026.");
  return withLock_(function () {
    return [
      migratePeriodColumn_(SHEET_NAMES.evaluations, "periodo", year),
      migratePeriodColumn_(SHEET_NAMES.parameters, "periodo", year),
      migratePeriodColumn_(SHEET_NAMES.rebateCredits, "periodo_origen", year),
      migratePeriodColumn_(SHEET_NAMES.rebateCredits, "periodo_aplicacion", year),
    ].reduce((sum, count) => sum + count, 0);
  });
}

// Restaura exclusivamente la política oficial: A >= 80 % = 5 %, B >= 60 % = 3 %, C = 0 %.
function restorePolicyBoletin2025() {
  const sheet = sheet_(SHEET_NAMES.policy);
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, HEADERS.policy.length).clearContent();
  sheet.getRange(2, 1, DEFAULT_POLICY.length, HEADERS.policy.length).setValues(DEFAULT_POLICY);
}

function doGet(event) { return response_({ ok: false, code: "METHOD_NOT_ALLOWED", error: "Use POST autenticado." }, event); }
function doPost(event) {
  let request = {};
  try {
    request = JSON.parse((event && event.postData && event.postData.contents) || "{}");
    if (!request || typeof request !== "object" || Array.isArray(request)) throw appError_("INVALID_REQUEST", "La solicitud no tiene un formato válido.");
    return response_({ ok: true, requestId: request.requestId || "", data: dispatch_(request) }, event);
  } catch (error) {
    const code = error && error.code || "SERVER_ERROR";
    const message = error && error.message || "Se produjo un error inesperado.";
    console.error(JSON.stringify({ requestId: request && request.requestId || "", code, message, stack: error && error.stack || "" }));
    return response_({ ok: false, requestId: request && request.requestId || "", code, error: message }, event);
  }
}
function configureFirebaseApiKey(apiKey) {
  if (!apiKey) throw new Error("Indique la API key web de Firebase.");
  PropertiesService.getScriptProperties().setProperty("FIREBASE_WEB_API_KEY", String(apiKey));
}
function dispatch_(request) {
  Object.keys(REQUEST_ROWS).forEach((name) => delete REQUEST_ROWS[name]);
  const data = request.data || {};
  const session = firebaseSession_(request.idToken);
  assertSpecialistLink_(session);
  let result;
  switch (request.action) {
    case "getData": return getData_(session);
    case "saveSpecialist": requireAdmin_(session); result = saveSpecialist_(data); break;
    case "savePartner": result = savePartnerAuthorized_(data, session); break;
    case "saveParameters": result = saveParametersAuthorized_(data, session); break;
    case "deletePartner": authorizePartner_(session, request.id); result = archivePartner_(request.id); break;
    case "applyRebateCredits": authorizePartner_(session, data.aliado_id); result = applyRebateCredits_(data); break;
    case "deleteSpecialist": requireAdmin_(session); result = archiveSpecialist_(request.id); break;
    case "saveEvaluation": authorizeEvaluation_(session, data.aliado_id); result = saveEvaluation_(data, session); break;
    case "importQuarterlyEvaluations": requireAdmin_(session); result = importQuarterlyEvaluations_(data); break;
    case "saveTerritorialActivity": result = saveTerritorialActivityAuthorized_(data, session); break;
    case "saveSaleDetail": result = saveSaleDetailAuthorized_(data, session); break;
    case "saveAssignedCoverage": requireAdmin_(session); result = saveAssignedCoverage_(data); break;
    default: throw new Error("Acción no permitida.");
  }
  audit_(session, request.action, data.aliado_id ? "aliado" : request.id ? "registro" : "registro", data.aliado_id || request.id || result.id || "", "OK");
  // Devolver la cartera ya actualizada elimina el segundo POST que antes hacía
  // el navegador después de cada guardado. La sesión ya fue validada arriba.
  return { result, snapshot: getData_(session) };
}
function firebaseSession_(idToken) {
  if (!idToken) throw appError_("AUTH_REQUIRED", "Sesión de Firebase requerida.");
  const apiKey = PropertiesService.getScriptProperties().getProperty("FIREBASE_WEB_API_KEY");
  if (!apiKey) throw appError_("SERVER_CONFIG", "Falta configurar FIREBASE_WEB_API_KEY.");
  const response = UrlFetchApp.fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
    method: "post", contentType: "application/json", payload: JSON.stringify({ idToken }), muteHttpExceptions: true,
  });
  let payload;
  try { payload = JSON.parse(response.getContentText() || "{}"); }
  catch (_) { throw appError_("AUTH_INVALID", "No fue posible validar la sesión."); }
  if (response.getResponseCode() !== 200) {
    const firebaseMessage = payload.error && payload.error.message || "";
    if (firebaseMessage.indexOf("INVALID_ID_TOKEN") >= 0 || firebaseMessage.indexOf("TOKEN_EXPIRED") >= 0) throw appError_("AUTH_EXPIRED", "La sesión de Firebase expiró.");
    throw appError_("AUTH_INVALID", "La sesión de Firebase no es válida.");
  }
  const user = payload.users && payload.users[0];
  if (!user || user.disabled) throw appError_("AUTH_INVALID", "La cuenta no está disponible.");
  let claims = {};
  try { claims = user.customAttributes ? JSON.parse(user.customAttributes) : {}; }
  catch (_) { throw appError_("AUTH_INVALID", "Los permisos de la cuenta no son válidos."); }
  if (!["admin", "specialist"].includes(claims.role)) throw appError_("FORBIDDEN", "Tu cuenta no tiene un rol autorizado.");
  return { uid: user.localId, email: user.email || "", role: claims.role, specialistId: claims.specialistId || "" };
}
function requireAdmin_(session) { if (session.role !== "admin") throw new Error("Esta acción requiere un perfil administrador."); }
// La cartera depende de este vínculo firmado: nunca se toma el especialista desde el navegador.
function assertSpecialistLink_(session) {
  if (session.role !== "specialist") return;
  if (!session.specialistId) throw new Error("Tu usuario Firebase no está vinculado a un especialista de Google Sheets.");
  const linked = rows_(SHEET_NAMES.specialists).find((row) => row.id === session.specialistId && row.activo !== "false");
  if (!linked) throw new Error("El ID de especialista de tu usuario Firebase no existe o está inactivo en Google Sheets.");
}
function authorizePartner_(session, partnerId) {
  if (session.role === "admin") return;
  const partner = byId_(SHEET_NAMES.partners, partnerId);
  if (!partner || partner.activo === "false" || partner.especialista_id !== session.specialistId) throw new Error("No puedes gestionar este aliado.");
}
function authorizeEvaluation_(session, partnerId) { authorizePartner_(session, partnerId); }
function savePartnerAuthorized_(data, session) {
  if (session.role === "admin") return savePartner_(data);
  // El navegador genera un ID antes de guardar un aliado nuevo. Sólo se debe
  // comprobar la pertenencia cuando ese ID ya existe; de lo contrario se
  // bloquearía erróneamente la creación con "No puedes gestionar este aliado".
  const existing = data.id && byId_(SHEET_NAMES.partners, data.id);
  if (existing) authorizePartner_(session, existing.id);
  // El especialista sólo puede crear aliados dentro de su propia cartera.
  return savePartner_({ ...data, especialista_id: session.specialistId });
}
function saveParametersAuthorized_(items, session) {
  if (!Array.isArray(items) || !items.length) throw new Error("Agregue las metas del aliado.");
  items.forEach((item) => authorizePartner_(session, item.aliado_id));
  return saveParameters_(items);
}
function getData_(session) {
  const allSpecialists = rows_(SHEET_NAMES.specialists).filter((row) => row.activo !== "false");
  const allPartners = rows_(SHEET_NAMES.partners).filter((row) => row.activo !== "false");
  const specialists = session.role === "admin" ? allSpecialists : allSpecialists.filter((row) => row.id === session.specialistId);
  const partners = session.role === "admin" ? allPartners : allPartners.filter((row) => row.especialista_id === session.specialistId);
  const partnerIds = partners.reduce((all, partner) => ((all[partner.id] = true), all), {});
  const evaluations = rows_(SHEET_NAMES.evaluations);
  const parameters = rows_(SHEET_NAMES.parameters).filter((row) => row.activo !== "false" && partnerIds[row.aliado_id]);
  const policy = policy_();
  const rebateCredits = rows_(SHEET_NAMES.rebateCredits).filter((row) => partnerIds[row.aliado_id]);
  const modelPurchases = rows_(SHEET_NAMES.modelPurchases).filter((row) => partnerIds[row.aliado_id] && number_(row.cantidad) > 0);
  const evaluationsByPartner = evaluations.reduce((all, item) => {
    if (!all[item.aliado_id]) all[item.aliado_id] = {};
    all[item.aliado_id][item.periodo] = item;
    return all;
  }, {});
  return {
    // El cliente necesita saber qué perfil autenticado está viendo la cartera
    // para preasignar aliados. No se usa como fuente de autorización: cada
    // escritura vuelve a validar la sesión y savePartnerAuthorized_ impone el ID.
    viewer: { role: session.role, specialistId: session.specialistId },
    specialists,
    partners: partners.map((partner) => ({ ...partner, quarters: evaluationsByPartner[partner.id] || {} })),
    policy,
    parameters,
    modelPurchases,
    rebateCredits,
    territorialActivities: rowsIfExists_(SHEET_NAMES.activities).filter((row) => partnerIds[row.aliado_id]),
    salesDetails: rowsIfExists_(SHEET_NAMES.salesDetails).filter((row) => partnerIds[row.aliado_id]),
    assignedCoverage: rowsIfExists_(SHEET_NAMES.assignedCoverage).filter((row) =>
      row.tipo_responsable === "ESPECIALISTA"
        ? specialists.some((person) => person.id === row.responsable_id)
        : partnerIds[row.responsable_id]
    ),
    territorialPending: rowsIfExists_(SHEET_NAMES.territorialPending).filter((row) => partnerIds[row.aliado_id] && number_(row.cantidad_pendiente) > 0),
  };
}
function policy_() {
  const policy = { tiers: [] };
  rows_(SHEET_NAMES.policy).forEach((row) => {
    if (row.tipo === "nivel") policy.tiers.push({ name: row.clave, rebate: number_(row.valor), min: number_(row.meta) });
    if (row.tipo === "indicador") policy[row.clave] = { label: row.nombre, weight: number_(row.valor), target: number_(row.meta) };
  });
  policy.tiers.sort((a, b) => b.min - a.min);
  return policy;
}
function saveParameters_(items) {
  if (!Array.isArray(items) || !items.length) throw new Error("Agregue las metas del aliado.");
  return withLock_(function () { return saveParametersUnlocked_(items); });
}
function saveParametersUnlocked_(items) {
    const existingByKey = rows_(SHEET_NAMES.parameters).reduce((all, row) => {
      if (row.activo !== "false") all[`${row.aliado_id}|${row.periodo}|${row.clave}`] = row;
      return all;
    }, {});
    const values = items.map((item) => {
      require_(item, ["aliado_id", "periodo", "clave", "nombre", "meta"]);
      if (!isPeriod_(item.periodo)) throw new Error("El periodo debe tener el formato AAAA-Q1, por ejemplo 2026-Q3.");
      const meta = number_(item.meta);
      if (meta < 0) throw new Error(`La meta de ${item.nombre} no puede ser negativa.`);
      const key = String(item.clave).trim();
      const current = existingByKey[`${item.aliado_id}|${item.periodo}|${key}`];
      return { id: current ? current.id : Utilities.getUuid(), aliado_id: item.aliado_id, periodo: item.periodo, clave: key, nombre: String(item.nombre).trim(), meta, unidad: item.unidad || "unidades", activo: true };
    });
    return upsertMany_(SHEET_NAMES.parameters, values);
}
function saveSpecialist_(data) {
  require_(data, ["nombre"]);
  return withLock_(function () {
    assertUniqueName_(SHEET_NAMES.specialists, data.nombre, data.id, "especialista");
    return upsertPatch_(SHEET_NAMES.specialists, {
      id: data.id || Utilities.getUuid(), nombre: String(data.nombre).trim(),
      zona: data.zona === undefined ? undefined : data.zona, activo: true,
      creado_en: data.creado_en || new Date().toISOString(),
      departamento_base: data.departamento_base, municipio_base: data.municipio_base,
      codigo_divipola_base: data.codigo_divipola_base, latitud_base: data.latitud_base,
      longitud_base: data.longitud_base
    });
  });
}
function savePartner_(data) {
  require_(data, ["nombre"]);
  return withLock_(function () {
    assertUniqueName_(SHEET_NAMES.partners, data.nombre, data.id, "aliado");
    const lat = data.latitud === undefined || data.latitud === "" ? undefined : Number(data.latitud);
    const lon = data.longitud === undefined || data.longitud === "" ? undefined : Number(data.longitud);
    if ((lat === undefined) !== (lon === undefined)) throw new Error("Registre latitud y longitud juntas.");
    if (lat !== undefined && (!isFinite(lat) || lat < -90 || lat > 90 || !isFinite(lon) || lon < -180 || lon > 180)) throw new Error("Las coordenadas del punto de venta no son válidas.");
    const patch = {
      id: data.id || Utilities.getUuid(), nombre: String(data.nombre).trim(),
      especialista_id: data.especialista_id, zona: data.zona === undefined ? undefined : data.zona,
      notas: data.notas === undefined ? undefined : data.notas, activo: true,
      creado_en: data.creado_en || new Date().toISOString(),
      direccion: data.direccion, departamento: data.departamento, municipio: data.municipio,
      codigo_divipola: data.codigo_divipola, latitud: lat, longitud: lon,
      ubicacion_confirmada: Boolean(data.codigo_divipola && lat !== undefined && lon !== undefined)
    };
    return upsertPatch_(SHEET_NAMES.partners, patch);
  });
}
function saveEvaluation_(data, session) {
  require_(data, ["aliado_id", "periodo"]);
  if (!isPeriod_(data.periodo)) throw new Error("El periodo debe tener el formato AAAA-Q1, por ejemplo 2026-Q3.");
  return withLock_(function () {
    requireConfiguredGoals_(data.aliado_id, data.periodo);
    const values = {
      aliado_id: data.aliado_id, periodo: data.periodo,
      resultado_ventas: nonNegative_(data.resultado_ventas), demos_pequenas: nonNegative_(data.demos_pequenas),
      demos_grandes: nonNegative_(data.demos_grandes), certificados_dji: nonNegative_(data.certificados_dji),
      monto_equipos: nonNegative_(data.monto_equipos), monto_refacciones: nonNegative_(data.monto_refacciones),
      // El especialista puede actualizar toda la evaluación de los aliados de
      // su cartera; authorizeEvaluation_ ya comprobó que el aliado es suyo.
      cartas_firmadas: nonNegative_(data.cartas_firmadas), rebate_aplicado: nonNegative_(data.rebate_aplicado),
      justificacion: String(data.justificacion || "").trim(), certificacion_dji_obligatoria: false,
      actualizado_en: new Date().toISOString(),
    };
    const compliance = calculateCompliance_(values);
    ["sales", "demos", "parts", "pilots", "information"].forEach((key) => values[key] = compliance[key]);
    values.rebate_calculado = compliance.tier.rebate;
    values.diferencia = values.rebate_aplicado - values.rebate_calculado;
    // Valide primero que el crédito ya utilizado sigue cubierto antes de escribir la evaluación.
    syncEarnedCredit_(values);
    return upsert_(SHEET_NAMES.evaluations, values, ["aliado_id", "periodo"]);
  });
}
// La importación se recibe sólo después de la revisión individual en la UI.
// Cada elemento corresponde a un aliado y puede contener varios trimestres.
function importQuarterlyEvaluations_(data) {
  if (!data || !Array.isArray(data.partners) || !data.partners.length) throw new Error("No hay aliados aprobados para actualizar.");
  return withLock_(function () {
    const existing = rows_(SHEET_NAMES.partners);
    const byNormalizedName = existing.reduce((all, partner) => ((all[normalizePartnerName_(partner.nombre)] = partner), all), {});
    const imported = [];
    data.partners.forEach((item) => {
      const name = String(item.nombre || "").trim();
      if (!name || !Array.isArray(item.periods) || !item.periods.length) throw new Error("Cada aliado aprobado debe incluir al menos un trimestre válido.");
      let partner = byNormalizedName[normalizePartnerName_(name)];
      if (!partner) {
        partner = { id: Utilities.getUuid(), nombre: name, especialista_id: "", zona: "", notas: "Creado desde actualización trimestral.", activo: true, creado_en: new Date().toISOString() };
        upsert_(SHEET_NAMES.partners, partner);
        byNormalizedName[normalizePartnerName_(name)] = partner;
      }
      const goals = [];
      item.periods.forEach((entry) => {
        if (!isPeriod_(entry.periodo)) throw new Error(`Periodo inválido para ${name}.`);
        const goalValues = entry.metas || {};
        DEFAULT_PARAMETERS.forEach(([clave, label, fallback, unidad]) => goals.push({ aliado_id: partner.id, periodo: entry.periodo, clave, nombre: label, meta: nonNegative_(goalValues[clave] === undefined ? fallback : goalValues[clave]), unidad }));
      });
      saveParametersUnlocked_(goals);
      item.periods.forEach((entry) => {
        const values = entry.evaluacion || {};
        // % REBATE del Excel es rebate ganado del trimestre, no un rebate
        // aplicado. Las aplicaciones se gestionan únicamente desde la bolsa.
        // Al recargar resultados no se debe borrar un aplicado ya registrado.
        const existingEvaluation = rows_(SHEET_NAMES.evaluations).find((row) => row.aliado_id === partner.id && row.periodo === entry.periodo);
        const evaluation = {
          aliado_id: partner.id, periodo: entry.periodo, resultado_ventas: nonNegative_(values.resultado_ventas),
          demos_pequenas: nonNegative_(values.demos_pequenas), demos_grandes: nonNegative_(values.demos_grandes),
          certificados_dji: nonNegative_(values.certificados_dji), monto_equipos: nonNegative_(values.monto_equipos),
          monto_refacciones: nonNegative_(values.monto_refacciones), cartas_firmadas: nonNegative_(values.cartas_firmadas),
          rebate_aplicado: existingEvaluation ? nonNegative_(existingEvaluation.rebate_aplicado) : 0, justificacion: "Actualización verificada desde evaluaciones trimestrales.", certificacion_dji_obligatoria: false, actualizado_en: new Date().toISOString(),
        };
        const compliance = calculateCompliance_(evaluation);
        ["sales", "demos", "parts", "pilots", "information"].forEach((key) => evaluation[key] = compliance[key]);
        evaluation.rebate_calculado = compliance.tier.rebate;
        evaluation.diferencia = evaluation.rebate_aplicado - evaluation.rebate_calculado;
        replaceModelPurchases_(partner.id, entry, name);
        syncEarnedCredit_(evaluation);
        upsert_(SHEET_NAMES.evaluations, evaluation, ["aliado_id", "periodo"]);
      });
      imported.push({ id: partner.id, nombre: partner.nombre, periods: item.periods.map((entry) => entry.periodo) });
    });
    return imported;
  });
}
// Sustituye sólo el detalle del aliado y trimestre importados. Así una recarga
// corregida no duplica compras y no altera el historial de otros periodos.
function replaceModelPurchases_(partnerId, entry, partnerName) {
  const purchases = Array.isArray(entry.modelos) ? entry.modelos : [];
  const expected = nonNegative_(entry.evaluacion && entry.evaluacion.resultado_ventas);
  const total = purchases.reduce((sum, item) => sum + nonNegative_(item.cantidad), 0);
  if (total !== expected) throw new Error(`Los modelos de ${partnerName} en ${entry.periodo} suman ${total} equipo(s), pero RESUL. VENTAS indica ${expected}. Corrija el Excel antes de aprobarlo.`);
  purchases.forEach((item) => {
    if (!String(item.modelo || "").trim() || !String(item.mes || "").trim()) throw new Error(`El detalle de modelos de ${partnerName} en ${entry.periodo} no es válido.`);
    if (!Number.isInteger(nonNegative_(item.cantidad))) throw new Error(`La cantidad del modelo ${item.modelo} debe ser un número entero.`);
  });
  deleteRowsWhere_(SHEET_NAMES.modelPurchases, (row) => row.aliado_id === partnerId && row.periodo === entry.periodo);
  const now = new Date().toISOString();
  const values = purchases.filter((item) => nonNegative_(item.cantidad) > 0).map((item) => ({
    id: Utilities.getUuid(), aliado_id: partnerId, periodo: entry.periodo,
    mes: String(item.mes).trim(), modelo: String(item.modelo).trim(),
    modelo_normalizado: normalizePartnerName_(item.modelo), cantidad: nonNegative_(item.cantidad),
    origen: String(entry.hoja || "").trim(), actualizado_en: now,
  }));
  if (values.length) upsertMany_(SHEET_NAMES.modelPurchases, values);
}
function normalizePartnerName_(name) { return String(name || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, ""); }
function syncEarnedCredit_(values) {
  const earnedUnits = values.rebate_calculado > 0 ? nonNegative_(values.resultado_ventas) : 0;
  const existing = rows_(SHEET_NAMES.rebateCredits).find((row) => row.aliado_id === values.aliado_id && row.periodo_origen === values.periodo && !row.periodo_aplicacion);
  const applied = existing ? nonNegative_(existing.equipos_aplicados) : 0;
  if (earnedUnits < applied) throw new Error("No puede reducir los equipos ganados: ya hay rebate aplicado de este trimestre.");
  if (applied && number_(existing.rebate_pct) !== number_(values.rebate_calculado)) throw new Error("No puede cambiar la tasa de rebate de un periodo que ya tiene créditos aplicados. Solicite un ajuste administrativo.");
  return upsert_(SHEET_NAMES.rebateCredits, {
    id: existing ? existing.id : Utilities.getUuid(), aliado_id: values.aliado_id,
    periodo_origen: values.periodo, rebate_pct: values.rebate_calculado,
    equipos_ganados: earnedUnits, equipos_aplicados: applied, saldo_equipos: earnedUnits - applied,
    periodo_aplicacion: "", creado_en: existing ? existing.creado_en : new Date().toISOString(), actualizado_en: new Date().toISOString(),
  });
}
function applyRebateCredits_(data) {
  require_(data, ["aliado_id", "periodo", "aplicaciones"]);
  if (!isPeriod_(data.periodo)) throw new Error("El periodo debe tener el formato AAAA-Q1, por ejemplo 2026-Q3.");
  if (!Array.isArray(data.aplicaciones) || !data.aplicaciones.length) throw new Error("Seleccione al menos un rebate acumulado para aplicar.");
  const requestedByRate = data.aplicaciones.reduce((all, item) => {
    const rate = number_(item.rebate_pct);
    const units = nonNegative_(item.equipos);
    if (units && !Number.isInteger(units)) throw new Error("Los rebates se aplican en equipos completos.");
    if (units) all[rate] = (all[rate] || 0) + units;
    return all;
  }, {});
  if (!Object.keys(requestedByRate).length) throw new Error("Indique cuántos rebates desea aplicar.");
  return withLock_(function () {
    const credits = rows_(SHEET_NAMES.rebateCredits).filter((row) => row.aliado_id === data.aliado_id && !row.periodo_aplicacion && number_(row.saldo_equipos) > 0 && periodIndex_(row.periodo_origen) < periodIndex_(data.periodo)).sort((a, b) => periodIndex_(a.periodo_origen) - periodIndex_(b.periodo_origen));
    const availableByRate = credits.reduce((all, credit) => {
      const rate = number_(credit.rebate_pct);
      all[rate] = (all[rate] || 0) + number_(credit.saldo_equipos);
      return all;
    }, {});
    Object.keys(requestedByRate).forEach((rate) => {
      if (requestedByRate[rate] > (availableByRate[rate] || 0)) throw new Error(`Sólo hay ${availableByRate[rate] || 0} rebate(s) acumulado(s) al ${rate}% disponibles.`);
    });
    const applications = [];
    Object.keys(requestedByRate).forEach((rate) => {
      let remaining = requestedByRate[rate];
      credits.filter((credit) => number_(credit.rebate_pct) === number_(rate)).forEach((credit) => {
        if (!remaining) return;
        const applied = Math.min(remaining, number_(credit.saldo_equipos));
        const usage = { id: Utilities.getUuid(), aliado_id: credit.aliado_id, periodo_origen: credit.periodo_origen, rebate_pct: credit.rebate_pct, equipos_ganados: 0, equipos_aplicados: applied, saldo_equipos: 0, periodo_aplicacion: data.periodo, creado_en: new Date().toISOString(), actualizado_en: new Date().toISOString() };
        upsert_(SHEET_NAMES.rebateCredits, usage);
        upsert_(SHEET_NAMES.rebateCredits, { ...credit, equipos_aplicados: number_(credit.equipos_aplicados) + applied, saldo_equipos: number_(credit.saldo_equipos) - applied, actualizado_en: new Date().toISOString() });
        applications.push(usage);
        remaining -= applied;
      });
    });
    return applications;
  });
}
function calculateCompliance_(values) {
  const metas = parameterMap_(values.aliado_id, values.periodo);
  const target = (key) => number_(metas[key]);
  const percent = (actual, goal) => goal > 0 ? Math.min(100, (number_(actual) / goal) * 100) : 0;
  const sales = percent(values.resultado_ventas, target("ventas_equipos"));
  const small = percent(values.demos_pequenas, target("demos_pequenas"));
  const large = percent(values.demos_grandes, target("demos_grandes"));
  const expectedParts = number_(values.monto_equipos) * target("porcentaje_refacciones") / 100;
  const parts = percent(values.monto_refacciones, expectedParts);
  const pilots = percent(values.certificados_dji, target("certificados_dji"));
  const information = percent(values.cartas_firmadas, target("cartas_firmadas"));
  const policy = policy_();
  const score = ["sales", "demos", "parts", "pilots", "information"].reduce((sum, key) => sum + ((key === "demos" ? Math.min(small, large) : { sales, parts, pilots, information }[key]) >= 100 ? number_(policy[key].weight) : 0), 0);
  const tier = policy.tiers.find((item) => score >= item.min) || policy.tiers[policy.tiers.length - 1] || { name: "C", rebate: 0 };
  return { sales, demos: Math.min(small, large), parts, pilots, information, score, tier };
}
function parameterMap_(partnerId, period) {
  return rows_(SHEET_NAMES.parameters).filter((row) => row.activo !== "false" && row.aliado_id === partnerId && row.periodo === period).reduce((all, row) => ((all[row.clave] = row.meta), all), {});
}
function requireConfiguredGoals_(partnerId, period) {
  const metas = parameterMap_(partnerId, period);
  const missing = REQUIRED_PARAMETER_KEYS.filter((key) => !Object.prototype.hasOwnProperty.call(metas, key));
  if (missing.length) throw new Error("Configure todas las metas del aliado para este periodo antes de calificarlo.");
}
// Archivar conserva el historial comercial y evita que el aliado aparezca en
// la cartera activa. El borrado físico no es una operación disponible en web.
function archivePartner_(id) {
  return withLock_(function () {
    const partner = byId_(SHEET_NAMES.partners, id);
    if (!partner) throw new Error("Aliado no encontrado.");
    return upsert_(SHEET_NAMES.partners, { ...partner, activo: false, actualizado_en: new Date().toISOString() });
  });
}
function audit_(session, action, entity, entityId, status) {
  try { upsert_(SHEET_NAMES.auditLog, { id: Utilities.getUuid(), timestamp: new Date().toISOString(), actor_uid: session.uid, actor_email: session.email, actor_role: session.role, action, entity, entity_id: entityId, status, detail: "" }); } catch (error) { console.error(`No se pudo auditar ${action}: ${error.message}`); }
}
function archiveSpecialist_(id) {
  if (rows_(SHEET_NAMES.partners).some((partner) => partner.especialista_id === id && partner.activo !== "false")) throw new Error("Reasigne los aliados antes de eliminar al especialista.");
  const person = byId_(SHEET_NAMES.specialists, id); if (!person) throw new Error("Especialista no encontrado."); return upsert_(SHEET_NAMES.specialists, { ...person, activo: false });
}
function ensureSheet_(spreadsheet, name, headers) { const sheet = spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name); if (sheet.getLastRow() === 0) { sheet.appendRow(headers); sheet.setFrozenRows(1); } ensureHeaders_(sheet, headers); sheet.getRange(1, 1, 1, sheet.getLastColumn()).setFontWeight("bold"); delete REQUEST_ROWS[name]; return sheet; }
function ensureHeaders_(sheet, headers) { const current = sheet.getRange(1, 1, 1, Math.max(1, sheet.getLastColumn())).getValues()[0]; const missing = headers.filter((header) => current.indexOf(header) === -1); if (missing.length) sheet.getRange(1, current.length + 1, 1, missing.length).setValues([missing]); }
function migratePeriodColumn_(sheetName, column, year) {
  const sheet = sheet_(sheetName);
  if (sheet.getLastRow() < 2) return 0;
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const columnIndex = headers.indexOf(column);
  if (columnIndex < 0) throw new Error(`No existe la columna ${column} en ${sheetName}.`);
  const range = sheet.getRange(2, columnIndex + 1, sheet.getLastRow() - 1, 1);
  const values = range.getValues();
  let migrated = 0;
  const output = values.map(([value]) => {
    if (/^Q[1-4]$/.test(String(value))) { migrated += 1; return [`${year}-${value}`]; }
    return [value];
  });
  if (migrated) range.setValues(output);
  delete REQUEST_ROWS[sheetName];
  return migrated;
}
function assertUniqueName_(sheetName, name, id, label) { const normalized = String(name).trim().toUpperCase(); if (rows_(sheetName).some((row) => row.activo !== "false" && row.id !== id && String(row.nombre).trim().toUpperCase() === normalized)) throw new Error(`Ya existe un ${label} activo con ese nombre.`); }
function withLock_(callback) { const lock = LockService.getScriptLock(); if (!lock.tryLock(20000)) throw appError_("BUSY", "El servicio está ocupado procesando otra operación. Intente nuevamente."); try { return callback(); } finally { lock.releaseLock(); } }
function sheet_(name) { const sheet = SpreadsheetApp.getActive().getSheetByName(name); if (!sheet) throw new Error(`No existe la hoja ${name}. Ejecute setup().`); return sheet; }
function rows_(name) {
  if (REQUEST_ROWS[name]) return REQUEST_ROWS[name];
  const sheet = sheet_(name);
  if (sheet.getLastRow() < 2) return REQUEST_ROWS[name] = [];
  const values = sheet.getDataRange().getValues();
  const headers = values.shift().map((header) => String(header).trim());
  return REQUEST_ROWS[name] = values.filter((row) => row.some((value) => value !== "" && value !== null)).map((row) => headers.reduce((object, header, index) => ((object[header] = normalizeCell_(header, row[index])), object), {}));
}
function deleteRowsWhere_(name, predicate) {
  const sheet = sheet_(name);
  if (sheet.getLastRow() < 2) return 0;
  const values = sheet.getDataRange().getValues();
  const headers = values.shift();
  const matchingRows = values
    .map((row, index) => ({
      row: headers.reduce((item, header, column) => {
        item[header] = String(row[column] ?? "");
        return item;
      }, {}),
      index: index + 2,
    }))
    .filter(({ row }) => predicate(row))
    .map(({ index }) => index);
  matchingRows.reverse().forEach((rowNumber) => sheet.deleteRow(rowNumber));
  if (matchingRows.length) delete REQUEST_ROWS[name];
  return matchingRows.length;
}
function byId_(name, id) { return rows_(name).find((row) => row.id === id); }
function upsert_(name, value, keys) { const sheet = sheet_(name); const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0]; const lookupKeys = keys || ["id"]; const index = sheet.getDataRange().getValues().slice(1).findIndex((row) => lookupKeys.every((key) => String(row[headers.indexOf(key)]) === String(value[key]))); const output = headers.map((header) => value[header] === undefined ? "" : value[header]); if (index < 0) sheet.appendRow(output); else sheet.getRange(index + 2, 1, 1, output.length).setValues([output]); delete REQUEST_ROWS[name]; return value; }
// Evita releer la hoja completa por cada meta. Esto es relevante al guardar
// las seis metas trimestrales de un aliado.
function upsertMany_(name, values) {
  const sheet = sheet_(name);
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rows = sheet.getLastRow() < 2 ? [] : sheet.getRange(2, 1, sheet.getLastRow() - 1, headers.length).getValues();
  const positions = rows.reduce((all, row, index) => ((all[String(row[headers.indexOf("id")])] = index + 2), all), {});
  const inserts = [];
  values.forEach((value) => {
    const output = headers.map((header) => value[header] === undefined ? "" : value[header]);
    const position = positions[String(value.id)];
    if (position) sheet.getRange(position, 1, 1, output.length).setValues([output]); else inserts.push(output);
  });
  if (inserts.length) sheet.getRange(sheet.getLastRow() + 1, 1, inserts.length, headers.length).setValues(inserts);
  delete REQUEST_ROWS[name];
  return values;
}

/**
 * Migración aditiva del VISOR. Ejecútela una sola vez en la hoja nueva o en
 * la hoja existente. No borra filas, no reescribe evaluaciones ni restaura la política.
 */
function setupVisorAgrocomercial() {
  const ss = SpreadsheetApp.getActive();
  Object.keys(VISOR_HEADERS).forEach((key) => ensureSheet_(ss, SHEET_NAMES[key], VISOR_HEADERS[key]));
  seedTerritorialPending_();
  return { ok: true, sheets: Object.keys(VISOR_HEADERS).map((key) => SHEET_NAMES[key]) };
}
function rowsIfExists_(name) {
  const ss = SpreadsheetApp.getActive();
  return ss.getSheetByName(name) ? rows_(name) : [];
}
function upsertPatch_(name, patch, keys) {
  const sheet = sheet_(name);
  const headers = sheet.getRange(1,1,1,sheet.getLastColumn()).getValues()[0];
  const lookupKeys = keys || ["id"];
  const currentRows = rows_(name);
  const current = currentRows.find((row) => lookupKeys.every((key) => String(row[key] || "") === String(patch[key] || "")));
  const merged = { ...(current || {}), ...patch };
  const output = headers.map((header) => merged[header] === undefined ? "" : merged[header]);
  const values = sheet.getDataRange().getValues();
  const index = values.slice(1).findIndex((row) => lookupKeys.every((key) => String(row[headers.indexOf(key)] || "") === String(patch[key] || "")));
  if (index < 0) sheet.appendRow(output);
  else sheet.getRange(index + 2,1,1,output.length).setValues([output]);
  delete REQUEST_ROWS[name];
  return merged;
}
function seedTerritorialPending_() {
  const pendingName = SHEET_NAMES.territorialPending;
  const existingKeys = rowsIfExists_(pendingName).reduce((all,row) => {
    all[`${row.origen_tabla}|${row.origen_id}|${row.tipo_registro}`] = true; return all;
  }, {});
  const partners = rows_(SHEET_NAMES.partners);
  const specialistByPartner = partners.reduce((all,p) => (all[p.id]=p.especialista_id || "",all), {});
  const now = new Date().toISOString();
  const pending = [];
  rows_(SHEET_NAMES.evaluations).forEach((row) => {
    [
      ["demos_pequenas","DEMO_PEQUENA"],
      ["demos_grandes","DEMO_GRANDE"],
      ["certificados_dji","PILOTO_CERTIFICADO"]
    ].forEach(([field,type]) => {
      const qty = number_(row[field]);
      const originId = `${row.aliado_id}|${row.periodo}|${field}`;
      const key = `Evaluaciones|${originId}|${type}`;
      if (qty > 0 && !existingKeys[key]) pending.push({
        id: Utilities.getUuid(), tipo_registro:type, aliado_id:row.aliado_id,
        especialista_id:specialistByPartner[row.aliado_id] || "", periodo:row.periodo,
        mes_referencia:"", modelo:"", cantidad_total:qty, cantidad_ubicada:0,
        cantidad_pendiente:qty, origen_tabla:"Evaluaciones", origen_id:originId,
        estado:"PENDIENTE_UBICACION",
        observaciones:"Cantidad histórica existente; falta asignar ubicación y fecha cuando esté disponible.",
        creado_en:now, actualizado_en:now
      });
    });
  });
  rows_(SHEET_NAMES.modelPurchases).forEach((row) => {
    const qty = number_(row.cantidad);
    const originId = String(row.id || "");
    const key = `ComprasModelos|${originId}|VENTA_MODELO_AGREGADA`;
    if (qty > 0 && !existingKeys[key]) pending.push({
      id:Utilities.getUuid(), tipo_registro:"VENTA_MODELO_AGREGADA",
      aliado_id:row.aliado_id, especialista_id:specialistByPartner[row.aliado_id] || "",
      periodo:row.periodo, mes_referencia:row.mes || "", modelo:row.modelo_normalizado || row.modelo || "",
      cantidad_total:qty, cantidad_ubicada:0, cantidad_pendiente:qty,
      origen_tabla:"ComprasModelos", origen_id:originId,
      estado:"PENDIENTE_DESAGREGAR_Y_UBICAR",
      observaciones:"Compra histórica agregada por modelo y mes; no contiene transacción, fecha exacta ni municipio.",
      creado_en:now, actualizado_en:now
    });
  });
  if (pending.length) pending.forEach((row) => upsert_(pendingName,row));
  return pending.length;
}
function periodFromDate_(dateValue) {
  const match = String(dateValue || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) throw new Error("La fecha debe tener formato AAAA-MM-DD.");
  const month = Number(match[2]);
  if (month < 1 || month > 12 || Number(match[3]) < 1 || Number(match[3]) > 31) throw new Error("La fecha no es válida.");
  return `${match[1]}-Q${Math.ceil(month/3)}`;
}
function validateMunicipality_(data) {
  const code = String(data.codigo_divipola || "").trim();
  if (!/^\d{5}$/.test(code)) throw new Error("Seleccione un municipio válido con su código DIVIPOLA de cinco dígitos.");
  if (!String(data.departamento || "").trim() || !String(data.municipio || "").trim()) throw new Error("Departamento y municipio son obligatorios.");
}
function saveTerritorialActivityAuthorized_(data, session) {
  require_(data, ["aliado_id","tipo_actividad","departamento","municipio","codigo_divipola"]);
  authorizePartner_(session,data.aliado_id);
  const partner = byId_(SHEET_NAMES.partners,data.aliado_id);
  const specialistId = partner.especialista_id || "";
  if (session.role === "specialist" && specialistId !== session.specialistId) throw new Error("No puede registrar actividades para otro especialista.");
  return saveTerritorialActivity_(data,partner,specialistId);
}
function saveTerritorialActivity_(data,partner,specialistId) {
  validateMunicipality_(data);
  const date = String(data.fecha || "").trim();
  let period = date ? periodFromDate_(date) : String(data.periodo || "").trim();
  if (!period && !data.pendiente_id) throw new Error("La fecha de la actividad es obligatoria.");
  if (period && !isPeriod_(period)) throw new Error("El periodo debe tener formato AAAA-Q1.");
  const allowed = ["DEMO_PEQUENA","DEMO_GRANDE","DJI_ACADEMY_JORNADA","PILOTO_CERTIFICADO","VISITA_COMERCIAL","CAPACITACION","PILOTO_DE_CAMPO","OTRA"];
  const type = String(data.tipo_actividad || "").toUpperCase();
  if (!allowed.includes(type)) throw new Error("Tipo de actividad no reconocido.");
  return withLock_(function() {
    const now = new Date().toISOString();
    const row = {
      id:data.id || Utilities.getUuid(), tipo_actividad:type,
      subtipo_actividad:data.subtipo_actividad || "", aliado_id:partner.id,
      especialista_id:specialistId, fecha:date, mes_referencia:data.mes_referencia || (date ? date.slice(0,7) : ""),
      periodo:period, departamento:String(data.departamento).trim(),
      municipio:String(data.municipio).trim(), codigo_divipola:String(data.codigo_divipola).trim(),
      latitud:data.latitud === undefined ? "" : data.latitud, longitud:data.longitud === undefined ? "" : data.longitud,
      cultivo:data.cultivo || "", modelo_agras:data.modelo_agras || "", cantidad:1,
      participantes:nonNegative_(data.participantes), pilotos_certificados:nonNegative_(data.pilotos_certificados),
      observaciones:data.observaciones || "", estado_ubicacion:"CONFIRMADA",
      pendiente_id:data.pendiente_id || "", origen:data.origen || "MANUAL",
      creado_en:data.creado_en || now, actualizado_en:now
    };
    const saved = upsertPatch_(SHEET_NAMES.activities,row);
    if (row.pendiente_id) allocatePending_(row.pendiente_id,1,partner.id,period,type);
    return saved;
  });
}
function saveSaleDetailAuthorized_(data,session) {
  require_(data,["aliado_id","modelo","cantidad","departamento","municipio","codigo_divipola"]);
  authorizePartner_(session,data.aliado_id);
  const partner=byId_(SHEET_NAMES.partners,data.aliado_id);
  if (session.role==="specialist" && partner.especialista_id!==session.specialistId) throw new Error("No puede registrar ventas para otro especialista.");
  return saveSaleDetail_(data,partner,partner.especialista_id || "");
}
function saveSaleDetail_(data,partner,specialistId) {
  validateMunicipality_(data);
  const date=String(data.fecha_venta || "").trim();
  let period=date ? periodFromDate_(date) : String(data.periodo || "").trim();
  if (!period && !data.pendiente_id) throw new Error("La fecha de venta es obligatoria.");
  if (period && !isPeriod_(period)) throw new Error("El periodo debe tener formato AAAA-Q1.");
  const qty=nonNegative_(data.cantidad);
  if (qty<=0) throw new Error("La cantidad vendida debe ser mayor que cero.");
  const now=new Date().toISOString();
  return withLock_(function() {
    const row={
      id:data.id || Utilities.getUuid(), venta_id:data.venta_id || Utilities.getUuid(),
      aliado_id:partner.id, especialista_id:specialistId, fecha_venta:date,
      mes_referencia:data.mes_referencia || (date ? date.slice(0,7) : ""),
      periodo, cliente:data.cliente || "", tipo_cliente:data.tipo_cliente || "",
      departamento:String(data.departamento).trim(), municipio:String(data.municipio).trim(),
      codigo_divipola:String(data.codigo_divipola).trim(),
      latitud:data.latitud === undefined ? "" : data.latitud, longitud:data.longitud === undefined ? "" : data.longitud,
      modelo:String(data.modelo).trim(), cantidad:qty,
      valor_unitario_cop:nonNegative_(data.valor_unitario_cop),
      valor_total_cop:nonNegative_(data.valor_total_cop),
      factura_referencia:data.factura_referencia || "", cultivo:data.cultivo || "",
      observaciones:data.observaciones || "", estado_ubicacion:"CONFIRMADA",
      origen:data.origen || "MANUAL", pendiente_id:data.pendiente_id || "",
      creado_en:data.creado_en || now, actualizado_en:now
    };
    const saved=upsertPatch_(SHEET_NAMES.salesDetails,row);
    if (row.pendiente_id) allocatePending_(row.pendiente_id,qty,partner.id,period,"VENTA_MODELO_AGREGADA",row.modelo);
    return saved;
  });
}
function allocatePending_(pendingId,quantity,partnerId,period,type,model) {
  const pending=byId_(SHEET_NAMES.territorialPending,pendingId);
  if (!pending) throw new Error("El registro pendiente no existe.");
  if (pending.aliado_id!==partnerId) throw new Error("El pendiente no pertenece a este aliado.");
  if (period && pending.periodo && pending.periodo!==period) throw new Error("El periodo no coincide con el pendiente.");
  if (type==="VENTA_MODELO_AGREGADA" && model && pending.modelo && pending.modelo!==model) throw new Error("El modelo no coincide con el pendiente.");
  const qty=nonNegative_(quantity);
  if (qty>number_(pending.cantidad_pendiente)) throw new Error("La cantidad supera el saldo pendiente de ubicar.");
  const located=number_(pending.cantidad_ubicada)+qty;
  const remaining=Math.max(0,number_(pending.cantidad_total)-located);
  upsertPatch_(SHEET_NAMES.territorialPending,{
    id:pendingId,cantidad_ubicada:located,cantidad_pendiente:remaining,
    estado:remaining===0 ? "COMPLETADO" : "PENDIENTE",
    actualizado_en:new Date().toISOString()
  });
}
function saveAssignedCoverage_(data) {
  require_(data,["tipo_responsable","responsable_id","departamento","municipio","codigo_divipola"]);
  validateMunicipality_(data);
  const kind=String(data.tipo_responsable).toUpperCase();
  if (!["ALIADO","ESPECIALISTA"].includes(kind)) throw new Error("Tipo de responsable no válido.");
  if (kind==="ALIADO" && !byId_(SHEET_NAMES.partners,data.responsable_id)) throw new Error("Aliado no encontrado.");
  if (kind==="ESPECIALISTA" && !byId_(SHEET_NAMES.specialists,data.responsable_id)) throw new Error("Especialista no encontrado.");
  const now=new Date().toISOString();
  return upsertPatch_(SHEET_NAMES.assignedCoverage,{
    id:data.id || Utilities.getUuid(),tipo_responsable:kind,responsable_id:data.responsable_id,
    departamento:String(data.departamento).trim(),municipio:String(data.municipio).trim(),
    codigo_divipola:String(data.codigo_divipola).trim(),fecha_inicio:data.fecha_inicio || "",
    fecha_fin:data.fecha_fin || "",estado:data.estado || "ACTIVA",
    observaciones:data.observaciones || "",creado_en:data.creado_en || now,actualizado_en:now
  });
}

function normalizeCell_(header, value) {
  if (NUMERIC_COLUMNS.has(header)) return parseNumericCell_(value);
  if (BOOLEAN_COLUMNS.has(header)) {
    if (value === false) return "false";
    if (value === true) return "true";
    return String(value || "").trim().toLowerCase() === "false" ? "false" : "true";
  }
  if (DATE_COLUMNS.has(header) && value instanceof Date) return value.toISOString();
  return String(value === null || value === undefined ? "" : value);
}
function parseNumericCell_(value) {
  if (value === null || value === "") return 0;
  if (typeof value === "number") return isFinite(value) ? value : 0;
  let text = String(value).trim();
  if (!text) return 0;
  if (text.indexOf(".") >= 0 && text.indexOf(",") >= 0) text = text.lastIndexOf(",") > text.lastIndexOf(".") ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  else if ((text.match(/\./g) || []).length > 1) text = text.replace(/\./g, "");
  else if (text.indexOf(",") >= 0) text = text.replace(",", ".");
  const parsed = Number(text.replace(/[^0-9.-]/g, ""));
  return isFinite(parsed) ? parsed : 0;
}
function number_(value) { return parseNumericCell_(value); }
function nonNegative_(value) { return Math.max(0, number_(value)); }
function isPeriod_(value) { return /^\d{4}-Q[1-4]$/.test(String(value)); }
function periodIndex_(value) { const match = String(value).match(/^(\d{4})-Q([1-4])$/); return match ? Number(match[1]) * 4 + Number(match[2]) : -1; }
function require_(data, fields) { fields.forEach((field) => { if (data[field] === undefined || data[field] === null || data[field] === "") throw new Error(`El campo ${field} es obligatorio.`); }); }
function appError_(code, message) { const error = new Error(message); error.code = code; return error; }
function response_(payload, event) { const body = { apiVersion: API_VERSION, serverTime: new Date().toISOString(), ...payload }; const callback = event && event.parameter && event.parameter.callback; const content = callback ? `${callback}(${JSON.stringify(body)})` : JSON.stringify(body); return ContentService.createTextOutput(content).setMimeType(callback ? ContentService.MimeType.JAVASCRIPT : ContentService.MimeType.JSON); }
