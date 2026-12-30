/**
 * Catálogo central de permisos del portal DICOL.
 *
 * Cada módulo declara su ID estable, páginas protegidas y acciones.
 * Para incorporar un módulo nuevo: agregarlo aquí, proteger su página con
 * auth-guard.js y validar cada operación equivalente en su backend.
 */
export const PERMISSION_CATALOG = [
  {
    id: "legalizations",
    title: "Legalización de gastos",
    eyebrow: "FINANZAS · ADMINISTRACIÓN",
    description: "Salidas, facturas, soportes, consulta y cierre.",
    pages: ["legalizacion-gastos.html"],
    navigation: {
      group: "PROCESOS",
      label: "Legalización de gastos",
      eyebrow: "ADMINISTRACIÓN · FINANZAS",
      description: "Registra salidas, procesa facturas, adjunta soportes y prepara los documentos de legalización.",
      icon: "legalizations",
      order: 10
    },
    actions: [
      ["view", "Acceso al módulo"],
      ["create", "Crear salidas"],
      ["edit", "Editar salidas"],
      ["delete", "Eliminar salidas"],
      ["createInvoices", "Crear facturas"],
      ["editInvoices", "Editar facturas"],
      ["deleteInvoices", "Eliminar facturas"],
      ["attachments", "Adjuntar soportes y RUT"],
      ["download", "Descargar Excel, PDF y soportes"],
      ["approve", "Marcar revisado / aprobado"],
      ["reject", "Denegar legalizaciones"],
      ["viewAll", "Consultar salidas de todos los responsables"],
      ["manageAll", "Gestionar salidas de cualquier responsable y asignar especialista"]
    ]
  },
  {
    id: "rebates",
    title: "Gestión de rebates",
    eyebrow: "COMERCIAL",
    description: "Aliados, metas, evaluaciones, cartera y créditos.",
    pages: ["rebates.html"],
    navigation: {
      group: "COMERCIAL",
      label: "Gestión de rebates",
      eyebrow: "GESTIÓN COMERCIAL",
      description: "Consulta el desempeño de los aliados, revisa indicadores y realiza seguimiento a los rebates.",
      icon: "rebates",
      order: 20
    },
    actions: [
      ["view", "Acceso al módulo"],
      ["managePartners", "Crear, editar y archivar aliados"],
      ["manageGoals", "Configurar metas"],
      ["manageEvaluations", "Registrar y editar evaluaciones"],
      ["applyCredits", "Aplicar créditos de rebate"],
      ["manageSpecialists", "Administrar especialistas"],
      ["viewAll", "Consultar toda la cartera"],
      ["manageAll", "Gestionar aliados de cualquier responsable y reasignar cartera"]
    ]
  },
  {
    id: "dataUpdate",
    title: "Actualización de datos",
    eyebrow: "ADMINISTRACIÓN",
    description: "Importación y actualización verificada de información trimestral.",
    pages: ["actualizacion.html"],
    navigation: {
      group: "ADMINISTRACIÓN",
      label: "Actualización de datos",
      eyebrow: "ADMINISTRACIÓN",
      description: "Carga y valida la información trimestral de los aliados antes de actualizar los registros.",
      icon: "dataUpdate",
      order: 30
    },
    actions: [
      ["view", "Acceso a la ventana"],
      ["import", "Importar y actualizar datos trimestrales"]
    ]
  }
];

export function emptyPermissionMap() {
  return Object.fromEntries(
    PERMISSION_CATALOG.map(module => [
      module.id,
      Object.fromEntries(module.actions.map(([action]) => [action, false]))
    ])
  );
}

export function legacySpecialistPermissions() {
  return {
    legalizations: {
      view: true, create: true, edit: true, delete: true,
      createInvoices: true, editInvoices: true, deleteInvoices: true,
      attachments: true, download: true, approve: false, reject: false,
      viewAll: false, manageAll: false
    },
    rebates: {
      view: true, managePartners: true, manageGoals: true,
      manageEvaluations: true, applyCredits: true, manageSpecialists: false,
      viewAll: false, manageAll: false
    },
    dataUpdate: { view: false, import: false }
  };
}

/**
 * Conserva permisos de módulos futuros aunque este navegador todavía no tenga
 * su definición en el catálogo. Sólo admite valores booleanos explícitos.
 */
export function normalizePermissionMaps(base = {}, overrides = {}) {
  const result = emptyPermissionMap();
  const merge = (target, source) => {
    if (!source || typeof source !== "object" || Array.isArray(source)) return;
    Object.keys(source).forEach(moduleId => {
      const sourceActions = source[moduleId];
      if (!sourceActions || typeof sourceActions !== "object" || Array.isArray(sourceActions)) return;
      if (!result[moduleId]) result[moduleId] = {};
      Object.keys(sourceActions).forEach(action => {
        if (typeof sourceActions[action] === "boolean") result[moduleId][action] = sourceActions[action];
      });
    });
  };
  merge(result, base);
  merge(result, overrides);

  Object.keys(result).forEach(moduleId => {
    const actions = result[moduleId];
    // Una denegación expresa de view apaga todas las operaciones efectivas
    // del módulo; para volver a habilitarlas se debe heredar o conceder view.
    if (overrides?.[moduleId]?.view === false) {
      Object.keys(actions).forEach(action => { if (action !== "view") actions[action] = false; });
      actions.view = false;
      return;
    }
    if (Object.keys(actions).some(action => action !== "view" && actions[action] === true)) {
      actions.view = true;
    }
    // La excepción también puede retirar la consulta global aunque manageAll
    // siga concediendo operaciones de escritura sobre registros ajenos.
    if (actions.manageAll === true && overrides?.[moduleId]?.viewAll !== false) {
      actions.viewAll = true;
    }
  });
  return result;
}
