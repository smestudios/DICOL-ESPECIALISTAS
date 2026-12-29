# Acceso, perfiles y Firestore

## Diseño

Firebase Authentication identifica a la persona. El perfil canónico se guarda en Firestore como `users/{uid}` y contiene `displayName`, `email`, `role`, `specialistId` y `active`.

El rol base también se duplica como custom claim de Firebase Authentication. Firestore conserva el perfil canónico y, cuando existe, el documento accessProfiles con los permisos de las ventanas y operaciones. Para un especialista, specialistId debe coincidir exactamente con la columna id de la pestaña **Especialistas** en Google Sheets. Apps Script valida el token Firebase y lee los permisos desde Firestore en cada solicitud; nunca confía en permisos enviados por el navegador.

| Rol base | Firestore | Alcance |
| --- | --- | --- |
| admin | Puede leer y administrar todos los perfiles. | Acceso total protegido. |
| specialist | Conserva specialistId y puede leer sólo su perfil. | Perfil legado de especialista; el backend limita los datos a su cartera, salvo permisos personalizados explícitos. |
| staff | No necesita specialistId. | Cuenta base para Gerencia, Administrativo, Finanzas y otras áreas; necesita un accessProfileId activo para entrar a módulos. |

> La `apiKey` web de Firebase sirve para identificar el proyecto en el navegador; no otorga privilegios de administrador. Nunca use esa key para crear roles desde el cliente. La cuenta de servicio utilizada por la herramienta local no debe subirse al repositorio.

## Configuración local en Visual Studio Code

1. Abra esta carpeta en VS Code. Para la herramienta local instale Python 3.10 o superior y ejecute `python -m pip install -r requirements-admin.txt` en la terminal integrada.
2. En Firebase Console abra **Project settings → Service accounts**, genere una clave privada y guárdela fuera del repositorio, por ejemplo en `secrets/firebase-service-account.json`.
3. Copie `.env.example` a `.env` y establezca `FIREBASE_SERVICE_ACCOUNT_PATH` con la ruta del archivo descargado. `.env` y `secrets/` ya están ignorados por Git.
4. Despliegue las reglas: `npx firebase-tools deploy --only firestore:rules --project dicol-especialistas`.
5. Cree primero el registro del especialista en la hoja de Google Sheets. Copie su columna `id`: ese valor será el `specialistId` del perfil Firebase.

## Crear perfiles

### Python

Use la cuenta de servicio privada únicamente desde su equipo. Puede indicar la ruta en cada comando o definir la variable de entorno `FIREBASE_SERVICE_ACCOUNT_PATH`.

```bash
# Windows PowerShell
$env:FIREBASE_SERVICE_ACCOUNT_PATH = ".\\secrets\\firebase-service-account.json"

# macOS / Linux
export FIREBASE_SERVICE_ACCOUNT_PATH="./secrets/firebase-service-account.json"
```

Crear o actualizar un administrador:

```bash
python tools/manage_users.py upsert --email admin@dicol.com --name "Nombre Admin" --role admin --password "CambiaEstaClave123!"
```

Crear o actualizar un especialista. Primero cree su usuario responsable en la pestaña **Especialistas** de Google Sheets y copie el valor exacto de la columna `id`; ese valor debe ir exactamente en `--specialist-id`:

```bash
python tools/manage_users.py upsert --email especialista@dicol.com --name "Nombre Especialista" --role specialist --specialist-id "ID-DE-LA-HOJA" --password "CambiaEstaClave123!"
```

Para Mailer Roa, sustituya únicamente el identificador y la contraseña temporal por valores reales:

```bash
python tools/manage_users.py upsert --email "may161820@gmail.com" --name "Mailer Roa" --country "Colombia" --role specialist --specialist-id "ID-DE-MAILER" --password "CONTRASENA-TEMPORAL-SEGURA"
```

Para Andrés Gonzaga, cuando tenga su correo, use el mismo comando sin `--specialist-id`:

```bash
python tools/manage_users.py upsert --email "CORREO-DE-ANDRES" --name "Andres Gonzaga" --country "Colombia" --role admin --password "CONTRASENA-TEMPORAL-SEGURA"
```

Desactivar un usuario:

```bash
python tools/manage_users.py disable --email especialista@dicol.com
```

### Recrear los perfiles iniciales

Si se eliminan los perfiles de Firebase pero se conserva la hoja, **no genere un UUID nuevo** para el especialista. Copie primero el valor de `id` de la fila activa de Mailer Roa en **Especialistas** y úselo para recrear ambos perfiles:

```bash
export FIREBASE_SERVICE_ACCOUNT_PATH="./secrets/firebase-service-account.json"
python tools/bootstrap_users.py --mailer-specialist-id "ID-EXACTO-DE-MAILER-EN-ESPECIALISTAS"
```

El script crea o reactiva a Sebastian Rengifo como `admin` y a Mailer Roa como `specialist`, guarda el mismo identificador en el custom claim y en `users/{uid}.specialistId`, y solicita contraseñas sólo para cuentas nuevas. Si Mailer no tiene una fila activa en **Especialistas**, créela primero y use su `id`; Apps Script rechazará el acceso si el vínculo no existe.

## Apps Script y Google Sheets

1. Pegue la versión actual de `appscript/Code.gs` en el proyecto de Apps Script de la hoja.
2. Ejecute `setup()` y luego ejecute una vez `configureFirebaseApiKey('TU_API_KEY_WEB')`. La API key web ya está definida en `assets/scripts/auth/firebase-config.js`; no use una cuenta de servicio en Apps Script.
3. Cree una implementación nueva de aplicación web, ejecútela como la cuenta de DICOL y configure el acceso según la política de la organización. Copie la URL `/exec` en `assets/scripts/modules/rebates.js` si cambia.
4. Cree los perfiles con la herramienta local. Apps Script validará el ID token en cada llamada y aplicará el rol y el `specialistId` incluidos en los custom claims.

El Apps Script ya no entrega datos por `GET` ni acepta acciones sin sesión Firebase válida. La autorización se aplica en el servidor: ocultar botones en el navegador no es el mecanismo de seguridad.

## Reglas de Firestore

El archivo [`firebase/firestore.rules`](../firebase/firestore.rules) permite a un administrador leer y modificar todos los perfiles. Un especialista sólo puede leer su propio perfil y cambiar `displayName` o `country`; no puede alterar su rol, estado, correo ni `specialistId`. Los aliados, metas, evaluaciones y créditos de rebate se protegen en Apps Script, que filtra la cartera usando el custom claim firmado `specialistId`.


## Perfiles y permisos operativos

El portal separa tres conceptos:

- **Rol base (role):** admin, specialist o staff. admin es el rol de sistema protegido; specialist mantiene el vínculo con el directorio; staff sirve para Gerencia, Administrativo, Finanzas y otras áreas que no necesitan un ID de especialista.
- **Perfil asignado (accessProfileId):** documento en Firestore, colección accessProfiles.
- **Permisos del perfil (permissions):** define qué ventanas y operaciones se pueden utilizar.

ADMIN conserva acceso total y no se puede limitar desde la pantalla. Los perfiles personalizados se editan en **Perfiles y permisos**, desde el menú lateral.

### Matriz de permisos

**Legalización de gastos**

| Permiso | Alcance |
|---|---|
| view | Abrir el módulo y consultar las salidas autorizadas. |
| create / edit / delete | Crear, editar o eliminar salidas. |
| createInvoices / editInvoices / deleteInvoices | Registrar, modificar o eliminar facturas. |
| attachments | Adjuntar factura, recibo firmado y RUT. |
| download | Descargar Excel, PDF y visualizar/descargar soportes. |
| approve / reject | Cambiar el estado a Revisado/Aprobado o Denegado. |
| viewAll | Consultar salidas de todos los responsables. |
| manageAll | Operar sobre salidas de otros responsables y asignar especialista. |

