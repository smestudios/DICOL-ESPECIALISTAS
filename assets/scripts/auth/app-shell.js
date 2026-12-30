const ICONS = {
  home: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7"/><path d="M5 9v12h14V9M9 21v-6h6v6"/></svg>',
  legalizations: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  rebates: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V9m5 10V5m5 14v-7m5 7V3"/><path d="M2 21h20"/></svg>',
  dataUpdate: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M4 17v-5h5"/><path d="M5.6 9A7 7 0 0 1 18 6l2 6M4 12l2 6a7 7 0 0 0 12.4-3"/></svg>',
  profileManagement: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M17 8h5m-2.5-2.5v5"/></svg>',
  collapse: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  menu: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>'
};

const MODULES = [
  {
    key: "legalizations",
    label: "Legalización de gastos",
    eyebrow: "ADMINISTRACIÓN · FINANZAS",
    description: "Registra salidas, procesa facturas, adjunta soportes y prepara los documentos de legalización.",
    href: "legalizacion-gastos.html",
    icon: ICONS.legalizations
  },
  {
    key: "rebates",
    label: "Gestión de rebates",
    eyebrow: "GESTIÓN COMERCIAL",
    description: "Consulta el desempeño de los aliados, revisa indicadores y realiza seguimiento a los rebates.",
    href: "rebates.html",
    icon: ICONS.rebates
  },
  {
    key: "dataUpdate",
    label: "Actualización de datos",
    eyebrow: "ADMINISTRACIÓN",
    description: "Carga y valida la información trimestral de los aliados antes de actualizar los registros.",
    href: "actualizacion.html",
    icon: ICONS.dataUpdate
  },
  {
    key: "profileManagement",
    label: "Roles y permisos",
    eyebrow: "SEGURIDAD · USUARIOS",
    description: "Crea roles operativos, define permisos por acción y configura excepciones individuales por usuario.",
    href: "perfiles.html",
    icon: ICONS.profileManagement
  }
];

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[character]);
}

function normalizedRole(profile) {
  return String(profile?.role || profile?.rol || "").trim().toLowerCase();
}

function isAdmin(profile) {
  return ["admin", "administrador", "administrador general"].includes(normalizedRole(profile));
}

function roleLabel(profile, accessProfile) {
  if (isAdmin(profile)) return "Administrador";
  if (accessProfile?.id && accessProfile.id !== "legacy-specialist") return accessProfile.name || "Usuario DICOL";
  if (["specialist", "especialista", "especialista de zona"].includes(normalizedRole(profile))) {
    return "Especialista de zona";
  }
  return profile?.cargo || accessProfile?.name || "Usuario DICOL";
}

function displayName(session) {
  return String(
    session.profile?.displayName ||
    session.profile?.nombre ||
    session.user?.displayName ||
    session.user?.email ||
    "Usuario DICOL"
  ).trim();
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "U";
}

