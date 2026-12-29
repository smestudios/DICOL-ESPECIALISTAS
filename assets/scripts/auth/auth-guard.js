import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-client.js";

const target = window.location.pathname.split("/").pop() || "index.html";
let redirecting = false;
let resolveAuth;
let rejectAuth;

const DEFAULT_SPECIALIST_WINDOWS = Object.freeze({
  home: true,
  legalizations: true,
  rebates: true,
  dataUpdate: false
});

const PAGE_MODULES = Object.freeze({
  "index.html": "home",
  "legalizacion-gastos.html": "legalizations",
  "rebates.html": "rebates"
});

window.dicolAuthReady = new Promise((resolve, reject) => {
  resolveAuth = resolve;
  rejectAuth = reject;
});

function normalizeRole(value) {
  return String(value || "").trim().toLowerCase();
}

function isAdminProfile(profile) {
  return ["admin", "administrador", "administrador general"].includes(
    normalizeRole(profile.role || profile.rol)
  );
}

function redirectToLogin() {
  if (redirecting) return;
  redirecting = true;
  sessionStorage.setItem("dicol_login_target", target);
  window.location.replace("login.html?redirect=" + encodeURIComponent(target));
}

function redirectForAccess() {
  if (redirecting) return;
  redirecting = true;
  sessionStorage.setItem("dicol_access_notice", "Tu perfil no tiene acceso a esa ventana.");
  window.location.replace("index.html");
}

async function loadAccessProfile(profile) {
  const admin = isAdminProfile(profile);
  if (admin) {
    return {
      id: "system-admin",
      name: "Administrador",
      system: true,
      windows: { home: true, legalizations: true, rebates: true, dataUpdate: true }
    };
  }

  const accessProfileId = String(profile.accessProfileId || "").trim();
  if (!accessProfileId || accessProfileId === "legacy-specialist") {
    return {
      id: "legacy-specialist",
      name: "Especialista (perfil predeterminado)",
      system: true,
      windows: { ...DEFAULT_SPECIALIST_WINDOWS }
    };
  }

  const snapshot = await getDoc(doc(db, "accessProfiles", accessProfileId));
  if (!snapshot.exists()) throw new Error("El perfil de acceso asignado ya no existe. Contacta al administrador.");
  const accessProfile = snapshot.data();
  if (accessProfile.active !== true) throw new Error("El perfil de acceso asignado está inactivo. Contacta al administrador.");

  return {
    id: snapshot.id,
    name: accessProfile.name || profile.accessProfileName || "Perfil personalizado",
    system: false,
    windows: {
      home: true,
      legalizations: accessProfile.windows?.legalizations === true,
      rebates: accessProfile.windows?.rebates === true,
      // La carga/actualización masiva de datos sigue reservada al administrador
      // porque el Apps Script de Rebates exige autorización administrativa.
      dataUpdate: false
    }
  };
}

function hasPageAccess(profile, permissions) {
  const admin = isAdminProfile(profile);
  if (target === "perfiles.html") return admin;
  if (target === "actualizacion.html") return admin;
  const moduleName = PAGE_MODULES[target];
  if (!moduleName) return true;
  return permissions[moduleName] === true;
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    rejectAuth(new Error("AUTH_REQUIRED"));
    redirectToLogin();
    return;
  }

  try {
    const profileSnapshot = await getDoc(doc(db, "users", user.uid));
    if (!profileSnapshot.exists()) throw new Error("Perfil no encontrado.");
    const profile = profileSnapshot.data();
    if (profile.active !== true) throw new Error("Perfil no activo.");

    const admin = isAdminProfile(profile);
    const accessProfile = await loadAccessProfile(profile);
    const permissions = {
      home: true,
      legalizations: false,
      rebates: false,
      dataUpdate: admin,
      profileManagement: admin,
      ...(accessProfile.windows || {})
    };
    // La administración de perfiles y la actualización masiva no se delegan
    // desde una plantilla de acceso; requieren el rol de sistema ADMIN.
    permissions.profileManagement = admin;
    permissions.dataUpdate = admin;

    if (!hasPageAccess(profile, permissions)) {
      rejectAuth(Object.assign(new Error("ACCESS_DENIED"), { code: "ACCESS_DENIED" }));
      redirectForAccess();
      return;
    }

    document.documentElement.dataset.userRole = normalizeRole(profile.role || profile.rol);
    document.documentElement.dataset.accessProfile = accessProfile.id;

    const session = { user, profile, accessProfile, permissions };
    resolveAuth(session);
    window.dispatchEvent(new CustomEvent("dicol-auth-ready", { detail: session }));
  } catch (error) {
    rejectAuth(error);
    if (error?.code !== "ACCESS_DENIED") {
      try {
        await auth.signOut();
      } catch (_) {
        // Conserva el error de autorización original.
      }
      redirectToLogin();
    }
  }
});
