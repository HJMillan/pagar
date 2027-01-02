/**
 * User manual and frequent questions. Update it together with any change to a screen,
 * a button's name or a rule: it has to describe what the app really does.
 * `**text**` marks the name of something on screen.
 */
export type HelpImageId = "usd-expense" | "installments" | "statement";

export type HelpBlock =
  | { kind: "text"; text: string }
  | { kind: "steps"; items: readonly string[] }
  | { kind: "list"; items: readonly string[] }
  | { kind: "image"; image: HelpImageId; alt: string; caption: string };

export interface HelpTopic {
  /** Also its link: `/help#id`. Keep it once published. */
  id: string;
  title: string;
  /** Other words people may search for. */
  keywords?: string;
  blocks: readonly HelpBlock[];
}

export interface HelpSection {
  id: string;
  title: string;
  summary: string;
  topics: readonly HelpTopic[];
}

const text = (value: string): HelpBlock => ({ kind: "text", text: value });
const steps = (...items: string[]): HelpBlock => ({ kind: "steps", items });
const list = (...items: string[]): HelpBlock => ({ kind: "list", items });

export const HELP_SECTIONS: readonly HelpSection[] = [
  {
    id: "empezar",
    title: "Primeros pasos",
    summary: "Qué conviene configurar antes de cargar el primer gasto.",
    topics: [
      {
        id: "configurar-cuenta",
        title: "Dejar lista la cuenta",
        blocks: [
          steps(
            "Entrá a **Ajustes → Reglas fiscales** y revisá que el porcentaje de Ingresos Brutos sea el de tu provincia.",
            "En **Ajustes → Categorías**, agregá las que te falten.",
            "Si usás tarjeta de crédito, cargala en **Tarjetas** antes que los gastos.",
            "Cargá tu sueldo en **Ingresos** para ver cuánto te queda este mes.",
          ),
        ],
      },
      {
        id: "moverse",
        title: "Moverse por la app",
        blocks: [
          text(
            "En la computadora, el menú está a la izquierda y se puede achicar. En el celular, los accesos más usados están abajo y el resto se abre con el botón de menú, arriba a la derecha.",
          ),
          text(
            "El sol o la luna cambia entre tema claro y oscuro. En el celular podés deslizar una fila hacia un costado para ver sus acciones.",
          ),
        ],
      },
      {
        id: "instalar",
        title: "Instalar la app en el celular o la computadora",
        blocks: [
          list(
            "**Android o computadora con Chrome o Edge:** tocá **Instalar app** en el menú. Si no aparece, buscá la opción de instalar en el menú del navegador.",
            "**iPhone o iPad:** abrí la página en Safari, tocá **Compartir** y elegí **Agregar a inicio**.",
          ),
          text("Necesita internet: sin conexión solo ves lo que ya estaba en pantalla."),
        ],
      },
    ],
  },
  {
    id: "gastos",
    title: "Gastos",
    summary: "Cargar, encontrar, corregir, repetir e importar.",
    topics: [
      {
        id: "cargar-gasto",
        title: "Cargar un gasto",
        blocks: [
          steps(
            "Tocá **Nuevo gasto** (en el celular, **Nuevo**).",
            "Escribí el monto y el concepto.",
            "Elegí la categoría y el medio de pago. Si pagaste con tarjeta de crédito, también la tarjeta: abajo te dice en qué resumen entra.",
            "Mirá el total en **Así queda tu gasto** y tocá **Guardar gasto**.",
          ),
          text(
            "Si ya cargaste antes el mismo concepto, la app propone la categoría y el medio de pago de la última vez. Podés cambiarlos.",
          ),
          text(
            "La fecha es la de hoy. Para cambiarla, o para cargar dólares, etiquetas o notas, abrí **Más opciones**.",
          ),
        ],
      },
      {
        id: "escribir-montos",
        title: "Cómo escribir los montos",
        blocks: [
          list(
            "Con coma para los centavos: 1234,56 o 1.234,56.",
            "Sin separador de miles también vale: 15000.",
            "Un número como 1.234 no se acepta, porque puede ser mil doscientos treinta y cuatro o uno con veintitrés. Escribí 1234 o 1.234,00.",
          ),
        ],
      },
      {
        id: "buscar-gastos",
        title: "Buscar y filtrar",
        blocks: [
          text(
            "La lista abre en el mes actual. Podés cambiar de mes, elegir un rango de fechas y buscar por concepto. Con **Filtros** aparecen etiqueta, tarjeta, estado, tipo y los datos en dólares.",
          ),
          text(
            "Si un gasto no aparece, suele estar en otro mes: tocá **Buscar en todas las fechas** o **Limpiar filtros**.",
          ),
        ],
      },
      {
        id: "editar-gasto",
        title: "Editar, repetir o eliminar",
        keywords: "borrar modificar corregir duplicar copiar",
        blocks: [
          list(
            "**Repetir** abre una copia con la fecha de hoy, para revisarla antes de guardar.",
            "**Editar** cambia cualquier dato, salvo en las cuotas y en los gastos de un resumen pagado.",
            "**Eliminar** quita el gasto en el momento. El aviso ofrece **Deshacer** durante 10 segundos; después no se puede recuperar.",
          ),
        ],
      },
      {
        id: "plantillas",
        title: "Plantillas para gastos frecuentes",
        blocks: [
          text(
            "En **Más acciones → Plantillas** guardás un gasto tipo. Al usarla, el formulario se abre completo y solo ajustás lo que cambió. Una plantilla nunca carga un gasto sola: para eso están los recurrentes, en **Vencimientos**.",
          ),
        ],
      },
      {
        id: "reintegros",
        title: "Cargar un reintegro o una devolución",
        keywords: "descuento promoción cashback",
        blocks: [
          steps(
            "Tocá **Nuevo gasto** y abrí **Más opciones**.",
            "En **Tipo de movimiento**, elegí **Reintegro**.",
            "Si querés, vinculalo con su **Gasto original**.",
            "Escribí el monto en positivo y guardá.",
          ),
          text(
            "El reintegro se resta de tus totales, del resumen de la tarjeta y de la categoría que elijas.",
          ),
        ],
      },
      {
        id: "importar-csv",
        title: "Importar y exportar en CSV",
        keywords: "planilla subir bajar",
        blocks: [
          text(
            "**Más acciones → Exportar CSV** descarga los gastos que estás viendo, con los filtros puestos. El archivo se abre en Excel o en Google Sheets.",
          ),
          steps(
            "Para importar, entrá a **Más acciones → Importar CSV** y bajá la plantilla.",
            "Completala con un gasto por fila. Las categorías, etiquetas y tarjetas tienen que existir en la app con el mismo nombre.",
            "Guardala como CSV en UTF-8, elegila y tocá **Importar archivo**.",
          ),
          text(
            "Si una fila tiene un error, no se importa ninguna y la app te dice qué corregir. El límite es de 1.000 filas y 2 MB por archivo. Importar dos veces el mismo archivo duplica los gastos.",
          ),
        ],
      },
    ],
  },
  {
    id: "dolares",
    title: "Dólares e impuestos",
    summary: "Cómo se calcula el total en pesos de un gasto en dólares.",
    topics: [
      {
        id: "gasto-en-dolares",
        title: "Cargar un gasto en dólares",
        blocks: [
          steps(
            "En el formulario, abrí **Más opciones** y elegí **Dólares (USD)** en **Moneda**.",
            "En **Origen del gasto USD**, indicá qué compraste y a quién.",
            "En **Liquidación**, elegí si lo pagaste en pesos (**Dólar tarjeta**) o con **Dólares propios**.",
            "Revisá el total y los impuestos en **Así queda tu gasto**. Cada impuesto se puede desmarcar.",
          ),
          {
            kind: "image",
            image: "usd-expense",
            alt: "Formulario de gasto en dólares con la vista previa: cotización, base en pesos, cada impuesto con su casilla y el total.",
            caption: "La vista previa muestra la cotización, cada impuesto y el total en pesos.",
          },
        ],
      },
      {
        id: "origen-dolares",
        title: "Qué origen elegir",
        blocks: [
          list(
            "**USD local (Argentina):** un comercio argentino que cobra en dólares. Sin impuestos.",
            "**Bienes o viajes en el exterior:** compras en tiendas de afuera, pasajes, hoteles. Con dólar tarjeta, suma la percepción del 30 %.",
            "**Servicio digital del exterior:** suscripciones, programas, inteligencia artificial. Con dólar tarjeta, suma la percepción del 30 %, IVA del 21 % e Ingresos Brutos de tu provincia. Con dólares propios, solo IVA e Ingresos Brutos.",
            "**Juegos del exterior:** Steam, PlayStation, Epic Games y las demás de la lista de ARCA. Suma IVA del 21 % e Ingresos Brutos de tu provincia, nunca la percepción del 30 %.",
            "**Exento legal:** lo que no paga ningún impuesto.",
          ),
          text(
            "Son los valores con los que arranca la app. Los podés ajustar, y el resumen de tu banco siempre manda.",
          ),
        ],
      },
      {
        id: "cotizacion",
        title: "Qué cotización se usa",
        blocks: [
          text(
            "La del Banco Nación para la fecha del gasto o, si ese día no hubo, la del último día hábil anterior. En **Ajustes → Preferencias** elegís entre billete o divisa, y compra o venta.",
          ),
          text(
            "Si pagaste con otra, escribila en **Cotización manual sin impuestos**. En **Cambio** ves los valores de hoy y el historial.",
          ),
        ],
      },
      {
        id: "reglas-fiscales",
        title: "Cambiar los porcentajes de impuestos",
        keywords: "iibb iva percepción rg 5617 alícuota",
        blocks: [
          text(
            "Están en **Ajustes → Reglas fiscales**. Podés cambiar un porcentaje, desactivar una regla o crear otra, por ejemplo para el impuesto de sellos. Los cambios valen para los gastos nuevos y los guardados no se modifican.",
          ),
          text(
            "La excepción son los consumos en dólares con tarjeta que siguen como **Estimado**: usan los porcentajes vigentes el día en que confirmás la cotización del resumen.",
          ),
          text(
            "Cambiar la provincia en **Preferencias** no cambia el porcentaje de Ingresos Brutos: editalo también en su regla. Al guardar, **Ver reglas** te lleva directo.",
          ),
        ],
      },
    ],
  },
  {
    id: "tarjetas",
    title: "Tarjetas y resúmenes",
    summary: "Fechas de cierre, cotización del resumen y pago.",
    topics: [
      {
        id: "agregar-tarjeta",
        title: "Agregar una tarjeta",
        blocks: [
          text(
            "En **Tarjetas → Agregar tarjeta**, poné un nombre y los días de cierre y de vencimiento. No hace falta ni se pide el número de la tarjeta.",
          ),
          text(
            "Una tarjeta guardada no se puede editar. Si te equivocaste, eliminala y creala de nuevo: los gastos que ya tenía se conservan, pero siguen asociados a la anterior.",
          ),
        ],
      },
      {
        id: "resumenes",
        title: "Cómo funcionan los resúmenes",
        blocks: [
          text(
            "Se crean solos cuando cargás un gasto o un plan de cuotas con tarjeta. Una compra hecha el día del cierre entra en ese resumen; desde el día siguiente, va al próximo.",
          ),
          list(
            "**Abierto:** todavía recibe compras.",
            "**Confirmado:** ya tiene la cotización del banco.",
            "**Pagado:** no admite cambios, salvo que lo reabras.",
          ),
        ],
      },
      {
        id: "confirmar-resumen",
        title: "Confirmar la cotización del resumen",
        blocks: [
          text(
            "Los consumos en dólares con tarjeta quedan como **Estimado** hasta que llega el resumen del banco con su cotización.",
          ),
          steps(
            "Entrá a **Tarjetas → Resúmenes** y buscá el resumen.",
            "Escribí el dólar que usó el banco, sin impuestos, en **Cotización oficial resumen**.",
            "Tocá **Confirmar cotización USD**: todos los consumos pendientes se recalculan con ese valor.",
          ),
          {
            kind: "image",
            image: "statement",
            alt: "Tarjeta de un resumen con el total en pesos, los consumos en dólares y el campo para escribir la cotización oficial.",
            caption: "La cotización se escribe una sola vez y vale para todo el resumen.",
          },
          text(
            "Si pagaste algún consumo con dólares propios, o tuvo otra cotización, tocá **Ver consumos** y confirmalo aparte con **Confirmar USD**.",
          ),
        ],
      },
      {
        id: "pagar-resumen",
        title: "Marcar un resumen como pagado",
        blocks: [
          text(
            "Cuando lo pagues en el banco, tocá **Marcar pagado**. La app no hace el pago: solo lo registra. Desde ahí no se pueden agregar, cambiar ni eliminar gastos de ese resumen.",
          ),
          text("¿Te faltó algo? Tocá **Reabrir**, corregilo y volvé a marcarlo como pagado."),
        ],
      },
    ],
  },
  {
    id: "cuotas",
    title: "Cuotas",
    summary: "Compras nuevas o que ya estabas pagando.",
    topics: [
      {
        id: "cargar-cuotas",
        title: "Cargar una compra en cuotas",
        blocks: [
          steps(
            "Entrá a **Tarjetas → Cuotas y compromisos** y completá **Nueva compra en cuotas**.",
            "En **Modo de ingreso**, elegí si vas a escribir el monto total o el valor de cada cuota.",
            "Indicá la cantidad de cuotas, de 2 a 120, y el mes y año del primer resumen.",
            "Tocá **Crear plan de cuotas**.",
          ),
          text(
            "Cada cuota cuenta en su mes, no todo junto en el de la compra. Si el total no se divide exacto, la última cuota se lleva la diferencia de centavos.",
          ),
        ],
      },
      {
        id: "cuotas-en-curso",
        title: "Cargar cuotas que ya empezaste a pagar",
        blocks: [
          text(
            "Poné la cantidad total y, en **Cuota inicial**, la próxima que te toca. El primer resumen es el de esa cuota. Por ejemplo, con 12 cuotas y cuota inicial 5, la app crea de la 5/12 a la 12/12.",
          ),
          {
            kind: "image",
            image: "installments",
            alt: "Formulario de compra en cuotas con 12 cuotas, cuota inicial 5 y el mes del primer resumen.",
            caption: "Una compra en 12 cuotas de la que ya pagaste 4.",
          },
        ],
      },
      {
        id: "anular-cuotas",
        title: "Corregir o anular un plan",
        keywords: "borrar cancelar",
        blocks: [
          text(
            "Las cuotas no se editan ni se eliminan de a una. Para corregir un plan, tocá **Anular pendientes** y crealo de nuevo. Las cuotas de resúmenes pagados se conservan y un plan anulado no se puede reactivar.",
          ),
        ],
      },
      {
        id: "compromisos",
        title: "Ver lo que ya tenés comprometido",
        blocks: [
          text(
            "**Compromiso mensual futuro** suma las cuotas que vienen, mes por mes, para saber cuánto tenés tomado antes de comprar algo más.",
          ),
        ],
      },
    ],
  },
  {
    id: "vencimientos",
    title: "Vencimientos",
    summary: "Gastos que se repiten, suscripciones y recordatorios.",
    topics: [
      {
        id: "recurrentes",
        title: "Cargar un gasto que se repite",
        keywords: "suscripción alquiler mensual abono",
        blocks: [
          steps(
            "Entrá a **Vencimientos → Recurrentes y suscripciones** y tocá **Nuevo recurrente**.",
            "Completá concepto, importe, medio de pago y cada cuánto se repite.",
            "Revisá la fecha de **Próximo vencimiento** y con cuántos días de anticipación querés el aviso.",
          ),
          text(
            "Los avisos se ven dentro de la app: no llegan por email ni como notificación al celular.",
          ),
        ],
      },
      {
        id: "registrar-recurrente",
        title: "Registrar u omitir un vencimiento",
        blocks: [
          list(
            "**Registrar** crea el gasto y pasa al vencimiento siguiente. Antes de confirmar podés corregir el importe y la fecha.",
            "**Omitir** salta ese vencimiento sin crear ningún gasto.",
          ),
        ],
      },
      {
        id: "recurrente-automatico",
        title: "Que se cargue solo",
        keywords: "débito automático suscripción",
        blocks: [
          text(
            "Marcá **Cargar automáticamente en cada vencimiento**. El día que vence, el gasto se crea con el importe fijo que pusiste. Usalo para lo que no cambia de precio, y no lo cargues también a mano: quedaría repetido.",
          ),
          text(
            "Para pausarlo sin perderlo, editalo y desmarcá **Regla activa**.",
          ),
        ],
      },
      {
        id: "aviso-aumento",
        title: "Aviso de cambio de precio",
        blocks: [
          text(
            "Cuando registrás un recurrente con un importe distinto al anterior, la app te muestra cuánto cambió. Para que los próximos usen el valor nuevo, actualizá el importe del recurrente.",
          ),
        ],
      },
      {
        id: "recordatorios",
        title: "Recordatorios de una sola vez",
        blocks: [
          text(
            "Con **Nuevo recordatorio** anotás algo puntual, como una patente o una renovación. No crea un gasto: cuando lo resuelvas, tocá **Completar**.",
          ),
        ],
      },
    ],
  },
  {
    id: "presupuestos",
    title: "Presupuestos e ingresos",
    summary: "Límites de gasto y cuánto te queda.",
    topics: [
      {
        id: "crear-presupuesto",
        title: "Poner un límite de gasto",
        blocks: [
          text(
            "En **Presupuestos → Nuevo presupuesto** elegís uno general o para una categoría, el límite en pesos y a qué porcentaje querés el aviso. Al pasarlo cambia a **Alerta**, y si superás el límite, a **Excedido**. La app avisa, pero no impide cargar gastos.",
          ),
          text(
            "Cada presupuesto vale para un mes. **Copiar mes anterior** trae los que falten, sin pisar los que ya creaste.",
          ),
        ],
      },
      {
        id: "cargar-ingreso",
        title: "Cargar un ingreso",
        blocks: [
          text(
            "En **Ingresos → Nuevo ingreso** cargás sueldo, trabajos, alquileres u otros, en pesos o dólares. Los ingresos en dólares se pasan a pesos sin impuestos.",
          ),
          text("Eliminar un ingreso no se puede deshacer."),
        ],
      },
      {
        id: "te-queda",
        title: "Cómo se calcula «Te queda este mes»",
        blocks: [
          text("Está en el Dashboard. A los ingresos del mes se les resta:"),
          list(
            "lo que pagaste sin tarjeta de crédito;",
            "los resúmenes que vencen este mes, pagados o no;",
            "los recurrentes de este mes que todavía no registraste.",
          ),
          text(
            "Registrar un recurrente no cambia el resultado, porque ya estaba descontado. Si no cargaste ingresos, no se puede calcular.",
          ),
        ],
      },
    ],
  },
  {
    id: "analisis",
    title: "Dashboard y estadísticas",
    summary: "Leer tus números y descargar informes.",
    topics: [
      {
        id: "devengado-caja",
        title: "Devengado o Caja: qué vista usar",
        blocks: [
          list(
            "**Devengado** cuenta cada gasto en el mes en que lo hiciste, y cada cuota en el suyo. Sirve para saber cuánto gastás.",
            "**Caja** cuenta lo de la tarjeta en el mes en que vence el resumen. Sirve para saber cuánta plata sale.",
          ),
          text(
            "Los pagos en efectivo, débito o transferencia cuentan igual en las dos. En **Ajustes → Preferencias** elegís con cuál abre la app.",
          ),
        ],
      },
      {
        id: "informes",
        title: "Descargar informes",
        blocks: [
          text(
            "En **Estadísticas** podés bajar el informe del mes en Excel o en PDF, y los gastos filtrados en CSV.",
          ),
        ],
      },
      {
        id: "aumentos-inusuales",
        title: "Aumentos inusuales",
        blocks: [
          text(
            "**Estadísticas** señala las categorías en las que gastaste al menos un 25 % más que el promedio de los tres meses anteriores. También muestra el promedio por día y la comparación con el mismo mes del año anterior.",
          ),
        ],
      },
    ],
  },
  {
    id: "cuenta",
    title: "Cuenta y seguridad",
    summary: "Contraseña, sesiones abiertas y tus datos.",
    topics: [
      {
        id: "cambiar-contrasena",
        title: "Cambiar la contraseña",
        keywords: "clave password",
        blocks: [
          text(
            "En **Ajustes → Cuenta**. Al cambiarla se cierran las sesiones de tus otros dispositivos.",
          ),
        ],
      },
      {
        id: "sesiones",
        title: "Cerrar la sesión en otro dispositivo",
        keywords: "celular perdido robado",
        blocks: [
          text(
            "**Ajustes → Cuenta → Sesiones abiertas** muestra dónde entraste. Podés cerrar una o tocar **Cerrar las demás**. Si no reconocés alguna, cerrala y cambiá la contraseña.",
          ),
        ],
      },
      {
        id: "descargar-datos",
        title: "Descargar una copia de tus datos",
        keywords: "backup exportar",
        blocks: [
          text(
            "**Ajustes → Cuenta → Descargar mis datos** baja un archivo con todo lo que guardaste. Es una copia para vos: la app no puede volver a cargarla.",
          ),
        ],
      },
      {
        id: "eliminar-cuenta",
        title: "Eliminar la cuenta",
        keywords: "borrar baja",
        blocks: [
          text(
            "**Ajustes → Cuenta → Eliminar mi cuenta** pide tu contraseña y borra todo en el momento, sin vuelta atrás. Descargá antes una copia de tus datos.",
          ),
        ],
      },
    ],
  },
  {
    id: "preguntas",
    title: "Preguntas frecuentes",
    summary: "Lo que más dudas genera.",
    topics: [
      {
        id: "cambio-total",
        title: "¿Por qué cambió el total de un gasto en dólares?",
        blocks: [
          text(
            "Porque lo pagaste con tarjeta y se confirmó la cotización del resumen. Hasta ese momento, el total era una estimación con el dólar del día de la compra.",
          ),
          text("Los gastos en dólares que no son con tarjeta no cambian solos."),
        ],
      },
      {
        id: "en-que-resumen",
        title: "¿En qué resumen cae una compra?",
        blocks: [
          text(
            "Si la hiciste hasta el día de cierre inclusive, en el que cierra ese mes. Si fue después, en el siguiente. Al cargar el gasto, la app te dice cuál es, cuándo cierra y cuándo vence.",
          ),
          text(
            "A veces el banco corre el cierre unos días o registra la compra más tarde. Si te quedó en otro resumen, cambiá la fecha del gasto.",
          ),
        ],
      },
      {
        id: "no-coincide-banco",
        title: "¿Por qué el total no coincide con el del banco?",
        blocks: [
          list(
            "Falta confirmar la cotización en dólares del resumen.",
            "El banco cobró algo que no cargaste, como mantenimiento, sellos o intereses.",
            "Una compra cerca del cierre quedó en otro resumen.",
            "Tu provincia cobra otro porcentaje de Ingresos Brutos: revisalo en **Ajustes → Reglas fiscales**.",
          ),
        ],
      },
      {
        id: "no-puedo-editar",
        title: "¿Por qué no puedo editar o eliminar un gasto?",
        blocks: [
          list(
            "**Su resumen está pagado:** reabrilo en **Tarjetas → Resúmenes**.",
            "**Es una cuota:** las cuotas se manejan desde **Tarjetas → Cuotas y compromisos**.",
          ),
        ],
      },
      {
        id: "deshacer",
        title: "Eliminé algo sin querer, ¿lo puedo recuperar?",
        keywords: "borré borrar restaurar",
        blocks: [
          text(
            "Un gasto sí, con **Deshacer**, en el aviso que aparece durante 10 segundos. Lo demás pide confirmación antes de eliminarse y no se recupera.",
          ),
        ],
      },
      {
        id: "eliminar-categoria",
        title: "¿Qué pasa con mis gastos si elimino una categoría o una tarjeta?",
        blocks: [
          text(
            "Se conservan, con el nombre que tenían. Solo deja de aparecer para gastos nuevos.",
          ),
        ],
      },
      {
        id: "cotizacion-vieja",
        title: "¿Por qué la cotización no es la de hoy?",
        blocks: [
          text(
            "Los fines de semana y feriados vale la del último día hábil. Los días hábiles se actualiza a la tarde. En **Cambio** siempre ves de qué fecha es.",
          ),
        ],
      },
      {
        id: "no-aparece-gasto",
        title: "Cargué un gasto y no lo veo",
        blocks: [
          text(
            "Seguramente tiene fecha de otro mes o hay un filtro puesto. En **Gastos**, tocá **Limpiar filtros** y buscalo en todas las fechas. En la vista **Caja**, además, lo de la tarjeta aparece en el mes en que vence el resumen.",
          ),
        ],
      },
      {
        id: "olvide-contrasena",
        title: "Olvidé mi contraseña",
        keywords: "clave password recuperar",
        blocks: [
          text(
            "Si en la pantalla de ingreso aparece **¿Olvidaste tu contraseña?**, tocalo y seguí los pasos. Si no aparece, el envío de emails todavía no está activo y no se puede recuperar.",
          ),
        ],
      },
      {
        id: "cuenta-bloqueada",
        title: "Me dice que espere para volver a ingresar",
        keywords: "bloqueo clave",
        blocks: [
          text(
            "Después de varios intentos con una contraseña incorrecta, la app te hace esperar hasta 15 minutos. Es para que nadie pueda adivinarla.",
          ),
        ],
      },
      {
        id: "conecta-banco",
        title: "¿La app se conecta con mi banco o mueve mi plata?",
        blocks: [
          text(
            "No. Solo guarda lo que cargás. No pide claves bancarias ni números de tarjeta, y no hace pagos.",
          ),
        ],
      },
      {
        id: "quien-ve-datos",
        title: "¿Alguien más puede ver mis gastos?",
        blocks: [
          text(
            "Ninguna otra cuenta puede verlos, ni siquiera una administradora. Quien administra el servidor puede acceder a la base de datos para mantenerla.",
          ),
        ],
      },
      {
        id: "compartir-cuenta",
        title: "¿Puedo compartir los gastos con mi pareja o mi familia?",
        blocks: [
          text(
            "Por ahora no hay gastos compartidos entre cuentas. Podés separar lo común con una etiqueta y exportarlo en CSV.",
          ),
        ],
      },
      {
        id: "pasar-planilla",
        title: "¿Puedo traer lo que tengo en una planilla?",
        blocks: [
          text(
            "Sí, copiándolo a la plantilla CSV de **Gastos → Más acciones → Importar CSV**. Las compras en cuotas se cargan aparte, desde **Tarjetas**.",
          ),
        ],
      },
    ],
  },
];
