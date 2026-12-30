import { addDoc, collection, deleteDoc, doc, getDocs, serverTimestamp, updateDoc } from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { db } from "../auth/firebase-client.js";
import {
  PERMISSION_CATALOG,
  emptyPermissionMap,
  legacySpecialistPermissions,
  normalizePermissionMaps
} from "../auth/permission-catalog.js";

const $ = selector => document.querySelector(selector);
const form = $("#profileForm");
const list = $("#profileList");
const userSelect = $("#assignmentUser");
const roleSelect = $("#assignmentProfile");
const notice = $("#profilesNotice");
const groups = $("#permissionGroups");
const overridePanel = $("#permissionOverridesPanel");
const overrideGroups = $("#permissionOverridesGroups");
const MODULES = PERMISSION_CATALOG;
const EMPTY = emptyPermissionMap();

let session = null;
let profiles = [];
let users = [];
let editing = "";

const roleOf = user => String(user?.role || user?.rol || "").trim().toLowerCase();
const isAdmin = user => ["admin", "administrador", "administrador general"].includes(roleOf(user));
const isSpecialist = user => ["specialist", "especialista", "especialista de zona"].includes(roleOf(user));
const roleIdOf = user => String(user?.accessRoleId || user?.accessProfileId || "").trim();
const esc = value => String(value ?? "").replace(/[&<>'"]/g, character => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
}[character]));
const say = (message, error = false) => {
  notice.textContent = message;
  notice.classList.toggle("is-error", error);
};

function fullPermissions() {
  const result = emptyPermissionMap();
  Object.keys(result).forEach(module => {
    Object.keys(result[module]).forEach(action => { result[module][action] = true; });
  });
  return result;
}

function normalizeRole(role) {
  if (role?.id === "legacy-specialist") return legacySpecialistPermissions();
  return normalizePermissionMaps(role?.permissions || {}, {});
}

function windowsFromPermissions(permissions) {
  return {
    home: true,
    legalizations: permissions.legalizations?.view === true,
    rebates: permissions.rebates?.view === true,
    dataUpdate: permissions.dataUpdate?.view === true
  };
}

function renderGroups() {
  groups.innerHTML = MODULES.map(module => `
    <section class="profiles-permission-group" data-module="${esc(module.id)}">
      <header>
        <div>
          <p class="eyebrow">${esc(module.eyebrow)}</p>
          <h3>${esc(module.title)}</h3>
          <p>${esc(module.description)}</p>
        </div>
        <span class="profiles-group-status">Desactivado</span>
      </header>
      <div class="profiles-permission-grid">
        ${module.actions.map(([action, label]) => `
          <label class="${["viewAll", "manageAll"].includes(action) ? "profiles-permission-grid__wide " : ""}${action === "manageAll" ? "profiles-permission--elevated" : ""}">
            <input type="checkbox" data-permission="${esc(module.id)}.${esc(action)}">
            <span>${esc(label)}</span>
          </label>`).join("")}
      </div>
    </section>`).join("");

  groups.querySelectorAll("[data-permission]").forEach(input => {
    input.addEventListener("change", () => {
      const [moduleId, action] = input.dataset.permission.split(".");
      if (input.checked && action !== "view") {
        const view = groups.querySelector(`[data-permission="${moduleId}.view"]`);
        if (view) view.checked = true;
      }
      syncGroups();
    });
  });
}

function readPermissions() {
  const result = emptyPermissionMap();
  groups.querySelectorAll("[data-permission]").forEach(input => {
    const [moduleId, action] = input.dataset.permission.split(".");
    result[moduleId][action] = input.checked;
  });
  return normalizePermissionMaps(result, {});
}

function writePermissions(permissions) {
  groups.querySelectorAll("[data-permission]").forEach(input => {
    const [moduleId, action] = input.dataset.permission.split(".");
    input.checked = permissions[moduleId]?.[action] === true;
  });
  syncGroups();
}

function syncGroups() {
  groups.querySelectorAll(".profiles-permission-group").forEach(group => {
    const moduleId = group.dataset.module;
    const view = group.querySelector(`[data-permission="${moduleId}.view"]`);
    const status = group.querySelector(".profiles-group-status");
    group.querySelectorAll("[data-permission]").forEach(input => {
      if (input !== view) {
        input.disabled = !view.checked;
        if (!view.checked) input.checked = false;
      }
    });
    status.textContent = view.checked ? "Acceso habilitado" : "Desactivado";
    group.classList.toggle("is-enabled", view.checked);
  });
}

function roleItems() {
  return [
    {
      id: "system-admin", name: "Administrador",
      description: "Rol de sistema protegido con acceso total.",
      permissions: fullPermissions(), system: true
    },
    {
      id: "legacy-specialist", name: "Especialista (predeterminado)",
      description: "Conserva las operaciones habituales del especialista en su propia cartera.",
      permissions: legacySpecialistPermissions(), system: true
    },
    ...profiles.filter(role => role.active !== false).map(role => ({
      ...role, permissions: normalizeRole(role)
    }))
  ];
}

