# Arquitectura de roles, permisos y Firebase

## Objetivo

El portal separa la identidad de la cuenta, el rol operativo reutilizable y las excepciones individuales. ADMIN administra roles y asignaciones; los servicios del servidor vuelven a calcular los permisos en cada solicitud autenticada.

## Modelo de autorización

### 1. Rol base de Firebase

Se guarda en `users/{uid}.role` y define la categoría de la cuenta:

| Rol base | Uso | Restricción |
| --- | --- | --- |
| `admin` | Administración del sistema. | Protegido; acceso total. No se puede limitar desde la pantalla. |
| `specialist` | Especialista vinculado al directorio DICOL. | Requiere un `specialistId` válido; conserva el comportamiento predeterminado histórico si no tiene rol operativo personalizado. |
| `staff` | Gerencia, Administrativo, Finanzas, Coordinación y otras áreas. | Necesita que ADMIN le asigne un rol operativo activo. No requiere `specialistId`. |

El rol base no es la plantilla de operaciones. Una cuenta `specialist` puede tener un rol operativo personalizado; si no lo tiene, sigue usando el rol predeterminado de Especialista.

### 2. Rol operativo reutilizable

Los roles operativos se guardan en Firestore en la colección existente `accessProfiles/{roleId}`. Se conserva ese nombre para no romper los perfiles que ya estaban asignados; funcionalmente, cada documento es ahora una plantilla de rol. En `users/{uid}`, el vínculo canónico nuevo es `accessRoleId` / `accessRoleName`; el portal también escribe los alias antiguos `accessProfileId` / `accessProfileName` para mantener compatibles los despliegues y usuarios previos.

Estructura orientativa:

```js
{
  type: "operational-role",
  schemaVersion: 2,
  name: "Finanzas",
  description: "Consulta y revisión de legalizaciones",
  active: true,
  permissions: {
    legalizations: {
      view: true,
      approve: true,
      reject: true,
      viewAll: true
    }
  },
  windows: {
    home: true,
    legalizations: true,
    rebates: false,
    dataUpdate: false
  },
  createdBy: "uid-admin",
  updatedBy: "uid-admin"
}
```

Los permisos siguen la forma `permissions[moduleId][actionId] = true|false`. Los módulos actuales son:

- `legalizations`: Legalización de gastos.
- `rebates`: Gestión de rebates.
- `dataUpdate`: Actualización de datos.

La pantalla de ADMIN permite crear, editar y eliminar roles. Un rol asignado a usuarios no se puede eliminar; sí se puede editar y los cambios aplican a todas las cuentas que lo tengan asignado.

### 3. Excepciones individuales

Se guardan directamente en el documento del usuario, en `users/{uid}.permissionOverrides`.

```js
{
  permissionOverrides: {
    legalizations: {
      create: true,
      approve: false
    },
    rebates: {
      viewAll: true
    }
  }
}
```

Interpretación:

| Valor | Resultado |
| --- | --- |
| La acción no existe en excepciones | Hereda el permiso del rol operativo. |
| `true` | Concede esa acción a la persona, aunque el rol no la tenga. |
| `false` | Retira esa acción a la persona, aunque el rol sí la tenga. Si la acción es `view`, bloquea todas las operaciones del módulo. |

La fórmula es **permisos del rol + excepciones individuales = permisos efectivos**. Una acción permitida normalmente implica la vista del módulo. Una excepción individual `view: false` bloquea el módulo completo y todas sus acciones efectivas. Por defecto `manageAll` también activa `viewAll`, pero una excepción explícita `viewAll: false` puede retirar la consulta global sin conceder ni retirar por sí sola el permiso de escritura.

Cambiar el rol operativo reinicia las excepciones anteriores para evitar que un permiso concedido por excepción en el rol anterior se arrastre inadvertidamente al nuevo. Si se vuelve a guardar el mismo rol, las excepciones existentes se conservan y se pueden editar.

