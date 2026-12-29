# Control de rebates DICOL

## Regla de negocio

Cada aliado tiene sus **propias metas por periodo anual** (`AAAA-Q1` a `AAAA-Q4`, por ejemplo `2026-Q3`). El selector de año y trimestre permite consultar cualquier vigencia guardada; las metas se administran con **Metas del aliado** y se guardan en la pestaña `Parametros` junto con el identificador del aliado y el periodo completo.

Las metas configurables son:

1. Compra de equipos (unidades).
2. Demostraciones pequeñas (unidades).
3. Demostraciones grandes (unidades).
4. Porcentaje de compra de refacciones sobre el monto de equipos (inicialmente 8 %).
5. Pilotos certificados DJI Academy (certificados).
6. Cartas firmadas (cartas).

Un aliado **no se puede calificar ni generar rebate** mientras no tenga configuradas las seis metas de su periodo. La pantalla mostrará el estado **“Sin metas”** y bloqueará el registro de la evaluación hasta que se guarden las metas; el API aplica la misma validación para impedir que se omita desde otra petición.

En la evaluación se registran los resultados reales: equipos comprados, monto de equipos en COP, monto de refacciones en COP, demostraciones, certificados y cartas. El monto de equipos es la base de cálculo para refacciones, no una meta con peso propio. Por ejemplo, con compras de equipos por `$300.200.150`, una meta de refacciones de `8 %` exige `$24.016.012` para obtener 100 % en ese indicador.

Cada ficha presenta el avance como `real/meta`, su porcentaje con dos decimales y una barra de progreso. Los montos se muestran en COP; los demás indicadores se muestran en sus unidades respectivas.

## Cálculo del rebate

El ponderado es **binario**: cada bloque aporta todo su peso únicamente cuando alcanza 100 %. No existe aporte proporcional al rebate.

| Bloque | Regla de cumplimiento | Peso |
| --- | --- | ---: |
| Meta por compra | Equipos reales / meta de equipos | 50 % |
| Demostraciones | Las demostraciones pequeñas **y** grandes deben llegar a 100 % | 20 % |
| Refacciones | Monto de refacciones / (`monto equipos × porcentaje configurado`) | 10 % |
| DJI Academy | Certificados reales / meta | 10 % |
| Cartas | Cartas reales / meta | 10 % |

El total determina la categoría y rebate ganado:

- **A:** 80 % o más → **5 %** de rebate.
- **B:** 60 % o más → **3 %** de rebate.
- **C:** menos de 60 % → **0 %** de rebate.

El API recalcula los porcentajes, el ponderado y el rebate calculado al guardar una evaluación. Por ello Google Sheets conserva el cálculo oficial, incluso si el navegador envía valores incorrectos o desactualizados.

## Bolsa acumulada de rebate

Un rebate ganado se convierte en un **crédito de equipos**, siempre asociado al aliado que lo generó. Por ejemplo, si en `2026-Q3` un aliado alcanza categoría A (5 %) y registra 3 equipos, se acumulan **3 equipos al 5 %**. En `2027-Q1` se pueden aplicar esos tres equipos; el sistema los descuenta de la bolsa y conserva el periodo de origen, el porcentaje y el periodo donde se aplicaron.

- La bolsa se calcula en el servidor al guardar cada evaluación; no depende de un porcentaje enviado por el navegador.
- La bolsa muestra el saldo agrupado por porcentaje: por ejemplo, `3 rebates al 5 %` y `4 rebates al 3 %`. Cada rebate representa un equipo al que se puede aplicar ese porcentaje.
- Al aplicar, el usuario elige cuántos rebates usar de cada porcentaje disponible; dentro de cada porcentaje, el sistema consume primero los créditos más antiguos del mismo aliado y nunca más equipos de los que quedan disponibles.
- Si se corrige una evaluación de origen, no se puede dejar por debajo de los equipos que ya fueron aplicados.
- El saldo se mantiene por aliado y continúa entre años. Un crédito de `2026-Q4` queda disponible para `2027-Q1`; el sistema compara el periodo completo, no sólo el número de trimestre.

La pestaña `RebateCreditos` se crea al ejecutar `setup()`. Es el libro de movimientos: las filas sin `periodo_aplicacion` son saldos de origen y las filas con ese campo son las aplicaciones auditables.

## Modelos de drones comprados

La carga trimestral también crea la pestaña **`ComprasModelos`**. Guarda una fila por compra real con `aliado_id`, `periodo`, `mes`, `modelo`, `cantidad`, hoja de origen y fecha de actualización. No existe un catálogo fijo: la importación lee los encabezados de los bloques mensuales **VENTAS** y conserva únicamente modelos con cantidad mayor que cero. Por tanto, un modelo nuevo como `T55` aparece automáticamente sólo para el aliado y periodo que lo compró.