function summarize(permissions) {
  return MODULES.map(module => {
    const actions = module.actions
      .filter(([action]) => permissions[module.id]?.[action] === true)
      .map(([, label]) => label);
    return actions.length
      ? `<li><b>${esc(module.title)}:</b> ${esc(actions.join(", "))}</li>`
      : "";
  }).join("");
}

function renderList() {
  const counts = {};
  users.forEach(user => {
    const id = roleIdOf(user) || (isSpecialist(user) ? "legacy-specialist" : "");
    if (id) counts[id] = (counts[id] || 0) + 1;
  });

  list.innerHTML = roleItems().map(role => `
    <article class="profiles-card">
      <h3>${esc(role.name)}</h3>
      <p>${esc(role.description || "Sin descripción.")}</p>
      <div class="profiles-card__windows">
        ${MODULES.filter(module => role.permissions[module.id]?.view === true)
          .map(module => `<span>${esc(module.title)}</span>`).join("")}
      </div>
      <details class="profiles-card__details">
        <summary>Ver operaciones habilitadas</summary>
        <ul>${summarize(role.permissions)}</ul>
      </details>
      <p>Usuarios asignados: <b>${counts[role.id] || 0}</b></p>
      ${role.system
        ? '<span class="profiles-card__tag">Rol del sistema · protegido</span>'
        : `<div class="profiles-card__actions">
             <button class="profiles-button" data-edit="${esc(role.id)}" type="button">Editar</button>
             <button class="profiles-button profiles-button--danger" data-delete="${esc(role.id)}" ${counts[role.id] ? "disabled" : ""} type="button">Eliminar</button>
           </div>`}
    </article>`).join("");

  list.querySelectorAll("[data-edit]").forEach(button => {
    button.onclick = () => edit(button.dataset.edit);
  });
  list.querySelectorAll("[data-delete]").forEach(button => {
    button.onclick = () => remove(button.dataset.delete);
  });
}

function renderUserSelect() {
  const previous = userSelect.value;
  userSelect.innerHTML = '<option value="">Selecciona una cuenta…</option>' +
    users.slice().sort((a, b) =>
      String(a.displayName || a.email || "").localeCompare(String(b.displayName || b.email || ""))
    ).map(user => {
      const fixed = isAdmin(user);
      const label = (user.displayName || user.nombre || user.email || user.uid) +
        (fixed ? " · Administrador (fijo)" : " · " + (user.email || "sin correo"));
      return `<option value="${esc(user.uid)}" ${fixed ? "disabled" : ""}>${esc(label)}</option>`;
    }).join("");
  if (users.some(user => user.uid === previous)) userSelect.value = previous;
  updateAssignment();
}

function selectedRole() {
  const id = roleSelect.value;
  if (id === "legacy-specialist") {
    return { id, name: "Especialista (predeterminado)", permissions: legacySpecialistPermissions() };
  }
  return profiles.find(role => role.id === id && role.active !== false) || null;
}

function currentRoleId(user) {
  return roleIdOf(user) || (isSpecialist(user) ? "legacy-specialist" : "");
}

function renderOverrideGroups() {
  const user = users.find(item => item.uid === userSelect.value);
  if (!user || isAdmin(user)) {
    overridePanel.hidden = true;
    overrideGroups.innerHTML = "";
    return;
  }

  overridePanel.hidden = false;
  const role = selectedRole();
  const sameRole = Boolean(role && currentRoleId(user) === role.id);
  const base = role ? normalizeRole(role) : EMPTY;
  const existing = sameRole && user.permissionOverrides && typeof user.permissionOverrides === "object"
    ? user.permissionOverrides
    : {};
  const effectivePermissions = normalizePermissionMaps(base, existing);

  overrideGroups.innerHTML = MODULES.map(module => `
    <section class="profiles-permission-group profiles-override-group">
      <header>
        <div>
          <p class="eyebrow">EXCEPCIONES INDIVIDUALES</p>
          <h3>${esc(module.title)}</h3>
          <p>Define qué acciones hereda, concede o restringe para esta cuenta.</p>
        </div>
      </header>
      <div class="profiles-override-grid">
        ${module.actions.map(([action, label]) => {
          const stored = existing[module.id] && Object.prototype.hasOwnProperty.call(existing[module.id], action)
            ? existing[module.id][action]
            : undefined;
          const baseGranted = base[module.id]?.[action] === true;
          const selected = stored === true ? "allow" : stored === false ? "deny" : "inherit";
          const effective = effectivePermissions[module.id]?.[action] === true;
          return `
            <label class="profiles-override-row">
              <span>
                <b>${esc(label)}</b>
                <small>Rol: ${baseGranted ? "permitido" : "no permitido"} · Efectivo: ${effective ? "permitido" : "bloqueado"}</small>
              </span>
              <select data-override="${esc(module.id)}.${esc(action)}">
                <option value="inherit" ${selected === "inherit" ? "selected" : ""}>Heredar del rol</option>
                <option value="allow" ${selected === "allow" ? "selected" : ""}>Permitir excepción</option>
                <option value="deny" ${selected === "deny" ? "selected" : ""}>Denegar excepción</option>
              </select>
            </label>`;
        }).join("")}
      </div>
    </section>`).join("");
}

