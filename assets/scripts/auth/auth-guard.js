import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-client.js";
const target=window.location.pathname.split("/").pop()||"index.html";
let redirecting=false,resolveAuth,rejectAuth;
const DEFAULTS={
 legalizations:{view:false,create:false,edit:false,delete:false,createInvoices:false,editInvoices:false,deleteInvoices:false,attachments:false,download:false,approve:false,reject:false,viewAll:false,manageAll:false},
 rebates:{view:false,managePartners:false,manageGoals:false,manageEvaluations:false,applyCredits:false,manageSpecialists:false,viewAll:false,manageAll:false},
 dataUpdate:{view:false,import:false}
};
const PAGE_MODULES={"index.html":"home","legalizacion-gastos.html":"legalizations","rebates.html":"rebates","actualizacion.html":"dataUpdate"};
window.dicolAuthReady=new Promise((resolve,reject)=>{resolveAuth=resolve;rejectAuth=reject;});
const norm=v=>String(v||"").trim().toLowerCase();
const isAdmin=p=>["admin","administrador","administrador general"].includes(norm(p.role||p.rol));
function clone(v){return JSON.parse(JSON.stringify(v));}
function legacySpecialist(){return {
 legalizations:{view:true,create:true,edit:true,delete:true,createInvoices:true,editInvoices:true,deleteInvoices:true,attachments:true,download:true,approve:false,reject:false,viewAll:false,manageAll:false},
 rebates:{view:true,managePartners:true,manageGoals:true,manageEvaluations:true,applyCredits:true,manageSpecialists:false,viewAll:false,manageAll:false},
 dataUpdate:{view:false,import:false}
};}
function normalizePermissions(source,windows,admin,specialist){
 if(admin){const p=clone(DEFAULTS);Object.keys(p).forEach(m=>Object.keys(p[m]).forEach(a=>p[m][a]=true));return p;}
 let p=clone(DEFAULTS);
 if(source&&typeof source==="object"){
  Object.keys(p).forEach(m=>Object.keys(p[m]).forEach(a=>p[m][a]=source[m]?.[a]===true));
 }else if(specialist){
  p=legacySpecialist();
  if(windows?.legalizations===false)Object.keys(p.legalizations).forEach(a=>p.legalizations[a]=false);
  if(windows?.rebates===false)Object.keys(p.rebates).forEach(a=>p.rebates[a]=false);
 }else{
  if(windows?.legalizations===true)p.legalizations.view=true;
  if(windows?.rebates===true)p.rebates.view=true;
  if(windows?.dataUpdate===true)p.dataUpdate.view=true;
 }
 Object.keys(p).forEach(m=>{
  if(Object.keys(p[m]).some(a=>a!=="view"&&p[m][a]))p[m].view=true;
  if(p[m].manageAll)p[m].viewAll=true;
 });
 return p;
}
function redirectToLogin(){if(redirecting)return;redirecting=true;sessionStorage.setItem("dicol_login_target",target);window.location.replace("login.html?redirect="+encodeURIComponent(target));}
function redirectForAccess(){if(redirecting)return;redirecting=true;sessionStorage.setItem("dicol_access_notice","Tu perfil no tiene permiso para abrir esta ventana.");window.location.replace("index.html");}
async function loadAccessProfile(profile){
 const admin=isAdmin(profile),role=norm(profile.role||profile.rol),specialist=["specialist","especialista","especialista de zona"].includes(role);
 if(admin){const p=normalizePermissions(null,{},true,false);return{id:"system-admin",name:"Administrador",system:true,permissions:p};}
 const id=String(profile.accessProfileId||"").trim();
 if(!id||id==="legacy-specialist"){const p=normalizePermissions(null,{},false,specialist);return{id:specialist?"legacy-specialist":"no-access-profile",name:specialist?"Especialista (perfil predeterminado)":"Sin perfil asignado",system:true,permissions:p};}
 const snap=await getDoc(doc(db,"accessProfiles",id));if(!snap.exists())throw new Error("El perfil de acceso asignado ya no existe. Contacta al administrador.");
 const d=snap.data();if(d.active!==true)throw new Error("El perfil de acceso asignado está inactivo. Contacta al administrador.");
 return{id:snap.id,name:d.name||profile.accessProfileName||"Perfil personalizado",system:false,permissions:normalizePermissions(d.permissions,d.windows||{},false,specialist)};
}
function canAccessPage(profile,actionPermissions){
 if(target==="perfiles.html")return isAdmin(profile);
 const module=PAGE_MODULES[target];if(!module||module==="home")return true;
 return actionPermissions[module]?.view===true;
}
onAuthStateChanged(auth,async user=>{
 if(!user){rejectAuth(new Error("AUTH_REQUIRED"));redirectToLogin();return;}
 try{
  const snap=await getDoc(doc(db,"users",user.uid));if(!snap.exists())throw new Error("Perfil no encontrado.");
  const profile=snap.data();if(profile.active!==true)throw new Error("Perfil no activo.");
  const accessProfile=await loadAccessProfile(profile),actionPermissions=accessProfile.permissions;
  if(!canAccessPage(profile,actionPermissions)){rejectAuth(Object.assign(new Error("ACCESS_DENIED"),{code:"ACCESS_DENIED"}));redirectForAccess();return;}
  const permissions={home:true,legalizations:actionPermissions.legalizations.view===true,rebates:actionPermissions.rebates.view===true,dataUpdate:actionPermissions.dataUpdate.view===true,profileManagement:isAdmin(profile)};
  document.documentElement.dataset.userRole=norm(profile.role||profile.rol);document.documentElement.dataset.accessProfile=accessProfile.id;
  const session={user,profile,accessProfile,permissions,actionPermissions};
  window.dicolCan=(module,action)=>isAdmin(profile)||actionPermissions?.[module]?.[action]===true;
  resolveAuth(session);window.dispatchEvent(new CustomEvent("dicol-auth-ready",{detail:session}));
 }catch(error){
  rejectAuth(error);
  if(error?.code!=="ACCESS_DENIED"){try{await auth.signOut();}catch(_){}redirectToLogin();}
 }
});
