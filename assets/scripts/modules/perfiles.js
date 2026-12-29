import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/12.1.0/firebase-firestore.js";
import { db } from "../auth/firebase-client.js";

const $ = (selector) => document.querySelector(selector);
const form = $("#profileForm");
const profileList = $("#profileList");
const userSelect = $("#assignmentUser");
const accessSelect = $("#assignmentProfile");
const notice = $("#profilesNotice");

const BUILT_INS = [
  {
    id: "system-admin",
    name: "Administrador",
    description: "Perfil reservado para administrar el portal, los usuarios y todos los módulos.",
    windows: { home: true, legalizations: true, rebates: true, dataUpdate: true },
    system: true
  },
  {
    id: "legacy-specialist",
    name: "Especialista",
    description: "Acceso predeterminado conservado para las cuentas de especialistas actuales.",
    windows: { home: true, legalizations: true, rebates: true, dataUpdate: false },
    system: true
  }
];

let session;
let profiles = [];
let users = [];
let editingProfileId = "";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

function roleOf(user) {
  return String(user.role || user.rol || "").trim().toLowerCase();
}
function isAdmin(user) {
  return ["admin", "administrador", "administrador general"].includes(roleOf(user));
}
function labelWindows(windows) {
  const labels = [];
  if (windows?.home !== false) labels.push("Inicio");
  if (windows?.legalizations === true) labels.push("Legalizaciones");
  if (windows?.rebates === true) labels.push("Rebates");
  if (windows?.dataUpdate === true) labels.push("Actualización");
  return labels;
}

function setNotice(message, isError = false) {
  notice.textContent = message;
  notice.classList.toggle("is-error", isError);
}

function allProfiles() {
  return [...BUILT_INS, ...profiles.filter((item) => item.active !== false)];
}

function assignableProfiles() {
  return [
    BUILT_INS.find((item) => item.id === "legacy-specialist"),
    ...profiles.filter((item) => item.active !== false)
  ].filter(Boolean);
}

function renderProfileList() {
  const assigned = new Map();
  users.forEach((user) => {
    if (user.accessProfileId) assigned.set(user.accessProfileId, (assigned.get(user.accessProfileId) || 0) + 1);
    else if (!isAdmin(user)) assigned.set("legacy-specialist", (assigned.get("legacy-specialist") || 0) + 1);
  });

  const cards = [
    ...BUILT_INS.map((profile) => ({ ...profile, assignedCount: assigned.get(profile.id) || 0 })),
    ...profiles.filter((profile) => profile.active !== false).map((profile) => ({
      ...profile, assignedCount: assigned.get(profile.id) || 0
    }))
  ];

  profileList.innerHTML = cards.map((profile) => {
    const windows = labelWindows(profile.windows);
    const tags = windows.map((label) => "<span>" + escapeHtml(label) + "</span>").join("");
    const isSystem = profile.system === true;
    const actions = isSystem
      ? '<span class="profiles-card__tag">Perfil del sistema · protegido</span>'
      : '<div class="profiles-card__actions"><button class="profiles-button" type="button" data-edit-profile="' + escapeHtml(profile.id) + '">Editar</button>' +
        '<button class="profiles-button profiles-button--danger" type="button" data-delete-profile="' + escapeHtml(profile.id) + '"' +
        (profile.assignedCount ? ' disabled title="Primero reasigna a los usuarios que utilizan este perfil."' : '') +
        '>Eliminar</button></div>';
    return '<article class="profiles-card"><div class="profiles-card__top"><div><h3>' + escapeHtml(profile.name) +
      '</h3><p>' + escapeHtml(profile.description || "Sin descripción.") + '</p></div></div>' +
      '<div class="profiles-card__windows">' + tags + '</div><p>Usuarios asignados: <strong>' + profile.assignedCount + '</strong></p>' +
      actions + '</article>';
  }).join("") || '<div class="profiles-empty">Todavía no se han creado perfiles personalizados.</div>';

  profileList.querySelectorAll("[data-edit-profile]").forEach((button) => {
    button.addEventListener("click", () => editProfile(button.dataset.editProfile));
  });
  profileList.querySelectorAll("[data-delete-profile]").forEach((button) => {
    button.addEventListener("click", () => removeProfile(button.dataset.deleteProfile));
  });
}

