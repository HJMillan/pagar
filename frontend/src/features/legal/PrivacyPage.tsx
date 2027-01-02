import { Link } from "react-router-dom";

import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";
import { LEGAL_OWNER } from "@/features/legal/legalOwner";
import { LegalContact, LegalPageLayout } from "@/features/legal/LegalPageLayout";

/** Describes what the app really stores: change it when that changes. */
export function PrivacyPage() {
  return (
    <LegalPageLayout
      title="Política de privacidad"
      summary="Qué datos guarda pag.ar, para qué los usa y cómo podés verlos, corregirlos o borrarlos."
    >
      <h2>Quién responde por tus datos</h2>
      <p>
        El responsable de la base de datos es {LEGAL_OWNER.name}, con domicilio en{" "}
        {LEGAL_OWNER.address}. Para cualquier consulta sobre tus datos, escribí a <LegalContact />.
      </p>

      <h2>Qué datos guardamos</h2>
      <ul>
        <li>
          <strong>Tu cuenta:</strong> nombre, email, provincia y preferencias. De la contraseña
          guardamos solo una versión cifrada de forma irreversible.
        </li>
        <li>
          <strong>Lo que cargás:</strong> gastos, ingresos, presupuestos, tarjetas (nombre y fechas
          de cierre y vencimiento), cuotas, recordatorios, categorías, etiquetas y notas.
        </li>
        <li>
          <strong>Tus sesiones:</strong> el navegador y el sistema que usás, y cuándo empezó y se
          renovó cada sesión.
        </li>
        <li>
          <strong>Seguridad:</strong> la dirección IP de quien intenta entrar o hace muchos pedidos
          seguidos y, si falla al iniciar sesión, el email que escribió.
        </li>
      </ul>
      <p>
        No nos conectamos con tu banco ni te pedimos números de tarjeta. No los escribas en las
        notas, y tampoco contraseñas ni datos sensibles, como los de salud.
      </p>

      <h2>Para qué los usamos</h2>
      <p>
        Para que la app funcione: mostrarte tus cuentas, calcular impuestos y vencimientos, y
        proteger el acceso. No vendemos tus datos, no los usamos para publicidad y no hay
        herramientas que midan tu actividad.
      </p>
      <p>
        El nombre, el email, la contraseña y la provincia son obligatorios para crear la cuenta; sin
        ellos no podemos abrirla. Todo lo demás es optativo. Si cargás un dato equivocado, los
        totales y los cálculos van a salir mal.
      </p>

      <h2>Quién más puede tener acceso</h2>
      <ul>
        <li>
          <strong>Alojamiento:</strong> el sitio está en Vercel y la base de datos en Neon, dos
          empresas de Estados Unidos. Tus datos se guardan en servidores de San Pablo, Brasil.
          Vercel también registra datos técnicos de cada visita, como la dirección IP.
        </li>
        <li>
          <strong>Emails:</strong> cuando te mandamos un mensaje sobre tu cuenta, un proveedor de
          envío recibe tu dirección y el texto para entregarlo.
        </li>
        {env.sentryDsn ? (
          <li>
            <strong>Errores:</strong> si algo falla, Sentry recibe un informe técnico, que puede
            incluir los datos que estabas enviando. Nunca incluye tu contraseña.
          </li>
        ) : null}
        <li>
          <strong>Mantenimiento:</strong> quien administra pag.ar puede acceder a la base de datos
          para mantenerla o resolver un problema. Las demás personas que usan la app no pueden ver
          tus datos.
        </li>
        <li>
          <strong>Autoridades:</strong> si una ley o una orden judicial nos obliga.
        </li>
      </ul>

      <h2>Cookies</h2>
      <p>
        Usamos solo las necesarias para entrar y mantener tu cuenta segura, por eso no te pedimos que
        las aceptes:
      </p>
      <ul>
        <li>las que mantienen la sesión abierta, hasta 30 días sin uso;</li>
        <li>
          una que recuerda que ya entraste desde ese dispositivo, para que los intentos fallidos de
          otras personas no te bloqueen, hasta 180 días.
        </li>
      </ul>
      <p>
        Además, tu navegador recuerda el tema claro u oscuro y si dejaste plegado el menú. Esas
        preferencias no salen de tu dispositivo.
      </p>

      <h2>Cuánto tiempo los guardamos</h2>
      <ul>
        <li>
          <strong>Tu cuenta y lo que cargás:</strong> mientras tengas la cuenta. Lo que eliminás
          dentro de la app deja de verse, pero se borra del todo cuando eliminás la cuenta.
        </li>
        <li>
          <strong>Sesiones y registros de seguridad:</strong> se borran a partir de los 7 días de
          vencidos o sin uso.
        </li>
        <li>
          <strong>Copias de seguridad:</strong> si eliminás la cuenta, tus datos pueden seguir en
          las copias anteriores hasta que se reemplacen.
        </li>
      </ul>

      <h2>Tus derechos</h2>
      <p>
        Podés acceder a tus datos, corregirlos y borrarlos. Casi todo se hace desde la app, sin
        pedirlo: en <strong>Ajustes → Cuenta</strong> descargás una copia o eliminás la cuenta en el
        momento.
      </p>
      <p>
        También podés escribirnos a <LegalContact />. Tenemos que responder un pedido de acceso
        dentro de los 10 días corridos, y corregir o borrar dentro de los 5 días hábiles. El acceso
        es gratuito cada seis meses, o antes si tenés un interés legítimo (Ley 25.326, artículos 14 y
        16). Antes de responder vamos a comprobar que la cuenta es tuya.
      </p>
      <p>
        La AGENCIA DE ACCESO A LA INFORMACIÓN PÚBLICA, en su carácter de Órgano de Control de la Ley
        N° 25.326, tiene la atribución de atender las denuncias y reclamos que interpongan quienes
        resulten afectados en sus derechos por incumplimiento de las normas vigentes en materia de
        protección de datos personales.
      </p>

      <h2>Cambios</h2>
      <p>
        Si cambiamos esta política, actualizamos la fecha de arriba. El uso de la app se rige por
        los <Link to={ROUTES.terms}>Términos y condiciones</Link>.
      </p>
    </LegalPageLayout>
  );
}
