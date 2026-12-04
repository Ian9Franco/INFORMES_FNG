# Sincronización v1 implementada

## Probar en producción

1. Recargar la web en PC y móvil para usar la nueva versión.
2. Ingresar con el **mismo correo** en ambos dispositivos. Se admite magic link o contraseña de Supabase.
3. Si el dispositivo tiene registros locales anteriores, usar **Unir registros de este dispositivo**. La unión añade revisiones faltantes sin reemplazar las existentes, pero sólo para clientes ya administrados en la DB; no hay importación automática del catálogo.
4. Guardar una revisión y esperar **DB activa** en la cabecera. El menú de cuenta explica el estado y permite actualizar manualmente. El otro dispositivo recibe el cambio. Al volver a primer plano recupera el período visible.
5. En Informes seleccionar **Histórico mensual** y el mes. La planilla mensual muestra revisiones/acciones/última fecha por cliente; el detalle conserva notas y acciones.

Las URL y la clave **publicable** del proyecto están en `.env.production`. No son credenciales de usuario ni service_role; toda operación requiere Auth y RLS. Se incluyen para que el push active la nube sin depender de variables ausentes en Vercel. Desarrollo continúa en modo local salvo que se configure `.env.local`.

Para magic links, configurar en Supabase Auth → URL Configuration el Site URL de producción y las redirecciones permitidas. Si el correo dirige a una URL incorrecta, la pantalla ofrece pegar el enlace original para verificar su token de un solo uso directamente, sin guardarlo. También admite contraseña para cuentas que ya la tienen.

## Modelo real

Se eligió un esquema compacto: `fng_records` guarda **una fila por entidad**, no un snapshot completo. `kind` distingue `client`, `action`, `review`, `task`, `closure`, `settings`, `event` y el tipo reservado `subscription`. Cada fila tiene propietario, ID histórico de texto, payload JSON de esa entidad, versión, tombstone, fecha indexada y timestamp del servidor. Las definiciones personalizadas (`action`) forman parte de metadata y usan la misma cola y canal Realtime, sin nuevas tablas ni polling.

`fng_ad_accounts` vincula `(user_id, platform, external_id)` a un único cliente. La base valida cuentas, revisiones y acciones; conserva semanas cerradas y rechaza eliminar clientes con historial. `fng_apply_changes` realiza lotes atómicos y verifica `expectedVersion`. Las filas eliminadas usan tombstones para que todos los dispositivos reciban la eliminación.

Las migraciones antiguas `workspaces` se conservan como respaldo. Los snapshots existentes se expanden sin cambiar IDs. La nueva app deja de escribir snapshots; sus cambios pasan por registros individuales.

## Consumo

El botón **Informes → Sincronizar con DB** espera los envíos en curso, vacía la cola por lotes y recupera metadata/período activo. No genera snapshots, filas duplicadas ni archivos PDF/PNG en la DB. Si no hubo cambios, no escribe nada; una falla o conflicto no muestra confirmación falsa. Los borradores sin guardar siguen siendo locales: confirmar una revisión es una acción explícita.

Clientes y revisiones son independientes por plataforma: `archivedPlatforms` sólo cambia visibilidad; la unicidad de revisiones es propietario/cliente/fecha/plataforma. El informe junta al cliente y filtra las plataformas archivadas. La migración conserva los registros históricos sin backfill masivo.

- Lectura inicial: clientes, tareas, cierres, settings y período actual.
- Histórico: sólo el rango de fechas solicitado, paginado en lotes de 500; períodos visitados se reutilizan en memoria.
- Escritura: sólo registros modificados, agrupados tras 350 ms, máximo 150 por lote.
- Realtime: un canal por usuario, desconectado cuando la página está oculta. Al regresar se recuperan metadata y período activo, sin polling por segundo.
- Cola local por usuario; espera creciente hasta 60 s frente a fallas de conexión. Los conflictos reales y errores de validación no se reintentan ciegamente.
- Caché offline limitada al período visible. Exportar respaldo es una lectura completa explícita; los PNG/PDF no se suben a Supabase.

La metadata de tareas resueltas/cierres todavía se carga completa. Para volúmenes mayores se puede paginar/archivar esos históricos. No se implementó retención destructiva de sesiones ni revisiones.

### Revisar cambios sin avisos repetidos

Los conflictos se consultan desde **Mi cuenta → Revisar cambios (cantidad)**. No desplazan toda la libreta con un aviso por registro. Cada revisión identifica cliente, servicio y fecha; la decisión se aplica sólo a ese registro. **Descargar copia local** preserva los pendientes en JSON, pero no elige una versión ni borra automáticamente la cola.

Dos dispositivos pueden crear una revisión del mismo cliente/fecha/servicio con UUID distintos. Al conservar la copia local se usa el ID y la versión actuales del registro canónico de la nube, con CAS; no se vuelve a insertar el UUID que colisionaba. Meta Ads, Google Ads y orgánico siguen separados. Las eliminaciones lógicas que forman parte de una sustitución atómica no se confunden con otra revisión.

`P0001`, errores de constraints y permisos no prueban que haya una edición concurrente. Se muestran como cambios no aceptados por la DB, conservados localmente y detenidos hasta una edición, decisión o reintento explícito. Una respuesta tardía o un eco ya confirmado no vuelve a crear un conflicto que el usuario resolvió. La recuperación de colisiones consulta sólo los IDs y clientes/fechas involucrados, con paginación; no descarga todos los meses ni añade polling.

Pruebas adicionales: `tests/sync.test.mjs` y `scripts/verify-sync-resolution.mjs` (móvil oscuro y escritorio claro, Auth/REST/Realtime simulados; no escribe en Supabase real).

