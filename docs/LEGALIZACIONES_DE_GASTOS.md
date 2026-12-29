# Legalizaciones de Gastos — Lark Base

## Arquitectura

Este módulo utiliza **Lark Base como almacenamiento de salidas, gastos y soportes**. Firebase Authentication y Firestore se mantienen para validar la identidad, el perfil activo, el rol y el especialista responsable. El módulo ya no debe guardar legalizaciones en Google Sheets ni cargar soportes en GitHub.

La conexión es independiente de Rebates:

- `appsScriptUrl`: conserva la URL del Apps Script original de DICOL. Se utiliza para consultar los aliados disponibles.
- `legalizacionesAppsScriptUrl`: apunta al proyecto independiente **DICOL - API Legalizaciones Lark**.
- `appscript/LegalizacionesDeGastos.gs`: backend que se instala en el proyecto Apps Script de Lark.

No pegues este código en el Apps Script que alimenta Rebates.

## 1. Tablas de Lark Base

Base de DICOL: `CYyWbE2C4aNMXksDY8ZjKOsEpTd`

| Tabla | Table ID |
|---|---|
| LEGALIZACIONES | `tbl6we2N1zCLsu1S` |
| GASTOS | `tblJCI9twQO4dXHp` |

Los nombres de las columnas deben coincidir exactamente con los siguientes. No renombres los campos para que el código los encuentre.

### LEGALIZACIONES

El backend valida que existan:

`ID_Legalizacion`, `Numero_legalizacion`, `Especialista_ID`, `Motivo`, `Fecha`, `Responsable`, `Identificacion`, `Cargo`, `Centro_costo`, `Ruta`, `Tipo`, `Anticipo`, `Destino`, `Estado`, `Observaciones`, `Aliado`, `Aliado_ID`.

- `ID_Legalizacion`: texto, identificador interno único.
- `Numero_legalizacion`: texto; el Apps Script genera el consecutivo.
- `Especialista_ID`: texto; lo establece el backend desde el perfil Firebase.
- `Fecha`: fecha.
- `Anticipo`: número.
- `Estado`: selección única con los valores `Pendiente`, `En proceso`, `Revisado`, `Denegado`, `Aprobado`.

### GASTOS

El backend valida que existan:

`ID_Gasto`, `ID_Legalizacion`, `Fecha_factura`, `CUFE`, `Concepto`, `Descripcion`, `Numero_factura`, `NIT_proveedor`, `Proveedor`, `Medio_pago`, `Subtotal`, `Impto_IVA`, `Impuesto_INC`, `Propina`, `Valor_Rete_Fte`, `Total_calculado`, `Noches_hospedaje`, `Numero_personas`, `Estado_lectura_XML`, `Tipo_impuesto_detectado`, `XML_factura`, `Detalle_impuestos_XML`, `Total_XML`, `Diferencia_XML`, `Factura_PDF_o_imagen`, `Recibo_firmado`, `RUT_proveedor`.

Tipos que debes revisar:

- `Factura_PDF_o_imagen`, `Recibo_firmado` y `RUT_proveedor`: **Adjunto / Attachment**. El backend comprueba que las tres columnas sean de ese tipo.
- `Fecha_factura`: fecha.
- Importes, cantidades, noches y personas: número.
- `Concepto`: selección única con `Alimentación`, `Hospedaje`, `Lavandería`, `Combustible`, `Peajes`, `Otros`, `Parqueadero`.
- `Estado_lectura_XML`: selección única con `Coincide`, `Pendiente`, `Leído`, `Diferencia`, `Error XML`.
- `Tipo_impuesto_detectado`: selección única con `IVA + INC`, `IVA`, `INC`, `Sin impuesto`, `Revisar XML`.

**Campo recomendado adicional:** crea en GASTOS la columna `Requiere_recibo_firmado` tipo casilla de verificación (Checkbox). El frontend la guarda para recordar, después de recargar, qué fotos requieren recibo firmado. Es opcional para el backend; sin ella, esa marca no persistirá al volver a entrar.

## 2. Crear o configurar la aplicación de Lark

En Lark Developer Console crea una aplicación personalizada para la integración de Legalizaciones (o utiliza la aplicación que ya creaste para este módulo).

En **Permissions / Scopes**, busca y habilita este permiso:

- **View, comment, edit and manage Base** — scope técnico `bitable:app`.