function renderAssignmentOptions() {
  const selectedUser = userSelect.value;
  userSelect.innerHTML = '<option value="">Selecciona una cuenta de usuario…</option>' +
    users.slice().sort((a, b) => String(a.displayName || a.email || "").localeCompare(String(b.displayName || b.email || "")))
      .map((user) => {
        const name = user.displayName || user.nombre || user.email || user.uid;
        const fixed = isAdmin(user);
        const suffix = fixed ? " · Administrador (fijo)" : " · " + (user.email || "sin correo");
        return '<option value="' + escapeHtml(user.uid) + '"' + (fixed ? ' disabled' : '') + '>' +
          escapeHtml(name + suffix) + '</option>';
      }).join("");
  if (selectedUser && users.some((user) => user.uid === selectedUser)) userSelect.value = selectedUser;

  const options = assignableProfiles().map((profile) =>
    '<option value="' + escapeHtml(profile.id) + '">' + escapeHtml(profile.name) + '</option>'
  ).join("");
  accessSelect.innerHTML = options;
  updateAssignmentState();
}

function updateAssignmentState() {
  const user = users.find((item) => item.uid === userSelect.value);
  const locked = !user || isAdmin(user);
  accessSelect.disabled = locked;
  $("#assignProfileButton").disabled = locked;

  if (!user) {
    $("#assignmentHelp").textContent = "Selecciona una cuenta para consultar o cambiar el perfil que tiene asignado.";
    return;
  }
  if (isAdmin(user)) {
    $("#assignmentHelp").textContent = "Las cuentas ADMIN conservan acceso total y no se pueden limitar desde esta pantalla.";
    return;
  }

  const assignedId = user.accessProfileId || "legacy-specialist";
  accessSelect.value = assignableProfiles().some((profile) => profile.id === assignedId) ? assignedId : "legacy-specialist";
  const assigned = assignableProfiles().find((profile) => profile.id === accessSelect.value);
  $("#assignmentHelp").textContent = "Perfil actual: " + (assigned?.name || "Especialista") + ". El cambio se aplica al cerrar e iniciar sesión nuevamente.";
}

function resetForm() {
  form.reset();
  editingProfileId = "";
  $("#windowHome").checked = true;
  $("#windowHome").disabled = true;
  $("#windowDataUpdate").checked = false;
  $("#windowDataUpdate").disabled = true;
  $("#profileFormTitle").textContent = "Crear perfil";
  $("#saveProfileButton").textContent = "Crear perfil";
  $("#cancelProfileEdit").hidden = true;
}

