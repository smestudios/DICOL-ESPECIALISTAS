import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { auth, db } from "./firebase-client.js";
import { PERMISSION_CATALOG, emptyPermissionMap, legacySpecialistPermissions, normalizePermissionMaps } from "./permission-catalog.js";

const target = window.location.pathname.split("/").pop() || "index.html";
let redirecting = false, resolveAuth, rejectAuth;
const PAGE_MODULES = Object.fromEntries(
  PERMISSION_CATALOG.flatMap(module => module.pages.map(page => [page, module.id]))
);
window.dicolAuthReady = new Promise((resolve, reject) => {
  resolveAuth = resolve;
  rejectAuth = reject;
});

const norm = value => String(value || "").trim().toLowerCase();
const isAdmin = profile => ["admin", "administrador", "administrador general"].includes(norm(profile.role || profile.rol));
const roleIdOf = profile => String(profile.accessRoleId || profile.accessProfileId || "").trim();

function fullPermissions() {
  const permissions = emptyPermissionMap();
  Object.keys(permissions).forEach(module => {
    Object.keys(permissions[module]).forEach(action => { permissions[module][action] = true; });
  });
  return permissions;
}

function normalizePermissions(source, windows, admin, specialist, overrides) {
  if (admin) return fullPermissions();

  let base = {};
  if (source && typeof source === "object" && !Array.isArray(source)) {
    base = source;
  } else if (specialist) {
    base = legacySpecialistPermissions();
    if (windows?.legalizations === false) {
      Object.keys(base.legalizations).forEach(action => { base.legalizations[action] = false; });
    }
    if (windows?.rebates === false) {
      Object.keys(base.rebates).forEach(action => { base.rebates[action] = false; });
    }
  } else {
    if (windows?.legalizations === true) base.legalizations = { view: true };
    if (windows?.rebates === true) base.rebates = { view: true };
    if (windows?.dataUpdate === true) base.dataUpdate = { view: true };
  }
  return normalizePermissionMaps(base, overrides);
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
  sessionStorage.setItem("dicol_access_notice", "Tu rol no tiene permiso para abrir esta ventana.");
  window.location.replace("index.html");
}

async function loadAccessRole(profile) {
  const admin = isAdmin(profile);
  const role = norm(profile.role || profile.rol);
  const specialist = ["specialist", "especialista", "especialista de zona"].includes(role);
  const id = roleIdOf(profile);

  if (admin) {
    return {
      id: "system-admin",
      name: "Administrador",
      system: true,
      permissions: fullPermissions(),
      overrides: {}
    };
  }

  let template = null;
  if (id && id !== "legacy-specialist") {
    const snap = await getDoc(doc(db, "accessProfiles", id));
    if (!snap.exists()) throw new Error("El rol operativo asignado ya no existe. Contacta al administrador.");
    template = snap.data();
    if (template.active !== true) throw new Error("El rol operativo asignado está inactivo. Contacta al administrador.");
  }

  const basePermissions = template
    ? normalizePermissions(template.permissions, template.windows || {}, false, specialist, {})
    : normalizePermissions(null, {}, false, specialist, {});
  const overrides = profile.permissionOverrides && typeof profile.permissionOverrides === "object"
    ? profile.permissionOverrides
    : {};
  const permissions = normalizePermissionMaps(basePermissions, overrides);

  return {
    id: id || (specialist ? "legacy-specialist" : "no-access-role"),
    name: template?.name || (specialist && (!id || id === "legacy-specialist") ? "Especialista (rol predeterminado)" : profile.accessRoleName || profile.accessProfileName || "Sin rol operativo"),
    system: !template,
    permissions,
    basePermissions,
    overrides
  };
}

function canAccessPage(profile, actionPermissions) {
  if (target === "perfiles.html") return isAdmin(profile);
  const moduleId = PAGE_MODULES[target];
  if (!moduleId || moduleId === "home") return true;
  return actionPermissions[moduleId]?.view === true;
}

onAuthStateChanged(auth, async user => {
  if (!user) {
    rejectAuth(new Error("AUTH_REQUIRED"));
    redirectToLogin();
    return;
  }

  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (!snap.exists()) throw new Error("Perfil no encontrado.");
    const profile = snap.data();
    if (profile.active !== true) throw new Error("Perfil no activo.");

    const accessRole = await loadAccessRole(profile);
    const actionPermissions = accessRole.permissions;
    if (!canAccessPage(profile, actionPermissions)) {
      rejectAuth(Object.assign(new Error("ACCESS_DENIED"), { code: "ACCESS_DENIED" }));
      redirectForAccess();
      return;
    }

    const permissions = {
      home: true,
      legalizations: actionPermissions.legalizations?.view === true,
      rebates: actionPermissions.rebates?.view === true,
      dataUpdate: actionPermissions.dataUpdate?.view === true,
      profileManagement: isAdmin(profile)
    };
    document.documentElement.dataset.userRole = norm(profile.role || profile.rol);
    document.documentElement.dataset.accessRole = accessRole.id;
    // Alias de compatibilidad con pantallas que usaban el nombre anterior.
    document.documentElement.dataset.accessProfile = accessRole.id;

    const session = {
      user,
      profile,
      accessRole,
      accessProfile: accessRole,
      permissions,
      actionPermissions
    };
    window.dicolCan = (module, action) =>
      isAdmin(profile) || actionPermissions?.[module]?.[action] === true;

    resolveAuth(session);
    window.dispatchEvent(new CustomEvent("dicol-auth-ready", { detail: session }));
  } catch (error) {
    rejectAuth(error);
    if (error?.code !== "ACCESS_DENIED") {
      try { await auth.signOut(); } catch (_) {}
      redirectToLogin();
    }
  }
});