Este permiso cubre las operaciones de tablas, registros y adjuntos de Base que utiliza el backend. La API de carga y descarga de medios también admite `bitable:app` como permiso válido; no es necesario abrir permisos generales de Drive, Sheets, contactos ni administración de usuarios para este flujo. <https://open.larksuite.com/document/server-docs/docs/bitable-v1/bitable-overview> <https://open.larksuite.com/document/server-docs/docs/drive-v1/media/upload_all> <https://open.larksuite.com/document/server-docs/docs/drive-v1/media/introduction>

Después:

1. Guarda los cambios de permisos y publica la versión de la aplicación, si Lark te solicita publicar para que los scopes entren en vigor.
2. Instala/autoriza la aplicación en el mismo espacio de trabajo donde está la Base.
3. En la Base de Legalizaciones abre el menú de opciones (`...`), entra a **More / Más** y selecciona **Add document app / Añadir aplicación de documento**.
4. Selecciona la aplicación personalizada y concédele acceso de administración/edición a esa Base. La app debe estar agregada a la Base, además de tener el scope de API.

> El permiso de API y el acceso de la aplicación a la Base son dos comprobaciones diferentes. Tener el scope habilitado no garantiza por sí solo que la aplicación ya pueda acceder a esa Base.

## 3. Propiedades del proyecto Apps Script

Abre el proyecto independiente **DICOL - API Legalizaciones Lark**. Ve a **Configuración del proyecto → Propiedades del script** y crea estas propiedades:

| Propiedad | Valor |
|---|---|
| `LARK_APP_ID` | App ID de la aplicación personalizada en Lark Developer Console |
| `LARK_APP_SECRET` | App Secret de esa misma aplicación |
| `LARK_APP_TOKEN` | `CYyWbE2C4aNMXksDY8ZjKOsEpTd` |
| `LARK_TABLE_LEGALIZACIONES` | `tbl6we2N1zCLsu1S` |
| `LARK_TABLE_GASTOS` | `tblJCI9twQO4dXHp` |
| `FIREBASE_WEB_API_KEY` | `apiKey` del archivo `assets/scripts/auth/firebase-config.js` del repositorio |

Propiedades opcionales:

- `DICOL_MASTER_APPS_SCRIPT_URL`: URL `/exec` del Apps Script principal DICOL, que entrega el directorio oficial de especialistas y aliados. Si no se configura, el backend utiliza la URL principal de DICOL como valor predeterminado.
- `FIREBASE_PROJECT_ID`: `dicol-especialistas` (el código usa este valor por defecto).
- `LARK_API_BASE`: `https://open.larksuite.com` (es el valor por defecto para el espacio Lark configurado).

**No guardes App Secret ni tokens en GitHub, HTML o JavaScript del navegador.** Déjalos únicamente en Script Properties. Si un App Secret anterior se compartió públicamente o en un repositorio, revócalo y genera uno nuevo en Lark.

## 4. Instalar el código en Apps Script

1. Abre el proyecto independiente **DICOL - API Legalizaciones Lark**.
2. Abre el archivo `Code.gs` (o crea un archivo de script).
3. Reemplaza el contenido con el código completo de [`appscript/LegalizacionesDeGastos.gs`](../appscript/LegalizacionesDeGastos.gs).
4. Guarda el proyecto.
5. En el selector de funciones, selecciona `setupLegalizaciones` y pulsa **Ejecutar**.
6. Autoriza los permisos que solicita Google Apps Script para realizar solicitudes HTTP externas.
7. Revisa el registro de ejecución. Si todo está bien debe aparecer: `Conexión y campos verificados.`

La función `setupLegalizaciones` comprueba las propiedades, las dos tablas, los nombres de columnas obligatorios y el tipo Adjunto de las tres columnas de archivos. Si da error, corrige el permiso o el nombre/tipo indicado y vuelve a ejecutarla.

## 5. Implementar como aplicación web

En Apps Script:

1. **Implementar → Nueva implementación → Aplicación web**.
2. Ejecutar como: **Yo** (la cuenta propietaria del proyecto).
3. Quién tiene acceso: **Cualquier usuario** para que la página web pueda llegar al endpoint. La API no confía en una petición anónima: valida el token Firebase y el perfil activo antes de ejecutar cada acción.
4. Implementa y copia la URL que termina en `/exec`.