function editProfile(id) {
  const profile = profiles.find((item) => item.id === id);
  if (!profile) return;
  editingProfileId = id;
  $("#profileName").value = profile.name || "";
  $("#profileDescription").value = profile.description || "";
  $("#windowHome").checked = true;
  $("#windowLegalizations").checked = profile.windows?.legalizations === true;
  $("#windowRebates").checked = profile.windows?.rebates === true;
  $("#windowDataUpdate").checked = false;
  $("#profileFormTitle").textContent = "Editar perfil";
  $("#saveProfileButton").textContent = "Guardar cambios";
  $("#cancelProfileEdit").hidden = false;
  setNotice("Editando el perfil “" + profile.name + "”.");
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function saveProfile(event) {
  event.preventDefault();
  const name = $("#profileName").value.trim();
  const description = $("#profileDescription").value.trim();
  const windows = {
    home: true,
    legalizations: $("#windowLegalizations").checked,
    rebates: $("#windowRebates").checked,
    dataUpdate: false
  };
  if (!name) return setNotice("Escribe el nombre del perfil.", true);
  if (!windows.legalizations && !windows.rebates) {
    return setNotice("Activa al menos una ventana adicional a Inicio.", true);
  }

  const duplicate = profiles.find((profile) =>
    profile.id !== editingProfileId && String(profile.name || "").trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) return setNotice("Ya existe un perfil con ese nombre.", true);

  $("#saveProfileButton").disabled = true;
  try {
    const data = {
      name,
      description,
      windows,
      active: true,
      updatedAt: serverTimestamp(),
      updatedBy: session.user.uid
    };
    if (editingProfileId) {
      await updateDoc(doc(db, "accessProfiles", editingProfileId), data);
      setNotice("Perfil actualizado correctamente.");
    } else {
      await addDoc(collection(db, "accessProfiles"), {
        ...data,
        createdAt: serverTimestamp(),
        createdBy: session.user.uid
      });
      setNotice("Perfil creado correctamente.");
    }
    resetForm();
    await refresh();
  } catch (error) {
    console.error(error);
    setNotice("No fue posible guardar el perfil: " + (error.message || "Error de Firestore."), true);
  } finally {
    $("#saveProfileButton").disabled = false;
  }
}

async function removeProfile(id) {
  const profile = profiles.find((item) => item.id === id);
  if (!profile) return;
  if (users.some((user) => user.accessProfileId === id)) {
    return setNotice("No se puede eliminar: hay usuarios asignados a este perfil.", true);
  }
  if (!confirm('¿Eliminar el perfil "' + profile.name + '"? Esta acción no se puede deshacer.')) return;
  try {
    await deleteDoc(doc(db, "accessProfiles", id));
    if (editingProfileId === id) resetForm();
    setNotice("Perfil eliminado.");
    await refresh();
  } catch (error) {
    console.error(error);
    setNotice("No fue posible eliminar el perfil: " + (error.message || "Error de Firestore."), true);
  }
}

async function assignProfile(event) {
  event.preventDefault();
  const user = users.find((item) => item.uid === userSelect.value);
  if (!user) return setNotice("Selecciona una cuenta de usuario.", true);
  if (isAdmin(user)) return setNotice("El perfil ADMIN está protegido y no se puede modificar aquí.", true);
  const accessProfile = assignableProfiles().find((item) => item.id === accessSelect.value);
  if (!accessProfile) return setNotice("Selecciona un perfil de acceso válido.", true);

  $("#assignProfileButton").disabled = true;
  try {
    await updateDoc(doc(db, "users", user.uid), {
      accessProfileId: accessProfile.id,
      accessProfileName: accessProfile.name,
      updatedAt: serverTimestamp()
    });
    user.accessProfileId = accessProfile.id;
    user.accessProfileName = accessProfile.name;
    renderProfileList();
    updateAssignmentState();
    setNotice("Se asignó “" + accessProfile.name + "” a " + (user.displayName || user.email) + ".");
  } catch (error) {
    console.error(error);
    setNotice("No fue posible asignar el perfil: " + (error.message || "Error de Firestore."), true);
  } finally {
    updateAssignmentState();
  }
}

async function refresh() {
  const [profileSnapshot, userSnapshot] = await Promise.all([
    getDocs(collection(db, "accessProfiles")),
    getDocs(collection(db, "users"))
  ]);
  profiles = profileSnapshot.docs.map((item) => ({ id: item.id, ...item.data() }));
  users = userSnapshot.docs.map((item) => ({ uid: item.id, ...item.data() }));
  renderProfileList();
  renderAssignmentOptions();
}

form.addEventListener("submit", saveProfile);
$("#cancelProfileEdit").addEventListener("click", resetForm);
userSelect.addEventListener("change", updateAssignmentState);
$("#assignProfileForm").addEventListener("submit", assignProfile);

(window.dicolAuthReady || Promise.resolve(null)).then(async (authSession) => {
  session = authSession;
  if (!session?.profile || !["admin", "administrador", "administrador general"].includes(roleOf(session.profile))) {
    window.location.replace("index.html");
    return;
  }
  try {
    await refresh();
    setNotice("Puedes crear perfiles, definir sus ventanas y asignarlos a cuentas existentes.");
  } catch (error) {
    console.error(error);
    setNotice("No se pudo cargar la administración de perfiles. Revisa las reglas de Firestore: " + (error.message || ""), true);
  }
}).catch(() => {});
