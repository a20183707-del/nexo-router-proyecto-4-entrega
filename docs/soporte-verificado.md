# Soporte verificable para telecomunicaciones

En la ejecución automática, el laboratorio puede responder consultas definitorias a partir de un glosario local y redactar avisos con los hechos de la solicitud. Cada operación declara su método. El glosario devuelve enlaces a la norma técnica. Los avisos utilizan reglas de composición y el texto aportado por la persona. Estas operaciones locales tienen conteos de tokens y costos de inferencia sin aplicar.

## Consultas con fuente

| Tema | Alcance | Fuente primaria |
| --- | --- | --- |
| Jitter | Variación del retardo IP y diferencia entre retardos de dos paquetes seleccionados | [RFC 3393, §2.4](https://www.rfc-editor.org/rfc/rfc3393#section-2.4) |
| Latencia | Retardo unidireccional entre origen y destino | [RFC 7679, §3.4](https://www.rfc-editor.org/rfc/rfc7679#section-3.4) |
| RTT | Tiempo de ida y vuelta hasta recibir la respuesta | [RFC 2681, §2.4](https://www.rfc-editor.org/rfc/rfc2681#section-2.4) |
| Pérdida de paquetes | Evento de pérdida y proporción en la muestra | [RFC 7680, §§2.4 y 4.1](https://www.rfc-editor.org/rfc/rfc7680#section-4.1) |
| DNS | Consulta de registros y registro A para IPv4 | [RFC 9499](https://www.rfc-editor.org/rfc/rfc9499) · [RFC 1035, §3.4.1](https://www.rfc-editor.org/rfc/rfc1035#section-3.4.1) |
| DHCP | Configuración y asignación de direcciones en IPv4 | [RFC 2131, §1](https://www.rfc-editor.org/rfc/rfc2131#section-1) |
| BGP | Intercambio de alcance de prefijos entre sistemas autónomos | [RFC 4271, §§1 y 9](https://www.rfc-editor.org/rfc/rfc4271#section-1) |

Pruebe «¿Para qué sirve DHCP?», «Compara RTT y latencia de ida» o «Explícame la pérdida de paquetes con un ejemplo». La herramienta reconoce equivalencias y solicitudes de hasta tres conceptos documentados. Los ejemplos numéricos sirven para ilustrar la definición y se identifican como tales. Una solicitud sobre configuración de un equipo, diagnóstico de una avería, valores contratados, un término desconocido o una pregunta de otro dominio sigue la ruta general del laboratorio.

## Avisos sobre mantenimiento

Ejemplo de entrada:

> Prepara un comunicado de mantenimiento: el miércoles de 18:30 a 19:10, el correo electrónico estará intermitente en la sede 6. La VPN seguirá disponible.

La plantilla añade título y saludo y conserva el cuerpo de hechos suministrado, incluidas excepciones, sedes y cantidades. Para una composición directa, se recomienda separar el encargo del texto informativo con dos puntos. También se admiten formulaciones con «indicando que» o un enunciado que comienza con el día. La herramienta requiere fecha o día, intervalo de horas, servicio identificado e impacto. Si faltan datos, la respuesta los pide. Las instrucciones ambiguas que dejan una cifra o una sede fuera del cuerpo informativo generan una solicitud de aclaración. Los datos provienen de quien redacta el encargo y requieren su confirmación institucional antes de distribuir un aviso.

## Verificación

Ejecute `node --test tests/support.test.mjs`. Las pruebas cubren las siete familias de términos, enlaces oficiales, dos conceptos en la misma consulta, rechazo de peticiones no cubiertas, intervalos de mantenimiento, preservación de números y excepciones, negación del impacto y solicitud de datos faltantes. Las pruebas usan consultas y horarios distintos del caso que motivó esta mejora.
