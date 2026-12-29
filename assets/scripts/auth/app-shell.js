function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

function roleLabel(profile) {
  const role = String(profile?.role || profile?.rol || "").toLowerCase();
  if (["admin", "administrador", "administrador general"].includes(role)) return "Administrador";
  if (["specialist", "especialista", "especialista de zona"].includes(role)) return "Especialista";
  return profile?.accessProfileName || "Usuario DICOL";
}

function renderSidebar(session) {
  const permissions = session.permissions || {};
  const profile = session.profile || {};
  const admin = ["admin", "administrador", "administrador general"].includes(
    String(profile.role || profile.rol || "").toLowerCase()
  );
  const current = window.location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll("[data-module]").forEach((element) => {
    const moduleName = element.getAttribute("data-module");
    if (permissions[moduleName] !== true) element.hidden = true;
  });
  const items = [
    { key: "home", label: "Inicio", href: "index.html", icon: "⌂" },
    { key: "legalizations", label: "Legalización de gastos", href: "legalizacion-gastos.html", icon: "▤" },
    { key: "rebates", label: "Gestión de rebates", href: "rebates.html", icon: "◈" }
  ];
  if (admin) items.push({ key: "dataUpdate", label: "Actualización de datos", href: "actualizacion.html", icon: "↻" });
  if (admin) items.push({ key: "profileManagement", label: "Perfiles y accesos", href: "perfiles.html", icon: "⚙" });

  const links = items.filter((item) => permissions[item.key] === true)
    .map((item) => '<a class="dicol-sidebar__link' + (current === item.href ? ' is-active' : '') +
      '" href="' + item.href + '"' + (current === item.href ? ' aria-current="page"' : '') +
      '><span class="dicol-sidebar__icon" aria-hidden="true">' + item.icon +
      '</span><span>' + item.label + '</span></a>').join("");

  const name = profile.displayName || profile.nombre || session.user?.displayName || session.user?.email || "Usuario";
  const accessName = session.accessProfile?.name || roleLabel(profile);
  const aside = document.createElement("aside");
  aside.className = "dicol-sidebar";
  aside.setAttribute("aria-label", "Menú principal DICOL");
  aside.innerHTML =
    '<div class="dicol-sidebar__brand"><img src="assets/images/dicol-logo.webp" alt="DICOL"><div><strong>DICOL</strong><small>PORTAL DE GESTIÓN</small></div></div>' +
    '<div class="dicol-sidebar__section-label">MENÚ PRINCIPAL</div>' +
    '<nav class="dicol-sidebar__nav">' + links + '</nav>' +
    '<div class="dicol-sidebar__resources"><span>RECURSOS</span>' +
    (permissions.legalizations ? '<a href="assets/templates/S-CON-FO-02.6%20LEGALIZACION%20DE%20GASTOS.%20v%202.0.xlsx" download>Formato de legalización ↗</a>' : '') +
    '<a href="assets/templates/SOLICITUD%20DE%20%20VIATICOS.XLSX" download>Solicitud de viáticos ↗</a></div>' +
    '<div class="dicol-sidebar__user"><span class="dicol-sidebar__avatar">' +
    escapeHtml(String(name).trim().charAt(0).toUpperCase() || "U") +
    '</span><div><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(accessName) + '</small></div></div>';

  document.body.prepend(aside);
  document.body.classList.add("dicol-has-sidebar");

  const accessNotice = sessionStorage.getItem("dicol_access_notice");
  if (accessNotice) {
    const notice = document.createElement("div");
    notice.className = "dicol-access-notice";
    notice.setAttribute("role", "status");
    notice.textContent = accessNotice;
    document.body.append(notice);
    sessionStorage.removeItem("dicol_access_notice");
  }

  const toggle = document.createElement("button");
  toggle.className = "dicol-sidebar-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Abrir menú");
  toggle.setAttribute("aria-expanded", "false");
  toggle.textContent = "☰";
  document.body.append(toggle);

  const overlay = document.createElement("button");
  overlay.className = "dicol-sidebar-overlay";
  overlay.type = "button";
  overlay.setAttribute("aria-label", "Cerrar menú");
  document.body.append(overlay);

  const closeMenu = () => {
    document.body.classList.remove("dicol-sidebar-open");
    toggle.setAttribute("aria-expanded", "false");
  };
  toggle.addEventListener("click", () => {
    const open = document.body.classList.toggle("dicol-sidebar-open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  overlay.addEventListener("click", closeMenu);
  aside.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMenu));
}

const ready = window.dicolAuthReady || Promise.resolve(null);
ready.then((session) => {
  if (session) renderSidebar(session);
}).catch(() => {
  // auth-guard.js gestiona la redirección cuando no existe acceso.
});