ADMIN siempre obtiene acceso completo y no admite excepciones. El usuario ordinario sólo puede editar los campos personales permitidos; no puede cambiar su rol, su plantilla ni sus excepciones.

## Catálogo central de permisos

Archivo: `assets/scripts/auth/permission-catalog.js`.

Este catálogo define los módulos, etiquetas, páginas protegidas y acciones que aparecen en la interfaz de ADMIN. También conserva permisos de módulos futuros que ya estén incluidos en una plantilla o excepción, aunque una versión anterior del navegador no tenga todavía su descripción.

Para agregar una nueva opción o módulo en el futuro:

1. Agregar al `PERMISSION_CATALOG` un ID estable, el título, la página protegida en `pages`, la lista de acciones y los metadatos `navigation` (grupo, etiqueta, descripción, icono y orden).
2. El guard toma la ruta del catálogo y calcula la visibilidad automáticamente. La barra lateral y las tarjetas de Inicio también se generan desde esos metadatos.
3. Agregar un SVG en el objeto `ICONS` de `assets/scripts/auth/app-shell.js` si el nuevo módulo necesita un icono propio.
4. Ocultar o habilitar botones y controles de la nueva interfaz usando `window.dicolCan(moduleId, actionId)` o `session.actionPermissions`.
5. En el backend que ejecuta esa operación, comprobar explícitamente el mismo `moduleId/actionId` antes de leer o escribir datos. No basta con ocultar un botón o confiar en el catálogo del navegador.
6. Publicar el nuevo frontend y el backend correspondiente.

**Importante:** que el catálogo conozca una acción no autoriza por sí mismo una operación. El backend debe exigirla expresamente. Cada Apps Script conserva la validación de las acciones que ejecuta.

## Componentes y responsabilidad

| Archivo | Función | Plataforma |
| --- | --- | --- |
| `assets/scripts/auth/permission-catalog.js` | Catálogo central de módulos y acciones. | Repositorio / hosting |
| `assets/scripts/auth/auth-guard.js` | Lee la cuenta, calcula permisos efectivos y protege rutas. | Repositorio / hosting |
| `assets/scripts/auth/app-shell.js` | Presenta las opciones del menú según los permisos de la sesión. | Repositorio / hosting |
| `perfiles.html` | Pantalla de administración. | Repositorio / hosting |
| `assets/scripts/modules/perfiles.js` | Crea roles, asigna cuentas y guarda excepciones individuales. | Repositorio / hosting |
| `assets/styles/perfiles.css` | Estilos de roles y excepciones. | Repositorio / hosting |
| `firebase/firestore.rules` | Impide que usuarios no ADMIN creen roles o cambien asignaciones/excepciones. | Firebase Console / Firebase CLI |
| `appscript/Code.gs` | Valida la identidad y permisos para Rebates y Actualización. | Apps Script principal conectado a Google Sheets |
| `appscript/LegalizacionesDeGastos.gs` | Valida la identidad y permisos para Legalizaciones en Lark Base. | Apps Script independiente de Legalizaciones |

## Configuración y creación de cuentas

La cuenta se crea primero en Firebase Authentication y su ficha canónica en `users/{uid}`. Para las cuentas de personal se conserva la herramienta local:

```bash
python tools/manage_users.py upsert --email gerente@dicol.com --name "Gerencia DICOL" --role staff --password "CONTRASENA-TEMPORAL"
```

Para un especialista, se utiliza `--role specialist --specialist-id "ID-DEL-DIRECTORIO"`. El identificador debe coincidir exactamente con el directorio maestro DICOL.

Después, ADMIN ingresa al portal:

1. Abre **Roles y permisos**.
2. Crea el rol operativo (por ejemplo, Gerencia, Finanzas o Administrativo) y marca módulos y acciones.
3. Selecciona la cuenta de Firebase y asigna el rol.
4. En **Excepciones individuales**, deja las acciones en «Heredar», o marca «Permitir excepción» / «Denegar excepción» para esa persona.
5. Guarda. El usuario debe cerrar sesión e ingresar nuevamente para refrescar la interfaz.

El rol `staff` no recibe permisos automáticamente. Sin rol operativo activo, no puede abrir los módulos protegidos.

## Validación del lado del servidor

- El navegador lee `users/{uid}`, luego el rol en `accessProfiles/{roleId}` y combina `permissionOverrides`.
- Apps Script valida el ID token con Firebase Authentication y lee el documento de usuario y el rol operativo desde Firestore en cada solicitud.
- Rebates y Actualización validan las acciones en `appscript/Code.gs`.
- Legalizaciones valida las acciones en `appscript/LegalizacionesDeGastos.gs`; el almacenamiento sigue siendo Lark Base y no Google Sheets.
- `viewAll` permite consulta global, pero no concede escritura global.
- `manageAll` amplía el alcance de gestión; aun así se requiere la acción concreta, por ejemplo `edit`, `delete` o `managePartners`.

Ocultar un botón no es una medida de seguridad. Cada operación sensible debe tener su comprobación equivalente en el servidor.

## Firestore Rules y publicación

El archivo de reglas del repositorio es `firebase/firestore.rules`. Permite:

- Que una cuenta activa lea su propia ficha.
- Que ADMIN lea el directorio de usuarios.
- Que sólo ADMIN liste, cree, edite o elimine roles operativos.
- Que un usuario activo sólo pueda leer la plantilla operativa que tiene asignada; ADMIN puede consultar todas.
- Que sólo ADMIN asigne roles y excepciones.
- Que el usuario actualice únicamente `displayName`, `country` y `updatedAt` en su propia ficha.
- Que las cuentas con rol de ADMIN tengan `role: "admin"` (o una de las variantes reconocidas) y `active: true` en `users/{uid}`; la fuente canónica de autorización es Firestore, no el custom claim antiguo.

Desde la raíz del repositorio, después de revisar que las otras funciones del proyecto no requieran colecciones adicionales:

```bash
npx firebase-tools deploy --only firestore:rules --project dicol-especialistas
```

No se agregan nuevas propiedades a los Apps Script para este modelo. Los dos proyectos deben conservar `FIREBASE_WEB_API_KEY`; Legalizaciones mantiene además sus propiedades Lark actuales. `FIREBASE_PROJECT_ID` es opcional si ambos utilizan el proyecto `dicol-especialistas`.

## Orden de publicación

1. **Firebase:** publicar primero `firebase/firestore.rules`.
2. **Hosting estático:** publicar desde `main` todos los cambios de `assets/scripts/auth/`, `assets/scripts/modules/perfiles.js`, `perfiles.html` y `assets/styles/perfiles.css`.
3. **Apps Script principal (Rebates/Actualización):** reemplazar el contenido por `appscript/Code.gs`, guardar y desplegar una nueva versión de la aplicación web.
4. **Apps Script de Legalizaciones:** reemplazar el contenido por `appscript/LegalizacionesDeGastos.gs`, guardar y desplegar una nueva versión.
5. **Prueba de permisos:** usar cuentas separadas para ADMIN, un usuario staff sin rol, un staff con rol, un especialista y un usuario con una excepción individual.

Al actualizar una implementación existente de Apps Script, edita la implementación y selecciona **Nueva versión** para conservar la URL `/exec` que ya utiliza el portal.

## Límites de esta etapa

El repositorio contiene el código y la configuración, pero el push no publica los cambios en Firebase, en los proyectos Apps Script ni en el hosting. Antes de usarlo en producción hay que completar esos despliegues y probar accesos reales. La validación estática de sintaxis no reemplaza una prueba con Firebase Authentication, Firestore, Google Sheets y Lark Base conectados.
