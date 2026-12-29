import { auth } from "../auth/firebase-client.js";
import { DICOL_CONFIG } from "../config/dicol-config.js";

const $ = (selector) => document.querySelector(selector);
const CURRENCY = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const QUARTER_MONTHS = {
  Q1: ["ENERO", "FEBRERO", "MARZO"],
  Q2: ["ABRIL", "MAYO", "JUNIO"],
  Q3: ["JULIO", "AGOSTO", "SEPTIEMBRE"],
  Q4: ["OCTUBRE", "NOVIEMBRE", "DICIEMBRE"],
};
let existingPartners = [];
let importedPartners = [];
let canImportData = false;
let updatedPeriodsByPartner = new Map();
let updatingPartners = new Set();

const number = (value) => Number(value) || 0;
// El Excel expresa 3 % como 0,03. Esta cifra es rebate ganado de referencia,
// no rebate aplicado: el aplicado sólo se gestiona desde la bolsa acumulada.
const rebatePercent = (value) => { const parsed = number(value); return parsed > 0 && parsed <= 1 ? parsed * 100 : parsed; };
const money = (value) => CURRENCY.format(number(value));
const normalize = (value) => String(value || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Z0-9]/g, "");
const escapeHtml = (value) => String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);

function setStatus(message, isError = false) {
  $("#importStatus").textContent = message;
  $("#importStatus").classList.toggle("connection-status--error", isError);
}

async function api(action, data) {
  const idToken = await auth.currentUser?.getIdToken();
  if (!idToken) throw new Error("Tu sesión expiró. Ingresa nuevamente.");
  const response = await fetch(DICOL_CONFIG.appsScriptUrl, {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify({ action, data, idToken, clientVersion: DICOL_CONFIG.apiVersion }),
  });
  const payload = await response.json();
  if (!response.ok || !payload.ok) throw new Error(payload.error || "No fue posible actualizar los datos.");
  return payload.data;
}

function periodFromSheet(sheetName, rows) {
  const match = String(sheetName).match(/\b(Q[1-4])\s*(20\d{2})\b/i);
  if (!match) throw new Error(`La hoja “${sheetName}” debe indicar el período en su nombre, por ejemplo “Q2 2026”.`);
  const quarter = match[1].toUpperCase();
  const headerText = rows.slice(0, 3).flat().map((value) => String(value).toUpperCase()).join(" ");
  if (!QUARTER_MONTHS[quarter].some((month) => headerText.includes(month))) {
    throw new Error(`La hoja “${sheetName}” no coincide con sus meses esperados para ${quarter}.`);
  }
  return `${match[2]}-${quarter}`;
}

function monthlyTableIndexes(rows) {
  return rows.reduce((indexes, row, index) => {
    const labels = new Set(row.map((value) => String(value).trim().toUpperCase()));
    if (labels.has("ALIADO") && labels.has("RESUL. VENTAS")) indexes.push(index);
    return indexes;
  }, []);
}

