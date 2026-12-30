import { DICOL_CONFIG } from '../config/dicol-config.js';

const MAX_SUPPORT_BYTES = 10 * 1024 * 1024;
const ruesLookupCache = new Map();
const TEMPLATE_URL = 'assets/templates/S-CON-FO-02.6%20LEGALIZACION%20DE%20GASTOS.%20v%202.0.xlsx';
const $ = (selector) => document.querySelector(selector);
const state = { expenses: [], partners: [], specialists: [], activeId: null, editingId: null, pendingSupport: null, pendingReceipt: null, pendingRut: null, pendingRequiresReceipt: false, pendingXmlText: '', pendingXmlDetails: '', pendingXmlTotal: null, pendingXmlRead: false, pendingXmlNeedsReview: false, receiptInvoiceId: null, rutInvoiceId: null, session: null, busyCount: 0, noticeTimer: null, backendVersion: null, viewerObjectUrl: null, viewerRequestId: 0 };
const elements = Object.fromEntries(['expenseModal','detailModal','expenseModalTitle','expenseForm','expenseName','expensePartner','expenseSpecialistField','expenseSpecialist','expenseSpecialistHelp','expenseOwner','expenseOwnerHelp','expenseIdentification','expenseRole','expenseCostCenter','expenseRoute','expenseLegalizationType','expenseAdvance','expenseDate','expenseDestination','expenseStatus','expenseNotes','expenseList','search','saveStatus','appNotice','detailTitle','detailMeta','invoiceDate','invoiceNumber','invoiceNit','invoiceSupplier','invoicePayment','invoiceConcept','invoiceDescription','invoiceCUFE','invoiceAmount','invoiceIVA','invoiceINC','invoiceTip','invoiceWithholding','invoiceNights','invoicePeople','invoiceTotal','invoiceXmlFile','invoiceXmlStatus','invoiceSupport','invoicePhoto','cashReceipt','rutDocument','supportPreview','supportPreviewImage','supportStatus','invoiceSourceStatus','supportRequirement','receiptRequirementToggle','invoiceTableWrap','invoiceCapturePanel','invoiceReviewPanel','receiptSupportStatus','rutSupportStatus','busyModal','busyMessage','supportViewerModal','supportViewerTitle','supportViewerMeta','supportViewerChoices','supportViewerContent','supportViewerStatus'].map((id) => [id, $(`#${id}`)]));

function today() { return new Date().toISOString().slice(0, 10); }
function dateForInput(value) {
  if (!value) return '';
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0,10);
  if (/^\d{10,13}$/.test(raw)) {
    let stamp = Number(raw);
    if (stamp < 1000000000000) stamp *= 1000;
    const date = new Date(stamp);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0,10);
  }
  const dmy = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) return dmy[3] + '-' + dmy[2].padStart(2,'0') + '-' + dmy[1].padStart(2,'0');
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0,10);
}
function formatDate(value) {
  if (!value) return '-';
  const normalized = dateForInput(value);
  if (normalized) {
    const parts = normalized.split('-');
    return parts[2] + '-' + parts[1] + '-' + parts[0];
  }
  return String(value).split('T')[0];
}
function createId(prefix = 'SAL') { return `${prefix}-${crypto.randomUUID()}`.toUpperCase(); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;' }[c])); }
function currency(value) { return new Intl.NumberFormat('es-CO', { style:'currency', currency:'COP', maximumFractionDigits:0 }).format(Number(value || 0)); }
function activeExpense() { return state.expenses.find((item) => item.id === state.activeId); }
function orderedInvoices(expense) { return [...(expense.invoices || [])].sort((a,b) => (a.date || '9999').localeCompare(b.date || '9999') || String(a.number || '').localeCompare(String(b.number || '')) || a.id.localeCompare(b.id)); }
function totalExpense(expense) { return (expense.invoices || []).reduce((sum, item) => sum + Number(item.amount || 0), 0); }
function openModal(modal) { modal.classList.add('is-open'); modal.setAttribute('aria-hidden', 'false'); }
function closeModal(modal) { modal.classList.remove('is-open'); modal.setAttribute('aria-hidden', 'true'); }
function status(message, isError = false) { elements.saveStatus.textContent = message; elements.appNotice.textContent = message; elements.appNotice.classList.toggle('cufe-toast--error', isError); elements.appNotice.hidden = false; clearTimeout(state.noticeTimer); state.noticeTimer=setTimeout(()=>{elements.appNotice.hidden=true;},6000); }
function setBusy(message) { state.busyCount += 1; elements.busyMessage.textContent = message; elements.busyModal.classList.add('is-open'); elements.busyModal.setAttribute('aria-hidden', 'false'); }
function clearBusy() { state.busyCount = Math.max(0, state.busyCount - 1); if (state.busyCount) return; elements.busyModal.classList.remove('is-open'); elements.busyModal.setAttribute('aria-hidden', 'true'); }
async function duringUpdate(message, action) { setBusy(message); try { return await action(); } finally { clearBusy(); } }

async function api(action, data = {}, id = '') {
  const url = DICOL_CONFIG.legalizacionesAppsScriptUrl;
  if (!url) throw new Error('Falta configurar legalizacionesAppsScriptUrl con la URL /exec del nuevo Apps Script. Consulta docs/LEGALIZACIONES_DE_GASTOS.md.');
  const token = await state.session.user.getIdToken();
  const response = await fetch(url, { method:'POST', headers:{ 'Content-Type':'text/plain;charset=utf-8' }, body:JSON.stringify({ action, data, id, idToken:token, requestId:crypto.randomUUID() }) });
  const body = await response.text(); let payload;
  try { payload=JSON.parse(body); } catch (_) { throw new Error('El servicio de legalizaciones no respondió correctamente. Verifica que la implementación de Apps Script publicada sea la más reciente.'); }
  if (!response.ok || !payload.ok) {
    const detail = payload?.error || 'No fue posible comunicarse con Legalizaciones de Gastos.';
    throw new Error(detail + ' · Acción solicitada: ' + action + '.');
  }
  return payload.data;
}
function baseFields(record) { return record?.fields && typeof record.fields === 'object' ? record.fields : (record || {}); }
function baseValue(fields, name, fallback = '') {
  const value = fields?.[name];
  if (value === undefined || value === null) return fallback;
  if (Array.isArray(value)) return value.map((item) => item?.text || item?.name || item?.value || item).join(', ');
  if (typeof value === 'object') return value.text || value.name || value.value || value.url || fallback;
  return value;
}
function normalizeInvoice(record) {
  const f = baseFields(record);
  const subtotal = Number(baseValue(f,'Subtotal',record?.subtotal || 0)) || 0;
  const iva = Number(baseValue(f,'Impto_IVA',record?.iva || 0)) || 0;
  const inc = Number(baseValue(f,'Impuesto_INC',record?.inc || 0)) || 0;
  const tip = Number(baseValue(f,'Propina',record?.tip || 0)) || 0;
  const rete = Number(baseValue(f,'Valor_Rete_Fte',record?.withholding || 0)) || 0;
  const support = baseValue(f,'Factura_PDF_o_imagen',record?.supportUrl || record?.supportPath || '');
  return {
    id:baseValue(f,'ID_Gasto',record?.id || record?.record_id || ''),
    date:dateForInput(baseValue(f,'Fecha_factura',record?.date || '')) || baseValue(f,'Fecha_factura',record?.date || ''),
    number:baseValue(f,'Numero_factura',record?.number || ''),
    nit:baseValue(f,'NIT_proveedor',record?.nit || ''),
    supplier:baseValue(f,'Proveedor',record?.supplier || ''),
    payment:baseValue(f,'Medio_pago',record?.payment || ''),
    concept:baseValue(f,'Concepto',record?.concept || ''),
    description:baseValue(f,'Descripcion',record?.description || ''),
    cufe:baseValue(f,'CUFE',record?.cufe || ''),
    subtotal:subtotal, iva:iva, inc:inc, tip:tip, withholding:rete,
    amount:Number(baseValue(f,'Total_calculado',record?.amount ?? (subtotal+iva+inc+tip-rete))) || 0,
    supportUrl:record?.supportUrl || (String(support).startsWith('http') ? support : ''),
    supportPath:record?.supportPath || (!String(support).startsWith('http') ? support : ''),
    supportKind:record?.supportKind || 'pdf',
    requiresReceipt:Boolean(record?.requiresReceipt),
    receiptUrl:record?.receiptUrl || (String(baseValue(f,'Recibo_firmado','')).startsWith('http') ? baseValue(f,'Recibo_firmado','') : ''),
    receiptPath:record?.receiptPath || (!String(baseValue(f,'Recibo_firmado','')).startsWith('http') ? baseValue(f,'Recibo_firmado','') : ''),
    rutUrl:record?.rutUrl || (String(baseValue(f,'RUT_proveedor','')).startsWith('http') ? baseValue(f,'RUT_proveedor','') : ''),
    rutPath:record?.rutPath || (!String(baseValue(f,'RUT_proveedor','')).startsWith('http') ? baseValue(f,'RUT_proveedor','') : ''),
    supportId:record?.supportId || '', receiptId:record?.receiptId || '', rutId:record?.rutId || ''
  };
}
function normalizeExpense(record) {
  const f = baseFields(record);
  return {
    id:baseValue(f,'ID_Legalizacion',record?.id || record?.record_id || ''),
    number:baseValue(f,'Numero_legalizacion',record?.number || ''),
    name:baseValue(f,'Motivo',record?.name || record?.motivo || ''),
    motivo:baseValue(f,'Motivo',record?.motivo || record?.name || ''),
    owner:baseValue(f,'Responsable',record?.owner || ''),
    identification:baseValue(f,'Identificacion',record?.identification || ''),
    role:baseValue(f,'Cargo',record?.role || ''),
    costCenter:baseValue(f,'Centro_costo',record?.costCenter || ''),
    route:baseValue(f,'Ruta',record?.route || ''),
    legalizationType:baseValue(f,'Tipo',record?.legalizationType || ''),
    advance:Number(baseValue(f,'Anticipo',record?.advance || 0)) || 0,
    date:dateForInput(baseValue(f,'Fecha',record?.date || '')) || baseValue(f,'Fecha',record?.date || ''),
    destination:baseValue(f,'Destino',record?.destination || ''),
    status:baseValue(f,'Estado',record?.status || 'Pendiente'),
    notes:baseValue(f,'Observaciones',record?.notes || ''),
    partnerId:baseValue(f,'Aliado_ID',record?.partnerId || ''),
    partnerName:baseValue(f,'Aliado',record?.partnerName || ''),
    specialistId:baseValue(f,'Especialista_ID',record?.specialistId || ''),
    invoices:(record?.invoices || record?.gastos || []).map(normalizeInvoice)
  };
}
function canLegal(action) {
  const role=String(state.session?.profile?.role||state.session?.profile?.rol||'').trim().toLowerCase();
  return ['admin','administrador','administrador general'].includes(role) ||
    state.session?.actionPermissions?.legalizations?.[action]===true;
}
function isAdminSession() { return canLegal('manageAll'); }
function canManageExpense(expense) {
  if(canLegal('manageAll'))return true;
  const p=state.session?.profile||{};
  const specialistId=p.specialistId||p.specialist_id||p.especialistaId||p.especialista_id||p.Especialista_ID||p.idEspecialista||'';
  return Boolean(specialistId&&expense?.specialistId===specialistId);
}
function canViewExpense(expense) {
  return canLegal('viewAll') || canManageExpense(expense);
}
function applyPermissionsUi() {
  const hide=(selector,allowed)=>document.querySelectorAll(selector).forEach(el=>{el.hidden=!allowed;});
  const profile=state.session?.profile||{};
  const hasSpecialist=Boolean(profile.specialistId||profile.specialist_id||profile.especialistaId||profile.especialista_id||profile.Especialista_ID||profile.idEspecialista);
  hide('[data-action="create-expense"]',canLegal('create')&&(canLegal('manageAll')||hasSpecialist));
  hide('[data-action="open-invoice-form"]',canLegal('createInvoices'));
  hide('[data-action="download-excel"],[data-action="download-supports"],[data-action="finalize-expense"]',canLegal('download'));
  [...elements.expenseStatus.options].forEach(option=>{
    if(option.value==='Aprobado'||option.value==='Revisado')option.disabled=!canLegal('approve');
    if(option.value==='Denegado')option.disabled=!canLegal('reject');
  });
}
async function loadPartners() {
  const url = DICOL_CONFIG.appsScriptUrl;
  if (!url) throw new Error('No está configurada la fuente maestra DICOL.');
  const token = await state.session.user.getIdToken();
  const response = await fetch(url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'getData',data:{},idToken:token,requestId:crypto.randomUUID()})});
  const raw = await response.text();
  let payload;
  try { payload = JSON.parse(raw); } catch (_) { throw new Error('La fuente maestra DICOL no devolvió una respuesta válida.'); }
  if (!response.ok || !payload.ok) throw new Error(payload.error || 'No se pudieron consultar los aliados y especialistas de DICOL.');

  state.partners = (payload.data?.partners || [])
    .filter((partner) => String(partner.activo ?? partner.active ?? true).toLowerCase() !== 'false')
    .map((partner) => ({id:String(partner.id || partner.Aliado_ID || ''),name:String(partner.nombre || partner.name || partner.Aliado || '').trim()}))
    .filter((partner) => partner.id && partner.name);
  elements.expensePartner.replaceChildren(new Option('Selecciona un aliado',''));
  state.partners.forEach((partner) => elements.expensePartner.add(new Option(partner.name,partner.id)));
  elements.expensePartner.disabled = state.partners.length === 0;
  if (!state.partners.length) elements.expensePartner.add(new Option('No hay aliados disponibles',''));

  state.specialists = (payload.data?.specialists || [])
    .filter((person) => person.activo !== false && String(person.activo ?? true).toLowerCase() !== 'false')
    .map((person) => ({id:String(person.id || person.Especialista_ID || ''),name:String(person.nombre || person.name || '').trim(),zone:String(person.zona || '')}))
    .filter((person) => person.id && person.name);

  elements.expenseSpecialist.replaceChildren(new Option('Selecciona un especialista',''));
  state.specialists.forEach((person) => elements.expenseSpecialist.add(new Option(person.name + (person.zone ? ' · ' + person.zone : ''),person.id)));
  if (isAdminSession()) {
    elements.expenseSpecialist.disabled = state.specialists.length === 0;
    elements.expenseSpecialistHelp.textContent = state.specialists.length
      ? 'La salida quedará asignada al especialista seleccionado.'
      : 'No se encontraron especialistas activos en el directorio maestro de DICOL.';
  }
  elements.expenseSpecialistField.hidden = !isAdminSession();
}
async function loadExpenses() {
  state.session = await window.dicolAuthReady;
  applyPermissionsUi();
  await loadPartners().catch((error) => { console.error('No fue posible cargar aliados:',error); elements.expensePartner.disabled = true; });
  const data = await api('listExpenses');
  state.expenses = (data.expenses || []).map(normalizeExpense).filter((expense) => expense.id);
  state.activeId = state.expenses[0]?.id || null;
  render();
}
async function verifySavedExpense(id) {
  const data = await api('listExpenses');
  const expenses = (data.expenses || []).map(normalizeExpense).filter((expense) => expense.id);
  const saved = expenses.find((expense) => expense.id === id);
  if (!saved) throw new Error('La salida no pudo verificarse después de guardarla. Revisa el mapeo entre Apps Script y Lark.');
  state.expenses = expenses;
  return saved;
}

