# Colaboración P2P en CPObras

Una PC conserva la obra original y coordina las ediciones. Cada invitado abre la
obra desde su propio CPObras. El propietario puede usar la aplicación normalmente
mientras los demás trabajan. Alcanza con que la aplicación esté abierta con la
base correcta y las conexiones activas.

## Compartir una obra en la oficina

1. Actualizá CPObras en todos los equipos. Mantené el archivo SQLite en el disco
   local del propietario y abrilo en una sola instancia. Cada invitado usa su
   propia base. Evitá abrir el mismo archivo desde una carpeta compartida.
2. En **Inicio → Vinculación P2P**, elegí **Solo red local** en todos los equipos.
   Es la opción inicial de las instalaciones nuevas. Las configuraciones anteriores
   conservan el modo Internet hasta que lo cambies.
3. En la PC propietaria, elegí la obra y escribí un nombre que identifique al
   invitado. Marcá qué apartados puede consultar y cuáles puede editar. Para una
   primera prueba alcanzan lectura y edición de **Presupuesto**.
4. Pulsá **Crear invitación** y **Copiar invitación**. Compartí el código en
   privado. La primera PC que lo utiliza queda vinculada a esa invitación.
   Generá un código distinto para cada equipo.
5. En la otra PC, pegá el código en **Invitación del propietario** y pulsá
   **Vincular obra**. Abrí la copia desde esa pantalla o desde **Inicio / Obras**.
   La edición se habilita cuando el propietario confirma la sesión y los permisos.

Crear una invitación o vincular una obra activa las conexiones. Las invitaciones
anteriores conservan el acceso de lectura. Para habilitar la edición en una ya
vinculada, entrá en **Permisos** desde la PC propietaria. Usá **Actualizar estado**
para consultar la actividad reciente de esa instancia. La lista muestra hasta
50 operaciones guardadas mediante el coordinador y se reinicia al cerrar CPObras.

## Trabajar en simultáneo

Si Ana abre una partida, las demás PC ven un candado con su nombre. Pueden
consultar la última versión guardada y editar otras partidas al mismo tiempo.
El propietario también respeta el bloqueo. Guardar, cancelar o cerrar el diálogo
libera la reserva. Un error de validación mantiene la edición abierta para
corregirla. Los cambios se muestran al confirmarse en la PC propietaria.

| Apartado | Trabajo disponible para el invitado | Alcance de la reserva |
| --- | --- | --- |
| Presupuesto | Partidas en elaboración, cantidades, metrados, rubros y orden | La partida y sus metrados. Las altas, cambios de estructura y operaciones en conjunto reservan el presupuesto. |
| Insumos y composiciones | Ajustar componentes e insumos de la obra y utilizar ACU compartidos compatibles | El presupuesto, porque un precio puede recalcular varias partidas. |
| Determinación de precio | Editar la determinación del presupuesto en elaboración | La determinación de ese presupuesto. |
| Planificación | Editar tareas, relaciones y calendario de obra | El plan completo, que se guarda como una unidad. |
| Proyecto | Cambiar el nombre y editar los datos físicos de la ficha | La ficha de la obra. |
| Libro de obra | Editar borradores y confirmar partes | El libro de esa obra. Los observadores reciben solo partes confirmados. |
| Materiales y Acopio | Registrar pedidos, órdenes, recepciones y movimientos de existencias compatibles dentro de la obra | Reserva breve del apartado al registrar un documento nuevo. |
| Subcontrataciones | Registrar subcontratos con las contrapartes disponibles | Reserva breve del apartado al guardar. |
| Finanzas | Registrar previsiones, cuentas por cobrar o pagar y retenciones compatibles | Reserva breve del apartado al guardar. |
| Certificaciones | Abrir, revisar y guardar borradores | Los borradores del presupuesto emitido elegido. |

La edición de insumos requiere editar Presupuesto. Para editar Planificación se
necesita consultar Presupuesto, Insumos y Finanzas. Materiales, Subcontrataciones,
Finanzas y Certificaciones dependen de referencias entre apartados y requieren
lectura de toda la obra. Concedé ese acceso solo si corresponde.

Los catálogos generales, los contactos, los archivos y fotos externos, las
importaciones, la emisión de presupuestos y certificados y los movimientos de
fondos quedan a cargo del propietario. Las operaciones del invitado utilizan
los recursos, depósitos, contrapartes y referencias que ya figuran en la obra.
Los documentos emitidos mantienen sus restricciones habituales.

## Si se corta la conexión

- **Se desconecta un invitado.** Su reserva se renueva cada 5 segundos mientras
  edita y vence a los 30 segundos de la última renovación. Una reserva vencida
  ya no autoriza ningún guardado. Si sigue abierto el diálogo, copiá los datos
  pendientes antes de cerrarlo y volvé a abrir el registro actualizado.
- **Se desconecta el propietario.** Los invitados pueden consultar la última
  copia recibida. Las escrituras quedan suspendidas. Volvé a abrir CPObras
  en la PC propietaria con la misma base y activá las conexiones.
- **Guardado sin confirmar.** La conexión pudo haberse cortado después de
  guardar. Revisá la obra actualizada antes de volver a cargar la operación.
  CPObras evita reenviar automáticamente una escritura incierta.
- **Pausar conexiones** suspende el acceso de red de ese equipo. **Revocar
  acceso** anula una invitación y sus reservas. Las copias que ya recibió el
  invitado permanecen en su poder. **Desvincular** elimina la copia local del
  invitado sin modificar la obra original.

## Conectividad y límites

**Solo red local** usa conexiones directas QUIC cifradas mediante iroh. La
invitación incluye la dirección local y CPObras conserva el puerto UDP del
equipo al reiniciar. Comprobá que ambas PC estén en la misma red y que el
firewall permita CPObras en la red privada. Si cambia la IP del propietario
y el equipo deja de conectarse, generá una invitación nueva. Una dirección
local estable facilita las reconexiones.

**Internet** es opcional. Usa los servicios de descubrimiento y retransmisión
de iroh cuando hacen falta. El retransmisor transporta tráfico cifrado. La
base original permanece en la PC propietaria. Cambiar el modo de red interrumpe
las sesiones activas y puede requerir renovar invitaciones.

Con la obra abierta, CPObras consulta los cambios aproximadamente cada segundo
por una conexión persistente. Conserva los formularios activos y actualiza
la vista cuando puede hacerlo sin descartar cambios. Las copias cerradas se
comprueban en segundo plano cada 30 segundos. **Buscar cambios** fuerza la
comprobación de las copias inactivas.

La primera sincronización recibe una copia de hasta 32 MB filtrada según los
permisos. Las actualizaciones posteriores usan diferencias cuando hay una
revisión de base compatible. Cada solicitud de edición admite hasta 2 MB.
Las identidades y vinculaciones por equipo están en el directorio privado
`p2p`, separado de los respaldos SQLite. Cada invitación identifica un equipo,
de modo que las personas que usan la misma cuenta del sistema operativo
comparten sus permisos.