function parseSheet(sheet, sheetName, source = "primary") {
  const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "", raw: true });
  const period = periodFromSheet(sheetName, rows);
  const tableIndexes = monthlyTableIndexes(rows);
  if (!tableIndexes.length) throw new Error(`La hoja “${sheetName}” no tiene una tabla META VS CUMPLIMIENTO válida.`);
  const tableIndex = source === "latest" ? tableIndexes.at(-1) : tableIndexes[0];
  const headers = rows[tableIndex] || [];
  const find = (name) => headers.findIndex((value) => String(value).trim() === name);
  const columns = {
    name: find("ALIADO"), salesGoal: find("META VENTAS"), sales: find("RESUL. VENTAS"), equipment: find("FAC. VENTA DRONES"),
    smallGoal: find("META DEMOS P"), small: find("RESUL. DEMOS P"), largeGoal: find("META DEMOS G"), large: find("RESUL. DEMOS G"),
    pilotsGoal: find("META CERTIF. PILOTOS"), pilots: find("RESUL. CERTIF. PILOTOS"), parts: find("RESUL. COMP. REFAC"), rebate: find("% REBATE"),
    lettersGoal: find("META CARTAS C.FINAL"), letters: find("RESUL. CARTAS C.FINAL"),
  };
  if (Object.values(columns).some((column) => column < 0)) throw new Error(`La tabla seleccionada de “${sheetName}” no tiene las columnas requeridas.`);
  const monthlyModelColumns = modelColumns(rows[tableIndex - 1] || [], headers, rows[tableIndex + 1] || [], sheetName);
  const nextTable = tableIndexes.find((index) => index > tableIndex) || rows.length;
  const entries = rows.slice(tableIndex + 2, nextTable).filter((row) => {
    const name = String(row[columns.name]).trim();
    return name && name.toUpperCase() !== "ALIADO";
  }).map((row) => {
    const modelos = monthlyModelColumns.flatMap(({ column, mes, modelo }) => {
      const cantidad = number(row[column]);
      return cantidad > 0 ? [{ mes, modelo, cantidad }] : [];
    });
    const resultadoVentas = number(row[columns.sales]);
    return {
      nombre: String(row[columns.name]).trim(), periodo: period, hoja: sheetName,
      bloque_ventas: tableIndex + 1, bloques_ventas: tableIndexes.length,
      metas: { ventas_equipos: number(row[columns.salesGoal]), demos_pequenas: number(row[columns.smallGoal]), demos_grandes: number(row[columns.largeGoal]), porcentaje_refacciones: 8, certificados_dji: number(row[columns.pilotsGoal]), cartas_firmadas: number(row[columns.lettersGoal]) },
      evaluacion: { resultado_ventas: resultadoVentas, monto_equipos: number(row[columns.equipment]), monto_refacciones: number(row[columns.parts]), demos_pequenas: number(row[columns.small]), demos_grandes: number(row[columns.large]), certificados_dji: number(row[columns.pilots]), cartas_firmadas: number(row[columns.letters]), rebate_excel: rebatePercent(row[columns.rebate]) },
      modelos, total_modelos: modelos.reduce((sum, item) => sum + item.cantidad, 0), modelos_coinciden: modelos.reduce((sum, item) => sum + item.cantidad, 0) === resultadoVentas,
    };
  });
  return entries;
}

// La cabecera VENTAS de cada mes delimita el bloque; los modelos son las
// celdas no vacías de la fila siguiente. Así soporta cuatro o más modelos.
function modelColumns(months, headers, models, sheetName) {
  const allowedMonths = Object.values(QUARTER_MONTHS).flat();
  const starts = months.map((value, index) => allowedMonths.includes(String(value).trim().toUpperCase()) ? index : -1).filter((index) => index >= 0);
  if (!starts.length) throw new Error(`No se encontraron meses sobre la tabla seleccionada de “${sheetName}”.`);
  return starts.flatMap((start, position) => {
    const end = starts[position + 1] || headers.length;
    const mes = String(months[start]).trim().toUpperCase();
    const salesStart = headers.findIndex((value, index) => index >= start && index < end && String(value).trim().toUpperCase() === "VENTAS");
    if (salesStart < 0) throw new Error(`No se encontró el bloque VENTAS de ${mes} en la hoja “${sheetName}”.`);
    return models.slice(salesStart, end).map((modelo, offset) => ({ column: salesStart + offset, mes, modelo: String(modelo).trim() })).filter((item) => item.modelo);
  });
}