function profileName() { return state.session?.profile?.displayName || state.session?.user?.displayName || state.session?.user?.email || ''; }
function showExpenseModal(id = null) {
  const item=state.expenses.find(expense=>expense.id===id);
  const reviewOnly=Boolean(item)&&(!canManageExpense(item)||!canLegal('edit'));
  if(id&&!canViewExpense(item))return status('No tienes permiso para consultar esta salida.',true);
  if(id&&!canManageExpense(item)&&!canLegal('approve')&&!canLegal('reject'))return status('Tu perfil puede consultar esta salida, pero no tiene permiso para revisarla.',true);
  if(id&&reviewOnly&&!canLegal('approve')&&!canLegal('reject'))return status('Tu perfil no tiene permiso para editar o revisar salidas.',true);
  if(!id&&!canLegal('create'))return status('Tu perfil no tiene permiso para crear salidas.',true);
  if(!id&&!canLegal('manageAll')&&!((state.session?.profile?.specialistId)||(state.session?.profile?.specialist_id)||(state.session?.profile?.especialistaId)||(state.session?.profile?.especialista_id)||(state.session?.profile?.Especialista_ID)||(state.session?.profile?.idEspecialista)))return status('Para crear salidas debes estar vinculado a un especialista o tener permiso de gestión global.',true);
  state.editingId=id;
  const admin = isAdminSession();
  elements.expenseModalTitle.textContent = item ? 'Editar salida' : 'Nueva salida';
  ['Name','Owner','Identification','Role','CostCenter','Route','Date','Destination','Status','Notes'].forEach((name) => {
    const key = name[0].toLowerCase() + name.slice(1);
    elements['expense' + name].value = name === 'Date' ? (dateForInput(item?.date) || today()) : (item?.[key] || (name === 'Status' ? 'Pendiente' : ''));
  });
  elements.expenseSpecialistField.hidden = !admin;
  if (admin) {
    const assignedId = item?.specialistId || '';
    if (assignedId && ![...elements.expenseSpecialist.options].some((option) => option.value === assignedId)) {
      elements.expenseSpecialist.add(new Option(item?.owner || 'Especialista asignado (histórico)', assignedId));
    }
    elements.expenseSpecialist.value = assignedId;
    const assigned = state.specialists.find((person) => person.id === assignedId);
    elements.expenseOwner.value = assigned?.name || item?.owner || '';
    elements.expenseOwnerHelp.textContent = 'El responsable se toma del especialista seleccionado.';
    if (!state.specialists.length && !assignedId) elements.expenseSpecialist.disabled = true;
  } else {
    elements.expenseOwner.value = item?.owner || profileName();
    elements.expenseOwnerHelp.textContent = 'Se asigna automáticamente desde el perfil con el que iniciaste sesión.';
  }
  elements.expensePartner.value=item?.partnerId||'';
  if(item?.partnerId&&![...elements.expensePartner.options].some(option=>option.value===item.partnerId))elements.expensePartner.add(new Option(item.partnerName||'Aliado histórico',item.partnerId));
  elements.expenseLegalizationType.value=item?.legalizationType||'FONDO DE GASTOS';
  elements.expenseAdvance.value=item?.advance||'';
  // Cuando el usuario sólo puede revisar, el formulario queda en modo lectura
  // y únicamente conserva habilitado el selector de estado.
  elements.expenseForm.querySelectorAll('input,textarea,select').forEach(control=>{
    if(control.id==='expenseStatus'){control.disabled=false;return;}
    if(reviewOnly)control.disabled=true;
    else if(control.id==='expenseSpecialist')control.disabled=!admin||!state.specialists.length;
    else control.disabled=false;
  });
  const saveButton=$('[data-action="save-expense"]');
  if(saveButton)saveButton.textContent=reviewOnly?'Guardar decisión':'Guardar salida';
  openModal(elements.expenseModal);
}
async function saveExpense() {
  const editingExpense=state.expenses.find(expense=>expense.id===state.editingId);
  const reviewOnly=Boolean(state.editingId)&&(!canManageExpense(editingExpense)||!canLegal('edit'));
  if(reviewOnly){
    const data={ID_Legalizacion:state.editingId,Estado:elements.expenseStatus.value};
    try{
      const saved=await api('saveExpense',data);
      const result=await verifySavedExpense(saved?.ID_Legalizacion||state.editingId);
      closeModal(elements.expenseModal);render();status('Estado actualizado a '+(result.status||data.Estado)+'.');
    }catch(error){status(error.message,true);}
    return;
  }
  const motivo = elements.expenseName.value.trim();
  if (!motivo) return elements.expenseName.focus();
  const partnerId = elements.expensePartner.value;
  const partner = state.partners.find((item) => item.id === partnerId);
  if (!partnerId) return status('Selecciona un aliado disponible de DICOL antes de guardar.',true);
  if (isAdminSession() && !elements.expenseSpecialist.value) return status('Selecciona el especialista responsable de esta salida.',true);
  const data = {
    ID_Legalizacion:state.editingId || createId(),
    Motivo:motivo,
    Fecha:elements.expenseDate.value || today(),
    Responsable:elements.expenseOwner.value.trim(),
    Identificacion:elements.expenseIdentification.value.trim(),
    Cargo:elements.expenseRole.value.trim(),
    Centro_costo:elements.expenseCostCenter.value.trim(),
    Ruta:elements.expenseRoute.value.trim(),
    Tipo:elements.expenseLegalizationType.value,
    Anticipo:Number(elements.expenseAdvance.value) || 0,
    Destino:elements.expenseDestination.value.trim(),
    Estado:elements.expenseStatus.value,
    Observaciones:elements.expenseNotes.value.trim(),
    Aliado:partner?.name || elements.expensePartner.selectedOptions[0]?.textContent || '',
    Aliado_ID:partnerId,
    Especialista_ID:isAdminSession() ? elements.expenseSpecialist.value : undefined
    // ADMIN elige un especialista del directorio; Apps Script valida el ID. ESPECIALISTA se asigna por sesión.
  };
  try {
    const result = await duringUpdate('Guardando y verificando la salida…',async () => {
      const saved = await api('saveExpense',data);
      const savedId = saved?.ID_Legalizacion || saved?.id || data.ID_Legalizacion;
      return verifySavedExpense(savedId);
    });
    state.activeId = result.id;
    closeModal(elements.expenseModal);
    render();
    status('Salida "' + (result.motivo || result.name) + '" guardada y verificada correctamente.');
  } catch (error) { status(error.message,true); }
}
async function deleteExpense(id) { const item = state.expenses.find((expense) => expense.id === id); if (!item || !confirm(`¿Eliminar la salida "${item.name}" y todos sus gastos asociados de Lark Base? Esta acción no se puede deshacer.`)) return; try { await api('deleteExpense', {}, id); state.expenses = state.expenses.filter((expense) => expense.id !== id); state.activeId = state.expenses[0]?.id || null; render(); status('Salida y gastos eliminados de Lark Base.'); } catch (error) { status(error.message); } }
function renderExpenseList() {
  const query=elements.search.value.toLowerCase();
  const list=state.expenses.filter(item=>(item.number+' '+item.name+' '+item.partnerName+' '+item.owner+' '+item.destination).toLowerCase().includes(query));
  elements.expenseList.innerHTML=list.length?list.map(item=>{
    const scoped=canManageExpense(item);
    const viewable=canViewExpense(item);
    const edit=scoped&&canLegal('edit')?'<button class="cufe-button cufe-button--secondary" data-edit="'+escapeHtml(item.id)+'">Editar</button>':'';
    const review=viewable&&(canLegal('approve')||canLegal('reject'))?'<button class="cufe-button cufe-button--secondary" data-review="'+escapeHtml(item.id)+'">Revisar</button>':'';
    const remove=scoped&&canLegal('delete')?'<button class="cufe-button cufe-button--danger" data-delete="'+escapeHtml(item.id)+'">Eliminar</button>':'';
    return '<article class="cufe-card"><div class="cufe-card__top"><h2>'+escapeHtml(item.name||'Salida sin motivo')+'</h2><span class="cufe-badge">'+escapeHtml(item.status)+'</span></div>'+
      '<p class="cufe-meta">'+(item.number?'No. '+escapeHtml(item.number)+'<br>':'')+'📅 '+escapeHtml(formatDate(item.date))+'<br>👤 '+escapeHtml(item.owner||'-')+'<br>🤝 '+escapeHtml(item.partnerName||'-')+'<br>📍 '+escapeHtml(item.destination||'-')+'</p>'+
      '<strong class="cufe-money">'+currency(totalExpense(item))+'</strong><p class="cufe-meta">🧾 '+(item.invoices||[]).length+' gasto(s)</p>'+
      '<div class="cufe-card__actions"><button class="cufe-button cufe-button--primary" data-open="'+escapeHtml(item.id)+'">Abrir salida</button>'+edit+review+remove+'</div></article>';
  }).join(''):'<div class="cufe-empty"><h2>No hay salidas creadas</h2><p>No hay registros para mostrar con los filtros actuales.</p></div>';
}
function normalizeRuesNit(value) {
  const raw=String(value || '').trim();
  const base=raw.includes('-') ? raw.split('-')[0] : raw;
  return base.replace(/[^0-9]/g,'');
}
function ruesValue(value) { return String(value ?? '').trim(); }
async function loadRuesForNit(rawNit) {
  const nit=normalizeRuesNit(rawNit);
  if(nit.length<6) throw new Error('NIT no válido.');
  if(ruesLookupCache.has(nit)) return ruesLookupCache.get(nit);
  const query=async(field,value)=>{
    const params=new URLSearchParams({
      '$where':field+"='"+value+"'",
      '$limit':'30',
      '$order':'fecha_actualizacion DESC'
    });
    const response=await fetch('https://www.datos.gov.co/resource/c82u-588k.json?'+params.toString(),{
      headers:{'Accept':'application/json'},cache:'force-cache'
    });
    if(!response.ok) throw new Error('La fuente RUES respondió HTTP '+response.status+'.');
    return response.json();
  };
  let rows=await query('nit',nit);
  if(!rows.length) rows=await query('numero_identificacion',nit);
  if(!rows.length && nit.length===10) {
    rows=await query('nit',nit.slice(0,-1));
    if(!rows.length) rows=await query('numero_identificacion',nit.slice(0,-1));
  }
  if(!rows.length) {
    const empty={notFound:true,nit};
    ruesLookupCache.set(nit,empty);
    return empty;
  }
  rows.sort((a,b)=>{
    const activeA=/ACTIVA/i.test(ruesValue(a.estado_matricula))?1:0;
    const activeB=/ACTIVA/i.test(ruesValue(b.estado_matricula))?1:0;
    return activeB-activeA || ruesValue(b.fecha_actualizacion).localeCompare(ruesValue(a.fecha_actualizacion));
  });
  const row=rows[0];
  const name=ruesValue(row.razon_social) || [row.primer_nombre,row.segundo_nombre,row.primer_apellido,row.segundo_apellido].map(ruesValue).filter(Boolean).join(' ');
  const data={
    name,
    nit:ruesValue(row.nit || row.numero_identificacion),
    dv:ruesValue(row.digito_verificacion),
    ciiu:ruesValue(row.cod_ciiu_act_econ_pri),
    ciiuSecondary:ruesValue(row.cod_ciiu_act_econ_sec),
    organization:ruesValue(row.organizacion_juridica || row.tipo_sociedad),
    category:ruesValue(row.categoria_matricula),
    status:ruesValue(row.estado_matricula),
    chamber:ruesValue(row.camara_comercio),
    registration:ruesValue(row.matricula),
    renewal:ruesValue(row.ultimo_ano_renovado),
    representative:ruesValue(row['Representante Legal'] || row.representante_legal),
    updated:ruesValue(row.fecha_actualizacion)
  };
  ruesLookupCache.set(nit,data);
  return data;
}
function ruesTooltipMarkup(data) {
  if(data.notFound) return '<strong>Sin resultados en RUES</strong><small>No se encontró este NIT en el conjunto abierto de Confecámaras.</small>';
  const fields=[
    ['Razón social',data.name],
    ['NIT',data.nit+(data.dv?'-'+data.dv:'')],
    ['Actividad principal (CIIU)',data.ciiu],
    ['Actividad secundaria (CIIU)',data.ciiuSecondary],
    ['Organización',data.organization],
    ['Categoría de matrícula',data.category],
    ['Estado de matrícula',data.status],
    ['Cámara de Comercio',data.chamber],
    ['Matrícula',data.registration],
    ['Último año renovado',data.renewal],
    ['Representante legal',data.representative],
    ['Actualización',data.updated]
  ].filter(([,value])=>value);
  return '<strong>Información mercantil · RUES</strong><dl>'+fields.map(([label,value])=>'<dt>'+escapeHtml(label)+'</dt><dd>'+escapeHtml(value)+'</dd>').join('')+'</dl><small>Fuente: Confecámaras · Datos Abiertos. Actualización mensual. No incluye régimen ni responsabilidades tributarias del RUT.</small>';
}
async function showRuesTooltip(target) {
  const wrapper=target.closest('[data-rues-nit]');
  if(!wrapper || wrapper.dataset.ruesLoaded==='true' || wrapper.dataset.ruesLoading==='true') return;
  const content=wrapper.querySelector('.cufe-rues-tooltip__content');
  if(!content) return;
  wrapper.dataset.ruesLoading='true';
  content.textContent='Consultando registro mercantil…';
  try {
    const data=await loadRuesForNit(wrapper.dataset.ruesNit);
    content.innerHTML=ruesTooltipMarkup(data);
    wrapper.dataset.ruesLoaded='true';
  } catch(error) {
    content.textContent='No fue posible consultar RUES: '+(error.message || String(error));
    wrapper.dataset.ruesLoaded='error';
  } finally {
    delete wrapper.dataset.ruesLoading;
  }
}

