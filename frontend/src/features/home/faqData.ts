export interface HomeFaqItem {
  id: string;
  question: string;
  answer: string;
}

/**
 * Matches the FAQPage JSON-LD block in frontend/index.html 1:1 for SEO & GEO.
 */
export const HOME_FAQ_ITEMS: readonly HomeFaqItem[] = [
  {
    id: "faq-usd-taxes",
    question: "¿Cómo calcula pag.ar los impuestos en compras en dólares?",
    answer:
      "El backend aplica las reglas legales según el origen del consumo (USD local, bienes y viajes, servicio digital del exterior o exento) y la forma de pago (dólares propios o dólar tarjeta en pesos). La percepción RG 5617 (30%), el IVA digital (21%) y el IIBB provincial se calculan siempre con Decimal y redondeo comercial ROUND_HALF_UP sobre la cotización base sin impuestos, evitando el doble conteo.",
  },
  {
    id: "faq-bna-rates",
    question: "¿De dónde sale la cotización del Banco Nación y qué pasa en feriados?",
    answer:
      "Las cotizaciones billete y divisa (compra y venta) se actualizan mediante una tarea programada desacoplada usando la interfaz ProveedorCotizacion, nunca al cargar un gasto. En fines de semana o feriados se toma automáticamente la última pizarra hábil disponible y se muestra su fecha exacta, además de permitir carga manual.",
  },
  {
    id: "faq-installments",
    question: "¿Puedo cargar planes de cuotas que ya están en curso?",
    answer:
      "Sí. Podés registrar una compra ya empezada (por ejemplo desde la cuota 5 de 12) eligiendo el cierre y vencimiento real. El sistema genera solo las cuotas pendientes, ajusta cualquier diferencia de centavos en la última cuota y permite confirmar la cotización USD de cada resumen al recibir el banco.",
  },
  {
    id: "faq-accrual-cash",
    question: "¿Cuál es la diferencia entre vista Devengado y Caja?",
    answer:
      "La vista Devengado imputa cada gasto y cada cuota en su mes de compra o período de consumo para medir cuánto gastás realmente por mes. La vista Caja agrupa los consumos en el mes de vencimiento real del resumen de tarjeta para anticipar cuándo sale el dinero de tu cuenta.",
  },
  {
    id: "faq-privacy-docker",
    question: "¿Mis datos están aislados y puedo migrar a mi propio servidor?",
    answer:
      "Sí. Cada cuenta accede únicamente a sus propios registros en PostgreSQL, protegidos con cookies HttpOnly, contraseñas Argon2 y CSRF. Toda la aplicación es Docker-first y no depende de SDKs propietarios, por lo que puede desplegarse en cualquier VPS.",
  },
] as const;