La URL actual está configurada en `legalizacionesAppsScriptUrl` dentro de `assets/scripts/config/dicol-config.js`. Si conservas la misma implementación, entra a **Implementar → Gestionar implementaciones → Editar → Nueva versión**; así mantienes la URL. Si creas una implementación diferente, actualiza únicamente `legalizacionesAppsScriptUrl`. **No cambies `appsScriptUrl`**, porque es la conexión original para consultar aliados DICOL.

## 6. Firebase y permisos por perfil

El backend valida en cada solicitud el token Firebase y el documento users/{uid} de Firestore. El perfil debe tener active: true. Se reconocen tres roles base:

- admin: acceso total protegido.
- specialist: requiere un identificador en specialistId (también se reconocen specialist_id, especialistaId, especialista_id, Especialista_ID o idEspecialista) y conserva las restricciones por responsable.
- staff: para Gerencia, Administrativo y otras áreas sin ID de especialista. Necesita un accessProfileId activo con permisos en accessProfiles/{profileId}.

El backend carga la matriz permissions.legalizations desde Firestore. El menú y la página solo facilitan la experiencia: Apps Script vuelve a comprobar los permisos de cada operación y el alcance sobre la salida antes de acceder a Lark.

El permiso viewAll permite consultar salidas de todos los responsables; no habilita escrituras sobre salidas ajenas. manageAll habilita la gestión y asignación a otro especialista, pero no sustituye permisos como edit, delete, approve o reject.

Al crear una salida, una cuenta especialista se asigna a sí misma. ADMIN o un perfil con manageAll selecciona el especialista desde el directorio maestro DICOL; Apps Script vuelve a validar que esté activo antes de guardar. El usuario que tenga permiso de aprobación/denegación pero no de edición general puede cambiar únicamente el estado desde la acción Revisar.

## 7. Qué hace este backend

Acciones que reconoce el endpoint y que utiliza el frontend:

- `getVersion`, `testLark`, `listExpenses`
- `saveExpense`, `saveInvoice`
- `uploadSupport`, `downloadSupport`
- `attachReceipt`, `attachRut`
- `deleteInvoice`, `deleteExpense`

Los PDF, fotos y documentos se suben a Lark como archivos adjuntos de la Base. El XML leído se conserva en el campo de texto `XML_factura`. El consecutivo `Numero_legalizacion` se asigna desde Apps Script bajo bloqueo para evitar duplicados por guardados simultáneos.

Eliminar una salida elimina sus registros de LEGALIZACIONES y los gastos asociados de GASTOS. La eliminación del registro quita sus referencias a los adjuntos en la Base; no debe interpretarse como garantía de purga física inmediata de todos los objetos del almacenamiento de Lark.

## 8. Prueba recomendada

Después de publicar:

1. Entra a DICOL Especialistas y abre Legalización de Gastos.
2. Comprueba que carguen los aliados desde el listado DICOL.
3. Crea una salida de prueba y confirma que aparece en la tabla LEGALIZACIONES.
4. Agrega una factura PDF y luego una foto de prueba. Confirma que se crean filas en GASTOS y que los soportes aparecen como adjuntos de Lark.
5. Cierra y vuelve a abrir la página. Comprueba que la salida, las facturas y los adjuntos siguen visibles.
6. Descarga el Excel y el PDF de facturas.
7. Prueba con una cuenta especialista y confirma que no pueda ver las salidas de otro especialista.

No hagas las primeras pruebas con soportes reales contables ni con salidas que debas conservar. Valida primero con registros de prueba.

## 9. Diagnóstico rápido

- **Acción no permitida:** asegúrate de haber publicado la nueva versión de Apps Script; el código nuevo contiene todos los nombres de acción enumerados en la sección 7.
- **Lark API rechazó una solicitud / 99991663 o permiso denegado:** revisa el scope de Base, que la aplicación esté publicada/instalada y que haya sido agregada a la Base con acceso de administración.
- **No se pudo obtener tenant_access_token:** revisa App ID, App Secret, instalación de la app y estado de publicación.
- **Falta una columna:** conserva los nombres exactos de los campos descritos arriba.
- **La columna debe tener tipo Adjunto:** cambia el tipo de las tres columnas de soportes; no las conviertas en texto.
- **Perfil Firebase no autorizado:** revisa `active`, `role` y `specialistId` en `users/{uid}`.
- **No cargan los aliados:** revisa por separado el Apps Script original de DICOL configurado en `appsScriptUrl`; esa consulta no se migra a Lark.