function renderDetail() {
  const expense=activeExpense();if(!expense)return;
  elements.detailTitle.textContent=expense.name;
  elements.detailMeta.textContent=formatDate(expense.date)+' · '+(expense.owner||'-')+' · '+(expense.destination||'-')+' · '+(expense.invoices||[]).length+' facturas';
  const invoices=orderedInvoices(expense);
  const addInvoiceButton=$('[data-action="open-invoice-form"]');
  if(addInvoiceButton)addInvoiceButton.hidden=!(canManageExpense(expense)&&canLegal('createInvoices'));
  elements.invoiceTableWrap.innerHTML=invoices.length
    ? '<p class="cufe-order-note">El Excel y Facturas.pdf usan este mismo orden: fecha más antigua a más reciente.</p><div class="cufe-table-wrap"><table><thead><tr><th>#</th><th>Fecha</th><th>Factura</th><th>Proveedor</th><th>NIT emisor</th><th>Valor</th><th>Soporte</th><th></th></tr></thead><tbody>'+
      invoices.map((item,index)=>{
        const scoped=canManageExpense(expense);
        const receiptButton=scoped&&item.requiresReceipt&&canLegal('attachments')
          ? '<button class="cufe-button cufe-button--mini '+(item.receiptUrl?'cufe-button--support-ready':'cufe-button--support-pending')+'" data-add-receipt="'+escapeHtml(item.id)+'">'+(item.receiptUrl?'Reemplazar soporte':'+ Soporte')+'</button>':'';
        const rutButton=scoped&&canLegal('attachments')
          ? '<button class="cufe-button cufe-button--mini '+(item.rutUrl?'cufe-button--support-ready':'cufe-button--secondary')+'" data-add-rut="'+escapeHtml(item.id)+'">'+(item.rutUrl?'Reemplazar RUT':'+ RUT')+'</button>':'';
        const hasFiles=Boolean(item.supportUrl||item.supportPath||item.receiptUrl||item.receiptPath||item.rutUrl||item.rutPath);
        const viewButton=hasFiles&&canLegal('download')
          ? '<button class="cufe-button cufe-button--secondary cufe-button--mini cufe-icon-button" type="button" data-view-invoice="'+escapeHtml(item.id)+'" aria-label="Ver archivos de factura '+escapeHtml(item.number||'')+'" title="Ver factura, soporte o RUT"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"></path><circle cx="12" cy="12" r="3"></circle></svg></button>':'';
        const deleteButton=scoped&&canLegal('deleteInvoices')
          ? '<button class="cufe-button cufe-button--danger cufe-button--mini" data-remove-invoice="'+escapeHtml(item.id)+'">Eliminar</button>':'';
        const nit=item.nit
          ? '<span class="cufe-rues-hover" tabindex="0" role="button" aria-label="Ver información RUES del NIT '+escapeHtml(item.nit)+'" data-rues-nit="'+escapeHtml(item.nit)+'"><span class="cufe-rues-hover__nit">'+escapeHtml(item.nit)+'</span><span class="cufe-rues-tooltip" role="tooltip"><span class="cufe-rues-tooltip__content">Pasa el cursor para consultar RUES.</span></span></span>'
          : '<span class="cufe-muted">Sin NIT</span>';
        return '<tr><td>'+(index+1)+'</td><td>'+escapeHtml(formatDate(item.date))+'</td><td>'+escapeHtml(item.number)+'</td><td>'+escapeHtml(item.supplier)+'</td><td>'+nit+'</td><td>'+currency(item.amount)+'</td><td>'+
          (item.supportUrl?'✓ Principal':'Pendiente')+(item.requiresReceipt?(item.receiptUrl?' · soporte firmado':' · requiere firma'):'')+(item.rutUrl?' · RUT':'')+
          '</td><td><div class="cufe-row-actions">'+receiptButton+rutButton+viewButton+deleteButton+'</div></td></tr>';
      }).join('')+
      '<tr class="cufe-total-row"><td colspan="5">TOTAL</td><td>'+currency(totalExpense(expense))+'</td><td colspan="2"></td></tr></tbody></table></div>'
    : '<div class="cufe-empty cufe-empty--small">Aún no hay facturas.</div>';
}
function render() { renderExpenseList(); if (elements.detailModal.classList.contains('is-open')) renderDetail(); }