Una persona con approve o reject, pero sin edit, puede cambiar únicamente el estado desde el control **Revisar**. No recibe permiso para cambiar los demás datos.

**Gestión de rebates**

| Permiso | Alcance |
|---|---|
| view | Abrir el módulo. |
| managePartners | Crear, editar y archivar aliados de la cartera autorizada. |
| manageGoals | Configurar metas por periodo. |
| manageEvaluations | Registrar o editar evaluaciones. |
| applyCredits | Aplicar créditos de rebate. |
| manageSpecialists | Crear y administrar especialistas. |
| viewAll | Consultar la cartera completa. |
| manageAll | Gestionar aliados de cualquier responsable y reasignar la cartera. |

**Actualización de datos**

| Permiso | Alcance |
|---|---|
| view | Abrir la ventana de actualización. |
| import | Ejecutar la importación y actualización trimestral. |

viewAll amplía la lectura, no concede por sí solo permisos de escritura sobre registros ajenos. manageAll amplía el ámbito, pero se sigue exigiendo el permiso de operación correspondiente.

### Crear cuentas para Gerencia o Administrativo

Las cuentas nuevas se crean con la herramienta local, usando una cuenta de servicio privada de Firebase:

    python tools/manage_users.py upsert --email gerente@dicol.com --name "Gerencia DICOL" --role staff --password "CONTRASENA-TEMPORAL"

Para Administrativo, sustituya el correo, nombre y contraseña. Después:

1. Inicie sesión una vez para comprobar que Firebase creó la cuenta y el documento users/{uid}.
2. Ingrese como ADMIN a **Perfiles y permisos**.
3. Cree el perfil de área, marque sus ventanas y operaciones y guárdelo.
4. Seleccione la cuenta existente y asígnele el perfil.
5. Pida al usuario cerrar sesión e ingresar de nuevo.

El valor staff no es un perfil con permisos amplios: sin un perfil personalizado asignado no tendrá acceso a los módulos. No se requiere specialistId para cuentas de áreas administrativas; si una operación debe asignar registros a otros responsables, marque además manageAll en el módulo.

Las cuentas specialist siguen requiriendo --specialist-id, el mismo ID que existe en el directorio oficial DICOL. El perfil predeterminado de Especialista conserva su comportamiento legado; no se debe asignar a una cuenta staff.

### Validación en servidor

La interfaz oculta ventanas y botones, pero la autorización real también se valida en Apps Script:

- appscript/Code.gs lee el perfil y los permisos actuales de Firestore en cada solicitud de Rebates y Actualización.
- appscript/LegalizacionesDeGastos.gs lee el mismo documento para autorizar operaciones y aplicar el alcance por responsable en Lark Base.
- assets/scripts/auth/auth-guard.js protege rutas y entrega el contexto de permisos a la interfaz.
- La lectura de perfiles se basa en users/{uid} y accessProfiles/{profileId}. Las reglas Firestore mantienen la escritura de perfiles y asignaciones reservada a ADMIN.

Los cambios de perfil se reflejan en los servicios de servidor en la siguiente solicitud. Para refrescar inmediatamente el menú y la interfaz, el usuario debe cerrar e iniciar sesión nuevamente.

### Reglas y despliegue

El archivo firebase/firestore.rules contempla la colección accessProfiles y reserva su escritura a ADMIN. Antes de publicar reglas, revisa las colecciones de Firestore que utilice cualquier otro módulo del proyecto. Si las reglas actuales corresponden a este archivo, despliega con:

    npx firebase-tools deploy --only firestore:rules --project dicol-especialistas

Los cambios de los dos Apps Script deben publicarse como nueva versión en cada implementación web activa. La actualización del repositorio no modifica por sí sola las implementaciones de Apps Script ni el hosting estático.