function renderSidebar(session) {
  const permissions = session.permissions || {};
  const profile = session.profile || {};
  const accessProfile = session.accessProfile || {};
  const name = displayName(session);
  const accessName = roleLabel(profile, accessProfile);
  const current = window.location.pathname.split("/").pop() || "index.html";

  const groups = [
    {
      label: "GENERAL",
      items: [{ key: "home", label: "Inicio", href: "index.html", icon: ICONS.home }]
    },
    {
      label: "PROCESOS",
      items: [{ key: "legalizations", label: "Legalización de gastos", href: "legalizacion-gastos.html", icon: ICONS.legalizations }]
    },
    {
      label: "COMERCIAL",
      items: [{ key: "rebates", label: "Gestión de rebates", href: "rebates.html", icon: ICONS.rebates }]
    },
    {
      label: "ADMINISTRACIÓN",
      items: [
        { key: "dataUpdate", label: "Actualización de datos", href: "actualizacion.html", icon: ICONS.dataUpdate },
        { key: "profileManagement", label: "Perfiles y accesos", href: "perfiles.html", icon: ICONS.profileManagement }
      ]
    }
  ];

  const nav = groups.map((group) => {
    const visible = group.items.filter((item) => permissions[item.key] === true);
    if (!visible.length) return "";
    return '<section class="dicol-sidebar__group">' +
      '<div class="dicol-sidebar__section-label">' + group.label + '</div>' +
      visible.map((item) =>
        '<a class="dicol-sidebar__link' + (current === item.href ? ' is-active' : '') +
        '" href="' + item.href + '" title="' + escapeHtml(item.label) + '"' +
        (current === item.href ? ' aria-current="page"' : '') + '>' +
        '<span class="dicol-sidebar__icon">' + item.icon + '</span>' +
        '<span class="dicol-sidebar__link-label">' + escapeHtml(item.label) + '</span></a>'
      ).join("") +
      '</section>';
  }).join("");

  const aside = document.createElement("aside");
  aside.className = "dicol-sidebar";
  aside.setAttribute("aria-label", "Menú principal DICOL");
  aside.innerHTML =
    '<div class="dicol-sidebar__brand">' +
      '<img src="assets/images/dicol-logo.webp" alt="DICOL">' +
      '<div class="dicol-sidebar__brand-copy"><strong>DICOL</strong><small>PORTAL DE GESTIÓN</small></div>' +
    '</div>' +
    '<nav class="dicol-sidebar__nav">' + nav + '</nav>' +
    '<div class="dicol-sidebar__resources">' +
      '<div class="dicol-sidebar__section-label">RECURSOS</div>' +
      (permissions.legalizations === true
        ? '<a href="assets/templates/S-CON-FO-02.6%20LEGALIZACION%20DE%20GASTOS.%20v%202.0.xlsx" download title="Formato de legalización">Formato de legalización <span>↗</span></a>'
        : '') +
      '<a href="assets/templates/SOLICITUD%20DE%20%20VIATICOS.XLSX" download title="Solicitud de viáticos">Solicitud de viáticos <span>↗</span></a>' +
    '</div>' +
    '<div class="dicol-sidebar__user">' +
      '<span class="dicol-sidebar__avatar">' + escapeHtml(initials(name)) + '</span>' +
      '<div class="dicol-sidebar__user-copy"><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(accessName) + '</small></div>' +
    '</div>' +
    '<button class="dicol-sidebar__collapse" type="button" aria-label="Contraer menú" title="Contraer menú">' +
      ICONS.collapse + '<span>Contraer menú</span></button>';

  document.body.prepend(aside);
  document.body.classList.add("dicol-has-sidebar");

  const topbar = document.querySelector(".navbar");
  if (topbar) {
    const identity = document.createElement("div");
    identity.className = "dicol-topbar-user";
    identity.innerHTML =
      '<span class="dicol-topbar-user__avatar">' + escapeHtml(initials(name)) + '</span>' +
      '<span class="dicol-topbar-user__copy"><strong>' + escapeHtml(name) + '</strong><small>' + escapeHtml(accessName) + '</small></span>';
    topbar.prepend(identity);
  }

  const storedCollapsed = localStorage.getItem("dicol_sidebar_collapsed") === "true";
  if (storedCollapsed && window.matchMedia("(min-width: 901px)").matches) {
    document.body.classList.add("dicol-sidebar-collapsed");
  }

  const collapseButton = aside.querySelector(".dicol-sidebar__collapse");
  collapseButton.addEventListener("click", () => {
    const collapsed = document.body.classList.toggle("dicol-sidebar-collapsed");
    localStorage.setItem("dicol_sidebar_collapsed", String(collapsed));
    collapseButton.setAttribute("aria-label", collapsed ? "Expandir menú" : "Contraer menú");
    collapseButton.title = collapsed ? "Expandir menú" : "Contraer menú";
  });

  const toggle = document.createElement("button");
  toggle.className = "dicol-sidebar-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-label", "Abrir menú");
  toggle.setAttribute("aria-expanded", "false");
  toggle.innerHTML = ICONS.menu;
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

  const accessNotice = sessionStorage.getItem("dicol_access_notice");
  if (accessNotice) {
    const notice = document.createElement("div");
    notice.className = "dicol-access-notice";
    notice.setAttribute("role", "status");
    notice.textContent = accessNotice;
    document.body.append(notice);
    sessionStorage.removeItem("dicol_access_notice");
  }
}

function renderDashboard(session) {
  const grid = document.querySelector("#homeModuleGrid");
  if (!grid) return;

  const profile = session.profile || {};
  const accessProfile = session.accessProfile || {};
  const permissions = session.permissions || {};
  const name = displayName(session);
  const firstName = name.split(/\s+/)[0] || name;
  const accessName = roleLabel(profile, accessProfile);
  const admin = isAdmin(profile);

  const greeting = document.querySelector("#homeGreeting");
  const copy = document.querySelector("#homeWelcomeCopy");
  const accessLabel = document.querySelector("#homeAccessProfile");
  const count = document.querySelector("#homeModuleNumber");
  const countCaption = document.querySelector("#homeModuleCaption");

  if (greeting) greeting.textContent = "Hola, " + firstName;
  if (copy) copy.textContent = admin
    ? "Este es tu espacio de administración. Desde aquí puedes entrar a los procesos, gestionar la información y controlar los accesos del equipo DICOL."
    : "Este es tu espacio de trabajo. Aquí encuentras los procesos y herramientas que tienes habilitados para desarrollar tus actividades.";
  if (accessLabel) accessLabel.textContent = accessName;

  const available = MODULES.filter((module) => permissions[module.key] === true);
  if (count) count.textContent = String(available.length);
  if (countCaption) countCaption.textContent = available.length === 1 ? "módulo habilitado" : "módulos habilitados";

  grid.innerHTML = available.length
    ? available.map((module) =>
      '<a class="dicol-module-card" href="' + module.href + '">' +
        '<div class="dicol-module-card__top"><span class="dicol-module-card__icon">' + module.icon + '</span><span class="dicol-module-card__arrow" aria-hidden="true">↗</span></div>' +
        '<span class="dicol-module-card__eyebrow">' + module.eyebrow + '</span>' +
        '<h3>' + module.label + '</h3>' +
        '<p>' + module.description + '</p>' +
        '<span class="dicol-module-card__action">Abrir módulo <span aria-hidden="true">→</span></span>' +
      '</a>'
    ).join("")
    : '<div class="dicol-home-empty"><strong>No tienes módulos habilitados todavía.</strong><span>Solicita al administrador que revise los accesos asignados a tu perfil.</span></div>';
}

const ready = window.dicolAuthReady || Promise.resolve(null);
ready.then((session) => {
  if (!session) return;
  renderSidebar(session);
  renderDashboard(session);
}).catch(() => {
  // auth-guard.js gestiona la redirección cuando no existe acceso.
});