function validate(file) {
  if (!file) return false;
  if (file.size > MAX_SUPPORT_BYTES) { status('Cada soporte puede pesar máximo 10 MB.'); return false; }
  if (file.type.startsWith('image/') && !['image/jpeg','image/png'].includes(file.type)) {
    status('Usa una imagen JPG o PNG para que pueda incluirse correctamente en Facturas.pdf.');
    return false;
  }
  return true;
}
function renderReceiptRequirement() {
  const isPhoto = Boolean(state.pendingSupport?.type?.startsWith('image/'));
  elements.supportRequirement.hidden = !isPhoto;
  elements.receiptRequirementToggle.setAttribute('aria-checked', String(state.pendingRequiresReceipt));
  elements.receiptRequirementToggle.classList.toggle('is-active', state.pendingRequiresReceipt);
  elements.receiptRequirementToggle.querySelector('.cufe-switch__label').textContent = state.pendingRequiresReceipt ? 'Activo' : 'Inactivo';
}
function openInvoiceForm() {
  if(!canLegal('createInvoices'))return status('Tu perfil no tiene permiso para agregar facturas.',true);
  if(!canManageExpense(activeExpense()))return status('No tienes permiso para agregar facturas a esta salida.',true);
  clearInvoiceForm();
  elements.invoiceCapturePanel.hidden = false;
}
function closeInvoiceForm() {
  clearInvoiceForm();
}
function revealInvoiceReview() {
  elements.invoiceReviewPanel.hidden = false;
}
function showPending(file) {
  if (!validate(file)) return;
  const keepXmlData = state.pendingXmlRead;
  state.pendingSupport = file;
  state.pendingRequiresReceipt = false;
  if (!keepXmlData) {
    state.pendingXmlText = '';
    state.pendingXmlDetails = '';
    state.pendingXmlTotal = null;
    state.pendingXmlRead = false;
    state.pendingXmlNeedsReview = false;
    elements.invoiceXmlStatus.textContent = 'No se ha cargado XML. Puedes continuar con los datos del archivo.';
  } else {
    elements.invoiceXmlStatus.textContent = 'Datos del XML conservados. Se adjuntará el archivo original seleccionado.';
  }
  elements.invoiceSourceStatus.textContent = file.type.startsWith('image/')
    ? 'Foto seleccionada. Completa los datos y define si necesita soporte firmado.'
    : 'PDF original seleccionado. Completa o rectifica los datos de la factura.';
  elements.supportPreview.hidden = false;
  elements.supportStatus.textContent = 'Factura principal: ' + file.name;
  revealInvoiceReview();
  renderReceiptRequirement();
}
function clearPrimarySupport() {
  state.pendingSupport = null;
  state.pendingRequiresReceipt = false;
  elements.invoicePhoto.value = '';
  elements.invoiceSupport.value = '';
  elements.supportPreview.hidden = true;
  elements.invoiceSourceStatus.textContent = 'Selecciona una forma de carga para continuar.';
  renderReceiptRequirement();
}
function toggleReceiptRequirement() {
  if (!state.pendingSupport?.type?.startsWith('image/')) return;
  state.pendingRequiresReceipt = !state.pendingRequiresReceipt;
  renderReceiptRequirement();
  elements.supportStatus.textContent = 'Factura: ' + state.pendingSupport.name +
    (state.pendingRequiresReceipt ? ' · Requiere soporte firmado' : '');
}
function setAdditionalSupportStatus(element,file) {
  if (element) element.textContent = file ? 'Adjunto: ' + file.name : 'Sin archivo adjunto';
}
function clearInvoiceForm() {
  state.pendingSupport = null;
  state.pendingReceipt = null;
  state.pendingRut = null;
  state.pendingRequiresReceipt = false;
  state.pendingXmlText = '';
  state.pendingXmlDetails = '';
  state.pendingXmlTotal = null;
  state.pendingXmlRead = false;
  state.pendingXmlNeedsReview = false;
  state.receiptInvoiceId = null;
  state.rutInvoiceId = null;
  elements.invoicePhoto.value = '';
  elements.invoiceSupport.value = '';
  elements.invoiceXmlFile.value = '';
  elements.cashReceipt.value = '';
  elements.rutDocument.value = '';
  elements.supportPreview.hidden = true;
  elements.invoiceSourceStatus.textContent = 'Todavía no has seleccionado una forma de carga.';
  elements.invoiceXmlStatus.textContent = 'El XML se utiliza para leer los datos; no se almacena en Lark.';
  setAdditionalSupportStatus(elements.receiptSupportStatus,null);
  setAdditionalSupportStatus(elements.rutSupportStatus,null);
  elements.invoiceReviewPanel.hidden = true;
  elements.invoiceCapturePanel.hidden = true;
  renderReceiptRequirement();
  ['invoiceDate','invoiceNumber','invoiceNit','invoiceSupplier','invoiceDescription','invoiceCUFE','invoiceAmount','invoiceIVA','invoiceINC','invoiceTip','invoiceWithholding','invoiceNights','invoicePeople','invoiceTotal'].forEach((id) => {
    if (elements[id]) elements[id].value = '';
  });
  ['invoiceIVA','invoiceINC','invoiceTip','invoiceWithholding'].forEach((id) => {
    if (elements[id]) elements[id].value = '0';
  });
  updateInvoiceTotal();
}
function base64(bytes) { let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(binary); }
async function upload(file, expenseId, invoiceId, kind, attachmentId) { const content = await file.arrayBuffer(); return api('uploadSupport', { expenseId, invoiceId, kind, attachmentId, fileName:file.name, mimeType:file.type || 'application/octet-stream', base64:base64(new Uint8Array(content)) }); }
function xmlNodes(xml,name) {
  return [...xml.getElementsByTagName('*')].filter((node)=>node.localName===name);
}
function xmlValue(node,name) {
  return [...(node?.getElementsByTagName('*') || [])].find((item)=>item.localName===name)?.textContent?.trim() || '';
}
function xmlFirst(xml,name) { return xmlNodes(xml,name).map((node)=>node.textContent.trim()).find(Boolean) || ''; }
function xmlMoney(value) {
  const raw=String(value ?? '').trim().replace(/\s/g,'');
  if (!raw) return 0;
  let normalized=raw;
  if (raw.includes(',') && raw.includes('.')) {
    normalized=/,\d{1,2}$/.test(raw) ? raw.replace(/\./g,'').replace(',','.') : raw.replace(/,/g,'');
  } else if (raw.includes(',')) normalized=raw.replace(',','.');
  const number=Number(normalized);
  return Number.isFinite(number) ? number : 0;
}
function xmlDirectChildren(node,name) {
  return [...(node?.children || [])].filter((child)=>child.localName===name);
}
function xmlDirectValue(node,name) {
  return xmlDirectChildren(node,name)[0]?.textContent?.trim() || '';
}
function xmlDescendants(node,name) {
  const found=[];
  for (const child of [...(node?.children || [])]) {
    if (child.localName===name) found.push(child);
    found.push(...xmlDescendants(child,name));
  }
  return found;
}
function xmlInvoiceDocument(raw) {
  const outer=new DOMParser().parseFromString(raw,'application/xml');
  if (outer.getElementsByTagName('parsererror').length) {
    throw new Error('El archivo seleccionado no contiene un XML válido.');
  }
  let invoiceDocument=outer;
  if (outer.documentElement?.localName!=='Invoice') {
    // La DIAN suele entregar AttachedDocument. La factura real viene dentro
    // del CDATA de cbc:Description y debe analizarse como un segundo XML.
    const embedded=xmlNodes(outer,'Description')
      .map((node)=>node.textContent?.trim() || '')
      .find((value)=>/<(?:[A-Za-z_][\w.-]*:)?Invoice(?:\s|>)/.test(value));
    if (!embedded) {
      throw new Error('El XML es un documento contenedor, pero no se encontró la factura electrónica dentro de AttachedDocument.');
    }
    invoiceDocument=new DOMParser().parseFromString(embedded,'application/xml');
    if (invoiceDocument.getElementsByTagName('parsererror').length) {
      throw new Error('Se encontró la factura dentro del contenedor, pero su estructura XML no es válida.');
    }
  }
  if (invoiceDocument.documentElement?.localName!=='Invoice') {
    throw new Error('El documento no corresponde a una factura electrónica UBL Invoice.');
  }
  return invoiceDocument.documentElement;
}
function xmlPartyData(invoice,partyTag) {
  const partyBlock=xmlDirectChildren(invoice,partyTag)[0];
  const party=xmlDescendants(partyBlock,'Party')[0] || partyBlock;
  const taxScheme=xmlDescendants(party,'PartyTaxScheme')[0];
  const legalEntity=xmlDescendants(party,'PartyLegalEntity')[0];
  const partyName=xmlDescendants(party,'PartyName')[0];
  return {
    name:xmlDirectValue(taxScheme,'RegistrationName') ||
      xmlDirectValue(legalEntity,'RegistrationName') ||
      xmlDirectValue(partyName,'Name'),
    nit:xmlDirectValue(taxScheme,'CompanyID') ||
      xmlDirectValue(legalEntity,'CompanyID')
  };
}
function normalizeXmlText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
}
function inferInvoiceConcept(description,supplier) {
  const text=normalizeXmlText([description,supplier].filter(Boolean).join(' '));
  if (/HOTEL|HOSPED|HABITACION|ALOJAMIENTO|NOCHE DE/.test(text)) return 'Hospedaje';
  if (/RESTAUR|ALIMENT|COMIDA|DESAYUNO|ALMUERZO|CENA|MENU|CAFETER/.test(text)) return 'Alimentación';
  if (/LAVAND|LAVADO DE ROPA|PLANCHADO/.test(text)) return 'Lavandería';
  if (/COMBUST|GASOLINA|DIESEL|ACPM|CORRIENTE|EXTRA/.test(text)) return 'Combustible';
  if (/PEAJE|TOLL/.test(text)) return 'Peajes';
  if (/PARQUEAD|ESTACIONAMIENTO/.test(text)) return 'Parqueadero';
  return 'Otros';
}
function xmlPaymentMethod(invoice) {
  const methods=xmlDirectChildren(invoice,'PaymentMeans');
  const codes=methods.map((node)=>xmlDirectValue(node,'PaymentMeansCode')).filter(Boolean);
  const text=normalizeXmlText(methods.map((node)=>[
    xmlDirectValue(node,'PaymentMeansCode'),
    xmlDirectValue(node,'PaymentID'),
    xmlDirectValue(node,'PaymentChannelCode')
  ].join(' ')).join(' '));
  if (codes.includes('10') || /EFECTIVO|CASH/.test(text)) return 'Efectivo';
  if (codes.includes('47') || /TRANSFERENCIA|CONSIGNACION|TRANSFER/.test(text)) return 'Consignación bancaria';
  if (/TARJETA.*DEBITO|DEBIT CARD/.test(text)) return 'Tarjeta Débito';
  if (/TARJETA.*CREDITO|CREDIT CARD/.test(text)) return 'Tarjeta Crédito';
  return 'Otro';
}
function importInvoiceXml(raw) {
  const invoice=xmlInvoiceDocument(raw);
  const headerId=xmlDirectValue(invoice,'ID');
  const date=xmlDirectValue(invoice,'IssueDate');
  const cufe=xmlDirectValue(invoice,'UUID');
  const supplier=xmlPartyData(invoice,'AccountingSupplierParty');
  const legalTotal=xmlDirectChildren(invoice,'LegalMonetaryTotal')[0];
  const lineExtension=xmlDirectValue(legalTotal,'LineExtensionAmount');
  const taxExclusive=xmlDirectValue(legalTotal,'TaxExclusiveAmount');
  // En algunos XML de transporte TaxExclusiveAmount llega en cero aunque la
  // base real está en LineExtensionAmount. Se toma primero el valor positivo.
  let subtotal=xmlMoney(taxExclusive)>0 ? xmlMoney(taxExclusive) : xmlMoney(lineExtension);
  if (!(subtotal>0)) {
    subtotal=xmlDirectChildren(invoice,'InvoiceLine')
      .reduce((sum,line)=>sum+xmlMoney(xmlDirectValue(line,'LineExtensionAmount')),0);
  }
  const payable=xmlDirectValue(legalTotal,'PayableAmount') ||
    xmlDirectValue(legalTotal,'TaxInclusiveAmount');

  let iva=0, inc=0, rete=0, needsReview=false;
  const details=[];
  const taxBlocks=[
    ...xmlDirectChildren(invoice,'TaxTotal').map((node)=>({node,kind:'impuesto'})),
    ...xmlDirectChildren(invoice,'WithholdingTaxTotal').map((node)=>({node,kind:'retención'}))
  ];
  taxBlocks.forEach(({node,kind})=>{
    const subtotals=xmlDirectChildren(node,'TaxSubtotal');
    if (!subtotals.length && xmlMoney(xmlDirectValue(node,'TaxAmount'))>0) {
      needsReview=true;
      details.push(kind+': valor global sin detalle de código tributario ('+xmlMoney(xmlDirectValue(node,'TaxAmount')).toFixed(2)+')');
    }
    subtotals.forEach((tax)=>{
      const category=xmlDirectChildren(tax,'TaxCategory')[0];
      const scheme=xmlDirectChildren(category,'TaxScheme')[0];
      const code=xmlDirectValue(scheme,'ID').trim().padStart(2,'0');
      const taxName=xmlDirectValue(scheme,'Name') || 'Impuesto sin nombre';
      const nameKey=normalizeXmlText(taxName);
      const amount=xmlMoney(xmlDirectValue(tax,'TaxAmount'));
      const base=xmlDirectValue(tax,'TaxableAmount');
      const percent=xmlDirectValue(category,'Percent');
      if (code==='01' || nameKey==='IVA') iva+=amount;
      else if (code==='04' || nameKey.includes('INC')) inc+=amount;
      else if (['05','06','07'].includes(code) || /RETE.*(IVA|RENTA|FUENTE|ICA)|RETENCION/.test(nameKey)) rete+=amount;
      else if (amount>0) needsReview=true;
      if (amount || code) {
        details.push(code+' '+taxName+(percent ? ' ('+percent+'%)' : '')+
          (base ? ' · base '+xmlMoney(base).toFixed(2) : '')+
          ' · valor '+amount.toFixed(2));
      }
    });
  });

  let tip=0;
  xmlDirectChildren(invoice,'AllowanceCharge').forEach((node)=>{
    const reason=xmlDirectValue(node,'AllowanceChargeReason')+' '+xmlDirectValue(node,'AllowanceChargeReasonCode');
    const charge=normalizeXmlText(xmlDirectValue(node,'ChargeIndicator'));
    const amount=xmlMoney(xmlDirectValue(node,'Amount'));
    if ((charge==='TRUE' || charge==='1') && /PROPINA|GRATIFICACION|SERVICE CHARGE/.test(normalizeXmlText(reason))) {
      tip+=amount;
    }
  });

  const lineDescriptions=xmlDirectChildren(invoice,'InvoiceLine').map((line)=>{
    const item=xmlDirectChildren(line,'Item')[0];
    return xmlDirectValue(item,'Description') ||
      xmlDirectValue(xmlDescendants(item,'ItemName')[0],'Name') ||
      xmlDirectValue(item,'Name');
  }).filter(Boolean);
  const description=[...new Set(lineDescriptions)].join(' | ');
  const concept=inferInvoiceConcept(description,supplier.name);
  const payment=xmlPaymentMethod(invoice);
  if (!headerId || !date || !supplier.name || !supplier.nit || !(subtotal>0)) needsReview=true;

  if (headerId) elements.invoiceNumber.value=headerId;
  if (date) elements.invoiceDate.value=date;
  if (cufe) elements.invoiceCUFE.value=cufe;
  if (supplier.nit) elements.invoiceNit.value=supplier.nit;
  if (supplier.name) elements.invoiceSupplier.value=supplier.name;
  if (description) elements.invoiceDescription.value=description;
  elements.invoiceConcept.value=concept;
  elements.invoicePayment.value=payment;
  elements.invoiceAmount.value=subtotal.toFixed(2);
  elements.invoiceIVA.value=iva.toFixed(2);
  elements.invoiceINC.value=inc.toFixed(2);
  elements.invoiceTip.value=tip.toFixed(2);
  elements.invoiceWithholding.value=rete.toFixed(2);
  updateInvoiceTotal();

  // El XML solo se usa para llenar el formulario. Nunca se conserva ni se envía
  // el archivo XML original a Lark.
  // Si se eligió XML, no debe quedar seleccionado un PDF/foto de una carga anterior.
  state.pendingSupport=null;
  state.pendingRequiresReceipt=false;
  elements.invoicePhoto.value='';
  elements.invoiceSupport.value='';
  elements.supportPreview.hidden=true;
  renderReceiptRequirement();
  state.pendingXmlText='';
  state.pendingXmlDetails=details.join(' | ');
  state.pendingXmlTotal=payable ? xmlMoney(payable) : null;
  state.pendingXmlRead=true;
  state.pendingXmlNeedsReview=needsReview;
  const taxLabel=needsReview?'Revisar XML':
    [iva>0?'IVA':'',inc>0?'INC':'',rete>0?'Retenciones':''].filter(Boolean).join(' + ') || 'Sin impuesto';
  elements.invoiceSourceStatus.textContent='XML DIAN leído. Verifica la información antes de confirmar.';
  elements.invoiceXmlStatus.textContent='Lectura XML completada. Impuestos detectados: '+taxLabel+'. El archivo XML no se guardará.';
  revealInvoiceReview();
}
async function readInvoiceXml(file) {
  if(!file) return;
  if(file.size>MAX_SUPPORT_BYTES) return status('El XML supera el límite de 10 MB.',true);
  try {
    const raw=await file.text();
    if(raw.length>1000000) throw new Error('El XML supera el límite de lectura de 1.000.000 de caracteres.');
    importInvoiceXml(raw);
    status('Se leyeron los datos disponibles del XML. Revisa los valores antes de agregar el gasto.');
  } catch(error) {
    state.pendingXmlText=''; state.pendingXmlDetails=''; state.pendingXmlTotal=null; state.pendingXmlRead=false; state.pendingXmlNeedsReview=false;
    elements.invoiceXmlStatus.textContent=error.message;
    status(error.message,true);
  }
}
function detectedTaxType(iva,inc) {
  if (iva > 0 && inc > 0) return 'IVA + INC';
  if (iva > 0) return 'IVA';
  if (inc > 0) return 'INC';
  return 'Revisar XML';
}
function updateInvoiceTotal() {
  const subtotal = Number(elements.invoiceAmount.value) || 0;
  const iva = Number(elements.invoiceIVA.value) || 0;
  const inc = Number(elements.invoiceINC.value) || 0;
  const tip = Number(elements.invoiceTip.value) || 0;
  const rete = Number(elements.invoiceWithholding.value) || 0;
  elements.invoiceTotal.value = (subtotal + iva + inc + tip - rete).toFixed(2);
}
async function addInvoice() {
  if(!canLegal('createInvoices'))return status('Tu perfil no tiene permiso para agregar facturas.',true);
  const expense=activeExpense();
  if(!canManageExpense(expense))return status('No tienes permiso para agregar facturas a esta salida.',true);
  if (!expense) return;
  if (!state.pendingSupport && state.pendingXmlRead) {
    elements.invoiceSourceStatus.textContent = 'Falta adjuntar el PDF original emitido por el proveedor/DIAN. El XML solo se utiliza para leer los datos.';
    status('Cargaste un XML, pero falta el PDF original de la factura. Adjunta el PDF emitido por el proveedor antes de guardar.',true);
    elements.invoiceSupport.click();
    return;
  }
  if (!state.pendingSupport) {
    return status('Selecciona una foto o un PDF original de la factura. El XML sirve únicamente para completar los datos.');
  }
  const subtotal = Number(elements.invoiceAmount.value) || 0;
  if (subtotal <= 0) return status('Ingresa un subtotal mayor que cero.',true);
  const isPhoto = Boolean(state.pendingSupport?.type?.startsWith('image/'));
  const invoiceId = createId('GAS');
  const supportId = createId('SOP');
  const receiptId = state.pendingReceipt ? createId('REC') : '';
  const rutId = state.pendingRut ? createId('RUT') : '';
  const iva = Number(elements.invoiceIVA.value) || 0;
  const inc = Number(elements.invoiceINC.value) || 0;
  const tip = Number(elements.invoiceTip.value) || 0;
  const rete = Number(elements.invoiceWithholding.value) || 0;
  const total = subtotal + iva + inc + tip - rete;
  const invoiceFields = {
    ID_Gasto:invoiceId,
    ID_Legalizacion:expense.id,
    Fecha_factura:elements.invoiceDate.value || today(),
    CUFE:elements.invoiceCUFE.value.trim(),
    Concepto:elements.invoiceConcept.value,
    Descripcion:elements.invoiceDescription.value.trim(),
    Numero_factura:elements.invoiceNumber.value.trim(),
    NIT_proveedor:elements.invoiceNit.value.trim(),
    Proveedor:elements.invoiceSupplier.value.trim(),
    Medio_pago:elements.invoicePayment.value,
    Subtotal:subtotal,
    Impto_IVA:iva,
    Impuesto_INC:inc,
    Propina:tip,
    Valor_Rete_Fte:rete,
    Total_calculado:total,
    Noches_hospedaje:Number(elements.invoiceNights.value) || undefined,
    Numero_personas:Number(elements.invoicePeople.value) || undefined,
    Estado_lectura_XML:state.pendingXmlRead ? 'Leído' : 'Pendiente',
    Tipo_impuesto_detectado:state.pendingXmlNeedsReview ? 'Revisar XML' : state.pendingXmlRead ? (iva>0&&inc>0?'IVA + INC':iva>0?'IVA':inc>0?'INC':'Sin impuesto') : detectedTaxType(iva,inc),
    Requiere_recibo_firmado:state.pendingRequiresReceipt,
    // El XML original no se envía a Lark. Solo se guardan los datos derivados.
    Detalle_impuestos_XML:state.pendingXmlDetails || undefined,
    Total_XML:state.pendingXmlTotal ?? undefined,
    Diferencia_XML:state.pendingXmlTotal === null ? undefined : total - state.pendingXmlTotal
  };
  try {
    status('Subiendo soportes y guardando factura…');
    const saved = await duringUpdate('Preparando archivos y guardando la factura en Lark…',async () => {
      // La factura principal siempre debe ser el archivo original seleccionado.
      // El XML solo completa los campos y nunca se convierte en un documento adjunto.
      const invoiceFile = state.pendingSupport;
      if (!invoiceFile) throw new Error('Falta adjuntar el PDF original o la imagen de la factura.');
      const main = await upload(invoiceFile,expense.id,invoiceId,'factura',supportId);
      const receipt = state.pendingReceipt
        ? await upload(state.pendingReceipt,expense.id,invoiceId,'recibo-caja',receiptId)
        : null;
      const rut = state.pendingRut
        ? await upload(state.pendingRut,expense.id,invoiceId,'rut',rutId)
        : null;
      invoiceFields.Factura_PDF_o_imagen = main.path || main.url;
      if (receipt) invoiceFields.Recibo_firmado = receipt.path || receipt.url;
      if (rut) invoiceFields.RUT_proveedor = rut.path || rut.url;
      return api('saveInvoice',invoiceFields);
    });
    const normalized = normalizeInvoice({...invoiceFields,...saved,
      supportUrl:saved?.supportUrl || '',
      supportPath:saved?.supportPath || invoiceFields.Factura_PDF_o_imagen,
      supportKind:isPhoto ? 'image' : 'pdf',
      requiresReceipt:state.pendingRequiresReceipt,
      receiptUrl:saved?.receiptUrl || '',
      receiptPath:saved?.receiptPath || invoiceFields.Recibo_firmado || '',
      rutUrl:saved?.rutUrl || '',
      rutPath:saved?.rutPath || invoiceFields.RUT_proveedor || '',
      supportId:supportId,
      receiptId:receiptId,
      rutId:rutId
    });
    expense.invoices.push(normalized);
    clearInvoiceForm();
    renderDetail();
    renderExpenseList();
    status('Factura y soportes guardados correctamente.');
  } catch (error) {
    status(error.message,true);
  }
}
async function addReceipt(invoiceId) {
  if(!canLegal('attachments'))return status('Tu perfil no tiene permiso para adjuntar soportes.',true);
  const expense=activeExpense();if(!canManageExpense(expense))return status('No tienes permiso para modificar los soportes de esta salida.',true);
  const file=state.pendingReceipt;if(!expense||!file)return;
  try {
    const uploaded = await duringUpdate('Subiendo soporte firmado…',() => upload(file,expense.id,invoiceId,'recibo-caja',expense.invoices.find((item)=>item.id===invoiceId)?.receiptId || createId('REC')));
    const saved = await api('attachReceipt',{ID_Legalizacion:expense.id,ID_Gasto:invoiceId,Recibo_firmado:uploaded.path || uploaded.url});
    const index = expense.invoices.findIndex((item)=>item.id===invoiceId);
    if (index >= 0) expense.invoices[index] = normalizeInvoice({...expense.invoices[index],...saved,receiptUrl:uploaded.url,receiptPath:uploaded.path});
    state.receiptInvoiceId=null; state.pendingReceipt=null; elements.cashReceipt.value=''; renderDetail();
    status('Soporte firmado adjuntado correctamente.');
  } catch (error) { status(error.message,true); }
}
async function addRut(invoiceId,file) {
  if(!canLegal('attachments'))return status('Tu perfil no tiene permiso para adjuntar soportes.',true);
  const expense=activeExpense();if(!canManageExpense(expense))return status('No tienes permiso para modificar los soportes de esta salida.',true);
  if(!expense||!file)return;
  try {
    const uploaded=await duringUpdate('Subiendo RUT…',() => upload(file,expense.id,invoiceId,'rut',expense.invoices.find((item)=>item.id===invoiceId)?.rutId || createId('RUT')));
    const saved=await api('attachRut',{ID_Legalizacion:expense.id,ID_Gasto:invoiceId,RUT_proveedor:uploaded.path || uploaded.url});
    const index=expense.invoices.findIndex((item)=>item.id===invoiceId);
    if(index>=0) expense.invoices[index]=normalizeInvoice({...expense.invoices[index],...saved,rutUrl:uploaded.url,rutPath:uploaded.path});
    state.rutInvoiceId=null; state.pendingRut=null; elements.rutDocument.value=''; renderDetail();
    status('RUT adjuntado correctamente.');
  } catch(error) { status(error.message,true); }
}
async function removeInvoice(invoiceId) { const expense = activeExpense(); if (!expense || !confirm('¿Eliminar este gasto y sus soportes?')) return; try { await api('deleteInvoice', { ID_Legalizacion:expense.id, ID_Gasto:invoiceId }); expense.invoices = expense.invoices.filter((item) => item.id !== invoiceId); render(); status('Gasto eliminado.'); } catch (error) { status(error.message,true); } }