## Companion

### Catálogo privado y alcance de navegación

Los clientes y cuentas se sincronizan desde Supabase; no hay seed ni IDs reales en el bundle. Ver [administración](ADMINISTRAR_CLIENTES.md). Desde Informes podés añadir clientes por área y archivar/reactivar por servicio; los contextos confirmados y los borrados siguen siendo administración avanzada en la DB. Los respaldos no añaden ni eliminan clientes.

Companion obtiene su catálogo mediante `fng_companion_catalog()`, con Auth/RLS, caché privada por usuario de una hora y renovación manual. No consulta por navegación ni conserva la caché al desconectar. Google se vincula por su Customer ID real o un par de contexto confirmado en DB; Meta por `act` o una página/perfil confirmado. Los IDs de usuario, negocio, campaña y redirección se descartan. Sólo se admiten rutas Ads y calendario/compositor explícitos de Meta, nunca navegación general.

Las pruebas usan identificadores ficticios. El historial Git anterior queda pendiente de saneamiento y no fue reescrito.

Actualizar la extensión desde el repositorio Companion: `npm install`, `npm run build`, recargar `dist` en Chrome. En su panel ingresar correo y contraseña de la misma cuenta. Si la web usa magic link, **Contraseña de mi cuenta** en la barra superior o **Clientes → Conectar Companion** permiten elegir y confirmar una contraseña (mínimo 12 caracteres). No se genera una contraseña automática ni se envía por correo.

El login prioriza correo y contraseña, sin envío de emails. **Olvidé mi contraseña** solicita un enlace de recuperación y al validarlo abre el formulario de contraseña. El primer acceso por email y la recuperación sí consumen el cupo de correos; el formulario bloquea envíos duplicados y explica los errores 429 sin reintentos automáticos. No se desactiva la confirmación del correo ni se usa acceso administrativo para eludirla.

Si no hay sesión válida ni contraseña previa, se necesita un enlace vigente sin usar o esperar el restablecimiento del límite. Para producción, configurar SMTP propio y ajustar los límites permitidos en Supabase; no intentar resolver el cupo cambiando IP o creando cuentas nuevas. Confirmar también **Site URL** y **Redirect URLs** con `https://informesfng.vercel.app/`.

Sólo se sincroniza tras ese login explícito. Supabase guarda la sesión de la extensión en `chrome.storage.local`; no se copia el token de la PWA ni se usa service_role. Las sesiones se vinculan a un usuario para evitar reenviar el historial a otro login.

`fng_ingest_activity(events)` requiere sesión autenticada, valida tiempos/cantidades, resuelve el ID externo al cliente del usuario y deduplica por `(user_id, kind=event, id)`. La extensión envía como máximo 50 sesiones por lote y reintenta con espera creciente. No sube URLs ni cookies.

La bandeja **Actividad de tu PC** muestra esas sesiones. Su duración es aproximada y las señales de navegación no representan acciones de campaña. Guardar una revisión explícita es lo que completa el seguimiento. Actualmente la revisión sigue siendo por cliente/fecha; la futura programación por cuenta/plataforma requiere un modelo adicional.

## Notificaciones

`public/sw.js` recibe `push` y abre una URL del mismo origen al tocar una notificación. No cachea páginas autenticadas ni respuestas de usuario. **No hay todavía permisos solicitados, suscripciones Web Push, claves VAPID, envío ni motor de recordatorios.** La sincronización y la bandeja ya proporcionan los datos compartidos para esa siguiente fase.

## Verificación y límites de evidencia

- 23 pruebas automatizadas: contratos, historias con días destino, IDs, cola, concurrencia, borradores/siguiente/deshacer, validación de contraseña/enlaces y migraciones/RPC en PostgreSQL aislado (PGlite).
- `scripts/verify-auth.mjs`: navegador móvil con Auth simulado verifica ingreso sin correos, error de cupo y bloqueo de reenvíos, contraseña confirmada sin guardarla en localStorage y retorno de recuperación. No envía emails ni cambia cuentas reales.
- Dos navegadores con Auth/REST/Realtime simulados: una revisión se refleja en móvil, no hay eco de escrituras, se conserva el borrador frente a edición remota y se reenvía al reconectar; histórico mensual filtrado.
- Registro rápido: confirmación/deshacer entre dispositivos, borrador sin escrituras remotas tras recarga, chips estables, favoritas, guardar fijo en móvil/modal, siguiente y atajo de teclado. Ver [guía de uso](REGISTRO_RAPIDO.md).
- Supabase real: migraciones aplicadas, RLS habilitado, publicación Realtime y permisos que impiden escrituras/ingesta anónimas comprobados. La migración de historias conserva `SECURITY INVOKER` y la función no es ejecutable por `anon`. El advisor del 15/10 advierte **Leaked Password Protection Disabled** en Auth: [detalle y configuración](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection). No se cambió esa configuración ni se desactivó protección alguna en esta tarea.
- Las pruebas iniciales de CAS/RLS en transacciones revertidas pasaron. La revisión automática rechazó posteriormente crear cuentas Auth para pruebas adicionales; no se crearon cuentas ni se verificó el login real de una identidad humana.
- La prueba final con correo real y entre dispositivos físicos corresponde a la cuenta del usuario en producción.

El conector Vercel rechazó el acceso a variables del team y la CLI no tenía credenciales; se proporcionó configuración publicable en el archivo de producción. La revisión automática también rechazó el modelo alternativo de token anónimo de Companion; ese modelo se descartó por completo.