function periodTable(periods) {
  const rows = periods.sort((a, b) => a.periodo.localeCompare(b.periodo)).map((item) => {
    const result = item.evaluacion;
    const goals = item.metas;
    const expectedParts = result.monto_equipos * goals.porcentaje_refacciones / 100;
    const models = item.modelos.map((model) => `${escapeHtml(model.modelo)} <b>${model.cantidad}</b> <small>${escapeHtml(model.mes)}</small>`).join("<br>") || "—";
    const control = item.modelos_coinciden ? `<b class="import-match">Coincide: ${item.total_modelos} u</b>` : `<b class="import-mismatch">No coincide: ${item.total_modelos} / ${result.resultado_ventas} u</b>`;
    return `<tr><th scope="row"><b>${escapeHtml(item.periodo)}</b><small>${escapeHtml(item.hoja)}</small></th><td>${result.resultado_ventas} / ${goals.ventas_equipos}</td><td>${models}</td><td>${control}</td><td>${money(result.monto_equipos)}</td><td>${money(result.monto_refacciones)} / ${money(expectedParts)}</td><td>${result.demos_pequenas} / ${goals.demos_pequenas}</td><td>${result.demos_grandes} / ${goals.demos_grandes}</td><td>${result.certificados_dji} / ${goals.certificados_dji}</td><td>${result.cartas_firmadas} / ${goals.cartas_firmadas}</td><td>${result.rebate_excel}%</td></tr>`;
  }).join("");
  return `<div class="import-table-wrap"><table class="import-table"><thead><tr><th>Trimestre</th><th>Equipos comprados<br><small>RESUL. VENTAS / META VENTAS</small></th><th>Modelos detectados<br><small>sólo cantidades &gt; 0</small></th><th>Validación modelos<br><small>contra RESUL. VENTAS</small></th><th>Monto comprado en equipos<br><small>FAC. VENTA DRONES</small></th><th>Compra de refacciones<br><small>cumplido / meta 8 %</small></th><th>Demos pequeñas<br><small>cumplido / meta</small></th><th>Demos grandes<br><small>cumplido / meta</small></th><th>DJI Academy<br><small>cumplido / meta</small></th><th>Cartas firmadas<br><small>cumplido / meta</small></th><th>Rebate ganado<br><small>% REBATE del Excel · referencia</small></th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function eligiblePeriods(partner) {
  return partner.periods.filter((item) => item.modelos_coinciden);
}

function updatedPeriods(partner) {
  return updatedPeriodsByPartner.get(partner.key) || new Set();
}

function render() {
  const pending = importedPartners.filter((partner) => eligiblePeriods(partner).some((item) => !updatedPeriods(partner).has(item.periodo)));
  const finished = importedPartners.filter((partner) => eligiblePeriods(partner).length > 0 && eligiblePeriods(partner).every((item) => updatedPeriods(partner).has(item.periodo)));
  const periods = [...new Set(importedPartners.flatMap((partner) => partner.periods.map((item) => item.periodo)))].sort();
  const repeatedTables = importedPartners.flatMap((partner) => partner.periods).filter((item) => item.bloques_ventas > 1);
  const completedQuarterCount = [...updatedPeriodsByPartner.values()].reduce((sum, set) => sum + set.size, 0);

  $("#importSummary").hidden = !importedPartners.length;
  $("#importSummary").innerHTML = `<article><span>Por actualizar</span><strong>${pending.length}</strong><small>Aliados con trimestres válidos pendientes</small></article><article><span>Trimestres actualizados</span><strong>${completedQuarterCount}</strong><small>Confirmados en Google Sheets</small></article><article><span>Períodos del Excel</span><strong>${periods.length}</strong><small>${periods.join(" · ") || "—"}</small></article><article><span>Validación</span><strong>Por trimestre</strong><small>Los períodos que no coinciden se excluyen</small></article>${repeatedTables.length ? `<article><span>Tablas repetidas</span><strong>${repeatedTables[0].bloques_ventas}</strong><small>Se usa la tabla de fila ${repeatedTables[0].bloque_ventas} según el origen seleccionado.</small></article>` : ""}`;

  const card = (partner, isFinished) => {
    const exists = existingPartners.some((item) => normalize(item.nombre) === partner.key);
    const validPeriods = eligiblePeriods(partner);
    const done = updatedPeriods(partner);
    const remainingValid = validPeriods.filter((item) => !done.has(item.periodo));
    const mismatched = partner.periods.filter((item) => !item.modelos_coinciden);
    const busy = updatingPartners.has(partner.key);
    const action = isFinished
      ? '<span class="import-complete">✓ Trimestres coincidentes actualizados</span>'
      : !canImportData
        ? '<span class="import-mismatch">Perfil de consulta · sin permiso para actualizar</span>'
        : remainingValid.length
          ? `<button class="rebate-button rebate-button--primary" data-update-partner="${escapeHtml(partner.key)}" ${busy ? "disabled" : ""}>${busy ? "Actualizando…" : "Actualizar trimestres coincidentes"}</button>`
          : '<span class="import-mismatch">Sin trimestres válidos para actualizar</span>';
    const mismatchNote = mismatched.length
      ? `<p class="import-mismatch">Se omiten por validación: ${mismatched.map((item) => escapeHtml(item.periodo)).join(", ")}. Los modelos detectados no coinciden con RESUL. VENTAS.</p>`
      : "";
    const progressNote = done.size
      ? `<p class="import-match">Ya actualizados: ${[...done].map(escapeHtml).join(", ")}</p>`
      : "";
    return `<article class="import-card ${isFinished ? "import-card--complete" : ""}"><div class="import-card__content"><p class="eyebrow">${isFinished ? "PROCESO COMPLETADO" : exists ? "ALIADO EXISTENTE" : "ALIADO NUEVO · SIN RESPONSABLE"}</p><h2>${escapeHtml(partner.nombre)}</h2>${progressNote}${mismatchNote}${periodTable(partner.periods)}</div><div class="import-card__action">${action}</div></article>`;
  };

  $("#importList").innerHTML = `
    ${pending.length ? `<section class="import-group"><div class="import-group__heading"><h2>Por actualizar</h2><span>${pending.length} aliado(s)</span></div>${pending.map((partner) => card(partner, false)).join("")}</section>` : ""}
    ${finished.length ? `<section class="import-group import-group--complete"><div class="import-group__heading"><h2>Ya actualizados</h2><span>${finished.length} aliado(s)</span></div>${finished.map((partner) => card(partner, true)).join("")}</section>` : ""}
    ${!importedPartners.length ? '<p class="dialog-help">Selecciona un archivo Excel para comenzar.</p>' : ""}
  `;

  document.querySelectorAll("[data-update-partner]").forEach((button) => {
    button.onclick = () => updatePartner(button.dataset.updatePartner);
  });
}

async function updatePartner(key) {
  if(!canImportData){setStatus("Tu perfil solo permite consultar esta ventana; no puede actualizar los datos.",true);return;}
  const partner = importedPartners.find((item) => item.key === key);
  if (!partner || updatingPartners.has(key)) return;
  const done = updatedPeriods(partner);
  const periodsToUpdate = eligiblePeriods(partner).filter((item) => !done.has(item.periodo));
  if (!periodsToUpdate.length) return;

  const periodNames = periodsToUpdate.map((item) => item.periodo);
  if (!confirm(`¿Seguro que quieres actualizar la información de ${partner.nombre}?\n\nSe actualizarán únicamente estos trimestres validados: ${periodNames.join(", ")}.\n\nLos trimestres cuyos modelos no coinciden con RESUL. VENTAS se dejarán sin modificar.`)) return;

  updatingPartners.add(key);
  render();
  setStatus(`Actualizando ${partner.nombre} (${periodNames.join(", ")}) en Google Sheets…`);
  try {
    await api("importQuarterlyEvaluations", {
      partners: [{ nombre: partner.nombre, periods: periodsToUpdate }],
    });
    const nextDone = new Set(done);
    periodNames.forEach((period) => nextDone.add(period));
    updatedPeriodsByPartner.set(key, nextDone);
    setStatus(`${partner.nombre}: ${periodNames.join(", ")} actualizado(s) correctamente.`);
  } catch (error) {
    setStatus(`No se pudo actualizar a ${partner.nombre}: ${error.message}`, true);
  } finally {
    updatingPartners.delete(key);
    render();
  }
}

$("#workbookInput").onchange = async (event) => {
  try {
    const file = event.target.files[0];
    if (!file) return;
    setStatus("Leyendo las hojas y verificando su trimestre y año…");
    const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const source = $("#salesDataSource").value;
    const entries = workbook.SheetNames.flatMap((sheetName) => parseSheet(workbook.Sheets[sheetName], sheetName, source));
    const partnersByName = new Map();
    entries.forEach((entry) => {
      const key = normalize(entry.nombre);
      const partner = partnersByName.get(key) || { key, nombre: entry.nombre, periods: [] };
      const repeatedPeriod = partner.periods.findIndex((item) => item.periodo === entry.periodo);
      if (repeatedPeriod >= 0) partner.periods[repeatedPeriod] = entry; else partner.periods.push(entry);
      partnersByName.set(key, partner);
    });
    importedPartners = [...partnersByName.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
    updatedPeriodsByPartner.clear();
    updatingPartners.clear();
    const periods = [...new Set(entries.map((entry) => entry.periodo))].sort();
    setStatus(`${importedPartners.length} aliado(s) listo(s) para revisión. Períodos detectados: ${periods.join(", ")}. Origen mensual: ${source === "latest" ? "última tabla" : "tabla principal"}.`);
    render();
  } catch (error) {
    importedPartners = [];
    updatedPartners.clear();
    updatingPartners.clear();
    render();
    setStatus(error.message, true);
  }
};

(window.dicolAuthReady || Promise.resolve()).then(async (session) => {
  if (!session?.actionPermissions?.dataUpdate?.view) { window.location.replace("rebates.html"); return; }
  canImportData = session.actionPermissions.dataUpdate.import === true;
  const data = await api("getData");
  existingPartners = data.partners || [];
});