function excelDate(value) { if (!value) return null; if (value instanceof Date && !Number.isNaN(value.getTime())) return new Date(value.getFullYear(),value.getMonth(),value.getDate()); const raw=String(value).trim(); let year,month,day; let match=raw.match(/^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})/); if (match) { year=Number(match[1]); month=Number(match[2]); day=Number(match[3]); } else { match=raw.match(/^(\\d{1,2})[-/](\\d{1,2})[-/](\\d{4})/); if (match) { day=Number(match[1]); month=Number(match[2]); year=Number(match[3]); } } if (!match) { const parsed=new Date(raw); if (Number.isNaN(parsed.getTime())) return null; year=parsed.getFullYear(); month=parsed.getMonth()+1; day=parsed.getDate(); } const date=new Date(year,month-1,day); if (date.getFullYear()!==year || date.getMonth()!==month-1 || date.getDate()!==day) return null; return date; }
function missingReceipts(expense) { return (expense?.invoices || []).filter((item) => item.requiresReceipt && !item.receiptUrl); }
function canDownloadDocuments(expense) { return Boolean(expense) && canLegal('download'); }
function dicolHeaderStyle(cell) { cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF006B3F'}}; cell.font={name:'Arial',size:9,bold:true,color:{argb:'FFFFFFFF'}}; cell.alignment={horizontal:'center',vertical:'center',wrapText:true}; cell.border={top:{style:'thin',color:{argb:'FF1F2937'}},left:{style:'thin',color:{argb:'FF1F2937'}},bottom:{style:'thin',color:{argb:'FF1F2937'}},right:{style:'thin',color:{argb:'FF1F2937'}}}; }
function loadLibrary(src) { return new Promise((resolve,reject)=>{ const script=document.createElement('script'); script.src=src; script.onload=resolve; script.onerror=()=>reject(new Error(`No se pudo cargar ${src}`)); document.head.appendChild(script); }); }
async function ensureLibrary(globalName, fallbackUrl) { if (window[globalName]) return true; try { await loadLibrary(fallbackUrl); } catch (error) { console.error(error); } return Boolean(window[globalName]); }
async function ensureExcelLibrary() { return ensureLibrary('ExcelJS','https://unpkg.com/exceljs@4.4.0/dist/exceljs.min.js'); }
async function ensurePdfLibrary() { return ensureLibrary('PDFLib','https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js'); }
function xmlPdfSafeText(value) {
  return String(value ?? '').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^\\x20-\\x7E]/g,' ');
}
async function ensurePdfJsLibrary() {
  if (window.pdfjsLib) return true;
  try {
    await loadLibrary('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  } catch (error) { console.error(error); }
  return Boolean(window.pdfjsLib);
}
async function dicolLogoPng() { const response=await fetch('assets/images/dicol-logo.webp'); if (!response.ok) throw new Error('No se pudo cargar el logo DICOL para el Excel.'); const bitmap=await createImageBitmap(await response.blob()); const canvas=document.createElement('canvas'); canvas.width=bitmap.width; canvas.height=bitmap.height; canvas.getContext('2d').drawImage(bitmap,0,0); const blob=await new Promise((resolve)=>canvas.toBlob(resolve,'image/png')); if (!blob) throw new Error('No se pudo preparar el logo DICOL para el Excel.'); return new Uint8Array(await blob.arrayBuffer()); }
async function exportExcel() { const expense = activeExpense(); if (!expense) return; if (!canDownloadDocuments(expense)) return; if (!await ensureExcelLibrary()) return status('No se cargó el generador de Excel. Verifica tu conexión y vuelve a intentarlo.', true); try { status('Preparando Legalizaciones.xlsx…'); const response = await fetch(TEMPLATE_URL); if (!response.ok) throw new Error('No se pudo descargar la plantilla de Legalizaciones.xlsx.'); const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(await response.arrayBuffer()); const sheet = workbook.getWorksheet('S-CON-FO-02'); if (!sheet) throw new Error('No se encontró la hoja S-CON-FO-02 en la plantilla.'); const invoices=orderedInvoices(expense), firstDetailRow=11, firstSummaryRow=45, templateDetailRows=firstSummaryRow-firstDetailRow-1; if (invoices.length>templateDetailRows) { const extra=invoices.length-templateDetailRows; sheet.spliceRows(firstSummaryRow,0,...Array.from({length:extra},()=>[])); for(let index=0;index<extra;index+=1) { const source=sheet.getRow(firstDetailRow+(index%templateDetailRows)), target=sheet.getRow(firstSummaryRow+index); source.eachCell({includeEmpty:true},(cell,column)=>{ const copy=target.getCell(column); copy.style=JSON.parse(JSON.stringify(cell.style)); copy.numFmt=cell.numFmt; copy.alignment=JSON.parse(JSON.stringify(cell.alignment)); }); target.height=source.height; } } const summaryRow=firstSummaryRow+Math.max(0,invoices.length-templateDetailRows); const set=(address,value,format) => { const cell=sheet.getCell(address); cell.value=value; if(format) cell.numFmt=format; }; set('D6',expense.owner);set('H6',expense.identification);set('D7',expense.role);set('H7',`Semana ${expense.date ? Math.ceil(Number(expense.date.slice(8))/7) : ''}`);set('D8',`${expense.destination || ''}${expense.date ? `, ${formatDate(expense.date)}` : ''}`);set('H8',expense.costCenter);set('F9',expense.legalizationType==='FONDO CAJA MENOR'?'x':'');set('H9',expense.legalizationType==='FONDO DE GASTOS'?'x':'');set('J9',expense.legalizationType==='ANTICIPO'?'x':''); sheet.getRow(10).eachCell({includeEmpty:true},dicolHeaderStyle); invoices.forEach((item,index)=>{const row=firstDetailRow+index;set(`A${row}`,index+1);set(`B${row}`,item.description||item.concept);set(`C${row}`,excelDate(item.date),'dd-mm-yyyy');set(`D${row}`,item.payment);set(`E${row}`,item.number);set(`F${row}`,item.nit);set(`G${row}`,item.supplier);set(`H${row}`,item.concept);set(`I${row}`,Number(item.amount)||0,'#,##0.00');}); const totals={ 'Peajes y Parqueadero':0,Hotel:0,Alimentación:0,Otros:0}; invoices.forEach((item)=>totals[item.concept]=(totals[item.concept]||0)+Number(item.amount||0)); const total=totalExpense(expense), advance=Number(expense.advance)||0; set(`I${summaryRow-1}`,total,'#,##0.00'); set(`I${summaryRow}`,totals['Peajes y Parqueadero'],'#,##0.00');set(`I${summaryRow+1}`,totals.Hotel,'#,##0.00');set(`I${summaryRow+2}`,totals.Alimentación,'#,##0.00');set(`I${summaryRow+3}`,totals.Otros,'#,##0.00');set(`I${summaryRow+4}`,total,'#,##0.00');set(`I${summaryRow+5}`,advance,'#,##0.00');set(`I${summaryRow+7}`,total,'#,##0.00');set(`I${summaryRow+8}`,advance-total,'#,##0.00'); const blob=new Blob([await workbook.xlsx.writeBuffer()],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}); const link=document.createElement('a'); link.href=URL.createObjectURL(blob); link.download=`Legalizaciones_${expense.name.replace(/[^a-z0-9]/gi,'_')}.xlsx`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(link.href),5000); status('Legalizaciones.xlsx descargado con el formato institucional.'); } catch(error) { console.error(error); status(`No fue posible crear Legalizaciones.xlsx: ${error.message||'error desconocido'}`, true); } }

