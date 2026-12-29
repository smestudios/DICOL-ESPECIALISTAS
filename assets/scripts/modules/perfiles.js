import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { db } from "../auth/firebase-client.js";
const $ = (s) => document.querySelector(s);
const form = $("#profileForm"), list = $("#profileList"), userSelect = $("#assignmentUser"), profileSelect = $("#assignmentProfile"), notice = $("#profilesNotice"), groups = $("#permissionGroups");
const MODULES = [
 {id:"legalizations",title:"Legalización de gastos",eyebrow:"FINANZAS · ADMINISTRACIÓN",description:"Salidas, facturas, soportes, consulta y cierre.",actions:[
  ["view","Acceso al módulo"],["create","Crear salidas"],["edit","Editar salidas"],["delete","Eliminar salidas"],["createInvoices","Crear facturas"],["editInvoices","Editar facturas"],["deleteInvoices","Eliminar facturas"],["attachments","Adjuntar soportes y RUT"],["download","Descargar Excel, PDF y soportes"],["approve","Marcar revisado / aprobado"],["reject","Denegar legalizaciones"],["viewAll","Consultar salidas de todos los responsables"],["manageAll","Gestionar salidas de cualquier responsable y asignar especialista"]
 ]},
 {id:"rebates",title:"Gestión de rebates",eyebrow:"COMERCIAL",description:"Aliados, metas, evaluaciones, cartera y créditos.",actions:[
  ["view","Acceso al módulo"],["managePartners","Crear, editar y archivar aliados"],["manageGoals","Configurar metas"],["manageEvaluations","Registrar y editar evaluaciones"],["applyCredits","Aplicar créditos de rebate"],["manageSpecialists","Administrar especialistas"],["viewAll","Consultar toda la cartera"],["manageAll","Gestionar aliados de cualquier responsable y reasignar cartera"]
 ]},
 {id:"dataUpdate",title:"Actualización de datos",eyebrow:"ADMINISTRACIÓN",description:"Importación y actualización verificada de información trimestral.",actions:[
  ["view","Acceso a la ventana"],["import","Importar y actualizar datos trimestrales"]
 ]}
];
const EMPTY = Object.fromEntries(MODULES.map(m => [m.id,Object.fromEntries(m.actions.map(a=>[a[0],false]))]));
let session = null, profiles = [], users = [], editing = "";
const roleOf = u => String(u.role || u.rol || "").trim().toLowerCase();
const isAdmin = u => ["admin","administrador","administrador general"].includes(roleOf(u));
const esc = v => String(v ?? "").replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[c]));
const say = (m,e=false) => { notice.textContent=m; notice.classList.toggle("is-error",e); };
const fullPermissions = () => Object.fromEntries(MODULES.map(m=>[m.id,Object.fromEntries(m.actions.map(a=>[a[0],true]))]));
const legacyPermissions = () => ({
 legalizations:{view:true,create:true,edit:true,delete:true,createInvoices:true,editInvoices:true,deleteInvoices:true,attachments:true,download:true,approve:false,reject:false,viewAll:false,manageAll:false},
 rebates:{view:true,managePartners:true,manageGoals:true,manageEvaluations:true,applyCredits:true,manageSpecialists:false,viewAll:false,manageAll:false},
 dataUpdate:{view:false,import:false}
});
function normalize(p) {
 const out = JSON.parse(JSON.stringify(EMPTY));
 if (p && p.permissions && typeof p.permissions === "object") {
  MODULES.forEach(m=>m.actions.forEach(([a])=>out[m.id][a]=p.permissions[m.id]?.[a]===true));
 } else {
  const w=p?.windows||{};
  const d=legacyPermissions();
  if(w.legalizations===true) out.legalizations=d.legalizations;
  if(w.rebates===true) out.rebates=d.rebates;
  if(w.dataUpdate===true) out.dataUpdate={view:true,import:true};
 }
 MODULES.forEach(m=>{
  if(m.id!=="dataUpdate" && m.actions.some(([a])=>a!=="view"&&out[m.id][a])) out[m.id].view=true;
  if(out[m.id].manageAll) out[m.id].viewAll=true;
 });
 return out;
}
const windows = p=>({home:true,legalizations:p.legalizations.view,rebates:p.rebates.view,dataUpdate:p.dataUpdate.view});
function renderGroups() {
 groups.innerHTML = MODULES.map(m=>'<section class="profiles-permission-group" data-module="'+m.id+'"><header><div><p class="eyebrow">'+m.eyebrow+'</p><h3>'+m.title+'</h3><p>'+m.description+'</p></div><span class="profiles-group-status">Desactivado</span></header><div class="profiles-permission-grid">'+m.actions.map(([a,label])=>'<label class="'+(["viewAll","manageAll"].includes(a)?"profiles-permission-grid__wide ":"")+(a==="manageAll"?"profiles-permission--elevated":"")+'"><input type="checkbox" data-permission="'+m.id+'.'+a+'"><span>'+label+'</span></label>').join("")+'</div></section>').join("");
 groups.querySelectorAll("[data-permission]").forEach(input=>input.addEventListener("change",()=>{
  const [mod,act]=input.dataset.permission.split(".");
  if(input.checked && act!=="view") { const view=groups.querySelector('[data-permission="'+mod+'.view"]'); if(view) view.checked=true; }
  syncGroups();
 }));
}
function readPermissions() {
 const out=JSON.parse(JSON.stringify(EMPTY));
 groups.querySelectorAll("[data-permission]").forEach(input=>{const [m,a]=input.dataset.permission.split(".");out[m][a]=input.checked;});
 MODULES.forEach(m=>{
  if(m.actions.some(([a])=>a!=="view"&&out[m.id][a])) out[m.id].view=true;
  if(out[m.id].manageAll) out[m.id].viewAll=true;
 });
 return out;
}
function writePermissions(p) {
 groups.querySelectorAll("[data-permission]").forEach(input=>{const [m,a]=input.dataset.permission.split(".");input.checked=p[m]?.[a]===true;});
 syncGroups();
}
function syncGroups() {
 groups.querySelectorAll(".profiles-permission-group").forEach(g=>{
  const m=g.dataset.module, view=g.querySelector('[data-permission="'+m+'.view"]'), status=g.querySelector(".profiles-group-status");
  g.querySelectorAll("[data-permission]").forEach(i=>{if(i!==view){i.disabled=!view.checked;if(!view.checked)i.checked=false;}});
  status.textContent=view.checked?"Acceso habilitado":"Desactivado";
  g.classList.toggle("is-enabled",view.checked);
 });
}
function profileItems() {
 return [
  {id:"system-admin",name:"Administrador",description:"Rol protegido con acceso completo a todas las ventanas y operaciones.",permissions:fullPermissions(),system:true},
  {id:"legacy-specialist",name:"Especialista",description:"Permisos habituales de especialista limitados a su propia cartera.",permissions:legacyPermissions(),system:true},
  ...profiles.filter(p=>p.active!==false).map(p=>({...p,permissions:normalize(p)}))
 ];
}
function summary(p) {
 return MODULES.map(m=>{
  const acts=m.actions.filter(([a])=>p[m.id]?.[a]).map(a=>a[1]);
  return acts.length?'<li><b>'+m.title+':</b> '+esc(acts.join(", "))+'</li>':"";
 }).join("");
}
function renderList() {
 const counts={};
 users.forEach(u=>{const id=u.accessProfileId||(!isAdmin(u)?"legacy-specialist":"");if(id)counts[id]=(counts[id]||0)+1;});
 list.innerHTML=profileItems().map(p=>'<article class="profiles-card"><h3>'+esc(p.name)+'</h3><p>'+esc(p.description||"Sin descripción.")+'</p><div class="profiles-card__windows">'+MODULES.filter(m=>p.permissions[m.id]?.view).map(m=>'<span>'+m.title+'</span>').join("")+'</div><details class="profiles-card__details"><summary>Ver operaciones habilitadas</summary><ul>'+summary(p.permissions)+'</ul></details><p>Usuarios asignados: <b>'+(counts[p.id]||0)+'</b></p>'+(p.system?'<span class="profiles-card__tag">Perfil del sistema · protegido</span>':'<div class="profiles-card__actions"><button class="profiles-button" data-edit="'+esc(p.id)+'" type="button">Editar</button><button class="profiles-button profiles-button--danger" data-delete="'+esc(p.id)+'" '+((counts[p.id]||0)?"disabled":"")+' type="button">Eliminar</button></div>')+'</article>').join("");
 list.querySelectorAll("[data-edit]").forEach(b=>b.onclick=()=>edit(b.dataset.edit));
 list.querySelectorAll("[data-delete]").forEach(b=>b.onclick=()=>remove(b.dataset.delete));
}
function renderUserSelect() {
 const old=userSelect.value;
 userSelect.innerHTML='<option value="">Selecciona una cuenta…</option>'+users.slice().sort((a,b)=>String(a.displayName||a.email||"").localeCompare(String(b.displayName||b.email||""))).map(u=>{
  const fixed=isAdmin(u), label=(u.displayName||u.nombre||u.email||u.uid)+(fixed?" · Administrador (fijo)":" · "+(u.email||"sin correo"));
  return '<option value="'+esc(u.uid)+'" '+(fixed?"disabled":"")+'>'+esc(label)+'</option>';
 }).join("");
 if(users.some(u=>u.uid===old)) userSelect.value=old;
 profileSelect.innerHTML='<option value="legacy-specialist">Especialista (predeterminado)</option>'+profiles.filter(p=>p.active!==false).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join("");
 updateAssignment();
}
function updateAssignment() {
 const u=users.find(x=>x.uid===userSelect.value), locked=!u||isAdmin(u);
 profileSelect.disabled=locked; $("#assignProfileButton").disabled=locked;
 if(!u){$("#assignmentHelp").textContent="Selecciona una cuenta para consultar o cambiar su perfil.";return;}
 if(isAdmin(u)){ $("#assignmentHelp").textContent="ADMIN conserva todos los permisos y no se puede limitar.";return; }
 const isSpecialist=["specialist","especialista","especialista de zona"].includes(roleOf(u));
 profileSelect.innerHTML=(isSpecialist?'<option value="legacy-specialist">Especialista (predeterminado)</option>':"")+
   profiles.filter(p=>p.active!==false).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join("");
 const id=u.accessProfileId||(isSpecialist?"legacy-specialist":"");
 const valid=isSpecialist?["legacy-specialist",...profiles.filter(p=>p.active!==false).map(p=>p.id)]:profiles.filter(p=>p.active!==false).map(p=>p.id);
 profileSelect.value=valid.includes(id)?id:"";
 $("#assignmentHelp").textContent="Perfil actual: "+(profileSelect.selectedOptions[0]?.textContent||"Sin perfil asignado")+". Cierra e inicia sesión para aplicar el cambio.";
}
function reset() {
 form.reset(); editing=""; writePermissions(EMPTY);
 $("#profileFormTitle").textContent="Crear perfil";$("#saveProfileButton").textContent="Crear perfil";$("#cancelProfileEdit").hidden=true;
}
function edit(id) {
 const p=profiles.find(x=>x.id===id);if(!p)return;
 editing=id;$("#profileName").value=p.name||"";$("#profileDescription").value=p.description||"";
 writePermissions(normalize(p));$("#profileFormTitle").textContent="Editar perfil";$("#saveProfileButton").textContent="Guardar cambios";$("#cancelProfileEdit").hidden=false;
 say("Editando el perfil «"+p.name+"».");form.scrollIntoView({behavior:"smooth",block:"start"});
}
async function save(event) {
 event.preventDefault();
 const name=$("#profileName").value.trim(),description=$("#profileDescription").value.trim(),permissions=readPermissions();
 if(!name)return say("Escribe el nombre del perfil.",true);
 if(!MODULES.some(m=>permissions[m.id].view))return say("Activa al menos un módulo adicional a Inicio.",true);
 if(profiles.some(p=>p.id!==editing&&String(p.name||"").toLowerCase()===name.toLowerCase()))return say("Ya existe un perfil con ese nombre.",true);
 $("#saveProfileButton").disabled=true;
 try {
  const data={name,description,permissions,windows:windows(permissions),active:true,updatedAt:serverTimestamp(),updatedBy:session.user.uid};
  if(editing) await updateDoc(doc(db,"accessProfiles",editing),data);
  else await addDoc(collection(db,"accessProfiles"),{...data,createdAt:serverTimestamp(),createdBy:session.user.uid});
  say(editing?"Perfil actualizado.":"Perfil creado.");reset();await refresh();
 } catch(e){console.error(e);say("No fue posible guardar el perfil: "+(e.message||"error de Firestore"),true);}
 finally{$("#saveProfileButton").disabled=false;}
}
async function remove(id) {
 const p=profiles.find(x=>x.id===id);if(!p)return;
 if(users.some(u=>u.accessProfileId===id))return say("No puedes eliminar un perfil que tiene usuarios asignados.",true);
 if(!confirm('¿Eliminar el perfil "'+p.name+'" ?'))return;
 try{await deleteDoc(doc(db,"accessProfiles",id));say("Perfil eliminado.");await refresh();}
 catch(e){say("No fue posible eliminar: "+(e.message||""),true);}
}
async function assign(event) {
 event.preventDefault();const u=users.find(x=>x.uid===userSelect.value);
 if(!u)return say("Selecciona una cuenta.",true);
 if(isAdmin(u))return say("No se puede modificar el perfil de ADMIN.",true);
 const id=profileSelect.value,p=id==="legacy-specialist"?{id,name:"Especialista"}:profiles.find(x=>x.id===id&&x.active!==false);
 if(!p)return say("Selecciona un perfil válido.",true);
 $("#assignProfileButton").disabled=true;
 try{
  await updateDoc(doc(db,"users",u.uid),{accessProfileId:p.id,accessProfileName:p.name,updatedAt:serverTimestamp()});
  u.accessProfileId=p.id;u.accessProfileName=p.name;renderList();updateAssignment();
  say("Se asignó «"+p.name+"» a "+(u.displayName||u.email)+".");
 }catch(e){say("No fue posible asignar el perfil: "+(e.message||""),true);}
 finally{updateAssignment();}
}
async function refresh() {
 const [ps,us]=await Promise.all([getDocs(collection(db,"accessProfiles")),getDocs(collection(db,"users"))]);
 profiles=ps.docs.map(d=>({id:d.id,...d.data()}));users=us.docs.map(d=>({uid:d.id,...d.data()}));
 renderList();renderUserSelect();
}
function isSystemAdmin(profile){return ["admin","administrador","administrador general"].includes(String(profile?.role||profile?.rol||"").toLowerCase());}
renderGroups();syncGroups();
form.onsubmit=save;$("#cancelProfileEdit").onclick=reset;userSelect.onchange=updateAssignment;$("#assignProfileForm").onsubmit=assign;
(window.dicolAuthReady||Promise.resolve(null)).then(async s=>{
 session=s;if(!s?.profile||!isSystemAdmin(s.profile)){window.location.replace("index.html");return;}
 try{await refresh();say("Puedes crear perfiles y controlar accesos por ventana y operación.");}
 catch(e){console.error(e);say("No se pudo cargar la administración de perfiles. Revisa las reglas de Firestore: "+(e.message||""),true);}
}).catch(()=>{});