Antes de permitir aprobar un aliado, la pantalla compara la suma de sus modelos contra `RESUL. VENTAS`. Si no coincide, muestra el detalle del desfase y bloquea la aprobación; el servidor vuelve a validar esa regla. Al recargar un Excel aprobado, se reemplazan exclusivamente las filas de `ComprasModelos` de ese aliado-periodo, sin duplicar ni modificar otros trimestres. En la ficha de Rebates el resumen comercial consolida esos registros por modelo para el año/trimestre seleccionado.

Algunos archivos contienen la tabla mensual más de una vez dentro de la misma hoja. **Origen de datos mensuales** en Actualización permite escoger la **tabla principal** (primera tabla, valor recomendado) o la **última tabla** antes de cargar el archivo. La carga analiza sólo la tabla elegida y detiene el recorrido al encontrar la siguiente, por lo que una copia posterior ya no puede sobrescribir silenciosamente las cantidades por modelo del mismo aliado y trimestre. Si ya se importó un trimestre con la tabla equivocada, vuelva a cargar el Excel con el origen correcto y apruebe el aliado: se reemplaza únicamente ese detalle aliado-período.

> El tablero es de seguimiento; no aprueba pagos. Antes de liquidar, DICOL debe validar facturas, evidencias y condiciones comerciales.

## Instalación de Apps Script

1. En la hoja que será la base, abra **Extensiones → Apps Script** y reemplace el contenido con [`appscript/Code.gs`](../appscript/Code.gs).
2. Ejecute `setup()` una vez. Crea o completa las pestañas **Especialistas**, **Aliados**, **Evaluaciones**, **Politica**, **Parametros**, **ComprasModelos** y **RebateCreditos**. También restaura la política fija A/B/C indicada arriba. Si ya había datos con el formato anterior `Q1`–`Q4`, ejecute una única vez `migrateLegacyPeriods(2026)` sustituyendo `2026` por el año real de esos registros antes de operar la nueva versión.
3. Ejecute una vez `configureFirebaseApiKey('TU_API_KEY_WEB')` en Apps Script. La key web está en `assets/scripts/auth/firebase-config.js`; esta configuración permite validar los ID tokens, pero no entrega permisos administrativos.
4. Cree una única implementación como aplicación web: **Implementar → Nueva implementación → Aplicación web**. Ejecútela como la cuenta de DICOL y permita el acceso HTTP que requiere el sitio; la autorización de datos la realiza la API con el ID token de Firebase. Copie la URL que termina en **`/exec`** en `assets/scripts/config/dicol-config.js`; no use la URL de edición ni `/dev`.
5. Para publicar cambios posteriores, use **Implementar → Administrar implementaciones → [implementación activa] → Editar → Nueva versión → Implementar**. Esto conserva la misma URL `/exec`; no cree otra implementación para cada cambio.
6. Si ve un error 404, compruebe que la implementación activa no fue eliminada y que `dicol-config.js` contiene su URL `/exec`. Publique el sitio estático después de cambiar esa configuración y pruebe el acceso con un administrador y un especialista.

La API acepta `getData`, `saveSpecialist`, `savePartner`, `saveEvaluation`, `saveParameters`, `applyRebateCredits`, `importQuarterlyEvaluations`, `deletePartner` y `deleteSpecialist`. Todas las solicitudes usan `POST` e incluyen un ID token de Firebase. `importQuarterlyEvaluations` exige rol administrador y sólo recibe aliados ya aprobados en la revisión. Los administradores pueden ejecutar todas las acciones y reasignar aliados. Al crear o editar un aliado, el administrador debe elegir el especialista responsable; un especialista ve su propio perfil preasignado y no puede cambiarlo. El servidor impone esa asignación con el `specialistId` firmado de Firebase, por lo que no depende del valor que envíe el navegador. Cada especialista sólo recibe su cartera y tiene permisos completos para crear, editar, archivar, configurar metas, registrar o corregir evaluaciones y aplicar créditos exclusivamente sobre sus aliados asignados; no puede reasignarlos ni gestionar especialistas. Archivar un aliado lo oculta de la cartera activa y conserva su historial comercial. Cada operación de escritura queda registrada en `AuditLog`. No contiene catálogo, precios, kits ni acciones de catálogo.

## Operación