function decodeBase64(base64) { return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0)); }
async function supportBytes(support, expenseId) {
  let directError = null;
  if (support.url) {
    try {
      const response = await fetch(support.url, { cache:'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) { directError = error; }
  }
  if (support.path) {
    try {
      const data = await api('downloadSupport', { path:support.path, expenseId });
      if (!data?.base64) throw new Error('Apps Script respondió sin contenido.');
      return decodeBase64(data.base64);
    } catch (error) {
      const directDetail = directError ? `; acceso directo: ${directError.message}` : '';
      throw new Error(`No se pudo obtener el archivo desde Apps Script: ${error.message}${directDetail}`);
    }
  }
  throw new Error('El soporte no tiene una URL ni una ruta registradas.');
}
function isPdf(bytes) { return new TextDecoder('latin1').decode(bytes.slice(0,1024)).indexOf('%PDF-') >= 0; }
function isJpeg(bytes) { return bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff; }
function isPng(bytes) { return bytes[0]===0x89 && bytes[1]===0x50 && bytes[2]===0x4e && bytes[3]===0x47; }

function supportMimeType(bytes) {
  if (isPdf(bytes)) return 'application/pdf';
  if (isJpeg(bytes)) return 'image/jpeg';
  if (isPng(bytes)) return 'image/png';
  if (bytes.length >= 12 && bytes[0]===0x52 && bytes[1]===0x49 && bytes[2]===0x46 && bytes[3]===0x46 && bytes[8]===0x57 && bytes[9]===0x45 && bytes[10]===0x42 && bytes[11]===0x50) return 'image/webp';
  const signature = new TextDecoder('ascii').decode(bytes.slice(0,6));
  if (signature === 'GIF87a' || signature === 'GIF89a') return 'image/gif';
  if (bytes[0]===0x42 && bytes[1]===0x4d) return 'image/bmp';
  throw new Error('El archivo no corresponde a un PDF o imagen compatible.');
}
function closeSupportViewer() {
  state.viewerRequestId += 1;
  if (state.viewerObjectUrl) URL.revokeObjectURL(state.viewerObjectUrl);
  state.viewerObjectUrl = null;
  elements.supportViewerContent.replaceChildren();
  elements.supportViewerChoices.replaceChildren();
  elements.supportViewerStatus.textContent = '';
  closeModal(elements.supportViewerModal);
}
async function preparePdfForViewer(bytes, invoice, requestId) {
  if (!await ensurePdfJsLibrary()) {
    throw new Error('No se pudo cargar el visor PDF. Verifica tu conexión y vuelve a intentarlo.');
  }

  // Primero prueba el PDF sin contraseña. Si está protegido, reutiliza exactamente
  // la rutina ya existente que intenta la clave general DICOL y el NIT del emisor.
  let loadingTask = null;
  let pdf = null;
  try {
    loadingTask = window.pdfjsLib.getDocument({ data:bytes.slice() });
    pdf = await loadingTask.promise;
    return bytes;
  } catch (error) {
    try { await loadingTask?.destroy(); } catch (_) {}
    if (error?.name !== 'PasswordException') throw error;
  } finally {
    if (pdf) {
      try { await pdf.destroy(); } catch (_) {}
    }
  }

  if (requestId !== state.viewerRequestId) return null;
  if (!await ensurePdfLibrary()) {
    throw new Error('No se pudo preparar la vista previa del PDF protegido.');
  }
  const preview = await window.PDFLib.PDFDocument.create();
  const font = await preview.embedFont(window.PDFLib.StandardFonts.Helvetica);
  await addPdfPagesWithPassword(preview, bytes, invoice, font);
  if (requestId !== state.viewerRequestId) return null;
  return new Uint8Array(await preview.save({ useObjectStreams:false }));
}

function invoiceViewDocuments(invoice) {
  return [
    { key: "invoice", label: "Factura principal", url: invoice.supportUrl, path: invoice.supportPath },
    { key: "receipt", label: "Soporte firmado", url: invoice.receiptUrl, path: invoice.receiptPath },
    { key: "rut", label: "RUT", url: invoice.rutUrl, path: invoice.rutPath },
  ].filter((document) => document.url || document.path);
}

function openInvoiceViewer(invoiceId) {
  const expense = activeExpense();
  const invoice = expense?.invoices?.find((item) => item.id === invoiceId);
  if (!expense || !invoice) {
    status("No se encontró la factura seleccionada.", true);
    return;
  }
  const documents = invoiceViewDocuments(invoice);
  if (!documents.length) {
    status("Esta factura no tiene archivos disponibles para visualizar.", true);
    return;
  }

  closeSupportViewer();
  elements.supportViewerChoices.innerHTML = documents.map((document) =>
    `<button class="cufe-viewer-choice" type="button" data-view-kind="${document.key}">${document.label}</button>`
  ).join("");
  elements.supportViewerChoices.querySelectorAll("[data-view-kind]").forEach((button) => {
    button.onclick = () => viewInvoice(invoiceId, button.dataset.viewKind);
  });
  openModal(elements.supportViewerModal);
  const defaultDocument = documents.find((document) => document.key === "invoice") || documents[0];
  viewInvoice(invoiceId, defaultDocument.key);
}

async function viewInvoice(invoiceId, documentKind = "invoice") {
  const expense = activeExpense();
  const invoice = expense?.invoices?.find((item) => item.id === invoiceId);
  const selectedDocument = invoice && invoiceViewDocuments(invoice).find((document) => document.key === documentKind);
  if (!expense || !invoice || !selectedDocument) {
    elements.supportViewerContent.innerHTML = '<div class="cufe-viewer-error">Este archivo no está disponible.</div>';
    return;
  }

  const requestId = ++state.viewerRequestId;
  if (state.viewerObjectUrl) URL.revokeObjectURL(state.viewerObjectUrl);
  state.viewerObjectUrl = null;
  elements.supportViewerChoices.querySelectorAll("[data-view-kind]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.viewKind === documentKind);
    button.setAttribute("aria-pressed", String(button.dataset.viewKind === documentKind));
  });

  const title = selectedDocument.label;
  elements.supportViewerTitle.textContent = invoice.number ? `${title} · ${invoice.number}` : title;
  elements.supportViewerMeta.textContent = `${invoice.supplier || "Proveedor sin nombre"} · ${formatDate(invoice.date)} · ${currency(invoice.amount)}`;
  elements.supportViewerContent.innerHTML = '<div class="cufe-viewer-loading">Cargando documento…</div>';
  elements.supportViewerStatus.textContent = "";

  try {
    const bytes = await supportBytes({ url:selectedDocument.url, path:selectedDocument.path }, expense.id);
    if (requestId !== state.viewerRequestId) return;
    const mimeType = supportMimeType(bytes);
    const viewerBytes = mimeType === "application/pdf"
      ? await preparePdfForViewer(bytes, invoice, requestId)
      : bytes;
    if (!viewerBytes || requestId !== state.viewerRequestId) return;
    const objectUrl = URL.createObjectURL(new Blob([viewerBytes], { type:mimeType }));
    state.viewerObjectUrl = objectUrl;
    elements.supportViewerContent.replaceChildren();
    if (mimeType === "application/pdf") {
      const frame = document.createElement("iframe");
      frame.src = objectUrl;
      frame.title = `${title} de la factura ${invoice.number || ""}`;
      frame.setAttribute("loading", "eager");
      elements.supportViewerContent.appendChild(frame);
      elements.supportViewerStatus.textContent = viewerBytes === bytes
        ? "Documento PDF. Usa los controles del visor para acercar o recorrer sus páginas."
        : "PDF protegido abierto automáticamente con la clave DICOL o el NIT del emisor.";
    } else {
      const image = document.createElement("img");
      image.src = objectUrl;
      image.alt = `${title} de la factura ${invoice.number || ""}`;
      elements.supportViewerContent.appendChild(image);
      elements.supportViewerStatus.textContent = "Imagen cargada. Puedes ampliarla desde el navegador.";
    }
  } catch (error) {
    if (requestId !== state.viewerRequestId) return;
    elements.supportViewerContent.innerHTML = `<div class="cufe-viewer-error">${escapeHtml(error.message || "No se pudo abrir el documento.")}</div>`;
    elements.supportViewerStatus.textContent = "No fue posible cargar el archivo. Revisa el acceso al soporte y vuelve a intentarlo.";
  }
}
function supportSummary(item) { return [`NIT: ${item.nit || 'No registrado'}    FACTURA: ${item.number || 'No registrada'}    VALOR TOTAL: ${currency(item.amount)}`,`PROVEEDOR: ${item.supplier || 'No registrado'}`,`FECHA: ${item.date || 'No registrada'}    MEDIO DE PAGO: ${item.payment || 'No registrado'}`,`CONCEPTO: ${item.concept || 'No registrado'}${item.description ? `    DESCRIPCIÓN: ${item.description}` : ''}`]; }
function drawImageSummary(page, item, font) { const { rgb } = window.PDFLib; page.drawRectangle({x:20,y:746,width:555,height:76,color:rgb(0.95,0.97,0.99),borderColor:rgb(0.65,0.71,0.78),borderWidth:0.75}); page.drawText('RESUMEN DEL SOPORTE', {x:30,y:807,size:10,font,color:rgb(0.08,0.18,0.30)}); supportSummary(item).forEach((line,index)=>page.drawText(line.slice(0,125),{x:30,y:791-(index*13),size:8,font,color:rgb(0.08,0.08,0.08)})); }
async function addImagePage(out, bytes, item, font, includeSummary) { if (!isJpeg(bytes) && !isPng(bytes)) throw new Error('El archivo no es una imagen JPG o PNG válida.'); const image=isJpeg(bytes) ? await out.embedJpg(bytes) : await out.embedPng(bytes); const page=out.addPage([595,842]), top=includeSummary ? 746 : 822, bottom=20; if (includeSummary) drawImageSummary(page,item,font); const scale=Math.min(555/image.width,(top-bottom)/image.height,1); page.drawImage(image,{x:(595-image.width*scale)/2,y:bottom,width:image.width*scale,height:image.height*scale}); }
async function addPdfPagesWithPassword(out, bytes, item, font) {
  if (!await ensurePdfJsLibrary()) throw new Error('No se pudo cargar el lector de PDF para abrir archivos protegidos.');
  const passwords=[...new Set(['901721119',String(item.nit||'').trim(),String(item.nit||'').replace(/[^0-9]/g,'')].filter(Boolean))];
  let pdf=null, lastError=null;
  for (const password of passwords) {
    let task;
    try {
      task=window.pdfjsLib.getDocument({data:bytes.slice(),password});
      pdf=await task.promise;
      break;
    } catch (error) {
      lastError=error;
      try { await task?.destroy(); } catch (_) {}
    }
  }
  if (!pdf) {
    const detail=lastError?.name==='PasswordException' ? 'La contraseña 901721119 y el NIT registrado no permitieron abrirlo.' : (lastError?.message||'No fue posible leer el PDF.');
    throw new Error(detail);
  }
  try {
    for (let pageNumber=1;pageNumber<=pdf.numPages;pageNumber+=1) {
      const page=await pdf.getPage(pageNumber), scale=1.8, viewport=page.getViewport({scale});
      const canvas=document.createElement('canvas'), context=canvas.getContext('2d');
      canvas.width=Math.ceil(viewport.width); canvas.height=Math.ceil(viewport.height);
      await page.render({canvasContext:context,viewport}).promise;
      const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('No se pudo convertir una página del PDF.')),'image/png'));
      const image=await out.embedPng(new Uint8Array(await blob.arrayBuffer()));
      const pageWidth=viewport.width/scale, pageHeight=viewport.height/scale;
      const outPage=out.addPage([pageWidth,pageHeight]);
      outPage.drawImage(image,{x:0,y:0,width:pageWidth,height:pageHeight});

      // Añade texto invisible sobre la imagen: permite seleccionar, copiar y buscar
      // el contenido extraído del PDF protegido, sin alterar su apariencia visual.
      try {
        const textContent=await page.getTextContent();
        for (const itemText of textContent.items) {
          if (!itemText.str || !itemText.str.trim() || !Array.isArray(itemText.transform)) continue;
          const tx=window.pdfjsLib.Util.transform(viewport.transform,itemText.transform);
          const fontSize=Math.max(1,Math.hypot(tx[2],tx[3])/scale);
          const x=tx[4]/scale;
          const y=pageHeight-(tx[5]/scale);
          try {
            outPage.drawText(itemText.str,{x,y,size:fontSize,font,opacity:0});
          } catch (textError) {
            // Algunos glifos no están disponibles en Helvetica; no deben impedir la descarga.
            console.warn('No se pudo añadir un fragmento de texto seleccionable:',textError);
          }
        }
      } catch (textError) {
        console.warn('No se pudo extraer la capa de texto de una página protegida:',textError);
      }
      canvas.width=0; canvas.height=0;
    }
  } finally { await pdf.destroy(); }
}
function invoiceSupports(item) { return [{url:item.supportUrl,path:item.supportPath,label:'factura',summary:true},{url:item.receiptUrl,path:item.receiptPath,label:'soporte firmado',summary:false},{url:item.rutUrl,path:item.rutPath,label:'RUT',summary:false}].filter((support)=>support.url||support.path); }
async function exportInvoicesPdf() {
  const expense=activeExpense(); if (!expense) return;
  if (!canDownloadDocuments(expense)) return;
  if (!await ensurePdfLibrary()) return status('No se pudo cargar el motor de PDF. Verifica la conexión y vuelve a intentarlo.', true);
  const invoices=orderedInvoices(expense);
  if (!invoices.length || invoices.some((item)=>!item.supportUrl&&!item.supportPath)) return status('Todas las facturas deben tener un archivo principal antes de descargar el PDF.', true);
  try {
    const out=await window.PDFLib.PDFDocument.create();
    const font=await out.embedFont(window.PDFLib.StandardFonts.Helvetica);
    let completed=0, total=invoices.reduce((count,item)=>count+invoiceSupports(item).length,0);
    for (const item of invoices) {
      for (const support of invoiceSupports(item)) {
        status(`Preparando Facturas.pdf: ${completed+1} de ${total} (${support.label})…`);
        const bytes=await supportBytes(support,expense.id);
        try {
          if (isPdf(bytes)) {
            try {
              const source=await window.PDFLib.PDFDocument.load(bytes,{updateMetadata:false});
              const pages=await out.copyPages(source,source.getPageIndices()); pages.forEach((page)=>out.addPage(page));
            } catch (loadError) {
              await addPdfPagesWithPassword(out,bytes,item,font);
            }
          } else await addImagePage(out,bytes,item,font,support.summary);
        } catch (error) { throw new Error(`${support.label} de la factura ${item.number||item.supplier||item.id}: ${error.message||error}`); }
        completed += 1;
      }
    }
    if (!out.getPageCount()) throw new Error('No se pudieron agregar páginas al documento.');
    const blob=new Blob([await out.save({useObjectStreams:false})],{type:'application/pdf'});
    const link=document.createElement('a'); link.href=URL.createObjectURL(blob); link.download=`Facturas_${expense.name.replace(/[^a-z0-9]/gi,'_')}.pdf`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(link.href),5000); status('Facturas.pdf descargado correctamente.');
  } catch(error) { console.error(error); status(`No fue posible crear Facturas.pdf: ${error.message||String(error)}`, true); }
}
async function finalizeExpense() { const expense=activeExpense(); if (!expense || !expense.invoices.length) return status('Agrega al menos un gasto antes de generar el cierre.',true); if (!canDownloadDocuments(expense)) return; if (!confirm('Se generarán Legalizaciones.xlsx y Facturas.pdf. La salida y sus soportes permanecerán guardados en Lark.')) return; await exportExcel(); await exportInvoicesPdf(); }

