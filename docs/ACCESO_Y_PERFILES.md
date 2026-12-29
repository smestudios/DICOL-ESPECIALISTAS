# Acceso, perfiles y Firestore

## Diseño

Firebase Authentication identifica a la persona. El perfil canónico se guarda en Firestore como `users/{uid}` y contiene `displayName`, `email`, `role`, `specialistId` y `active`.

El rol se duplica como un **custom claim** de Firebase Authentication. Para un especialista, el claim `specialistId` debe coincidir exactamente con la columna `id` de la pestaña **Especialistas** en Google Sheets. Apps Script valida ese vínculo activo en cada solicitud y con él decide qué puede consultar o editar; nunca confía en un especialista enviado por el navegador.

| Rol | Firestore | Rebates / Google Sheets |
| --- | --- | --- |
| `admin` | Puede leer todos los perfiles. | Administra especialistas, aliados, metas y evaluaciones. |
| `specialist` | Puede leer sólo su perfil. | Consulta y gestiona únicamente su cartera: puede crear, modificar y eliminar sus aliados, metas, evaluaciones y créditos de rebate; no puede reasignar aliados ni administrar usuarios. |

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


## Perfiles de acceso por ventanas del portal

El portal ahora mantiene dos conceptos separados:

- **Rol de sistema** (\`role\`): conserva la autorización administrativa de los servicios actuales. ADMIN es un rol protegido.
- **Perfil de acceso** (\`accessProfileId\`): define qué ventanas aparecen disponibles para la persona. Sus documentos se guardan en la colección Firestore \`accessProfiles\`.

El administrador puede entrar a **Perfiles y accesos** desde el menú lateral para crear perfiles como Gerencia, Administrativo, Finanzas o Comercial, habilitar Legalización de gastos y/o Rebates, y asignar el perfil a una cuenta existente de Firebase Authentication que ya tenga su documento en \`users/{uid}\`.

### Reglas de esta primera etapa

1. Inicio se conserva como ventana de entrada para cualquier perfil.
2. Legalización y Rebates se pueden asignar desde la pantalla de perfiles.
3. Actualización de datos y Perfiles y accesos permanecen reservados al rol ADMIN. El servicio de importación de Rebates todavía valida ADMIN directamente.
4. El perfil ADMIN siempre conserva todas las ventanas y no puede ser limitado desde la interfaz.
5. El cambio de perfil se aplica al iniciar sesión de nuevo.
6. Esta pantalla asigna perfiles a cuentas existentes; no crea credenciales nuevas de Firebase Authentication. Las cuentas nuevas continúan creándose con la herramienta administrativa segura \`tools/manage_users.py\`.

### Reglas de Firestore

El proyecto referencia \`firebase/firestore.rules\` desde \`firebase.json\`. Para habilitar la pantalla, despliega las reglas con:

\`\`\`bash
npx firebase-tools deploy --only firestore:rules --project dicol-especialistas
\`\`\`

Las reglas permiten que cada persona lea su propio perfil, que ADMIN consulte los usuarios y que sólo ADMIN cree/edite/elimine documentos de \`accessProfiles\` o asigne el perfil a otros usuarios. No despliegues reglas distintas sin revisar las colecciones que utilice tu proyecto Firebase.

**Alcance de seguridad:** el menú y la protección de rutas aplican las ventanas del perfil. Las acciones de negocio siguen usando las comprobaciones actuales del servidor (ADMIN/ESPECIALISTA); para que Gerencia o Administrativo tengan permisos operativos propios —por ejemplo, aprobar, editar o consultar todas las legalizaciones— debe ampliarse también la autorización de cada Apps Script. Ocultar una ventana no reemplaza esa validación del servidor.
