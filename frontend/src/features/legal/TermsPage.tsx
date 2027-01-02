import { Link } from "react-router-dom";

import { ROUTES } from "@/config/routes";
import { LEGAL_OWNER } from "@/features/legal/legalOwner";
import { LegalContact, LegalPageLayout } from "@/features/legal/LegalPageLayout";

export function TermsPage() {
  return (
    <LegalPageLayout
      title="Términos y condiciones"
      summary="Las reglas para usar pag.ar. Al crear una cuenta, las aceptás."
    >
      <h2>Qué es pag.ar</h2>
      <p>
        Una herramienta para registrar y ordenar tus gastos e ingresos en pesos y dólares. La ofrece{" "}
        {LEGAL_OWNER.name}, con domicilio en {LEGAL_OWNER.address}. Podés escribirnos a{" "}
        <LegalContact />.
      </p>
      <p>
        pag.ar no es un banco ni una billetera: no guarda ni mueve dinero, no paga tus tarjetas y no
        se conecta con tus cuentas. Tampoco tiene relación con el Banco Nación ni con ARCA.
      </p>

      <h2>Los cálculos son una referencia</h2>
      <p>
        Los totales dependen de lo que cargás y de las reglas que configurás. Las cotizaciones y los
        impuestos pueden no coincidir con los que aplique tu banco, y las reglas fiscales pueden
        cambiar. Para pagar o declarar impuestos, guiate por el resumen de tu banco y por la norma
        vigente.
      </p>
      <p>
        Nada de lo que ves en la app es un consejo de inversión, contable ni impositivo. Los avisos
        de vencimiento son una ayuda: no reemplazan la fecha que informa cada empresa.
      </p>

      <h2>Tu cuenta</h2>
      <ul>
        <li>Tenés que ser mayor de 18 años y usar un email tuyo.</li>
        <li>
          La cuenta es personal. Cuidá tu contraseña y, si creés que alguien más entró, cambiala y
          cerrá las otras sesiones desde <strong>Ajustes → Cuenta</strong>.
        </li>
        <li>Lo que cargás es tuyo. Lo usamos solo para darte el servicio.</li>
        <li>
          Podés descargar tus datos y eliminar la cuenta cuando quieras. Eliminarla no tiene vuelta
          atrás.
        </li>
      </ul>

      <h2>Precio</h2>
      <p>
        Hoy pag.ar es gratis. Si más adelante ofrecemos funciones pagas, te avisamos antes y nunca te
        cobramos sin que lo aceptes.
      </p>

      <h2>Qué no está permitido</h2>
      <ul>
        <li>Intentar entrar en cuentas ajenas o saltear las medidas de seguridad.</li>
        <li>Sobrecargar el servicio o usarlo para algo ilegal.</li>
        <li>Cargar datos de otras personas sin su permiso.</li>
      </ul>
      <p>Podemos suspender una cuenta que no respete estas reglas.</p>

      <h2>Disponibilidad</h2>
      <p>
        Trabajamos para que la app funcione siempre, pero puede haber cortes, errores o cambios.
        Descargá una copia de tus datos cada tanto. Si alguna vez cerramos el servicio, vamos a
        avisarte antes para que puedas llevártelos.
      </p>

      <h2>Responsabilidad</h2>
      <p>
        No respondemos por decisiones tomadas solo con los cálculos de la app, ni por recargos o
        intereses de un pago fuera de término. Esto no limita los derechos que te dan las leyes
        argentinas, incluida la de defensa del consumidor.
      </p>

      <h2>Cambios y ley aplicable</h2>
      <p>
        Si cambiamos estos términos, actualizamos la fecha de arriba. Se rigen por las leyes de la
        República Argentina, y podés reclamar ante los tribunales de tu domicilio.
      </p>
      <p>
        El tratamiento de tus datos está explicado en la{" "}
        <Link to={ROUTES.privacy}>Política de privacidad</Link>.
      </p>
    </LegalPageLayout>
  );
}