function bindRuesHover() {
  const handle=(event)=>{
    const target=event.target.closest?.('[data-rues-nit]');
    if(target) showRuesTooltip(target);
  };
  elements.invoiceTableWrap.addEventListener('pointerover',handle);
  elements.invoiceTableWrap.addEventListener('focusin',handle);
}
function bindActions() {
  bindRuesHover();
  ['invoiceAmount','invoiceIVA','invoiceINC','invoiceTip','invoiceWithholding'].forEach((id)=>elements[id].addEventListener('input',updateInvoiceTotal));
  $('[data-action="open-invoice-form"]').onclick=openInvoiceForm;
  document.querySelectorAll('[data-action="cancel-invoice-form"]').forEach((button)=>button.onclick=closeInvoiceForm);
  $('[data-action="choose-xml"]').onclick=()=>elements.invoiceXmlFile.click();
  elements.invoiceXmlFile.onchange=()=>readInvoiceXml(elements.invoiceXmlFile.files[0]);
  $('[data-action="create-expense"]').onclick=()=>showExpenseModal();
  document.querySelectorAll('[data-action="close-expense-modal"]').forEach((button)=>button.onclick=()=>closeModal(elements.expenseModal));
  $('[data-action="close-detail-modal"]').onclick=()=>{closeInvoiceForm();closeModal(elements.detailModal);};
  $('[data-action="close-support-viewer"]').onclick=closeSupportViewer;
  $('[data-action="save-expense"]').onclick=saveExpense;
  elements.expenseSpecialist.onchange=()=>{
    const person=state.specialists.find((item)=>item.id===elements.expenseSpecialist.value);
    if(person)elements.expenseOwner.value=person.name;
  };
  $('[data-action="add-invoice"]').onclick=addInvoice;
  $('[data-action="take-photo"]').onclick=()=>elements.invoicePhoto.click();
  $('[data-action="choose-pdf"]').onclick=()=>elements.invoiceSupport.click();
  $('[data-action="remove-support"]').onclick=clearPrimarySupport;
  $('[data-action="toggle-receipt-requirement"]').onclick=toggleReceiptRequirement;
  $('[data-action="choose-receipt"]').onclick=()=>elements.cashReceipt.click();
  $('[data-action="choose-rut"]').onclick=()=>elements.rutDocument.click();
  elements.invoicePhoto.onchange=()=>showPending(elements.invoicePhoto.files[0]);
  elements.invoiceSupport.onchange=()=>showPending(elements.invoiceSupport.files[0]);
  elements.cashReceipt.onchange=()=>{
    const file=elements.cashReceipt.files[0];
    if(!file)return;
    if(!validate(file)){elements.cashReceipt.value='';return;}
    state.pendingReceipt=file;
    if(state.receiptInvoiceId) addReceipt(state.receiptInvoiceId);
    else setAdditionalSupportStatus(elements.receiptSupportStatus,file);
  };
  elements.rutDocument.onchange=()=>{
    const file=elements.rutDocument.files[0];
    if(!file)return;
    if(!validate(file)){elements.rutDocument.value='';return;}
    state.pendingRut=file;
    if(state.rutInvoiceId) addRut(state.rutInvoiceId,file);
    else setAdditionalSupportStatus(elements.rutSupportStatus,file);
  };
  $('[data-action="download-excel"]').onclick=exportExcel;
  $('[data-action="download-supports"]').onclick=exportInvoicesPdf;
  $('[data-action="finalize-expense"]').onclick=finalizeExpense;
  elements.search.oninput=renderExpenseList;
  elements.expenseList.onclick=(event)=>{
    const target=event.target.closest('[data-open],[data-edit],[data-review],[data-delete]');
    if(!target)return;
    const id=target.dataset.open||target.dataset.edit||target.dataset.review||target.dataset.delete;
    if(target.dataset.open){state.activeId=id;renderDetail();openModal(elements.detailModal);}
    if(target.dataset.edit)showExpenseModal(id);
    if(target.dataset.review)showExpenseModal(id);
    if(target.dataset.delete)deleteExpense(id);
  };
  elements.invoiceTableWrap.onclick=(event)=>{
    const receiptId=event.target.closest('[data-add-receipt]')?.dataset.addReceipt;
    if(receiptId){state.receiptInvoiceId=receiptId;elements.cashReceipt.click();return;}
    const rutId=event.target.closest('[data-add-rut]')?.dataset.addRut;
    if(rutId){state.rutInvoiceId=rutId;elements.rutDocument.click();return;}
    const viewId=event.target.closest('[data-view-invoice]')?.dataset.viewInvoice;
    if(viewId){openInvoiceViewer(viewId);return;}
    const id=event.target.closest('[data-remove-invoice]')?.dataset.removeInvoice;
    if(id)removeInvoice(id);
  };
}
bindActions(); loadExpenses().catch((error)=>status(error.message));