1. Registre especialistas y aliados.
2. Abra la ficha del aliado, escriba cualquier **año de cuatro dígitos** (desde 2000) y el trimestre, y use **Metas del aliado** para definir sus compromisos de ese periodo. El año no queda limitado a los periodos ya creados, por lo que puede planear vigencias futuras.
3. Use **Editar evaluación** para registrar los resultados reales del periodo seleccionado.
4. Revise los indicadores, categoría y rebate ganado. En un periodo posterior —inclusive de otro año— use **Aplicar rebate acumulado**, indique cuántos rebates de 3 % y/o 5 % desea usar y confirme. Puede aplicar sólo una parte de cada saldo; la bolsa descuenta los equipos seleccionados.
5. Como administrador, desde Rebates oprima **Ctrl+R** para abrir **Actualización de datos**. Seleccione el `.xlsx`: el sistema toma el período desde el nombre de cada hoja (por ejemplo, `Q4 2025`, `Q1 2026`, `Q2 2026` o `Q3 2026`), no desde el nombre del archivo. Por cada aliado, revise la tabla con todos los campos que Rebates actualizará: **Equipos comprados, Monto comprado en equipos (FAC. VENTA DRONES), Compra de refacciones, Demos pequeñas, Demos grandes, Personas certificadas DJI Academy, Cartas firmadas y Rebate ganado**, además de los **modelos detectados** y la validación de su suma. Todos los indicadores con meta muestran `cumplido / meta`; en **Equipos comprados** esto equivale exactamente a `RESUL. VENTAS / META VENTAS` de la banda **META VS CUMPLIMIENTO**, no a las ventas mensuales. El `% REBATE` del Excel es sólo una referencia de rebate ganado: Rebates recalcula el ganado y no lo confunde con rebate aplicado. El rebate aplicado se gestiona desde la bolsa acumulada y se conserva al recargar una evaluación. Pulse **Aprobar este aliado** en los registros autorizados y finalmente **Actualizar aliados aprobados**. Los demás aliados no se escriben.

## Carga verificada desde evaluaciones trimestrales

La página administrativa `actualizacion.html` sirve para revisar el archivo **EVALUACIONES TRIMESTRALES 2026** antes de escribirlo en Google Sheets. La carga no es automática: cada aliado muestra sus trimestres y debe marcarse como **Aprobado para actualizar**. Sólo al pulsar **Actualizar aliados aprobados**, el API guarda las seis metas y la evaluación de los periodos visibles de los aliados seleccionados.

La columna **RESUL. VENTAS** se interpreta exclusivamente como cantidad de **equipos**, no como modelos vendidos. La columna **FAC. VENTA DRONES** del Excel se guarda como **Monto comprado en equipos (COP)** (`monto_equipos`), que es la facturación de venta de drones y la base para calcular el indicador de refacciones. Las metas y resultados de demostraciones, certificados, refacciones y cartas se extraen de sus columnas respectivas de **META VS CUMPLIMIENTO**. La meta de refacciones que muestra el Excel se deriva del 8 % de la facturación; por ello el sistema conserva el parámetro de 8 % y guarda el resultado monetario de refacciones.

Si un aliado-periodo está repetido en el Excel, la vista conserva la última fila suministrada. Las variaciones sólo de espacios o signos en el nombre (por ejemplo, `DRONE DEPOT` y `DRONEDEPOT`) se tratan como el mismo aliado. Esto se hace visible antes de aplicar y evita cargar dos veces una misma evaluación. Un aliado existente conserva su responsable; uno que no exista se crea sin responsable para asignarlo posteriormente desde Rebates.

## Rendimiento y consistencia

- Al guardar una evaluación, metas o aliados, el servidor devuelve la cartera consistente en esa misma respuesta. El navegador ya no envía una segunda solicitud completa de lectura después de cada cambio.
- Las seis metas trimestrales se escriben en bloque. Esto reduce de forma importante las llamadas a Google Sheets y evita que el tiempo de guardado crezca innecesariamente por cada meta.
- Google Sheets sigue siendo la fuente oficial y el servidor recalcula el cumplimiento, la categoría y los créditos. No cierre ni recargue la página hasta que aparezca el mensaje **“Cambios sincronizados con Google Sheets”**.


## Permisos operativos por perfil

Además de los roles ADMIN y ESPECIALISTA, el portal acepta cuentas base staff para Gerencia y Administrativo. El perfil se consulta en Firestore; la API de Rebates acepta las operaciones según permissions.rebates y la importación según permissions.dataUpdate.import. El alcance global se separa de la acción: viewAll permite consulta global y manageAll permite gestionar registros de otras carteras; la operación requiere además el permiso correspondiente.

Las cuentas staff se crean con:

    python tools/manage_users.py upsert --email usuario@dicol.com --name "Nombre del usuario" --role staff --password "CONTRASENA-TEMPORAL"

Luego ADMIN crea y asigna el perfil desde **Perfiles y permisos**. El rol staff no concede permisos por defecto. Los cambios de permisos se comprueban en el servidor en cada solicitud a Apps Script.