function updateAssignment() {
  const user = users.find(item => item.uid === userSelect.value);
  const locked = !user || isAdmin(user);
  roleSelect.disabled = locked;
  $("#assignProfileButton").disabled = locked;

  if (!user) {
    roleSelect.innerHTML = '<option value="">Selecciona un rol operativo</option>';
    $("#assignmentHelp").textContent = "Selecciona una cuenta para consultar o cambiar su rol.";
    renderOverrideGroups();
    return;
  }

  if (isAdmin(user)) {
    roleSelect.innerHTML = '<option value="">Administrador protegido</option>';
    $("#assignmentHelp").textContent = "ADMIN conserva todos los permisos y no admite limitaciones ni excepciones individuales.";
    renderOverrideGroups();
    return;
  }

  const specialist = isSpecialist(user);
  const options = (specialist
    ? '<option value="legacy-specialist">Especialista (predeterminado)</option>'
    : "") + profiles.filter(role => role.active !== false)
      .map(role => `<option value="${esc(role.id)}">${esc(role.name)}</option>`).join("");

  roleSelect.innerHTML = '<option value="">Selecciona un rol operativo…</option>' + options;
  const id = currentRoleId(user);
  const valid = (specialist ? ["legacy-specialist"] : [])
    .concat(profiles.filter(role => role.active !== false).map(role => role.id));
  roleSelect.value = valid.includes(id) ? id : "";

  $("#assignmentHelp").textContent =
    "Rol actual: " + (roleSelect.selectedOptions[0]?.textContent || "Sin rol asignado") +
    ". Las excepciones se guardan en la cuenta individual y prevalecen sobre el rol.";
  renderOverrideGroups();
}

function reset() {
  form.reset();
  editing = "";
  writePermissions(EMPTY);
  $("#profileFormTitle").textContent = "Crear rol operativo";
  $("#saveProfileButton").textContent = "Crear rol";
  $("#cancelProfileEdit").hidden = true;
}

