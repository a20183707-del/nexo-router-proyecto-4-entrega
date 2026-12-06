# Aceptación end-to-end de Cloud Run y Vertex AI

La prueba `nexo-vertex-acceptance-1` permite evaluar una revisión desplegada con tres modelos de Vertex AI. Este paquete incluye el ejecutor y sus pruebas de contrato. La ejecución facturable queda pendiente. Los resultados de las pruebas automáticas emplean un transporte simulado.

## Plan y presupuesto

Desde la raíz del proyecto, con Node.js 22 o posterior:

```sh
node scripts/acceptance-live.mjs --plan
node --test tests/acceptance-live.test.mjs
```

El plan funciona sin red. Comprende tres consultas sintéticas con etiquetas predefinidas y una referencia textual por consulta. Primero se envían las tres con la política adaptativa por defecto. Luego se vuelven a enviar los mismos textos con el modelo premium fijo. Cada ronda tiene concurrencia de tres. Se reservan seis solicitudes × USD 0,05 = **USD 0,30** de inferencia estimada según el límite del backend. Red, cómputo, observabilidad e impuestos se contabilizan aparte. La tarifa del catálogo debe coincidir con la del proyecto y región para usar la proyección en un análisis de facturación.

## Ejecución autorizada

Se requieren una revisión de Cloud Run operativa, identidad con permiso de invocación sobre esa revisión o servicio, servicio configurado con Vertex AI y tres modelos distintos, y autorización para consumir el presupuesto. Usa `ROUTER_ID_TOKEN` en el entorno del proceso con un ID token para el servicio de destino. Carga el token desde tu entorno de identidad habitual. El comando usa el origen HTTPS bajo `run.app`, rechaza redirecciones y omite el token en la salida.

```sh
node scripts/acceptance-live.mjs --execute \
  --url https://SERVICIO-IDENTIFICADOR.REGION.run.app \
  --max-usd 0.30 > aceptacion-vertex.json
```

Sustituye el origen de ejemplo por el de tu servicio. La comprobación previa consulta `GET /api/status` y comprueba modo live disponible, proveedor Vertex, catálogo válido, tres IDs distintos y tope vigente de USD 0,05. El ejecutor comprueba cada `POST /api/route`, el ID de modelo, estrategia, modo live, tokens del proveedor, precio calculado, respuesta completa e ID de solicitud único. Una ronda con errores detiene las siguientes. Las solicitudes ya enviadas pueden generar cargos aunque el cliente no llegue a recibir una respuesta auditable.

La salida incluye UUID de corrida, intervalo UTC, extremo de servicio, catálogo con sus tarifas y medidas por solicitud. Para no guardar las respuestas completas, se registra su SHA-256 y su puntuación ROUGE-L F1. El estado `passed` exige seis respuestas válidas y las tres asignaciones adaptativas esperadas. `route-mismatch` conserva la medición completa y muestra el desacierto. `incomplete` conserva lo que se pudo verificar y omite el resumen emparejado. El proceso distingue éxito o plan (código 0), problema de argumentos o comprobación previa (1) y aceptación no superada (2).

## Cómo interpretar el resultado

| Indicador | Cálculo o alcance |
| --- | --- |
| Acierto de ruta | Aciertos en la ronda adaptativa divididos entre tres. |
| Ahorro emparejado | 100 × (1 − suma del costo de las tres respuestas adaptativas / suma del costo de las tres respuestas premium efectivamente obtenidas). Cada respuesta tiene sus propios tokens observados. El ahorro puede ser negativo. |
| Latencia por tipo | Milisegundos de cliente por consulta desde el envío hasta la lectura de la respuesta. Se conservan también los milisegundos informados por el servidor. Hay una observación por clase y estrategia. |
| Rendimiento observado | Respuestas completas por segundo en cada ronda, con tres solicitudes concurrentes y reloj monotónico en el cliente. |
| Costo por 1.000 | 1.000 × costo total de inferencia de la ronda / tres solicitudes. La cifra usa tarifas del catálogo, no una factura del proveedor. |
| Calidad léxica | ROUGE-L F1 medio y por caso, calculado con una referencia fija. Las respuestas alternativas pueden ser correctas con baja similitud. |

La mezcla es un caso por nivel. La primera ronda puede experimentar arranque en frío y la segunda puede aprovechar instancias calientes. Los resultados sirven para aceptar la integración y recoger evidencia por solicitud. Para caracterizar el servicio en producción hacen falta más consultas, orden de rondas balanceado y un diseño de carga independiente.

## Evidencia de instancias y registros

En Logs Explorer selecciona el proyecto correcto y usa el intervalo UTC del JSON. Filtra por la revisión de Cloud Run y el ID de una respuesta. Repite la consulta para los seis IDs. Guarda los registros de ejecución, el nombre de la revisión y las horas. El servicio emite `jsonPayload.event` y `jsonPayload.requestId`. Comprueba el nivel, modelo, tokens y costo con el artefacto del cliente.

```text
resource.type="cloud_run_revision"
resource.labels.service_name="SERVICIO"
resource.labels.revision_name="REVISION"
jsonPayload.event="route"
jsonPayload.requestId="ID-DE-LA-SOLICITUD"
```

En Metrics Explorer selecciona el recurso **Cloud Run Revision** y filtra por servicio, región y revisión. Representa `run.googleapis.com/container/instance_count` por estado y `run.googleapis.com/container/max_request_concurrencies` para instancias activas. Conserva la ventana temporal con margen antes y después de la corrida y exporta las series. Esas métricas se muestrean por minuto y pueden tardar hasta dos minutos adicionales en aparecer. Una ráfaga de tres solicitudes puede caber en una sola instancia. La evidencia de autoescalado exige observar un cambio real del número de instancias y relacionarlo con carga sostenida sobre la revisión elegida.

- [Cloud Run y Cloud Logging](https://docs.cloud.google.com/run/docs/logging)
- [Monitorización de Cloud Run](https://docs.cloud.google.com/run/docs/monitoring)
- [Catálogo oficial de métricas de Google Cloud](https://docs.cloud.google.com/monitoring/api/metrics_gcp_p_z)