function edit(id) {
  const role = profiles.find(item => item.id === id);
  if (!role || role.active === false) return;
  editing = id;
  $("#profileName").value = role.name || "";
  $("#profileDescription").value = role.description || "";
  writePermissions(normalizeRole(role));
  $("#profileFormTitle").textContent = "Editar rol operativo";
  $("#saveProfileButton").textContent = "Guardar cambios";
  $("#cancelProfileEdit").hidden = false;
  say("Editando el rol «" + role.name + "».");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function saveRole(event) {
  event.preventDefault();
  const name = $("#profileName").value.trim();
  const description = $("#profileDescription").value.trim();
  const editedPermissions = readPermissions();
  const existingRole = editing ? profiles.find(role => role.id === editing) : null;
  // Al editar desde una versión antigua del catálogo no se deben borrar acciones
  // de módulos futuros que esta pantalla todavía no conoce.
  const permissions = normalizePermissionMaps(existingRole?.permissions || {}, editedPermissions);

  if (!name) return say("Escribe el nombre del rol.", true);
  if (!MODULES.some(module => permissions[module.id]?.view === true)) {
    return say("Activa al menos un módulo para este rol.", true);
  }
  if (profiles.some(role => role.id !== editing && String(role.name || "").toLowerCase() === name.toLowerCase())) {
    return say("Ya existe un rol con ese nombre.", true);
  }

  $("#saveProfileButton").disabled = true;
  try {
    const data = {
      type: "operational-role",
      schemaVersion: 2,
      name,
      description,
      permissions,
      windows: windowsFromPermissions(permissions),
      active: true,
      updatedAt: serverTimestamp(),
      updatedBy: session.user.uid
    };
    if (editing) {
      await updateDoc(doc(db, "accessProfiles", editing), data);
    } else {
      await addDoc(collection(db, "accessProfiles"), {
        ...data,
        createdAt: serverTimestamp(),
        createdBy: session.user.uid
      });
    }
    say(editing ? "Rol actualizado." : "Rol creado.");
    reset();
    await refresh();
  } catch (error) {
    console.error(error);
    say("No fue posible guardar el rol: " + (error.message || "error de Firestore"), true);
  } finally {
    $("#saveProfileButton").disabled = false;
  }
}

async function remove(id) {
  const role = profiles.find(item => item.id === id);
  if (!role) return;
  if (users.some(user => currentRoleId(user) === id)) {
    return say("No puedes eliminar un rol que tiene usuarios asignados. Reasigna esas cuentas primero.", true);
  }
  if (!confirm('¿Eliminar el rol "' + role.name + '"?')) return;
  try {
    await deleteDoc(doc(db, "accessProfiles", id));
    say("Rol eliminado.");
    await refresh();
  } catch (error) {
    say("No fue posible eliminar: " + (error.message || ""), true);
  }
}

function collectOverrides(existingOverrides = {}) {
  // Conserva permisos de excepción de módulos/acciones que aún no estén en
  // el catálogo de esta versión de la interfaz.
  const result = existingOverrides && typeof existingOverrides === "object"
    ? JSON.parse(JSON.stringify(existingOverrides))
    : {};
  overrideGroups.querySelectorAll("[data-override]").forEach(select => {
    const [moduleId, action] = select.dataset.override.split(".");
    if (select.value === "inherit") {
      if (result[moduleId]) delete result[moduleId][action];
    } else {
      if (!result[moduleId] || typeof result[moduleId] !== "object") result[moduleId] = {};
      result[moduleId][action] = select.value === "allow";
    }
  });
  Object.keys(result).forEach(moduleId => {
    if (result[moduleId] && typeof result[moduleId] === "object" && !Object.keys(result[moduleId]).length) {
      delete result[moduleId];
    }
  });
  return result;
}

async function assignRole(event) {
  event.preventDefault();
  const user = users.find(item => item.uid === userSelect.value);
  if (!user) return say("Selecciona una cuenta.", true);
  if (isAdmin(user)) return say("No se puede modificar el rol de ADMIN.", true);

  const role = selectedRole();
  if (!role) return say("Selecciona un rol operativo válido.", true);

  const previousRoleId = currentRoleId(user);
  const roleChanged = previousRoleId !== role.id;
  // Si se cambia de rol, se descartan excepciones heredadas del anterior,
  // pero sí se guardan las excepciones nuevas marcadas en esta misma pantalla.
  const permissionOverrides = collectOverrides(roleChanged ? {} : (user.permissionOverrides || {}));
  $("#assignProfileButton").disabled = true;

  try {
    const data = {
      accessRoleId: role.id,
      accessRoleName: role.name,
      // Compatibilidad con las versiones actuales de los dos Apps Script.
      accessProfileId: role.id,
      accessProfileName: role.name,
      permissionOverrides,
      updatedAt: serverTimestamp()
    };
    await updateDoc(doc(db, "users", user.uid), data);
    Object.assign(user, {
      accessRoleId: role.id,
      accessRoleName: role.name,
      accessProfileId: role.id,
      accessProfileName: role.name,
      permissionOverrides
    });
    renderList();
    updateAssignment();
    say(
      "Se asignó «" + role.name + "» a " + (user.displayName || user.email) +
      (roleChanged ? ". Las excepciones del rol anterior se reiniciaron." : ". Se guardaron las excepciones individuales.")
    );
  } catch (error) {
    console.error(error);
    say("No fue posible guardar el rol y sus excepciones: " + (error.message || ""), true);
  } finally {
    updateAssignment();
  }
}

async function refresh() {
  const [roleSnapshot, userSnapshot] = await Promise.all([
    getDocs(collection(db, "accessProfiles")),
    getDocs(collection(db, "users"))
  ]);
  profiles = roleSnapshot.docs.map(snapshot => ({ id: snapshot.id, ...snapshot.data() }));
  users = userSnapshot.docs.map(snapshot => ({ uid: snapshot.id, ...snapshot.data() }));
  renderList();
  renderUserSelect();
}

function isSystemAdmin(profile) {
  return ["admin", "administrador", "administrador general"].includes(roleOf(profile));
}

renderGroups();
syncGroups();
form.onsubmit = saveRole;
$("#cancelProfileEdit").onclick = reset;
userSelect.onchange = updateAssignment;
roleSelect.onchange = renderOverrideGroups;
$("#assignProfileForm").onsubmit = assignRole;

(window.dicolAuthReady || Promise.resolve(null)).then(async currentSession => {
  session = currentSession;
  if (!session?.profile || !isSystemAdmin(session.profile)) {
    window.location.replace("index.html");
    return;
  }
  try {
    await refresh();
    say("Crea roles reutilizables y define excepciones individuales para cada cuenta.");
  } catch (error) {
    console.error(error);
    say("No se pudo cargar la administración de roles. Revisa las reglas de Firestore: " + (error.message || ""), true);
  }
}).catch(() => {});
